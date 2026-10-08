import { test } from "node:test";
import assert from "node:assert/strict";
import { styleProblems, stripDashes, buildSystemPrompt } from "../src/solver.js";

const q = (kind) => ({ kind });

test("flags em dashes and spaced en dashes in open answers", () => {
  assert.equal(styleProblems(q("paragraph"), { answer: "Bitwa — wielkie zwycięstwo." }).length, 1);
  assert.equal(styleProblems(q("text"), { answer: "Bitwa – wielkie zwycięstwo." }).length, 1);
  assert.equal(styleProblems(q("text"), { answer: "Wojna trwała w latach 1914–1918." }).length, 0);
  assert.equal(styleProblems(q("choice"), { choice: "A", other_text: "x — y" }).length, 1);
});

test("flags answers over the word limit", () => {
  const long = Array(80).fill("słowo").join(" ");
  assert.match(styleProblems(q("paragraph"), { answer: long })[0], /80 words/);
  assert.equal(styleProblems(q("paragraph"), { answer: Array(60).fill("x").join(" ") }).length, 0);
  assert.equal(styleProblems(q("text"), { answer: "11 listopada" }).length, 0);
});

test("stripDashes turns dash punctuation into commas", () => {
  assert.equal(stripDashes("Bitwa — wielkie zwycięstwo."), "Bitwa, wielkie zwycięstwo.");
  assert.equal(stripDashes("Bitwa – wielkie zwycięstwo – 1410."), "Bitwa, wielkie zwycięstwo, 1410.");
  assert.equal(stripDashes("Koniec —."), "Koniec.");
  assert.equal(stripDashes("Lata 1914–1918"), "Lata 1914–1918");
});

test("custom style prompt is appended only when provided", () => {
  const base = buildSystemPrompt("");
  assert.equal(buildSystemPrompt("   "), base);
  const custom = buildSystemPrompt("pisz krótko");
  assert.ok(custom.startsWith(base));
  assert.match(custom, /<user_style>\npisz krótko\n<\/user_style>/);
});
