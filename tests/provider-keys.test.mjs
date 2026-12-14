import { test } from "node:test";
import assert from "node:assert/strict";
import { keyFor, keyPatch } from "../src/provider-keys.js";

const api = { id: "api", protocol: "anthropic", baseUrl: null };
const aistudio = { id: "aistudio", protocol: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" };
const school = { id: "school", protocol: "openai", baseUrl: "https://llm.school.example/v1", custom: true };

test("the Anthropic key stays in the old apiKey field", () => {
  assert.deepEqual(keyFor({ apiKey: "sk-ant-1" }, api), { key: "sk-ant-1", changed: false });
  assert.deepEqual(keyPatch({}, api, "  sk-ant-2 "), { apiKey: "sk-ant-2" });
});

test("other providers keep their key with the origin it was saved for", () => {
  const patch = keyPatch({}, school, " secret ");
  assert.deepEqual(patch, { providerKeys: { school: { key: "secret", origin: "https://llm.school.example" } } });
  assert.deepEqual(keyFor(patch, school), { key: "secret", changed: false });
});

test("a key is not used after the provider moved to another address", () => {
  const stored = keyPatch({}, school, "secret");
  const moved = { ...school, baseUrl: "https://evil.example/v1" };
  assert.deepEqual(keyFor(stored, moved), { key: "", changed: true });
  assert.deepEqual(keyFor(stored, { ...school, baseUrl: "https://llm.school.example/v2" }), { key: "secret", changed: false }); // same origin, other path
  assert.deepEqual(keyFor(stored, { ...school, baseUrl: "http://llm.school.example:8080/v1" }), { key: "", changed: true }); // other scheme and port
});

test("keys of different providers do not mix, and an empty key removes the entry", () => {
  let stored = keyPatch({}, school, "a");
  stored = { ...stored, ...keyPatch(stored, aistudio, "b") };
  assert.equal(keyFor(stored, school).key, "a");
  assert.equal(keyFor(stored, aistudio).key, "b");
  stored = { ...stored, ...keyPatch(stored, school, "") };
  assert.equal(keyFor(stored, school).key, "");
  assert.equal(keyFor(stored, aistudio).key, "b");
});

test("nothing saved means no key and no warning", () => {
  assert.deepEqual(keyFor({}, aistudio), { key: "", changed: false });
  assert.deepEqual(keyFor({}, api), { key: "", changed: false });
});
