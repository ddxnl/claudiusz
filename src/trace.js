import { buildUserContent } from "./solver.js";

// Dev mode: a ring buffer of what the extension sends to Claude and gets back, shown on the dev page.
// Pure logic (storage is injected) so it can be tested without Chrome.

export const TRACE_KEY = "dev:trace";
export const TRACE_LIMIT = 600;

/** Images are replaced by a short note: base64 would flood the log and storage. */
export function sanitizeContent(content) {
  return content.map((b) =>
    b.type === "image" ? { type: "image", note: `${b.source?.media_type ?? "image"}, ${Math.round((b.source?.data?.length ?? 0) * 0.75)} bytes` } : b
  );
}

/**
 * @param {{load: () => Promise<object[]>, save: (events: object[]) => Promise<void>, now?: () => number, limit?: number}} io
 */
export function createTracer({ load, save, now = () => Date.now(), limit = TRACE_LIMIT }) {
  let chain = Promise.resolve(); // appends are serialized so concurrent questions never overwrite each other
  return {
    log(qid, ev, data = {}) {
      const entry = { t: now(), qid: String(qid), ev, ...data };
      chain = chain
        .then(async () => {
          const events = await load();
          events.push(entry);
          await save(events.length > limit ? events.slice(-limit) : events);
        })
        .catch(() => {});
      return chain;
    },
    flush: () => chain,
  };
}

/** Wraps a solver backend: logs the prompt once, then every turn with its feedback, timing, tool steps and outcome. */
export function traceBackend(backend, log, now = () => Date.now()) {
  return {
    web: backend.web,
    open(args) {
      log("prompt", { system: args.system, content: sanitizeContent(buildUserContent(args.form, args.question, args.images ?? [])) });
      const session = backend.open(args);
      let round = 0;
      return {
        async next(feedback) {
          const n = ++round;
          const started = now();
          log("turn-start", { round: n, feedback: feedback ?? null });
          try {
            const turn = await session.next(feedback);
            log("turn-end", {
              round: n,
              ms: now() - started,
              model: turn.model,
              searches: turn.searches,
              input: turn.input,
              urls: turn.urls,
              steps: turn.steps ?? null,
            });
            return turn;
          } catch (err) {
            log("turn-error", { round: n, ms: now() - started, code: err?.code ?? null, message: String(err?.message ?? err) });
            throw err;
          }
        },
      };
    },
  };
}
