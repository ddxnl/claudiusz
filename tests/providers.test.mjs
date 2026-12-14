import { test } from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, pickProvider, isModelId, originPattern } from "../src/providers.js";
import { buildCliArgs } from "../src/cli.js";

test("the providers are Anthropic, Claude Code and Google AI Studio, in that order", () => {
  assert.deepEqual(PROVIDERS.map((p) => [p.id, p.protocol, p.needsKey]), [["api", "anthropic", true], ["subscription", "claude-code", false], ["aistudio", "openai", true]]);
});

test("Google AI Studio has a fixed https address; the others have none", () => {
  const aistudio = PROVIDERS.find((p) => p.id === "aistudio");
  assert.equal(aistudio.label, "Google AI Studio");
  assert.equal(new URL(aistudio.baseUrl).protocol, "https:");
  assert.equal(new URL(aistudio.baseUrl).host, "generativelanguage.googleapis.com");
  assert.deepEqual(PROVIDERS.filter((p) => p.id !== "aistudio").map((p) => p.baseUrl), [null, null]);
});

test("pickProvider keeps a saved choice that exists, else the first provider", () => {
  assert.equal(pickProvider("aistudio").id, "aistudio");
  assert.equal(pickProvider("subscription").id, "subscription");
  for (const gone of ["openai", "gemini", "school", undefined, null, "constructor"]) assert.equal(pickProvider(gone).id, "api", String(gone));
});

test("model ids: letters, digits and . _ : / @ -, no leading dash or slash, at most 96 characters", () => {
  for (const id of ["claude-sonnet-5-5", "gemini-3.8-flash", "meta/llama-3.1", "llama3.1:8b", "Qwen/Qwen2.5-72B-Instruct"]) assert.equal(isModelId(id), true, id);
  for (const id of ["--dangerously-skip-permissions", "-x", "/x", "a b", "a;b", "a\nb", "", "x".repeat(97), 5, null, undefined]) assert.equal(isModelId(id), false, String(id));
});

test("permission pattern is scheme and host, any port", () => {
  assert.equal(originPattern("https://generativelanguage.googleapis.com/v1beta/openai"), "https://generativelanguage.googleapis.com/*");
  assert.equal(originPattern("http://localhost:11434/v1"), "http://localhost/*");
});

test("buildCliArgs refuses a model id that could be read as a CLI flag", () => {
  const args = { schema: {}, system: "s" };
  assert.throws(() => buildCliArgs({ ...args, model: "--dangerously-skip-permissions" }), { code: "bad-request" });
  assert.throws(() => buildCliArgs({ ...args, model: "x y" }), { code: "bad-request" });
  const ok = buildCliArgs({ ...args, model: "claude-opus-5-5" });
  assert.equal(ok[ok.indexOf("--model") + 1], "claude-opus-5-5");
});
