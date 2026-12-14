// Detecting an out-of-date native host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOST_VERSION, hostVersionState } from "../src/host-version.js";
import { canSelfUpdate } from "../host/host.mjs";

test("a helper without a version or with an older one is outdated", () => {
  assert.equal(hostVersionState(undefined), "outdated", "first release reported no version");
  assert.equal(hostVersionState(HOST_VERSION - 1), "outdated");
  assert.equal(hostVersionState(HOST_VERSION), "ok");
  assert.equal(hostVersionState(HOST_VERSION + 1), "ok");
});

test("only a copy made by install.sh updates itself, a git clone does not", () => {
  const dir = mkdtempSync(join(tmpdir(), "host-root-"));
  try {
    assert.equal(canSelfUpdate(dir), true);
    mkdirSync(join(dir, ".git"));
    assert.equal(canSelfUpdate(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
