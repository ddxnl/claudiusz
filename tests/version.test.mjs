// Release version parsing, comparison and bumping.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseVersion, compareVersions, nextVersion } from "../src/version.js";

test("parses plain versions and tags", () => {
  assert.deepEqual(parseVersion("0.2.0"), [0, 2, 0]);
  assert.deepEqual(parseVersion("v1.10.3"), [1, 10, 3]);
  assert.equal(parseVersion("1.2"), null);
  assert.equal(parseVersion("1.2.3-beta"), null);
  assert.equal(parseVersion(undefined), null);
});

test("compares numerically, not as text", () => {
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.ok(compareVersions("v0.2.0", "0.2.1") < 0);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.ok(compareVersions("garbage", "0.0.1") < 0);
});

test("next version", () => {
  assert.equal(nextVersion("0.2.3", "patch"), "0.2.4");
  assert.equal(nextVersion("0.2.3", "minor"), "0.3.0");
  assert.equal(nextVersion("0.2.3", "major"), "1.0.0");
  assert.equal(nextVersion("0.2.3", "v0.5.0"), "0.5.0");
  assert.throws(() => nextVersion("0.2.3", "0.2.3"), /not newer/);
  assert.throws(() => nextVersion("0.2.3", "later"), /patch, minor, major/);
});

test("package.json, package-lock.json and the manifest carry the same version", () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
  const v = read("package.json").version;
  assert.equal(read("extension/manifest.json").version, v);
  assert.equal(read("package-lock.json").version, v);
  assert.equal(read("package-lock.json").packages[""].version, v);
});
