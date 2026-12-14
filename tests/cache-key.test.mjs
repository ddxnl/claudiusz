import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheKey } from "../src/cache-key.js";

const q = { qid: "1", title: "Capital?", description: "", kind: "text", options: [], rows: [], columns: [], images: [] };

test("same inputs give the same key", () => {
  assert.equal(cacheKey("f", q, "m", "", "api"), cacheKey("f", q, "m", "", "api"));
});

test("backend, model, custom prompt and question text each change the key", () => {
  const base = cacheKey("f", q, "m", "", "api");
  assert.notEqual(base, cacheKey("f", q, "m", "", "subscription"));
  assert.notEqual(base, cacheKey("f", q, "other", "", "api"));
  assert.notEqual(base, cacheKey("f", q, "m", "short", "api"));
  assert.notEqual(base, cacheKey("f", q, "m", "", "api", true));
  assert.equal(base, cacheKey("f", q, "m", "", "api", false), "existing cache entries stay valid");
  assert.notEqual(base, cacheKey("f", { ...q, title: "Other?" }, "m", "", "api"));
});
