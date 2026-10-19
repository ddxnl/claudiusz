// Service-worker side of the native host: request/response over one Chrome native messaging port,
// plus the usage-limit gate that stops sending questions to the CLI after the subscription limit is hit.

export const HOST_NAME = "com.formssolver.host";
const CALL_TIMEOUT_MS = 4 * 60_000; // above the host's own 3 minute run timeout
const DEFAULT_LIMIT_PAUSE_MS = 15 * 60_000; // when the CLI reports a limit without a reset time

const hostError = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

/**
 * @param {(name: string) => {postMessage: Function, onMessage: any, onDisconnect: any, disconnect: Function}} connect chrome.runtime.connectNative
 * @param {() => string | undefined} lastError reads chrome.runtime.lastError?.message
 */
export function createHostClient(connect, lastError = () => undefined, timeoutMs = CALL_TIMEOUT_MS) {
  let port = null;
  let nextId = 1;
  const pending = new Map(); // id -> { resolve, reject, timer }

  function failAll(err) {
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.reject(err);
      pending.delete(id);
    }
  }

  function open() {
    if (port) return port;
    const p = connect(HOST_NAME);
    p.onMessage.addListener((msg) => {
      const entry = pending.get(msg?.id);
      if (!entry) return;
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.ok) entry.resolve(msg);
      else entry.reject(hostError(msg.error?.code ?? "cli-error", msg.error?.message ?? "host error", { resetsAt: msg.error?.resetsAt }));
    });
    p.onDisconnect.addListener(() => {
      const reason = lastError() ?? "host disconnected";
      port = null;
      failAll(hostError("no-host", reason));
    });
    port = p;
    return p;
  }

  /** Sends one request and resolves with the host's ok response. Rejects with an Error carrying .code. */
  function call(msg) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(hostError("timeout", "native host did not answer"));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        open().postMessage({ ...msg, id });
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        port = null;
        reject(hostError("no-host", String(err?.message ?? err)));
      }
    });
  }

  return {
    call,
    /** Transport for cliBackend: resolves to { input, urls, searches, model }. */
    transport: {
      async run(req) {
        const { id: _id, ok: _ok, ...digest } = await call({ type: "solve", ...req });
        return digest;
      },
    },
    status: () => call({ type: "status" }),
  };
}

/** Remembers a usage limit until its reset time; while active, callers should not start new CLI runs. */
export function createLimitGate(now = () => Date.now()) {
  let until = 0;
  return {
    /** resetsAt is seconds since epoch, as the CLI reports it. */
    trip(resetsAt) {
      until = resetsAt ? resetsAt * 1000 : now() + DEFAULT_LIMIT_PAUSE_MS;
      return until;
    },
    clear() {
      until = 0;
    },
    /** Milliseconds timestamp when the pause ends, or 0 when not paused. */
    activeUntil() {
      if (until && now() >= until) until = 0;
      return until;
    },
  };
}
