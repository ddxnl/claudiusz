// Subscription backend, pure parts: CLI arguments, stream-json parsing and the backend that talks to the native host.
// No Node or Chrome APIs here, so the same file is used by the host, the service worker and the tests.
import { BLOCKED_DOMAINS, urlKey } from "./trust.js";
import { buildAnswerTool, buildUserContent, DEFAULT_MODEL, DEFAULT_EFFORT } from "./solver.js";
import { isModelId } from "./providers.js";

export const CLI_TOOLS = ["WebSearch", "WebFetch"];

const CLI_NOTE = `

Tooling in this session: the search tool is WebSearch and the page tool is WebFetch (not web_search/web_fetch). There is no submit_answer tool: give the final answer only as the structured output, with the same fields. In "sources" list only URLs that WebSearch returned or that you fetched with WebFetch. Do not open pages from these domains: ${BLOCKED_DOMAINS.join(", ")}.`;

/**
 * Arguments for one isolated `claude -p` run: only web tools, no MCP servers, no session files, nothing from user settings.
 * --safe-mode also skips the user's plugins, hooks and skills, which makes every run start faster; login still works.
 */
export function buildCliArgs({ model = DEFAULT_MODEL, effort = DEFAULT_EFFORT, schema, system }) {
  // The model id can come from the remote list; a value like "--something" must never become a CLI flag.
  if (!isModelId(model)) throw cliError("bad-request", "invalid model id");
  const denied = BLOCKED_DOMAINS.flatMap((d) => [`WebFetch(domain:${d})`, `WebFetch(domain:www.${d})`]);
  return [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--restricted",
    "--safe-mode",
    "--tools", CLI_TOOLS.join(","),
    "--allowedTools", CLI_TOOLS.join(","),
    "--disallowedTools", denied.join(","),
    "--strict-mcp-config",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--model", model,
    "--effort", effort,
    "--json-schema", JSON.stringify(schema),
    "--system-prompt", system + CLI_NOTE,
  ];
}

/** One stream-json user message for stdin. content is an Anthropic-style content block array. */
export function cliInput(content) {
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}

/** Error with a machine-readable code: not-logged-in | limit | cli-error | no-answer. */
function cliError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

/**
 * Reduces the stream-json events of one run to what the verify loop needs.
 * @param {object[]} events parsed JSON lines
 * @returns {{input: object, urls: string[], searches: number, model: string, steps: object[]}}
 * @throws Error with .code for failed runs
 */
export function parseCliEvents(events) {
  const urls = [];
  const fetches = new Map(); // tool_use_id -> url requested via WebFetch
  const steps = []; // what the CLI actually did, for the dev page
  const stepById = new Map();
  let searches = 0;
  let model = "";
  let limit = null;
  let result = null;

  for (const e of events) {
    if (e.type === "assistant") {
      model = e.message?.model ?? model;
      for (const b of e.message?.content ?? []) {
        if (b.type !== "tool_use") continue;
        if (b.name === "WebSearch") {
          searches++;
          const step = { tool: "WebSearch", query: b.input?.query };
          steps.push(step);
          stepById.set(b.id, step);
        }
        if (b.name === "WebFetch") {
          searches++;
          const step = { tool: "WebFetch", url: b.input?.url };
          steps.push(step);
          stepById.set(b.id, step);
          if (b.input?.url) fetches.set(b.id, b.input.url);
        }
      }
    } else if (e.type === "user") {
      const r = e.tool_use_result;
      if (r && typeof r === "object" && Array.isArray(r.results)) {
        for (const group of r.results) for (const hit of group.content ?? []) if (hit.url) urls.push(hit.url);
      }
      for (const b of e.message?.content ?? []) {
        const step = stepById.get(b.tool_use_id);
        if (step && b.type === "tool_result") {
          if (step.tool === "WebSearch") step.hits = (r?.results ?? []).reduce((n, g) => n + (g.content?.length ?? 0), 0);
          else step.status = b.is_error ? "error" : (r?.code ?? null);
        }
        if (b.type === "tool_result" && !b.is_error && fetches.has(b.tool_use_id) && r?.code === 200) urls.push(fetches.get(b.tool_use_id));
      }
    } else if (e.type === "rate_limit_event") {
      const info = e.rate_limit_info;
      if (info && info.status !== "allowed") limit = { status: info.status, resetsAt: info.resetsAt };
    } else if (e.type === "result") {
      result = e;
    }
  }

  if (!result) throw limit ? cliError("limit", "usage limit reached", { resetsAt: limit.resetsAt }) : cliError("cli-error", "CLI ended without a result");
  if (result.is_error) {
    const text = String(result.result ?? result.subtype ?? "");
    if (limit || /usage limit|rate limit|limit reached/i.test(text)) throw cliError("limit", text || "usage limit reached", { resetsAt: limit?.resetsAt });
    if (/not logged in|\/login|authenticat|credential|invalid api key/i.test(text)) throw cliError("not-logged-in", text);
    throw cliError("cli-error", text || "CLI error");
  }
  if (!result.structured_output || typeof result.structured_output !== "object") throw cliError("no-answer", "CLI returned no structured answer");
  return { input: result.structured_output, urls, searches, model, steps };
}

/** Parses newline-delimited JSON, ignoring blank or broken lines. */
export function parseJsonLines(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

/** Values the model returned that the question does not offer. Empty when the answer is usable. */
export function answerProblems(q, input) {
  const choices = new Set([...q.options, ...(q.hasOther ? ["__other__"] : [])]);
  const bad = [];
  const check = (v) => v !== undefined && !choices.has(v) && bad.push(v);
  switch (q.kind) {
    case "choice":
    case "dropdown":
    case "scale":
      check(input.choice);
      break;
    case "checkbox":
      if (!Array.isArray(input.choices)) return ["choices missing"];
      input.choices.forEach(check);
      break;
    case "grid":
    case "checkgrid":
      if (!Array.isArray(input.rows)) return ["rows missing"];
      for (const r of input.rows) {
        if (!q.rows.includes(r.row)) bad.push(r.row);
        for (const c of r.columns ?? []) if (!q.columns.includes(c)) bad.push(c);
      }
      break;
    case "text":
    case "paragraph":
      if (typeof input.answer !== "string") return ["answer missing"];
      break;
    case "date":
      if (typeof input.date !== "string") return ["date missing"];
      break;
    case "time":
      if (typeof input.time !== "string") return ["time missing"];
      break;
  }
  return bad;
}

/**
 * Backend for the subscription mode. transport.run({ model, effort, system, schema, content }) resolves to the
 * parsed digest { input, urls, searches, model } or rejects with an error carrying .code.
 * Every round is a fresh CLI run: the previous answer and the feedback are appended to the question text.
 */
export function cliBackend(transport, { model = DEFAULT_MODEL, effort = DEFAULT_EFFORT } = {}) {
  return {
    open({ form, question, images, system, fast }) {
      const schema = buildAnswerTool(question, { fast }).input_schema;
      const base = buildUserContent(form, question, images);
      let previous = null;
      let invalidRetried = false;

      const run = async (feedback) => {
        const content = [...base];
        if (previous && feedback) {
          content.push({ type: "text", text: `Your previous answer was:\n${JSON.stringify(previous)}\n\nFeedback: ${feedback}\nResearch again if needed and give the corrected final answer.` });
        }
        return transport.run({ model, effort, system, schema, content });
      };

      return {
        async next(feedback) {
          let turn = await run(feedback);
          let problems = answerProblems(question, turn.input);
          if (problems.length && !invalidRetried) {
            invalidRetried = true;
            previous = turn.input;
            const retried = await run(`These values are not allowed for this question: ${problems.join(", ")}. Use only the offered options.`);
            retried.urls = [...turn.urls, ...retried.urls];
            retried.searches += turn.searches;
            turn = retried;
            problems = answerProblems(question, turn.input);
          }
          if (problems.length) throw Object.assign(new Error(`invalid answer: ${problems.join(", ")}`), { code: "invalid-answer" });
          previous = turn.input;
          return turn;
        },
      };
    },
  };
}

export { urlKey };
