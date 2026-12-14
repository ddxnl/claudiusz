// Backend for OpenAI-compatible Chat Completions APIs: Google AI Studio (Gemini), and any custom server that
// speaks the same protocol (OpenRouter, Ollama, LM Studio, a school gateway...). Needs only function calling and,
// for questions with pictures, image input.
//
// These APIs have no server-side web search, so the backend declares web: false. The question is answered from the
// model's own knowledge and the answer stays "unverified" (see solveWithBackend).
import { buildAnswerTool, buildUserContent } from "./solver.js";
import { answerProblems } from "./cli.js";

const MAX_TURNS = 4;

/** Anthropic-style content blocks (from buildUserContent) -> Chat Completions content parts. */
export function toChatContent(blocks) {
  return blocks.map((b) =>
    b.type === "image"
      ? { type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }
      : { type: "text", text: b.text },
  );
}

function httpError(status, bodyText) {
  let detail = "";
  try {
    const e = JSON.parse(bodyText);
    detail = (Array.isArray(e) ? e[0] : e)?.error?.message ?? "";
  } catch {}
  return Object.assign(new Error(`HTTP ${status}${detail ? `: ${String(detail).slice(0, 200)}` : ""}`), { status });
}

function parseArguments(args) {
  if (args && typeof args === "object") return args;
  try {
    const parsed = JSON.parse(args);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * @param opts.baseUrl  address without a trailing slash, e.g. https://api.openai.com/v1
 * @param opts.apiKey   sent as a Bearer token; empty = no Authorization header (local servers)
 * @param opts.strict   ask for strict schema validation (OpenAI itself supports it; other servers may reject the field)
 * @param opts.reasoning send reasoning_effort (only for models that accept it)
 */
export function openaiBackend({ baseUrl, apiKey = "", model, effort, reasoning = false, strict = false, fetchImpl = (...a) => fetch(...a), timeoutMs = 120_000 }) {
  async function post(body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      const text = await res.text();
      if (!res.ok) throw httpError(res.status, text);
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    web: false,
    open({ form, question, images, system }) {
      const answerTool = buildAnswerTool(question);
      const tools = [
        {
          type: "function",
          function: { name: answerTool.name, description: answerTool.description, parameters: answerTool.input_schema, ...(strict ? { strict: true } : {}) },
        },
      ];
      const messages = [
        { role: "system", content: system },
        { role: "user", content: toChatContent(buildUserContent(form, question, images)) },
      ];
      let lastCall = null;
      let nudged = false;
      let invalidRetried = false;

      return {
        async next(feedback) {
          if (feedback) {
            messages.push({ role: "tool", tool_call_id: lastCall.id, content: `${feedback}\nThen call submit_answer again.` });
          }
          for (let turn = 0; turn < MAX_TURNS; turn++) {
            const data = await post({ model, messages, tools, tool_choice: "auto", ...(reasoning ? { reasoning_effort: effort } : {}) });
            const choice = data.choices?.[0];
            const message = choice?.message;
            if (!message) throw new Error("empty response");
            if (message.refusal || choice.finish_reason === "content_filter") throw new Error(`refusal: ${message.refusal ?? "content filter"}`);
            if (choice.finish_reason === "length") throw new Error("max_tokens reached");
            messages.push({ role: "assistant", content: message.content ?? null, ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}) });

            const call = message.tool_calls?.find((c) => c.function?.name === answerTool.name);
            if (!call) {
              if (nudged) throw new Error("model did not call submit_answer");
              nudged = true;
              messages.push({ role: "user", content: "Call submit_answer now with your final answer." });
              continue;
            }
            // Every tool call needs a tool message before the conversation continues.
            for (const other of message.tool_calls) if (other !== call) messages.push({ role: "tool", tool_call_id: other.id, content: "Not available." });
            lastCall = call;

            const input = parseArguments(call.function.arguments);
            // Servers do not all enforce the schema, so the answer is checked against the options here.
            const problems = input ? answerProblems(question, input) : ["the arguments were not valid JSON"];
            if (problems.length) {
              if (invalidRetried) throw Object.assign(new Error(`invalid answer: ${problems.join(", ")}`), { code: "invalid-answer" });
              invalidRetried = true;
              messages.push({ role: "tool", tool_call_id: call.id, content: `These values are not allowed for this question: ${problems.join(", ")}. Use only the offered options, then call submit_answer again.` });
              continue;
            }
            return { input, urls: [], searches: 0, model: data.model ?? model };
          }
          throw Object.assign(new Error("too many turns without an answer"), { code: "max-turns" });
        },
      };
    },
  };
}
