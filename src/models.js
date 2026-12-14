// Which models a provider offers. The extension asks the provider's own API with the user's key; until that works
// (no key yet, no access, network error) a short built-in list is shown. Claude Code has no such API, so it always
// uses the built-in list.
//
// Pure parts only (no Chrome or Node APIs), so the service worker and the tests share them.
import { isModelId } from "./providers.js";
import { httpError } from "./http-error.js";
import { DEFAULT_MODEL } from "./solver.js";

// Claude Code takes aliases that always mean the newest model of a family (`claude --help`), so this list does not
// go stale when a new version comes out.
const CLAUDE_CODE = [
  { id: "sonnet", label: "Claude Sonnet (latest)" },
  { id: "opus", label: "Claude Opus (latest)" },
];

/** Shown when the live list is not available. */
export const FALLBACK_MODELS = {
  api: [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  ],
  subscription: CLAUDE_CODE,
  aistudio: [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  ],
};

/** Model chosen when nothing is saved (or the saved one is gone from the live list). */
export const DEFAULT_MODELS = { api: DEFAULT_MODEL, subscription: "sonnet", aistudio: "gemini-3.8-flash" };

const MAX_MODELS = 100;
const CONTROL = /[\u0000-\u001f\u007f]/;

function cleanList(items) {
  const out = [];
  for (const m of Array.isArray(items) ? items : []) {
    const label = typeof m?.label === "string" ? m.label.trim().slice(0, 60) : "";
    if (!isModelId(m?.id) || !label || CONTROL.test(label) || out.some((x) => x.id === m.id)) continue;
    out.push({ id: m.id, label });
    if (out.length >= MAX_MODELS) break;
  }
  return out;
}

/** GET /v1/models: { data: [{ id, display_name }] }, newest first. */
export function parseAnthropicModels(json) {
  const items = Array.isArray(json?.data) ? json.data : [];
  return cleanList(items.map((m) => ({ id: m?.id, label: m?.display_name || m?.id })));
}

// Google also lists speech, image, embedding and live-audio models. They accept other requests than a question with
// an answer tool, so they are left out by name.
const NOT_FOR_QUESTIONS = /(^|-)(tts|image|live|embedding|transcribe|translate|audio|imagen|veo)(-|$)/;

/** GET /v1beta/models: { models: [{ name: "models/gemini-...", displayName, supportedGenerationMethods }] }. */
export function parseGoogleModels(json) {
  const items = [];
  for (const m of Array.isArray(json?.models) ? json.models : []) {
    const id = typeof m?.name === "string" ? m.name.replace(/^models\//, "") : "";
    if (!id.startsWith("gemini-") || NOT_FOR_QUESTIONS.test(id)) continue;
    if (!Array.isArray(m.supportedGenerationMethods) || !m.supportedGenerationMethods.includes("generateContent")) continue;
    items.push({ id, label: m.displayName || id });
  }
  return cleanList(items);
}

// How to ask each provider. Addresses are fixed; the key goes in a header, never in the URL.
const LISTING = {
  api: {
    url: "https://api.anthropic.com/v1/models?limit=1000",
    headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }),
    parse: parseAnthropicModels,
  },
  aistudio: {
    url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    headers: (key) => ({ "x-goog-api-key": key }),
    parse: parseGoogleModels,
  },
};

/** Whether the provider has an API to ask for its models. */
export const canListModels = (provider) => Object.hasOwn(LISTING, provider.id);

/** Asks the provider's API which models the key can use. Rejects on network errors, bad status or an empty list. */
export async function listModels(provider, apiKey, fetchImpl, { timeoutMs = 8000 } = {}) {
  if (!canListModels(provider)) throw new Error("this provider has no model list");
  const how = LISTING[provider.id];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(how.url, { headers: how.headers(apiKey), signal: ctrl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    const text = await res.text();
    if (!res.ok) throw httpError(res.status, text);
    const models = how.parse(JSON.parse(text));
    if (!models.length) throw new Error("the provider returned no usable models");
    return models;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Model to use. A saved choice counts while the list still has it. With only the built-in list there is nothing to
 * check against, so a saved id that looks like a model id is kept. Otherwise: the provider's default, then the first.
 * @param list { models, live } from the store
 */
export function pickModel({ models, live }, providerId, stored) {
  const has = (id) => models.some((m) => m.id === id);
  if (stored && (has(stored) || (!live && isModelId(stored)))) return stored;
  const fallback = DEFAULT_MODELS[providerId];
  return (has(fallback) ? fallback : models[0]?.id) ?? fallback ?? null;
}

/**
 * Keeps the last list the provider gave, per provider. get() never waits for the network.
 * refresh() asks the API (unless the stored list is fresh) and keeps the old list when anything goes wrong.
 * storage = { get(key) -> Promise<value>, set(key, value) -> Promise }
 */
export function createModelStore({ storage, fetchImpl, now = Date.now, key = "modelLists", maxAgeMs = 60 * 60 * 1000 }) {
  const pending = new Map();
  const readAll = async () => {
    const all = await storage.get(key).catch(() => null);
    return all && typeof all === "object" ? all : {};
  };

  async function get(provider) {
    const saved = (await readAll())[provider.id];
    const models = cleanList(saved?.models); // checked again: a list stored by an older version may not fit the rules
    if (models.length) return { models, live: true, fetchedAt: saved.fetchedAt ?? null };
    return { models: FALLBACK_MODELS[provider.id] ?? [], live: false, fetchedAt: null };
  }

  /** Resolves to { ok: true, skipped? } or { ok: false, error }. Concurrent calls for one provider share one request. */
  function refresh(provider, apiKey, { force = false } = {}) {
    if (!canListModels(provider)) return Promise.resolve({ ok: true, skipped: "not-listable" });
    if (!apiKey) return Promise.resolve({ ok: true, skipped: "no-key" });
    if (pending.has(provider.id)) return pending.get(provider.id);
    const job = (async () => {
      if (!force) {
        const current = await get(provider);
        if (current.live && current.fetchedAt != null && now() - current.fetchedAt < maxAgeMs) return { ok: true, skipped: "fresh" };
      }
      try {
        const models = await listModels(provider, apiKey, fetchImpl);
        const all = await readAll();
        await storage.set(key, { ...all, [provider.id]: { models, fetchedAt: now() } });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err?.message ?? err) };
      }
    })().finally(() => pending.delete(provider.id));
    pending.set(provider.id, job);
    return job;
  }

  /** Forget a provider's list, e.g. when its key changed: the list belongs to the account of the old key. */
  async function clear(provider) {
    const { [provider.id]: _gone, ...rest } = await readAll();
    await storage.set(key, rest);
  }

  return { get, refresh, clear };
}
