import { test } from "node:test";
import assert from "node:assert/strict";
import { createPendingTracker } from "../src/pending.js";

function setup() {
  const changes = [];
  const tracker = createPendingTracker((tabId, count) => changes.push([tabId, count]));
  return { tracker, changes };
}

const later = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

test("counts answers per tab until each one settles", async () => {
  const { tracker, changes } = setup();
  const a = later();
  const b = later();
  const other = later();
  const done = [tracker.track(1, a.promise), tracker.track(1, b.promise), tracker.track(2, other.promise)];
  assert.equal(tracker.count(1), 2);
  assert.equal(tracker.count(2), 1);
  a.resolve("x");
  await done[0];
  assert.equal(tracker.count(1), 1);
  assert.equal(tracker.count(2), 1);
  b.resolve("y");
  other.resolve("z");
  await Promise.all(done);
  assert.equal(tracker.count(1), 0);
  assert.equal(tracker.count(2), 0);
  assert.deepEqual(changes, [[1, 1], [1, 2], [2, 1], [1, 1], [1, 0], [2, 0]]);
});

test("passes the result through, and a failure too", async () => {
  const { tracker } = setup();
  assert.equal(await tracker.track(1, Promise.resolve({ ok: true })).then((r) => r.ok), true);
  await assert.rejects(tracker.track(1, Promise.reject(new Error("boom"))), /boom/);
  assert.equal(tracker.count(1), 0, "a failed answer is no longer pending");
});

test("a request without a tab is not counted", async () => {
  const { tracker, changes } = setup();
  const p = Promise.resolve(1);
  assert.equal(tracker.track(undefined, p), p);
  assert.equal(await p, 1);
  assert.deepEqual(changes, []);
});
