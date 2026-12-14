// Service worker: receives questions from the content script, solves them with Claude, caches answers.
import Anthropic from "@anthropic-ai/sdk";
import { solveWithBackend, apiBackend, DEFAULT_MODEL, DEFAULT_EFFORT } from "./solver.js";
import { cliBackend } from "./cli.js";
import { cacheKey } from "./cache-key.js";
import { createHostClient, createLimitGate } from "./host-client.js";
import { createTracer, traceBackend, TRACE_KEY } from "./trace.js";
import { HOST_VERSION, hostVersionState } from "./host-version.js";

const MAX_PARALLEL = 6;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const host = createHostClient((name) => chrome.runtime.connectNative(name), () => chrome.runtime.lastError?.message);
const limitGate = createLimitGate();
const tracer = createTracer({
  load: async () => (await chrome.storage.local.get(TRACE_KEY))[TRACE_KEY] ?? [],
  save: (events) => chrome.storage.local.set({ [TRACE_KEY]: events }),
});

const inFlight = new Map(); // cacheKey -> Promise
let running = 0;
const queue = [];

// Marks the toolbar icon when the installed helper is older than this extension expects.
function showHostState(r) {
  const outdated = r?.ok && hostVersionState(r.version) === "outdated";
  chrome.action.setBadgeText({ text: outdated ? "!" : "" }).catch(() => {});
  if (outdated) chrome.action.setBadgeBackgroundColor({ color: "#d93025" }).catch(() => {});
  return outdated;
}

async function hostStatus() {
  const r = await host.status();
  showHostState(r);
  return r;
}

let hostChecked = null; // one version check per service worker life, on the first subscription question
function checkHostOnce() {
  hostChecked ??= hostStatus().catch(() => null);
}

async function settings() {
  const s = await chrome.storage.local.get(["apiKey", "model", "effort", "enabled", "customPrompt", "backend", "debug", "fast"]);
  return {
    backend: s.backend === "subscription" ? "subscription" : "api",
    apiKey: s.apiKey ?? "",
    model: s.model ?? DEFAULT_MODEL,
    effort: s.effort ?? DEFAULT_EFFORT,
    enabled: s.enabled ?? true,
    debug: s.debug ?? false,
    fast: s.fast ?? false,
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

async function loadImage(img) {
  try {
    const res = await fetch(img.url);
    const mediaType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!res.ok || !IMAGE_TYPES.has(mediaType)) return null;
    return { option: img.option, mediaType, data: toBase64(await res.arrayBuffer()) };
  } catch (err) {
    console.warn("[forms-solver] image fetch failed", img.url, err);
    return null;
  }
}

/** Fetches all images at once; keeps their order and drops the ones that failed. */
async function loadImages(images) {
  return (await Promise.all(images.map(loadImage))).filter(Boolean);
}

async function solve({ formId, form, question }, sender) {
  const cfg = await settings();
  const qid = question.qid;
  // Dev mode: keep the event for the dev page and print it in the console of the tab that asked.
  const relay = (ev, data) => {
    if (sender?.tab?.id != null) chrome.tabs.sendMessage(sender.tab.id, { type: "trace-log", qid, ev, data }, { frameId: sender.frameId }).catch(() => {});
  };
  const log = cfg.debug ? (ev, data) => (tracer.log(qid, ev, data), relay(ev, data)) : () => {};
  log("received", { title: question.title, kind: question.kind, backend: cfg.backend, model: cfg.model, effort: cfg.effort, fast: cfg.fast });
  if (!cfg.enabled) return (log("rejected", { reason: "disabled" }), { ok: false, error: "disabled" });
  const subscription = cfg.backend === "subscription";
  if (!subscription && !cfg.apiKey) return (log("rejected", { reason: "no-api-key" }), { ok: false, error: "no-api-key" });
  if (subscription) checkHostOnce();
  const pausedUntil = subscription ? limitGate.activeUntil() : 0;
  if (pausedUntil) return (log("rejected", { reason: "limit", until: new Date(pausedUntil).toISOString() }), { ok: false, error: "limit", resetsAt: pausedUntil });

  const key = cacheKey(formId, question, cfg.model, cfg.customPrompt, cfg.backend, cfg.fast);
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
      : apiBackend(new Anthropic({ apiKey: cfg.apiKey, dangerouslyAllowBrowser: true }), { model: cfg.model, effort: cfg.effort });
    const backend = cfg.debug ? traceBackend(inner, log) : inner;
    const result = await solveWithBackend(backend, { form, question, images, customPrompt: cfg.customPrompt, fast: cfg.fast });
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
      return { ok: false, error: err?.status === 401 ? "bad-api-key" : String(err?.message ?? err) };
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
    hostStatus()
      .then((r) =>
        sendResponse({
          ok: true,
          loggedIn: r.loggedIn,
          subscriptionType: r.subscriptionType,
          version: r.version ?? null,
          expectedVersion: HOST_VERSION,
          outdated: hostVersionState(r.version) === "outdated",
          canUpdate: r.canUpdate === true,
          limitUntil: limitGate.activeUntil(),
        })
      )
      .catch((err) => sendResponse({ ok: false, error: err?.code ?? "cli-error", message: String(err?.message ?? err), limitUntil: limitGate.activeUntil() }));
    return true;
  }
  if (msg?.type === "host-update") {
    host
      .call({ type: "update" })
      .then((r) => sendResponse({ ok: true, version: r.version ?? null }))
      .catch((err) => sendResponse({ ok: false, error: err?.code ?? "update-failed", message: String(err?.message ?? err) }));
    return true;
  }
  if (msg?.type === "trace") {
    settings().then((cfg) => cfg.debug && tracer.log(msg.qid, msg.ev, msg.data));
    return false;
  }
  if (msg?.type === "clear-cache") {
    chrome.storage.session.clear().then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle") return;
  const { enabled } = await settings();
  await chrome.storage.local.set({ enabled: !enabled });
});
