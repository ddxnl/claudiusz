// Subscription backend: stream-json parsing, argument builder, error mapping, option re-validation (no CLI needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCliArgs, parseCliEvents, parseJsonLines, answerProblems, cliBackend } from "../src/cli.js";
import { solveWithBackend } from "../src/solver.js";

const fixture = parseJsonLines(readFileSync(new URL("./fixtures/cli-search-fetch.jsonl", import.meta.url), "utf8"));

test("fixture: answer, searched and fetched URLs, counts, model", () => {
  const r = parseCliEvents(fixture);
  assert.equal(r.input.capital, "Canberra");
  assert.ok(r.urls.includes("https://en.wikipedia.org/wiki/List_of_Australian_capital_cities"), "search result URL");
  assert.ok(r.urls.includes("https://www.worldatlas.com/articles/what-is-the-capital-of-australia.html"), "fetched URL");
  assert.equal(r.searches, 2);
  assert.match(r.model, /^claude-/);
});

test("a fetch that did not return 200 does not count as seen", () => {
  const events = fixture.map((e) => (e.tool_use_result?.code === 200 ? { ...e, tool_use_result: { ...e.tool_use_result, code: 404 } } : e));
  const fetched = "https://www.worldatlas.com/articles/what-is-the-capital-of-australia.html";
  const hits = parseCliEvents(events).urls.filter((u) => u === fetched);
  assert.equal(hits.length, 1, "only the search hit, not the failed fetch");
});

test("arguments confine the CLI to web tools and ignore user setup", () => {
  const args = buildCliArgs({ schema: { type: "object" }, system: "SYS" });
  const val = (flag) => args[args.indexOf(flag) + 1];
  assert.ok(args.includes("--restricted"));
  assert.ok(args.includes("--strict-mcp-config"));
  assert.ok(args.includes("--no-session-persistence"));
  assert.equal(val("--tools"), "WebSearch,WebFetch");
  assert.equal(val("--allowedTools"), "WebSearch,WebFetch");
  assert.match(val("--disallowedTools"), /WebFetch\(domain:brainly\.pl\)/);
  assert.match(val("--disallowedTools"), /WebFetch\(domain:www\.brainly\.pl\)/);
  assert.match(val("--system-prompt"), /^SYS/);
  assert.ok(!args.includes("--bare"));
  assert.ok(args.includes("--safe-mode"), "skips user plugins and hooks for a faster start");
  assert.ok(!args.some((a) => /Bash|Edit|Write/.test(a) && !a.startsWith("WebFetch(")));
});

test("errors: limit, not logged in, generic, no answer", () => {
  const ok = fixture.filter((e) => e.type !== "result" && e.type !== "rate_limit_event");
  const res = (over) => ({ type: "result", is_error: true, result: "boom", ...over });
  const code = (events) => {
    try {
      parseCliEvents(events);
    } catch (e) {
      return e;
    }
  };
  const limitEvt = { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1792437600 } };
  assert.equal(code([...ok, limitEvt, res({})]).code, "limit");
  assert.equal(code([...ok, limitEvt, res({})]).resetsAt, 1792437600);
  assert.equal(code([...ok, res({ result: "Usage limit reached" })]).code, "limit");
  assert.equal(code([...ok, res({ result: "Not logged in · Please run /login" })]).code, "not-logged-in");
  assert.equal(code([...ok, res({})]).code, "cli-error");
  assert.equal(code([...ok, { type: "result", is_error: false }]).code, "no-answer");
  assert.equal(code(ok).code, "cli-error");
});

const choiceQ = { qid: "q", kind: "choice", title: "Pick", options: ["A", "B"], rows: [], columns: [], images: [] };
const form = { title: "", description: "" };

test("answerProblems flags values outside the offered options", () => {
  assert.deepEqual(answerProblems(choiceQ, { choice: "A" }), []);
  assert.deepEqual(answerProblems(choiceQ, { choice: "Z" }), ["Z"]);
  const grid = { kind: "grid", rows: ["r1"], columns: ["c1"], options: [] };
  assert.deepEqual(answerProblems(grid, { rows: [{ row: "r1", columns: ["c1"] }] }), []);
  assert.deepEqual(answerProblems(grid, { rows: [{ row: "r2", columns: ["c9"] }] }), ["r2", "c9"]);
});

function transport(turns) {
  const calls = [];
  return {
    calls,
    async run(req) {
      calls.push(req);
      return { urls: [], searches: 1, model: "m", ...turns[calls.length - 1] };
    },
  };
}

test("invalid option is retried once with a correction, then accepted", async () => {
  const t = transport([{ input: { choice: "Z", kind: "computed", sources: [] } }, { input: { choice: "B", kind: "computed", sources: [] } }]);
  const r = await solveWithBackend(cliBackend(t), { form, question: choiceQ });
  assert.equal(r.answer.choice, "B");
  assert.equal(r.searches, 2);
  assert.equal(t.calls.length, 2);
  assert.match(t.calls[1].content.at(-1).text, /not allowed/);
});

test("invalid option twice is an error", async () => {
  const bad = { input: { choice: "Z", kind: "computed", sources: [] } };
  await assert.rejects(solveWithBackend(cliBackend(transport([bad, bad])), { form, question: choiceQ }), { code: "invalid-answer" });
});

test("research feedback reaches a fresh CLI run together with the previous answer", async () => {
  const q = { qid: "t", kind: "text", title: "Capital?", options: [], rows: [], columns: [], images: [] };
  const weak = { input: { answer: "Canberra", kind: "factual", sources: ["https://brainly.pl/x"] }, urls: ["https://brainly.pl/x"] };
  const good = { input: { answer: "Canberra", kind: "factual", sources: ["https://en.wikipedia.org/wiki/Canberra"] }, urls: ["https://en.wikipedia.org/wiki/Canberra"] };
  const t = transport([weak, good]);
  const r = await solveWithBackend(cliBackend(t), { form, question: q });
  assert.equal(r.verified, true);
  assert.equal(t.calls.length, 2);
  const followUp = t.calls[1].content.at(-1).text;
  assert.match(followUp, /previous answer/);
  assert.match(followUp, /Sources are not sufficient/);
  assert.equal(t.calls[0].content.length, 1);
});

test("fixture: a logged-out CLI maps to not-logged-in", () => {
  const events = parseJsonLines(readFileSync(new URL("./fixtures/cli-logged-out.jsonl", import.meta.url), "utf8"));
  assert.throws(() => parseCliEvents(events), { code: "not-logged-in" });
});
