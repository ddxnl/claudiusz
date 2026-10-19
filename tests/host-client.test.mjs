// Service-worker side of the native host, with a fake chrome port.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHostClient, createLimitGate, HOST_NAME } from "../src/host-client.js";

function fakePort() {
  const listeners = { message: [], disconnect: [] };
  const port = {
    sent: [],
    postMessage(m) {
      port.sent.push(m);
    },
    onMessage: { addListener: (f) => listeners.message.push(f) },
    onDisconnect: { addListener: (f) => listeners.disconnect.push(f) },
    reply: (m) => listeners.message.forEach((f) => f(m)),
    drop: () => listeners.disconnect.forEach((f) => f()),
  };
  return port;
}

function setup(timeoutMs) {
  const ports = [];
  const names = [];
  const client = createHostClient(
    (name) => {
      names.push(name);
      const p = fakePort();
      ports.push(p);
      return p;
    },
    () => "Specified native messaging host not found.",
    timeoutMs
  );
  return { client, ports, names };
}

test("requests are correlated by id and the transport returns the digest", async () => {
  const { client, ports, names } = setup();
  const a = client.transport.run({ model: "m", content: [] });
  const b = client.transport.run({ model: "m2", content: [] });
  assert.deepEqual(names, [HOST_NAME], "one shared port");
  const [first, second] = ports[0].sent;
  assert.equal(first.type, "solve");
  assert.notEqual(first.id, second.id);
  ports[0].reply({ id: second.id, ok: true, input: { answer: "B" }, urls: [], searches: 1, model: "x" });
  ports[0].reply({ id: first.id, ok: true, input: { answer: "A" }, urls: ["u"], searches: 2, model: "x" });
  assert.deepEqual(await a, { input: { answer: "A" }, urls: ["u"], searches: 2, model: "x" });
  assert.equal((await b).input.answer, "B");
});

test("host errors keep their code and reset time", async () => {
  const { client, ports } = setup();
  const p = client.transport.run({});
  ports[0].reply({ id: ports[0].sent[0].id, ok: false, error: { code: "limit", message: "Usage limit", resetsAt: 1792437600 } });
  await assert.rejects(p, { code: "limit", resetsAt: 1792437600 });
});

test("a missing host fails every pending call with no-host and the next call reconnects", async () => {
  const { client, ports } = setup();
  const p1 = client.status();
  const p2 = client.status();
  ports[0].drop();
  await assert.rejects(p1, { code: "no-host", message: /not found/ });
  await assert.rejects(p2, { code: "no-host" });
  const p3 = client.status();
  assert.equal(ports.length, 2, "reconnected");
  ports[1].reply({ id: ports[1].sent[0].id, ok: true, loggedIn: true, subscriptionType: "pro" });
  assert.equal((await p3).loggedIn, true);
});

test("a host that never answers times out", async () => {
  const { client } = setup(30);
  await assert.rejects(client.status(), { code: "timeout" });
});

test("limit gate pauses until the reset time, then reopens", () => {
  let t = 1_000_000;
  const gate = createLimitGate(() => t);
  assert.equal(gate.activeUntil(), 0);
  const until = gate.trip(2000); // seconds
  assert.equal(until, 2_000_000);
  assert.equal(gate.activeUntil(), 2_000_000);
  t = 2_000_001;
  assert.equal(gate.activeUntil(), 0);
  t = 5_000_000;
  assert.equal(gate.trip(undefined), 5_000_000 + 15 * 60_000, "unknown reset time pauses for 15 minutes");
  gate.clear();
  assert.equal(gate.activeUntil(), 0);
});
