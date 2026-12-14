// Native host over real stdin/stdout framing, with a fake `claude` executable (no network, no subscription).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { frame, MAX_PARALLEL } from "../host/host.mjs";
import { HOST_VERSION } from "../src/host-version.js";

const HOST = fileURLToPath(new URL("../host/host.mjs", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixtures/cli-search-fetch.jsonl", import.meta.url));
const LOGGED_OUT = fileURLToPath(new URL("./fixtures/cli-logged-out.jsonl", import.meta.url));
let dir, fake;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "fake-claude-"));
  fake = join(dir, "claude");
  // Behaviour by FAKE_MODE: auth status prints JSON; otherwise replay a fixture (or hang).
  writeFileSync(
    fake,
    `#!${process.execPath}
const fs = require("fs");
const a = process.argv.slice(2);
const mode = process.env.FAKE_MODE || "ok";
if (a[0] === "auth") {
  const out = mode === "loggedout" ? { loggedIn: false } : { loggedIn: true, subscriptionType: "pro", email: "secret@example.com", orgId: "x" };
  console.log(JSON.stringify(out));
  process.exit(out.loggedIn ? 0 : 1);
}
if (mode === "hang") setInterval(() => {}, 1000);
else {
  process.stdin.resume();
  process.stdin.on("end", () => {
    const fixture = mode === "loggedout" ? ${JSON.stringify(LOGGED_OUT)} : ${JSON.stringify(FIXTURE)};
    const lines = fs.readFileSync(fixture, "utf8");
    // A leaked API key corrupts the output, so the test below fails.
    process.stdout.write(process.env.ANTHROPIC_API_KEY ? "API KEY LEAKED\\n" : lines);
    process.exit(mode === "loggedout" ? 1 : 0);
  });
}
`
  );
  chmodSync(fake, 0o755);
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Sends framed requests to a fresh host process and collects n framed responses. */
function ask(requests, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HOST], { env: { ...process.env, CLAUDE_BIN: fake, ...env }, stdio: ["pipe", "pipe", "inherit"] });
    let buf = Buffer.alloc(0);
    const got = [];
    child.stdout.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const len = buf.readUInt32LE(0);
        got.push(JSON.parse(buf.subarray(4, 4 + len).toString()));
        buf = buf.subarray(4 + len);
      }
      if (got.length === requests.length) {
        child.kill();
        resolve(got);
      }
    });
    child.on("error", reject);
    for (const r of requests) child.stdin.write(frame(r));
  });
}

const solveReq = (id, over = {}) => ({
  id,
  type: "solve",
  model: "claude-sonnet-5-5",
  effort: "medium",
  system: "SYS",
  schema: { type: "object", properties: { capital: { type: "string" } }, required: ["capital"] },
  content: [{ type: "text", text: "Capital of Australia?" }],
  ...over,
});

test("solve: framed request returns the parsed digest", async () => {
  const [res] = await ask([solveReq(1)]);
  assert.equal(res.id, 1);
  assert.equal(res.ok, true);
  assert.equal(res.input.capital, "Canberra");
  assert.ok(res.urls.length > 3);
  assert.equal(res.searches, 2);
});

test("API key variables are not passed to the CLI", async () => {
  const [res] = await ask([solveReq(2)], { ANTHROPIC_API_KEY: "sk-ant-test" });
  assert.equal(res.ok, true, JSON.stringify(res));
});

test("status: only loggedIn and subscriptionType leave the host", async () => {
  const [res] = await ask([{ id: 3, type: "status" }]);
  assert.deepEqual(res, { id: 3, ok: true, loggedIn: true, subscriptionType: "pro", version: HOST_VERSION, canUpdate: false });
});

test("status: logged out", async () => {
  const [res] = await ask([{ id: 4, type: "status" }], { FAKE_MODE: "loggedout" });
  assert.equal(res.ok, true);
  assert.equal(res.loggedIn, false);
});

test("logged-out solve maps to not-logged-in", async () => {
  const [res] = await ask([solveReq(5)], { FAKE_MODE: "loggedout" });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "not-logged-in");
});

test("a hanging run is killed after the timeout", async () => {
  const [res] = await ask([solveReq(6)], { FAKE_MODE: "hang", HOST_TIMEOUT_MS: "600" });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "timeout");
});

test("missing CLI is reported, not thrown", async () => {
  const [res] = await ask([{ id: 7, type: "status" }], { CLAUDE_BIN: join(dir, "nope") });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "no-cli");
});

test("runs beyond MAX_PARALLEL wait for a free slot", async () => {
  const t0 = Date.now();
  const reqs = Array.from({ length: MAX_PARALLEL + 1 }, (_, i) => solveReq(100 + i));
  const res = await ask(reqs, { FAKE_MODE: "hang", HOST_TIMEOUT_MS: "700" });
  assert.deepEqual(res.map((r) => r.error.code), reqs.map(() => "timeout"));
  assert.ok(Date.now() - t0 >= 1300, "the extra run starts only after a slot frees (two timeouts in sequence)");
});

test("unknown request type", async () => {
  const [res] = await ask([{ id: 11, type: "nope" }]);
  assert.equal(res.error.code, "bad-request");
});
