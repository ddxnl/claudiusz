// OpenAI-compatible backend with a fake fetch (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openaiBackend, toChatContent } from "../src/openai-backend.js";
import { solveWithBackend, buildSystemPrompt } from "../src/solver.js";

const form = { title: "Quiz", description: "" };
const choiceQ = { qid: "q", kind: "choice", title: "Capital of Australia?", options: ["Sydney", "Canberra"], rows: [], columns: [], images: [] };
const textQ = { qid: "t", kind: "text", title: "Capital of France?", options: [], rows: [], columns: [], images: [] };

const toolCall = (args, id = "call_1") => ({ id, type: "function", function: { name: "submit_answer", arguments: typeof args === "string" ? args : JSON.stringify(args) } });
const reply = (message, extra = {}) => ({ choices: [{ message: { role: "assistant", content: null, ...message }, finish_reason: "tool_calls", ...extra }], model: "gpt-test-2026" });
const answerReply = (input, id) => reply({ tool_calls: [toolCall({ kind: "factual", sources: [], ...input }, id)] });

/** fetch fake: returns the scripted responses in order and records every request. */
function fakeFetch(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    const next = responses[calls.length];
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = next instanceof Error ? (() => { throw next; })() : next;
    return { ok: r.status === undefined, status: r.status ?? 200, text: async () => (typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? r)) };
  };
  fn.calls = calls;
  return fn;
}
const backend = (fetchImpl, over = {}) => openaiBackend({ baseUrl: "https://api.example.test/v1", apiKey: "k-1", model: "m-1", effort: "high", fetchImpl, ...over });
const open = (b, question = textQ, images = []) => b.open({ form, question, images, system: "SYSTEM" });

test("sends a Chat Completions request with the key, the system prompt and the answer tool", async () => {
  const f = fakeFetch(answerReply({ answer: "Paris" }));
  const session = open(backend(f));
  const turn = await session.next(null);
  const { url, init, body } = f.calls[0];
  assert.equal(url, "https://api.example.test/v1/chat/completions");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.authorization, "Bearer k-1");
  assert.equal(init.credentials, "omit");
  assert.equal(body.model, "m-1");
  assert.deepEqual(body.messages[0], { role: "system", content: "SYSTEM" });
  assert.equal(body.messages[1].role, "user");
  assert.equal(body.tools[0].type, "function");
  assert.equal(body.tools[0].function.name, "submit_answer");
  assert.equal(body.tools[0].function.parameters.properties.answer.type, "string");
  assert.equal("strict" in body.tools[0].function, false);
  assert.equal("reasoning_effort" in body, false);
  assert.deepEqual(turn, { input: { answer: "Paris", kind: "factual", sources: [] }, urls: [], searches: 0, model: "gpt-test-2026" });
});

test("the backend declares that it has no web search", () => {
  assert.equal(backend(fakeFetch()).web, false);
});

test("no key means no Authorization header; strict and reasoning_effort only when asked for", async () => {
  const f = fakeFetch(answerReply({ answer: "x" }));
  await open(backend(f, { apiKey: "", strict: true, reasoning: true })).next(null);
  assert.equal("authorization" in f.calls[0].init.headers, false);
  assert.equal(f.calls[0].body.tools[0].function.strict, true);
  assert.equal(f.calls[0].body.reasoning_effort, "high");
});

test("question images become image_url data URLs", async () => {
  const content = toChatContent([{ type: "text", text: "Q" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }]);
  assert.deepEqual(content, [{ type: "text", text: "Q" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }]);
  const f = fakeFetch(answerReply({ answer: "x" }));
  await open(backend(f), textQ, [{ option: null, mediaType: "image/jpeg", data: "QkJC" }]).next(null);
  const parts = f.calls[0].body.messages[1].content;
  assert.ok(parts.some((p) => p.type === "image_url" && p.image_url.url === "data:image/jpeg;base64,QkJC"));
});

test("feedback is answered as a tool message for the previous call, then a new answer is requested", async () => {
  const f = fakeFetch(answerReply({ answer: "Lyon" }, "call_a"), answerReply({ answer: "Paris" }, "call_b"));
  const session = open(backend(f));
  await session.next(null);
  const second = await session.next("Rewrite it shorter.");
  assert.equal(second.input.answer, "Paris");
  const last = f.calls[1].body.messages.at(-1);
  assert.equal(last.role, "tool");
  assert.equal(last.tool_call_id, "call_a");
  assert.match(last.content, /Rewrite it shorter\./);
  assert.equal(f.calls[1].body.messages.at(-2).role, "assistant");
});

test("a reply without the tool call is nudged once, then fails", async () => {
  const f = fakeFetch(reply({ content: "It is Paris." }, { finish_reason: "stop" }), answerReply({ answer: "Paris" }));
  const turn = await open(backend(f)).next(null);
  assert.equal(turn.input.answer, "Paris");
  assert.match(f.calls[1].body.messages.at(-1).content, /Call submit_answer now/);
  const g = fakeFetch(reply({ content: "a" }), reply({ content: "b" }));
  await assert.rejects(open(backend(g)).next(null), /did not call submit_answer/);
});

test("values that are not offered are sent back once; a second miss is an invalid-answer error", async () => {
  const f = fakeFetch(answerReply({ choice: "Melbourne" }), answerReply({ choice: "Canberra" }));
  const turn = await open(backend(f), choiceQ).next(null);
  assert.equal(turn.input.choice, "Canberra");
  assert.match(f.calls[1].body.messages.at(-1).content, /Melbourne/);
  const g = fakeFetch(answerReply({ choice: "Melbourne" }), answerReply({ choice: "Perth" }));
  await assert.rejects(open(backend(g), choiceQ).next(null), { code: "invalid-answer" });
});

test("arguments that are an object, or broken JSON, are handled", async () => {
  const objectArgs = reply({ tool_calls: [{ id: "c", type: "function", function: { name: "submit_answer", arguments: { answer: "Paris", kind: "factual", sources: [] } } }] });
  assert.equal((await open(backend(fakeFetch(objectArgs))).next(null)).input.answer, "Paris");
  const f = fakeFetch(reply({ tool_calls: [toolCall("{not json")] }), answerReply({ answer: "Paris" }));
  assert.equal((await open(backend(f)).next(null)).input.answer, "Paris");
});

test("HTTP errors carry the status and the server's message", async () => {
  const f = fakeFetch({ status: 401, body: { error: { message: "Incorrect API key provided" } } });
  await assert.rejects(open(backend(f)).next(null), (err) => err.status === 401 && /Incorrect API key/.test(err.message));
  const g = fakeFetch({ status: 400, body: [{ error: { code: 400, message: "API key not valid" } }] }); // Google wraps errors in an array
  await assert.rejects(open(backend(g)).next(null), (err) => err.status === 400 && /API key not valid/.test(err.message));
  const h = fakeFetch({ status: 502, body: "<html>bad gateway</html>" });
  await assert.rejects(open(backend(h)).next(null), (err) => err.status === 502);
});

test("refusals and truncated answers are errors", async () => {
  await assert.rejects(open(backend(fakeFetch(reply({ refusal: "I can't help with that." })))).next(null), /refusal/);
  await assert.rejects(open(backend(fakeFetch(reply({}, { finish_reason: "length" })))).next(null), /max_tokens/);
  await assert.rejects(open(backend(fakeFetch({ choices: [] }))).next(null), /empty response/);
});

test("a request that hangs is aborted after the timeout", async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  await assert.rejects(open(backend(hang, { timeoutMs: 20 })).next(null), /aborted/);
});

test("through solveWithBackend: the prompt says there is no web, no research round, and the answer is unverified", async () => {
  const f = fakeFetch(answerReply({ answer: "Paris", kind: "factual" }));
  const result = await solveWithBackend(backend(f), { form, question: textQ });
  assert.equal(result.answer.answer, "Paris");
  assert.equal(result.verified, false);
  assert.equal(f.calls.length, 1, "no research round");
  assert.match(f.calls[0].body.messages[0].content, /no web access/);
  assert.equal(buildSystemPrompt("", { web: true }).includes("no web access"), false);
});

test("a calculation stays verified without sources", async () => {
  const f = fakeFetch(answerReply({ answer: "42", kind: "computed" }));
  const result = await solveWithBackend(backend(f), { form, question: textQ });
  assert.equal(result.verified, true);
});
