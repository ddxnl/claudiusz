// Installer writes a Chrome native messaging manifest bound to the extension's pinned id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionId, install, uninstall, HOST_NAME } from "../scripts/install-host.mjs";

const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));

test("extension manifest pins a key and requests nativeMessaging", () => {
  assert.ok(manifest.key);
  assert.ok(manifest.permissions.includes("nativeMessaging"));
});

test("extensionId has Chrome's shape and is stable", () => {
  const id = extensionId(manifest.key);
  assert.match(id, /^[a-p]{32}$/);
  assert.equal(id, extensionId(manifest.key));
});

test("install writes a manifest whose allowed_origins match the pinned id", () => {
  const dir = mkdtempSync(join(tmpdir(), "nmh-"));
  const hostDir = mkdtempSync(join(tmpdir(), "nmh-host-")); // keeps the real host/config.json untouched
  try {
    const { file, id } = install({ dir, hostDir, claudePath: "/usr/bin/true" });
    assert.equal(file, join(dir, `${HOST_NAME}.json`));
    const m = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(m.name, HOST_NAME);
    assert.equal(m.type, "stdio");
    assert.deepEqual(m.allowed_origins, [`chrome-extension://${id}/`]);
    assert.ok(statSync(m.path).mode & 0o100, "launcher is executable");
    assert.match(readFileSync(m.path, "utf8"), /host\.mjs/);
    uninstall({ dir });
    assert.ok(!existsSync(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(hostDir, { recursive: true, force: true });
  }
});
