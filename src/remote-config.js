// Provider and model list that is refreshed from a public JSON file whenever the browser starts.
// The file is public/models.json in the repo, published with GitHub Pages.
// Pure parts only (no Chrome or Node APIs), so the service worker, the native host and the tests share them.
//
// The file is DATA, never code. What it can and cannot do:
//  - Built-in providers (api, subscription, aistudio): the server picks the models. Their API addresses are
//    fixed in this file (VENDORS) and cannot be changed from the server.
//  - Custom providers (any other id, protocol "openai"): the server gives a label, an https address and models.
//    The extension talks to that address only after the user allows that origin in the browser's permission
//    prompt, and a saved API key is tied to the origin it was saved for (see provider-keys.js).

export const CONFIG_URL = "https://ddxnl.github.io/claudiusz/models.json";
export const CONFIG_SCHEMA = 1;

/** Providers the extension has code and a fixed address for. protocol: anthropic | claude-code | openai (Chat Completions). */
export const VENDORS = {
  api: { protocol: "anthropic" },
  subscription: { protocol: "claude-code" },
  // Google AI Studio: the Gemini API through its OpenAI-compatible endpoint, with a key created in AI Studio.
  aistudio: { protocol: "openai", label: "Google AI Studio", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
};
export const KNOWN_PROVIDERS = Object.keys(VENDORS);

const MAX_BYTES = 32 * 1024;
const MAX_MODELS = 12;
const MAX_PROVIDERS = 12;
// No leading dash: the id is passed to `claude --model <id>` and sent in a JSON body. "/" and ":" cover ids like
// "meta/llama-3.1" or "llama3.1:8b" on OpenRouter, Ollama and similar servers.
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,95}$/;
const CUSTOM_ID = /^[a-z][a-z0-9-]{1,31}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export function isModelId(value) {
  return typeof value === "string" && MODEL_ID.test(value);
}

function cleanLabel(value, max = 60) {
  if (typeof value !== "string") return null;
  const label = value.trim();
  return label && label.length <= max && !CONTROL.test(label) ? label : null;
}

/** https address without credentials, query or fragment; plain http only for this computer. Returns it without a trailing slash. */
export function cleanBaseUrl(value) {
  if (typeof value !== "string" || value.length > 200) return null;
  let u;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  const secure = u.protocol === "https:" || (u.protocol === "http:" && LOCAL_HOSTS.includes(u.hostname));
  if (!secure || u.username || u.password || u.search || u.hash) return null;
  return u.origin + u.pathname.replace(/\/+$/, "");
}

/** Origin (with port) a provider's API key is tied to. */
export function originOf(baseUrl) {
  return new URL(baseUrl).origin;
}

/** Match pattern for chrome.permissions: scheme and host, any port. */
export function originPattern(baseUrl) {
  const u = new URL(baseUrl);
  return `${u.protocol}//${u.hostname}/*`;
}

function cleanModels(list) {
  const models = [];
  for (const m of list.slice(0, MAX_MODELS)) {
    const label = cleanLabel(m?.label);
    if (!isModelId(m?.id) || !label || models.some((x) => x.id === m.id)) continue;
    // reasoning: the model accepts a reasoning effort (low | medium | high); only then is effort sent to openai-protocol providers.
    models.push({ id: m.id, label, default: m.default === true && !models.some((x) => x.default), reasoning: m.reasoning === true });
  }
  return models;
}

function cleanProvider(p) {
  if (!p || typeof p.id !== "string" || !Array.isArray(p.models)) return null;
  let head;
  if (Object.hasOwn(VENDORS, p.id)) {
    const v = VENDORS[p.id];
    head = { id: p.id, protocol: v.protocol, label: v.label ?? null, baseUrl: v.baseUrl ?? null, custom: false };
  } else {
    const label = cleanLabel(p.label, 40);
    const baseUrl = cleanBaseUrl(p.baseUrl);
    if (!CUSTOM_ID.test(p.id) || p.protocol !== "openai" || !label || !baseUrl) return null;
    head = { id: p.id, protocol: "openai", label, baseUrl, custom: true };
  }
  const models = cleanModels(p.models);
  return models.length ? { ...head, models } : null;
}

/**
 * Checks a parsed document and returns a clean copy with only known fields, or null when nothing usable is left.
 * Bad entries are skipped one by one, so one typo on the server does not empty the list.
 */
export function validateConfig(raw) {
  if (!raw || typeof raw !== "object" || raw.schema !== CONFIG_SCHEMA || !Array.isArray(raw.providers)) return null;
  const providers = [];
  for (const entry of raw.providers.slice(0, MAX_PROVIDERS)) {
    const p = cleanProvider(entry);
    if (p && !providers.some((x) => x.id === p.id)) providers.push(p);
  }
  return providers.length ? { schema: CONFIG_SCHEMA, providers } : null;
}

/** Model to use for a provider: the stored choice if the list still has it, else the default one, else the first. */
export function pickModel(config, providerId, stored) {
  const models = config.providers.find((p) => p.id === providerId)?.models ?? [];
  return (models.find((m) => m.id === stored) ?? models.find((m) => m.default) ?? models[0])?.id ?? null;
}

/** Provider to use: the stored choice if the list still has it, else the first one. */
export function pickProvider(config, stored) {
  return (config.providers.find((p) => p.id === stored) ?? config.providers[0]).id;
}

/** Downloads and validates the document. Rejects on network errors, bad status, oversized or invalid content. */
export async function fetchConfig(fetchImpl, { url = CONFIG_URL, timeoutMs = 5000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // A plain GET: no cookies, no referrer, nothing about the user or the form.
    const res = await fetchImpl(url, { signal: ctrl.signal, cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`config HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("config too large");
    const config = validateConfig(JSON.parse(text));
    if (!config) throw new Error("config has no usable providers");
    return config;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps the last good list in storage. get() never waits for the network: it returns the stored list or the
 * bundled one. refresh() downloads a new list and keeps the old one when anything goes wrong.
 * storage = { get(key) -> Promise<value>, set(key, value) -> Promise }
 */
export function createConfigStore({ storage, fetchImpl, defaults, url = CONFIG_URL, now = Date.now, key = "remoteConfig" }) {
  const bundled = validateConfig(defaults);
  if (!bundled) throw new Error("bundled model list is invalid");
  let pending = null;

  return {
    async get() {
      const saved = await storage.get(key).catch(() => null);
      // Validated again on every read: a stored list from an older extension version may no longer fit the rules.
      const config = validateConfig(saved?.config);
      return config ? { config, source: "remote", fetchedAt: saved.fetchedAt ?? null } : { config: bundled, source: "bundled", fetchedAt: null };
    },
    /** Concurrent calls share one request. Resolves to { ok: true } or { ok: false, error }. */
    refresh() {
      pending ??= fetchConfig(fetchImpl, { url })
        .then(async (config) => (await storage.set(key, { config, fetchedAt: now() }), { ok: true }))
        .catch((err) => ({ ok: false, error: String(err?.message ?? err) }))
        .finally(() => (pending = null));
      return pending;
    },
  };
}
