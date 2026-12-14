// Model lists asked from the providers' APIs (fake fetch, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS } from "../src/providers.js";
import { DEFAULT_MODEL } from "../src/solver.js";
import { parseAnthropicModels, parseGoogleModels, listModels, canListModels, pickModel, createModelStore, FALLBACK_MODELS, DEFAULT_MODELS } from "../src/models.js";

const [api, subscription, aistudio] = PROVIDERS;

const anthropicBody = { data: [{ type: "model", id: "claude-opus-5-5", display_name: "Claude Opus 5.5" }, { type: "model", id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" }, { id: "claude-sonnet-5-5" }], has_more: false };
const googleBody = {
  models: [
    { name: "models/gemini-3.8-flash", displayName: "Gemini 3.8 Flash", supportedGenerationMethods: ["generateContent", "countTokens"] },
    { name: "models/gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-3.8-flash-tts", displayName: "Gemini 3.8 Flash TTS", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-3-pro-image", displayName: "Image", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-3.1-flash-live-preview", displayName: "Live", supportedGenerationMethods: ["bidiGenerateContent"] },
    { name: "models/gemini-embedding-001", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] },
    { name: "models/gemma-3-27b-it", displayName: "Gemma", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-no-methods", displayName: "No methods" },
  ],
};

test("Anthropic list: ids and display names, newest first as sent; the id is the label when there is no name", () => {
  assert.deepEqual(parseAnthropicModels(anthropicBody), [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-sonnet-5-5", label: "claude-sonnet-5-5" },
  ]);
});

test("Google list: the models/ prefix is dropped; speech, image, live, embedding and non-Gemini models are left out", () => {
  assert.deepEqual(parseGoogleModels(googleBody), [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  ]);
});

test("entries that are not usable are skipped one by one", () => {
  const messy = { data: [{ id: "--bad", display_name: "x" }, { id: "ok", display_name: "Fine" }, { id: "ok", display_name: "Twice" }, { id: "ctrl", display_name: "a\nb" }, null, { id: 5 }, { id: "x".repeat(97) }] };
  assert.deepEqual(parseAnthropicModels(messy), [{ id: "ok", label: "Fine" }]);
  for (const junk of [null, undefined, "x", {}, { data: "no" }, { models: 3 }]) {
    assert.deepEqual(parseAnthropicModels(junk), []);
    assert.deepEqual(parseGoogleModels(junk), []);
  }
});

test("at most 100 models are kept, and long labels are cut", () => {
  const many = { data: Array.from({ length: 150 }, (_, i) => ({ id: `m-${i}`, display_name: "L".repeat(80) })) };
  const list = parseAnthropicModels(many);
  assert.equal(list.length, 100);
  assert.equal(list[0].label.length, 60);
});

function fakeFetch(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    const r = responses[Math.min(calls.length, responses.length - 1)];
    calls.push({ url, init });
    if (r instanceof Error) throw r;
    return { ok: r.status === undefined, status: r.status ?? 200, text: async () => (typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? r)) };
  };
  fn.calls = calls;
  return fn;
}

test("Anthropic is asked at /v1/models with the key in a header", async () => {
  const f = fakeFetch(anthropicBody);
  const models = await listModels(api, "sk-ant-1", f);
  assert.equal(models.length, 3);
  const { url, init } = f.calls[0];
  assert.equal(new URL(url).origin + new URL(url).pathname, "https://api.anthropic.com/v1/models");
  assert.equal(init.headers["x-api-key"], "sk-ant-1");
  assert.equal(init.headers["anthropic-version"], "2023-06-01");
  assert.equal(url.includes("sk-ant-1"), false);
  assert.equal(init.credentials, "omit");
});

test("Google AI Studio is asked at /v1beta/models with the key in a header, never in the URL", async () => {
  const f = fakeFetch(googleBody);
  const models = await listModels(aistudio, "AIza-secret", f);
  assert.equal(models.length, 2);
  const { url, init } = f.calls[0];
  assert.equal(new URL(url).origin + new URL(url).pathname, "https://generativelanguage.googleapis.com/v1beta/models");
  assert.equal(init.headers["x-goog-api-key"], "AIza-secret");
  assert.equal(url.includes("AIza-secret"), false);
});

test("only providers with a model API can be asked", async () => {
  assert.deepEqual([api, subscription, aistudio].map(canListModels), [true, false, true]);
  await assert.rejects(listModels(subscription, "k", fakeFetch({})), /no model list/);
  await assert.rejects(listModels({ id: "constructor" }, "k", fakeFetch({})), /no model list/);
});

test("HTTP errors carry the status and the provider's message; an empty list is an error", async () => {
  await assert.rejects(listModels(api, "bad", fakeFetch({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } })), (e) => e.status === 401 && /invalid x-api-key/.test(e.message));
  await assert.rejects(listModels(aistudio, "bad", fakeFetch({ status: 400, body: [{ error: { code: 400, message: "API key not valid" } }] })), (e) => e.status === 400 && /API key not valid/.test(e.message));
  await assert.rejects(listModels(api, "k", fakeFetch({ data: [] })), /no usable models/);
  await assert.rejects(listModels(api, "k", fakeFetch({ status: 502, body: "<html>" })), (e) => e.status === 502);
  await assert.rejects(listModels(api, "k", fakeFetch({ body: "not json" })), SyntaxError);
});

test("a request that hangs is aborted after the timeout", async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  await assert.rejects(listModels(api, "k", hang, { timeoutMs: 20 }), /aborted/);
});

test("built-in lists exist for every provider and contain its default model", () => {
  for (const p of PROVIDERS) {
    assert.ok(FALLBACK_MODELS[p.id].some((m) => m.id === DEFAULT_MODELS[p.id]), p.id);
  }
  assert.equal(DEFAULT_MODELS.api, DEFAULT_MODEL);
  assert.equal(FALLBACK_MODELS.aistudio[0].id, DEFAULT_MODELS.aistudio);
});

test("Claude Code lists aliases for the newest models, and a full model id saved earlier is kept", () => {
  assert.deepEqual(FALLBACK_MODELS.subscription.map((m) => m.id), ["sonnet", "opus"]);
  assert.equal(DEFAULT_MODELS.subscription, "sonnet");
  const builtIn = { live: false, models: FALLBACK_MODELS.subscription };
  assert.equal(pickModel(builtIn, "subscription", undefined), "sonnet");
  assert.equal(pickModel(builtIn, "subscription", "opus"), "opus");
  assert.equal(pickModel(builtIn, "subscription", "claude-sonnet-5-5"), "claude-sonnet-5-5");
});

test("pickModel: a saved choice the live list has; the default when it is gone; the first when even that is missing", () => {
  const live = { live: true, models: [{ id: "a", label: "A" }, { id: DEFAULT_MODEL, label: "D" }] };
  assert.equal(pickModel(live, "api", "a"), "a");
  assert.equal(pickModel(live, "api", "retired"), DEFAULT_MODEL);
  assert.equal(pickModel(live, "api", undefined), DEFAULT_MODEL);
  assert.equal(pickModel({ live: true, models: [{ id: "x", label: "X" }] }, "api", undefined), "x");
});

test("pickModel: with only the built-in list a saved model id is kept, so a live choice survives a cleared list", () => {
  const builtIn = { live: false, models: FALLBACK_MODELS.api };
  assert.equal(pickModel(builtIn, "api", "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.equal(pickModel(builtIn, "api", "--flag"), DEFAULT_MODEL);
  assert.equal(pickModel(builtIn, "api", undefined), DEFAULT_MODEL);
});

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, get: async (k) => data[k], set: async (k, v) => void (data[k] = v) };
}
const store = (fetchImpl, over = {}) => createModelStore({ storage: memoryStorage(), fetchImpl, ...over });

test("store: built-in list until a refresh, then the provider's list", async () => {
  const s = store(fakeFetch(anthropicBody), { now: () => 1000 });
  assert.deepEqual(await s.get(api), { models: FALLBACK_MODELS.api, live: false, fetchedAt: null });
  assert.deepEqual(await s.refresh(api, "k"), { ok: true });
  const got = await s.get(api);
  assert.equal(got.live, true);
  assert.equal(got.fetchedAt, 1000);
  assert.deepEqual(got.models.map((m) => m.id), ["claude-opus-5-5", "claude-haiku-5-5", "claude-sonnet-5-5"]);
  assert.equal((await s.get(aistudio)).live, false, "other providers are not touched");
});

test("store: without a key, or for Claude Code, nothing is asked", async () => {
  const f = fakeFetch(anthropicBody);
  const s = store(f);
  assert.deepEqual(await s.refresh(api, ""), { ok: true, skipped: "no-key" });
  assert.deepEqual(await s.refresh(subscription, "k"), { ok: true, skipped: "not-listable" });
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await s.get(subscription), { models: FALLBACK_MODELS.subscription, live: false, fetchedAt: null });
});

test("store: a fresh list is not asked again within an hour, unless forced", async () => {
  let t = 0;
  const f = fakeFetch(anthropicBody);
  const s = store(f, { now: () => t });
  await s.refresh(api, "k");
  t = 59 * 60 * 1000;
  assert.deepEqual(await s.refresh(api, "k"), { ok: true, skipped: "fresh" });
  assert.equal(f.calls.length, 1);
  assert.deepEqual(await s.refresh(api, "k", { force: true }), { ok: true });
  assert.equal(f.calls.length, 2);
  t += 61 * 60 * 1000;
  await s.refresh(api, "k");
  assert.equal(f.calls.length, 3, "stale after an hour");
});

test("store: a failed refresh keeps the last list and reports why", async () => {
  const f = fakeFetch(anthropicBody, { status: 401, body: { error: { message: "invalid x-api-key" } } });
  const s = store(f);
  await s.refresh(api, "k");
  const r = await s.refresh(api, "wrong", { force: true });
  assert.equal(r.ok, false);
  assert.match(r.error, /401.*invalid x-api-key/);
  assert.equal((await s.get(api)).live, true);
  assert.equal((await s.get(api)).models.length, 3);
});

test("store: clear forgets one provider's list only", async () => {
  const s = store(fakeFetch(anthropicBody));
  await s.refresh(api, "k");
  await s.clear(api);
  assert.equal((await s.get(api)).live, false);
});

test("store: parallel refreshes of one provider share one request", async () => {
  const f = fakeFetch(anthropicBody);
  const s = store(f);
  await Promise.all([s.refresh(api, "k"), s.refresh(api, "k"), s.refresh(api, "k")]);
  assert.equal(f.calls.length, 1);
});

test("store: a corrupted stored list falls back to the built-in one", async () => {
  const storage = memoryStorage({ modelLists: { api: { models: [{ id: "--bad", label: "x" }, { id: "ok" }], fetchedAt: 1 }, aistudio: "junk" } });
  const s = createModelStore({ storage, fetchImpl: fakeFetch({}) });
  assert.equal((await s.get(api)).live, false);
  assert.equal((await s.get(aistudio)).live, false);
  const broken = createModelStore({ storage: { get: async () => { throw new Error("storage gone"); }, set: async () => {} }, fetchImpl: fakeFetch({}) });
  assert.equal((await broken.get(api)).live, false);
});
