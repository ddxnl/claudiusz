// Chrome Native Messaging host: runs the user's logged-in Claude Code CLI for the extension.
// Messages are framed as a 4-byte little-endian length followed by JSON, on stdin and stdout.
// Requests:  { id, type: "status" } | { id, type: "solve", model, effort, system, schema, content }
// Responses: { id, ok: true, ... } | { id, ok: false, error: { code, message, resetsAt? } }
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCliArgs, cliInput, parseCliEvents, parseJsonLines } from "../src/cli.js";

export const MAX_PARALLEL = 2;
export const RUN_TIMEOUT_MS = Number(process.env.HOST_TIMEOUT_MS) || 3 * 60_000;
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024; // requests carry base64 images

// Never let the CLI bill an API key instead of the subscription.
const STRIPPED_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];

export function findClaude(env = process.env) {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  try {
    const cfg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "config.json"), "utf8"));
    if (cfg.claudePath && existsSync(cfg.claudePath)) return cfg.claudePath;
  } catch {}
  const home = homedir();
  const candidates = [
    join(home, ".local/bin/claude"),
    join(home, ".claude/local/claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
    ...(env.PATH ?? "").split(":").filter(Boolean).map((d) => join(d, "claude")),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function childEnv() {
  const env = { ...process.env };
  for (const k of STRIPPED_ENV) delete env[k];
  return env;
}

/** Runs the CLI, collecting stdout and stderr. Rejects with code "timeout" or "no-cli". */
function execClaude(bin, args, { stdin = "", timeoutMs = RUN_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const cwd = mkdtempSync(join(tmpdir(), "forms-solver-host-")); // empty cwd: nothing to read even if a tool slipped through
    let child;
    try {
      child = spawn(bin, args, { cwd, env: childEnv(), stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      rmSync(cwd, { recursive: true, force: true });
      return reject(Object.assign(new Error(String(err.message)), { code: "no-cli" }));
    }
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const done = (fn) => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
      fn();
    };
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => done(() => reject(Object.assign(new Error(e.message), { code: e.code === "ENOENT" ? "no-cli" : "cli-error" }))));
    child.on("close", (code) =>
      done(() => (timedOut ? reject(Object.assign(new Error(`CLI run exceeded ${timeoutMs / 1000}s`), { code: "timeout" })) : resolve({ code, out, err })))
    );
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
  });
}

const errorResponse = (id, err) => ({
  id,
  ok: false,
  error: { code: err.code ?? "cli-error", message: String(err.message ?? err).slice(0, 500), ...(err.resetsAt ? { resetsAt: err.resetsAt } : {}) },
});

let running = 0;
const waiting = [];
async function withSlot(fn) {
  if (running >= MAX_PARALLEL) await new Promise((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function status(id, bin) {
  if (!bin) return { id, ok: false, error: { code: "no-cli", message: "Claude Code CLI not found" } };
  try {
    const { out } = await execClaude(bin, ["auth", "status"], { timeoutMs: 20_000 });
    const info = JSON.parse(out);
    // The CLI also prints e-mail and organisation; only these two fields leave the host.
    return { id, ok: true, loggedIn: info.loggedIn === true, subscriptionType: info.subscriptionType ?? null };
  } catch (err) {
    return errorResponse(id, err);
  }
}

async function solve(msg, bin) {
  if (!bin) return { id: msg.id, ok: false, error: { code: "no-cli", message: "Claude Code CLI not found" } };
  try {
    const args = buildCliArgs({ model: msg.model, effort: msg.effort, schema: msg.schema, system: msg.system });
    const { out } = await withSlot(() => execClaude(bin, args, { stdin: cliInput(msg.content) }));
    return { id: msg.id, ok: true, ...parseCliEvents(parseJsonLines(out)) };
  } catch (err) {
    return errorResponse(msg.id, err);
  }
}

export async function handleMessage(msg, bin = findClaude()) {
  if (msg?.type === "status") return status(msg.id, bin);
  if (msg?.type === "solve") return solve(msg, bin);
  return errorResponse(msg?.id, Object.assign(new Error("unknown request"), { code: "bad-request" }));
}

export function frame(obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

/** Calls onMessage(obj) for every complete frame read from the stream. */
export function readFrames(stream, onMessage) {
  let buf = Buffer.alloc(0);
  stream.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 4) return;
      const len = buf.readUInt32LE(0);
      if (len > MAX_MESSAGE_BYTES) return process.exit(1);
      if (buf.length < 4 + len) return;
      const body = buf.subarray(4, 4 + len);
      buf = buf.subarray(4 + len);
      try {
        onMessage(JSON.parse(body.toString("utf8")));
      } catch {}
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  readFrames(process.stdin, async (msg) => process.stdout.write(frame(await handleMessage(msg))));
  process.stdin.on("end", () => process.exit(0));
}
