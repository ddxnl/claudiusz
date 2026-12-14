import { test } from "node:test";
import assert from "node:assert/strict";
import { keyFor, keyPatch } from "../src/provider-keys.js";
import { PROVIDERS } from "../src/providers.js";

const [api, , aistudio] = PROVIDERS;

test("the Anthropic key stays in the old apiKey field", () => {
  assert.equal(keyFor({ apiKey: "sk-ant-1" }, api), "sk-ant-1");
  assert.deepEqual(keyPatch({}, api, "  sk-ant-2 "), { apiKey: "sk-ant-2" });
});

test("other providers keep their key by id", () => {
  const patch = keyPatch({}, aistudio, " AIza-1 ");
  assert.deepEqual(patch, { providerKeys: { aistudio: "AIza-1" } });
  assert.equal(keyFor(patch, aistudio), "AIza-1");
});

test("keys of different providers do not mix, and an empty key removes the entry", () => {
  let stored = { apiKey: "sk-ant-1", ...keyPatch({}, aistudio, "AIza-1") };
  assert.equal(keyFor(stored, api), "sk-ant-1");
  assert.equal(keyFor(stored, aistudio), "AIza-1");
  stored = { ...stored, ...keyPatch(stored, aistudio, "") };
  assert.equal(keyFor(stored, aistudio), "");
  assert.equal(keyFor(stored, api), "sk-ant-1");
});

test("nothing saved means no key", () => {
  assert.equal(keyFor({}, aistudio), "");
  assert.equal(keyFor({}, api), "");
});

test("a key saved in the earlier { key, origin } form is still read", () => {
  assert.equal(keyFor({ providerKeys: { aistudio: { key: "AIza-old", origin: "https://generativelanguage.googleapis.com" } } }, aistudio), "AIza-old");
  assert.equal(keyFor({ providerKeys: { aistudio: { origin: "x" } } }, aistudio), "");
});
