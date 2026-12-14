// Service worker: receives questions from the content script, solves them with Claude, caches answers.
import Anthropic from "@anthropic-ai/sdk";
import { solveWithBackend, apiBackend, DEFAULT_MODEL, DEFAULT_EFFORT } from "./solver.js";
import { cliBackend } from "./cli.js";
import { cacheKey } from "./cache-key.js";
import { createHostClient, createLimitGate } from "./host-client.js";
import { createTracer, traceBackend, TRACE_KEY } from "./trace.js";
import { createConfigStore, pickModel, pickProvider, originPattern } from "./remote-config.js";
import { openaiBackend } from "./openai-backend.js";
import { keyFor, keyPatch } from "./provider-keys.js";
import bundledModels from "../public/models.json";

const MAX_PARALLEL = 4;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const host = createHostClient((name) => chrome.runtime.connectNative(name), () => chrome.runtime.lastError?.message);
const limitGate = createLimitGate();
const tracer = createTracer({
  load: async () => (await chrome.storage.local.get(TRACE_KEY))[TRACE_KEY] ?? [],
  save: (events) => chrome.storage.local.set({ [TRACE_KEY]: events }),
});

// Provider and model list: refreshed from the server on every browser start, with the last good copy and a bundled one as fallback.
const modelList = createConfigStore({
  storage: { get: async (key) => (await chrome.storage.local.get(key))[key], set: (key, value) => chrome.storage.local.set({ [key]: value }) },
  fetchImpl: (...args) => fetch(...args),
  defaults: bundledModels,
});

const inFlight = new Map(); // cacheKey -> Promise
let running = 0;
const queue = [];

const SETTING_KEYS = ["apiKey", "providerKeys", "model", "models", "effort", "enabled", "customPrompt", "backend", "debug"];

async function settings() {
  const s = await chrome.storage.local.get(SETTING_KEYS);
  const { config } = await modelList.get();
  // The stored choice only counts while the list still offers it; otherwise the list's default is used.
  const backend = pickProvider(config, s.backend);
  const provider = config.providers.find((p) => p.id === backend);
  const model = pickModel(config, backend, s.models?.[backend] ?? s.model) ?? DEFAULT_MODEL;
  const { key, changed } = keyFor(s, provider);
  return {
    backend,
    provider,
    modelInfo: provider.models.find((m) => m.id === model) ?? null,
    apiKey: key,
    keyChanged: changed,
    model,
    effort: s.effort ?? DEFAULT_EFFORT,
    enabled: s.enabled ?? true,
    debug: s.debug ?? false,
    customPrompt: s.customPrompt ?? "",
  };
}

async function withSlot(fn) {
  if (running >= MAX_PARALLEL) await new Promise((resolve) => queue.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function loadImages(images) {
  const out = [];
  for (const img of images) {
    try {
      const res = await fetch(img.url);
      const mediaType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      if (!res.ok || !IMAGE_TYPES.has(mediaType)) continue;
      out.push({ option: img.option, mediaType, data: toBase64(await res.arrayBuffer()) });
    } catch (err) {
      console.warn("[forms-solver] image fetch failed", img.url, err);
    }
  }
  return out;
}

async function solve({ formId, form, question }, sender) {
  const cfg = await settings();
  const qid = question.qid;
  // Dev mode: keep the event for the dev page and print it in the console of the tab that asked.
  const relay = (ev, data) => {
    if (sender?.tab?.id != null) chrome.tabs.sendMessage(sender.tab.id, { type: "trace-log", qid, ev, data }, { frameId: sender.frameId }).catch(() => {});
  };
  const log = cfg.debug ? (ev, data) => (tracer.log(qid, ev, data), relay(ev, data)) : () => {};
  log("received", { title: question.title, kind: question.kind, backend: cfg.backend, model: cfg.model, effort: cfg.effort });
  if (!cfg.enabled) return (log("rejected", { reason: "disabled" }), { ok: false, error: "disabled" });
  const subscription = cfg.provider.protocol === "claude-code";
  const isOpenAi = cfg.provider.protocol === "openai";
  if (cfg.keyChanged) return (log("rejected", { reason: "key-origin-changed" }), { ok: false, error: "key-origin-changed" });
  // A custom server may run without a key (a local model); every other provider needs one.
  if (!subscription && !cfg.apiKey && !cfg.provider.custom) return (log("rejected", { reason: "no-api-key" }), { ok: false, error: "no-api-key" });
  // Providers other than Anthropic are only called after the user allowed their address in the browser's prompt.
  if (isOpenAi && !(await chrome.permissions.contains({ origins: [originPattern(cfg.provider.baseUrl)] }))) {
    return (log("rejected", { reason: "no-permission", origin: originPattern(cfg.provider.baseUrl) }), { ok: false, error: "no-permission" });
  }
  const pausedUntil = subscription ? limitGate.activeUntil() : 0;
  if (pausedUntil) return (log("rejected", { reason: "limit", until: new Date(pausedUntil).toISOString() }), { ok: false, error: "limit", resetsAt: pausedUntil });

  const key = cacheKey(formId, question, cfg.model, cfg.customPrompt, cfg.backend);
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached) return (log("cache-hit", {}), { ok: true, result: cached });
  if (inFlight.has(key)) return (log("deduplicated", {}), inFlight.get(key));

  const queuedAt = Date.now();
  log("queued", { running, waiting: queue.length });
  const job = withSlot(async () => {
    const started = Date.now();
    log("started", { waitedMs: started - queuedAt });
    const images = await loadImages(question.images);
    log("images", { requested: question.images.length, loaded: images.length });
    const inner = subscription
      ? cliBackend(host.transport, { model: cfg.model, effort: cfg.effort })
      : isOpenAi
        ? openaiBackend({
            baseUrl: cfg.provider.baseUrl,
            apiKey: cfg.apiKey,
            model: cfg.model,
            effort: cfg.effort,
            reasoning: cfg.modelInfo?.reasoning === true,
          })
        : apiBackend(new Anthropic({ apiKey: cfg.apiKey, dangerouslyAllowBrowser: true }), { model: cfg.model, effort: cfg.effort });
    const backend = cfg.debug ? traceBackend(inner, log) : inner;
    const result = await solveWithBackend(backend, { form, question, images, customPrompt: cfg.customPrompt });
    result.ms = Date.now() - started;
    await chrome.storage.session.set({ [key]: result });
    log("result", { ms: result.ms, answer: result.answer, kind: result.kind, verified: result.verified, sources: result.sources, searches: result.searches });
    console.log("[forms-solver]", JSON.stringify({ qid, title: question.title, ...result }));
    return { ok: true, result };
  })
    .catch((err) => {
      console.error("[forms-solver] solve failed", qid, question.title, err);
      log("failed", { code: err?.code ?? null, message: String(err?.message ?? err) });
      if (err?.code === "limit") return { ok: false, error: "limit", resetsAt: limitGate.trip(err.resetsAt) };
      if (err?.code) return { ok: false, error: err.code, message: String(err.message ?? err) };
      return { ok: false, error: err?.status === 401 || err?.status === 403 ? "bad-api-key" : String(err?.message ?? err) };
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "solve") {
    solve(msg, sender).then(sendResponse);
    return true; // async response
  }
  if (msg?.type === "host-status") {
    host
      .status()
      .then((r) => sendResponse({ ok: true, loggedIn: r.loggedIn, subscriptionType: r.subscriptionType, limitUntil: limitGate.activeUntil() }))
      .catch((err) => sendResponse({ ok: false, error: err?.code ?? "cli-error", message: String(err?.message ?? err), limitUntil: limitGate.activeUntil() }));
    return true;
  }
  if (msg?.type === "trace") {
    settings().then((cfg) => cfg.debug && tracer.log(msg.qid, msg.ev, msg.data));
    return false;
  }
  if (msg?.type === "get-models") {
    // Never waits for the network: the popup gets the stored list (or the bundled one) at once.
    Promise.all([modelList.get(), settings()]).then(([{ config, source, fetchedAt }, cfg]) =>
      sendResponse({ providers: config.providers, backend: cfg.backend, model: cfg.model, key: cfg.apiKey, keyChanged: cfg.keyChanged, source, fetchedAt }),
    );
    return true;
  }
  if (msg?.type === "set-key") {
    // The key is saved together with the address of the provider it was entered for (see provider-keys.js).
    Promise.all([modelList.get(), chrome.storage.local.get(["apiKey", "providerKeys"])]).then(async ([{ config }, stored]) => {
      const provider = config.providers.find((p) => p.id === msg.provider);
      if (!provider || provider.protocol === "claude-code") return sendResponse({ ok: false });
      await chrome.storage.local.set(keyPatch(stored, provider, msg.key));
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg?.type === "clear-cache") {
    chrome.storage.session.clear().then(() => sendResponse({ ok: true }));
    return true;
  }
});

// New list on every browser start (and after install, update or reload of the extension). Failures keep the old list.
const refreshModels = () => modelList.refresh().then((r) => r.ok || console.warn("[forms-solver] model list not refreshed:", r.error));
chrome.runtime.onStartup.addListener(refreshModels);
chrome.runtime.onInstalled.addListener(refreshModels);

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle") return;
  const { enabled } = await settings();
  await chrome.storage.local.set({ enabled: !enabled });
});
