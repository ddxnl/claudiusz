// Service worker: receives questions from the content script, solves them with Claude, caches answers.
import Anthropic from "@anthropic-ai/sdk";
import { solveQuestion, DEFAULT_MODEL, DEFAULT_EFFORT } from "./solver.js";

const MAX_PARALLEL = 4;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const inFlight = new Map(); // cacheKey -> Promise
let running = 0;
const queue = [];

async function settings() {
  const s = await chrome.storage.local.get(["apiKey", "model", "effort", "enabled", "customPrompt"]);
  return {
    apiKey: s.apiKey ?? "",
    model: s.model ?? DEFAULT_MODEL,
    effort: s.effort ?? DEFAULT_EFFORT,
    enabled: s.enabled ?? true,
    customPrompt: s.customPrompt ?? "",
  };
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function cacheKey(formId, question, model, customPrompt) {
  const { qid, title, description, kind, options, rows, columns, images } = question;
  return `ans:${formId}:${qid}:${hash(JSON.stringify({ title, description, kind, options, rows, columns, images, model, customPrompt }))}`;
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

async function solve({ formId, form, question }) {
  const cfg = await settings();
  if (!cfg.enabled) return { ok: false, error: "disabled" };
  if (!cfg.apiKey) return { ok: false, error: "no-api-key" };

  const key = cacheKey(formId, question, cfg.model, cfg.customPrompt);
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached) return { ok: true, result: cached };
  if (inFlight.has(key)) return inFlight.get(key);

  const job = withSlot(async () => {
    const started = Date.now();
    const client = new Anthropic({ apiKey: cfg.apiKey, dangerouslyAllowBrowser: true });
    const images = await loadImages(question.images);
    const result = await solveQuestion(client, { form, question, images, model: cfg.model, effort: cfg.effort, customPrompt: cfg.customPrompt });
    result.ms = Date.now() - started;
    await chrome.storage.session.set({ [key]: result });
    console.log("[forms-solver]", JSON.stringify({ qid: question.qid, title: question.title, ...result }));
    return { ok: true, result };
  })
    .catch((err) => {
      console.error("[forms-solver] solve failed", question.qid, question.title, err);
      return { ok: false, error: err?.status === 401 ? "bad-api-key" : String(err?.message ?? err) };
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "solve") {
    solve(msg).then(sendResponse);
    return true; // async response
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
