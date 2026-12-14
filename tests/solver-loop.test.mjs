// The shared verify loop, driven by a fake backend (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { solveWithBackend } from "../src/solver.js";

const question = { qid: "1", kind: "text", title: "Capital of Australia?", options: [], rows: [], columns: [], images: [] };
const form = { title: "Quiz", description: "" };
const WIKI = "https://en.wikipedia.org/wiki/Canberra";
const BRAINLY = "https://brainly.pl/zadanie/1";

/** Fake backend: each next() call returns the next scripted turn and records the feedback it got. */
function fake(turns) {
  const feedbacks = [];
  let i = 0;
  return {
    feedbacks,
    open() {
      return {
        async next(feedback) {
          feedbacks.push(feedback);
          const t = turns[i++];
          if (t instanceof Error) throw t;
          return { urls: [], searches: 0, model: "fake", ...t };
        },
      };
    },
  };
}
const input = (over = {}) => ({ answer: "Canberra", kind: "factual", sources: [WIKI], ...over });

test("verified answer is returned after one turn", async () => {
  const b = fake([{ input: input(), urls: [WIKI], searches: 1 }]);
  const r = await solveWithBackend(b, { form, question });
  assert.equal(r.verified, true);
  assert.equal(r.answer.answer, "Canberra");
  assert.equal(r.searches, 1);
  assert.deepEqual(b.feedbacks, [null]);
});

test("sources not returned by search trigger one research round", async () => {
  const b = fake([
    { input: input({ sources: [BRAINLY] }), urls: [BRAINLY] },
    { input: input(), urls: [WIKI], searches: 2 },
  ]);
  const r = await solveWithBackend(b, { form, question });
  assert.equal(r.verified, true);
  assert.equal(r.searches, 2);
  assert.match(b.feedbacks[1], /Sources are not sufficient/);
  assert.match(b.feedbacks[1], /brainly\.pl/);
});

test("still weak after the research round: returned unverified, no third round", async () => {
  const b = fake([
    { input: input({ sources: [BRAINLY] }), urls: [BRAINLY] },
    { input: input({ sources: [BRAINLY] }), urls: [BRAINLY] },
  ]);
  const r = await solveWithBackend(b, { form, question });
  assert.equal(r.verified, false);
  assert.equal(b.feedbacks.length, 2);
});

test("computed answers need no sources", async () => {
  const b = fake([{ input: input({ kind: "computed", sources: [] }) }]);
  const r = await solveWithBackend(b, { form, question });
  assert.equal(r.verified, true);
  assert.equal(b.feedbacks.length, 1);
});

test("style problems get one rewrite round, then dashes are stripped", async () => {
  const dashed = input({ answer: "Canberra — the capital" });
  const b = fake([{ input: dashed, urls: [WIKI] }, { input: dashed, urls: [] }]);
  const r = await solveWithBackend(b, { form, question });
  assert.match(b.feedbacks[1], /Rewrite the answer/);
  assert.equal(r.answer.answer, "Canberra, the capital");
});

test("research and rewrite feedback are combined in one round", async () => {
  const bad = input({ answer: "A — B", sources: [BRAINLY] });
  const b = fake([{ input: bad, urls: [BRAINLY] }, { input: input(), urls: [WIKI] }]);
  await solveWithBackend(b, { form, question });
  assert.match(b.feedbacks[1], /Sources are not sufficient/);
  assert.match(b.feedbacks[1], /Rewrite the answer/);
  assert.equal(b.feedbacks.length, 2);
});

test("max-turns after a first answer keeps that answer; without one it throws", async () => {
  const maxTurns = Object.assign(new Error("too many turns without an answer"), { code: "max-turns" });
  const withBest = fake([{ input: input({ sources: [BRAINLY] }), urls: [BRAINLY] }, maxTurns]);
  assert.equal((await solveWithBackend(withBest, { form, question })).verified, false);
  await assert.rejects(solveWithBackend(fake([maxTurns]), { form, question }), /too many turns/);
});

test("other backend errors propagate", async () => {
  const b = fake([{ input: input({ sources: [BRAINLY] }), urls: [BRAINLY] }, new Error("refusal: x")]);
  await assert.rejects(solveWithBackend(b, { form, question }), /refusal/);
});

test("fast mode: an answer from knowledge is used right away, without a research round", async () => {
  const b = fake([{ input: input({ kind: "known", sources: [] }) }]);
  const r = await solveWithBackend(b, { form, question, fast: true });
  assert.equal(r.answer.answer, "Canberra");
  assert.equal(r.kind, "known");
  assert.equal(r.verified, false);
  assert.deepEqual(b.feedbacks, [null]);
});

test("fast mode: no rewrite round either, dashes are still cleaned up", async () => {
  const b = fake([{ input: input({ answer: "Canberra — the capital", sources: [WIKI] }), urls: [WIKI] }]);
  const r = await solveWithBackend(b, { form, question, fast: true });
  assert.equal(r.answer.answer, "Canberra, the capital");
  assert.equal(r.verified, true);
  assert.equal(b.feedbacks.length, 1);
});

test("fast mode reaches the backend and the system prompt", async () => {
  let opened;
  const b = { open: (args) => ((opened = args), { next: async () => ({ input: input({ kind: "known", sources: [] }), urls: [], searches: 0 }) }) };
  await solveWithBackend(b, { form, question, fast: true });
  assert.equal(opened.fast, true);
  assert.match(opened.system, /answer right away without searching/);
  await solveWithBackend(b, { form, question });
  assert.equal(opened.fast, false);
  assert.match(opened.system, /still verify it with web_search/);
});
