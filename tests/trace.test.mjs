import { test } from "node:test";
import assert from "node:assert/strict";
import { createTracer, sanitizeContent, traceBackend } from "../src/trace.js";
import { solveWithBackend } from "../src/solver.js";

function memoryTracer(limit) {
  let stored = [];
  const tracer = createTracer({
    load: async () => [...stored],
    save: async (e) => {
      await new Promise((r) => setTimeout(r, Math.random() * 3)); // slow storage: appends must still not be lost
      stored = e;
    },
    now: () => 1,
    limit,
  });
  return { tracer, get: () => stored };
}

test("concurrent appends are all kept, in order per question", async () => {
  const { tracer, get } = memoryTracer();
  for (let i = 0; i < 20; i++) tracer.log(`q${i % 3}`, "e", { i });
  await tracer.flush();
  assert.equal(get().length, 20);
  assert.deepEqual(get().map((e) => e.i), [...Array(20).keys()]);
});

test("the buffer keeps only the newest events", async () => {
  const { tracer, get } = memoryTracer(5);
  for (let i = 0; i < 9; i++) tracer.log("q", "e", { i });
  await tracer.flush();
  assert.deepEqual(get().map((e) => e.i), [4, 5, 6, 7, 8]);
});

test("images are logged as notes, never as base64", () => {
  const out = sanitizeContent([{ type: "text", text: "hi" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "A".repeat(400) } }]);
  assert.equal(out[0].text, "hi");
  assert.deepEqual(out[1], { type: "image", note: "image/png, 300 bytes" });
  assert.ok(!JSON.stringify(out).includes("AAAA"));
});

test("traceBackend logs prompt, turns, feedback and errors without changing the result", async () => {
  const log = [];
  const question = { qid: "1", kind: "text", title: "Capital?", options: [], rows: [], columns: [], images: [] };
  const inner = {
    open: () => ({
      calls: 0,
      async next(feedback) {
        if (feedback) return { input: { answer: "Canberra", kind: "factual", sources: ["https://en.wikipedia.org/wiki/Canberra"] }, urls: ["https://en.wikipedia.org/wiki/Canberra"], searches: 1, model: "m", steps: [{ tool: "WebSearch", query: "q" }] };
        return { input: { answer: "Canberra", kind: "factual", sources: [] }, urls: [], searches: 0, model: "m" };
      },
    }),
  };
  const r = await solveWithBackend(traceBackend(inner, (ev, d) => log.push({ ev, ...d })), { form: { title: "F" }, question });
  assert.equal(r.verified, true);
  assert.deepEqual(log.map((e) => e.ev), ["prompt", "turn-start", "turn-end", "turn-start", "turn-end"]);
  assert.match(log[0].content[0].text, /Capital\?/);
  assert.equal(log[3].feedback.includes("Sources are not sufficient"), true);
  assert.deepEqual(log[4].steps, [{ tool: "WebSearch", query: "q" }]);

  const failing = traceBackend({ open: () => ({ next: async () => Promise.reject(Object.assign(new Error("boom"), { code: "limit" })) }) }, (ev, d) => log.push({ ev, ...d }));
  await assert.rejects(solveWithBackend(failing, { form: {}, question }), { code: "limit" });
  assert.deepEqual(log.at(-1), { ev: "turn-error", round: 1, ms: log.at(-1).ms, code: "limit", message: "boom" });
});
