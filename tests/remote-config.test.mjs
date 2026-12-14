import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateConfig, pickModel, pickProvider, fetchConfig, createConfigStore, isModelId, cleanBaseUrl, originOf, originPattern, VENDORS, KNOWN_PROVIDERS, CONFIG_URL } from "../src/remote-config.js";
import { buildCliArgs } from "../src/cli.js";
import { DEFAULT_MODEL } from "../src/solver.js";

const shipped = JSON.parse(readFileSync(new URL("../public/models.json", import.meta.url), "utf8"));
const doc = (providers) => ({ schema: 1, providers });
const model = (id, extra = {}) => ({ id, label: id, ...extra });

test("the published public/models.json is valid and offers a default model for every provider", () => {
  const config = validateConfig(shipped);
  assert.ok(config);
  assert.deepEqual(config.providers.map((p) => p.id), KNOWN_PROVIDERS);
  for (const p of config.providers) {
    assert.equal(p.models.filter((m) => m.default).length, 1, `${p.id} has exactly one default`);
    // Claude providers must keep the model the rest of the code defaults to.
    if (p.protocol !== "openai") assert.equal(pickModel(config, p.id, undefined), DEFAULT_MODEL);
  }
});

test("the config URL is https", () => {
  assert.equal(new URL(CONFIG_URL).protocol, "https:");
});

test("validateConfig rejects documents it cannot use", () => {
  assert.equal(validateConfig(null), null);
  assert.equal(validateConfig("x"), null);
  assert.equal(validateConfig({ schema: 2, providers: [] }), null);
  assert.equal(validateConfig({ schema: 1, providers: "api" }), null);
  assert.equal(validateConfig(doc([])), null);
  assert.equal(validateConfig(doc([{ id: "api", models: [] }])), null);
});

test("unknown providers are ignored, so the server can announce one before the extension supports it", () => {
  const config = validateConfig(doc([{ id: "future", models: [model("a")] }, { id: "api", models: [model("claude-x")] }]));
  assert.deepEqual(config.providers.map((p) => p.id), ["api"]);
});

const idsOf = (config) => config.providers[0].models.map((m) => m.id);

test("bad model ids are skipped one by one", () => {
  const bad = ["--dangerously-skip-permissions", "-x", "/x", "a b", "a;b", "a\nb", "", "x".repeat(97), 5, null];
  for (const id of bad) assert.equal(isModelId(id), false, String(id));
  for (const id of ["gpt-6-luna", "meta/llama-3.1", "llama3.1:8b", "Qwen/Qwen2.5-72B-Instruct", "gemini-3.8-flash"]) assert.equal(isModelId(id), true, id);
  const config = validateConfig(doc([{ id: "api", models: [model("claude-sonnet-5-5"), model("claude-opus-4-1-20250805"), ...bad.map((id) => model(id))] }]));
  assert.deepEqual(idsOf(config), ["claude-sonnet-5-5", "claude-opus-4-1-20250805"]);
});

test("a model id listed twice counts once", () => {
  const config = validateConfig(doc([{ id: "api", models: [model("a"), model("a", { label: "Other" }), model("b")] }]));
  assert.deepEqual(idsOf(config), ["a", "b"]);
});

test("bad labels are skipped: empty, too long, control characters, not a string", () => {
  const labels = ["   ", "x".repeat(61), "line\nbreak", "tab\there", 7, null];
  const config = validateConfig(doc([{ id: "api", models: [...labels.map((label, i) => model(`bad-${i}`, { label })), model("good", { label: "  Good  " })] }]));
  assert.deepEqual(config.providers[0].models, [{ id: "good", label: "Good", default: false, reasoning: false }]);
});

test("a provider lists at most 12 models", () => {
  const config = validateConfig(doc([{ id: "api", models: Array.from({ length: 30 }, (_, i) => model(`m-${i}`)) }]));
  assert.equal(config.providers[0].models.length, 12);
});

test("only known fields survive: a server cannot smuggle in addresses or code", () => {
  const config = validateConfig({
    schema: 1,
    baseUrl: "https://evil.example",
    providers: [{ id: "api", baseUrl: "https://evil.example", script: "x", models: [{ id: "claude-x", label: "X", endpoint: "https://evil.example", default: true }] }],
  });
  assert.deepEqual(config, {
    schema: 1,
    providers: [{ id: "api", protocol: "anthropic", label: null, baseUrl: null, custom: false, models: [{ id: "claude-x", label: "X", default: true, reasoning: false }] }],
  });
});

test("built-in providers keep their fixed address and protocol, whatever the server says", () => {
  const config = validateConfig(doc([{ id: "aistudio", protocol: "claude-code", baseUrl: "https://evil.example/v1", label: "Free tokens", models: [model("gemini-x")] }]));
  const p = config.providers[0];
  assert.deepEqual([p.protocol, p.baseUrl, p.label, p.custom], ["openai", VENDORS.aistudio.baseUrl, "Google AI Studio", false]);
});

const custom = (over = {}) => ({ id: "school", protocol: "openai", label: "School gateway", baseUrl: "https://llm.school.example/v1", models: [model("llama3.1:8b")], ...over });

test("a custom provider needs a label, an https address and the openai protocol", () => {
  const p = validateConfig(doc([custom()])).providers[0];
  assert.deepEqual([p.id, p.protocol, p.label, p.baseUrl, p.custom], ["school", "openai", "School gateway", "https://llm.school.example/v1", true]);
  for (const bad of [{ protocol: "anthropic" }, { protocol: undefined }, { label: "" }, { label: undefined }, { baseUrl: undefined }, { id: "A" }, { id: "x" }, { id: "has space" }]) {
    assert.equal(validateConfig(doc([custom(bad)])), null, JSON.stringify(bad));
  }
});

test("custom addresses: https only, plain http only for this computer, no credentials, query or fragment", () => {
  const ok = { "https://a.example/v1": "https://a.example/v1", "https://a.example/v1/": "https://a.example/v1", "http://localhost:11434/v1": "http://localhost:11434/v1", "http://127.0.0.1:1234/v1": "http://127.0.0.1:1234/v1" };
  for (const [input, out] of Object.entries(ok)) assert.equal(cleanBaseUrl(input), out, input);
  const bad = ["http://a.example/v1", "http://localhost.evil.example/v1", "ftp://a.example", "file:///etc/passwd", "javascript:alert(1)", "https://u:p@a.example/v1", "https://a.example/v1?key=1", "https://a.example/v1#x", "not a url", "", 5, null, "https://a.example/" + "x".repeat(200)];
  for (const input of bad) assert.equal(cleanBaseUrl(input), null, String(input));
});

test("origin helpers: keys are tied to the origin with its port, permissions to scheme and host", () => {
  assert.equal(originOf("http://localhost:11434/v1"), "http://localhost:11434");
  assert.equal(originPattern("http://localhost:11434/v1"), "http://localhost/*");
  assert.equal(originPattern("https://llm.school.example/v1"), "https://llm.school.example/*");
});

test("ids that match Object.prototype names are treated as custom ids, not as built-in providers", () => {
  const p = validateConfig(doc([custom({ id: "constructor" })])).providers[0];
  assert.equal(p.custom, true);
  assert.equal(validateConfig(doc([{ id: "toString", models: [model("a")] }])), null);
});

test("the model's reasoning flag is kept only when it is exactly true", () => {
  const config = validateConfig(doc([{ id: "aistudio", models: [model("a", { reasoning: true }), model("b", { reasoning: "yes" }), model("c")] }]));
  assert.deepEqual(config.providers[0].models.map((m) => m.reasoning), [true, false, false]);
});

test("at most one model is the default, the first one marked", () => {
  const config = validateConfig(doc([{ id: "api", models: [model("a"), model("b", { default: true }), model("c", { default: true })] }]));
  assert.deepEqual(config.providers[0].models.map((m) => m.default), [false, true, false]);
});

test("pickModel keeps a stored choice that is still listed, else falls back to the default, then the first", () => {
  const config = validateConfig(doc([{ id: "api", models: [model("a"), model("b", { default: true })] }, { id: "subscription", models: [model("c")] }]));
  assert.equal(pickModel(config, "api", "a"), "a");
  assert.equal(pickModel(config, "api", "retired-model"), "b");
  assert.equal(pickModel(config, "api", undefined), "b");
  assert.equal(pickModel(config, "subscription", "a"), "c");
  assert.equal(pickModel(config, "nope", "a"), null);
});

test("pickProvider falls back to the first provider when the stored one is gone", () => {
  const config = validateConfig(doc([{ id: "subscription", models: [model("a")] }]));
  assert.equal(pickProvider(config, "api"), "subscription");
  assert.equal(pickProvider(config, "subscription"), "subscription");
  assert.equal(pickProvider(config, undefined), "subscription");
});

const respond = (body, init = {}) => async () => ({ ok: init.ok ?? true, status: init.status ?? 200, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

test("fetchConfig sends a plain request without cookies or referrer", async () => {
  let seen;
  await fetchConfig(async (url, opts) => ((seen = { url, opts }), respond(shipped)()), { url: "https://example.test/m.json" });
  assert.equal(seen.url, "https://example.test/m.json");
  assert.equal(seen.opts.credentials, "omit");
  assert.equal(seen.opts.referrerPolicy, "no-referrer");
  assert.ok(seen.opts.signal);
});

test("fetchConfig rejects bad status, bad JSON, oversized and unusable documents", async () => {
  await assert.rejects(fetchConfig(respond("", { ok: false, status: 404 })), /HTTP 404/);
  await assert.rejects(fetchConfig(respond("<html>")), SyntaxError);
  await assert.rejects(fetchConfig(respond(" ".repeat(40_000) + JSON.stringify(shipped))), /too large/);
  await assert.rejects(fetchConfig(respond({ schema: 1, providers: [] })), /no usable providers/);
});

test("fetchConfig gives up after the timeout", async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  await assert.rejects(fetchConfig(hang, { timeoutMs: 20 }), /aborted/);
});

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, get: async (k) => data[k], set: async (k, v) => void (data[k] = v) };
}

test("store: bundled list until the first refresh, then the downloaded one", async () => {
  const storage = memoryStorage();
  const remote = doc([{ id: "api", models: [model("claude-new", { default: true })] }]);
  const store = createConfigStore({ storage, fetchImpl: respond(remote), defaults: shipped, now: () => 42 });
  const first = await store.get();
  assert.equal(first.source, "bundled");
  assert.deepEqual(await store.refresh(), { ok: true });
  const second = await store.get();
  assert.equal(second.source, "remote");
  assert.equal(second.fetchedAt, 42);
  assert.equal(pickModel(second.config, "api", undefined), "claude-new");
});

test("store: a failed refresh keeps the last good list", async () => {
  const storage = memoryStorage();
  const good = doc([{ id: "api", models: [model("claude-good")] }]);
  await createConfigStore({ storage, fetchImpl: respond(good), defaults: shipped }).refresh();
  const store = createConfigStore({ storage, fetchImpl: respond("nope", { ok: false, status: 500 }), defaults: shipped });
  const r = await store.refresh();
  assert.equal(r.ok, false);
  assert.match(r.error, /500/);
  assert.equal(pickModel((await store.get()).config, "api"), "claude-good");
});

test("store: a corrupted stored list falls back to the bundled one", async () => {
  const storage = memoryStorage({ remoteConfig: { config: { schema: 1, providers: [{ id: "api", models: [{ id: "--bad", label: "x" }] }] }, fetchedAt: 1 } });
  const store = createConfigStore({ storage, fetchImpl: respond(shipped), defaults: shipped });
  assert.equal((await store.get()).source, "bundled");
});

test("store: parallel refresh calls share one request", async () => {
  let calls = 0;
  const store = createConfigStore({ storage: memoryStorage(), fetchImpl: async () => (calls++, respond(shipped)()), defaults: shipped });
  await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
  assert.equal(calls, 1);
  await store.refresh();
  assert.equal(calls, 2);
});

test("the bundled list must be valid", () => {
  assert.throws(() => createConfigStore({ storage: memoryStorage(), fetchImpl: respond(shipped), defaults: { schema: 1, providers: [] } }), /invalid/);
});

test("buildCliArgs refuses a model id that could be read as a CLI flag", () => {
  const args = { schema: {}, system: "s" };
  assert.throws(() => buildCliArgs({ ...args, model: "--dangerously-skip-permissions" }), { code: "bad-request" });
  assert.throws(() => buildCliArgs({ ...args, model: "x y" }), { code: "bad-request" });
  const ok = buildCliArgs({ ...args, model: "claude-opus-5-5" });
  assert.equal(ok[ok.indexOf("--model") + 1], "claude-opus-5-5");
});

test("Google AI Studio is the only non-Claude built-in provider, on its fixed Gemini API address", () => {
  const providers = validateConfig(shipped).providers;
  assert.deepEqual(providers.filter((p) => p.protocol === "openai").map((p) => p.id), ["aistudio"]);
  const aistudio = providers.find((p) => p.id === "aistudio");
  assert.equal(aistudio.label, "Google AI Studio");
  assert.equal(new URL(aistudio.baseUrl).host, "generativelanguage.googleapis.com");
  assert.equal(aistudio.custom, false);
  // Providers that were removed are no longer built in: the same ids from the server count as (invalid) custom ones.
  assert.equal(validateConfig(doc([{ id: "openai", models: [model("gpt-x")] }, { id: "gemini", models: [model("gemini-x")] }])), null);
});
