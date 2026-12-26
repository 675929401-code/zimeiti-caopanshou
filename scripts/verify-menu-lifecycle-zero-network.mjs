// Exercise the production menu observer with a deliberately uncooperative transport.
// No network, accounts, or persistent data are used.
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { observeWorkspaceMenu } from "../src/components/observe-workspace-menu.ts";

const target = new EventTarget();
const requests = [];
globalThis.window = target;
globalThis.fetch = (path, init) => new Promise(resolve => {
  const reply = (data, ok = true) => resolve({ ok, json: async () => data });
  requests.push({ path, signal: init.signal, reply });
});
const focus = () => target.dispatchEvent(new Event("focus"));
const changed = () => target.dispatchEvent(Object.assign(new Event("storage"), { key: "auth_token" }));
const payload = (userId, revision = 1) => ({ userId, revision, entries: [
  { featureKey: "marketplace", key: "marketplace", enabled: true, route: "/", label: "应用广场" },
] });

let owner = "A";
const received = [];
const stop = observeWorkspaceMenu({
  surface: "rail", credential: () => owner, reset: () => received.push("reset"),
  publish: menu => received.push(menu?.userId ?? "retry"),
});
focus(); focus(); focus();
assert.equal(requests.length, 1);
assert.equal(requests[0].path, "/api/marketplace-navigation?surface=rail");
owner = "B";
changed();
assert.ok(requests[0].signal.aborted);
assert.deepEqual(received, ["reset"]);
requests[1].reply(payload("B"));
requests[0].reply(payload("A"));
await flush();
assert.deepEqual(received, ["reset", "B"]);
focus();
owner = "C"; // same window, no storage event
requests[2].reply(payload("B"));
await flush();
assert.equal(received.at(-1), "reset");
requests[3].reply(payload("C"));
await flush();
assert.equal(received.at(-1), "C");
focus();
requests[4].reply({ revision: 2, entries: [null], userId: "C" });
await flush();
assert.equal(received.at(-1), "retry");
focus();
stop();
assert.ok(requests[5].signal.aborted);
requests[5].reply(payload("C"));
focus(); changed();
await flush();
assert.equal(received.at(-1), "retry");
assert.equal(requests.length, 6);

const release = observeWorkspaceMenu({
  surface: "square", initial: false, credential: () => "D",
  publish: menu => received.push(menu?.revision ?? "retry"),
});
assert.equal(requests.length, 6);
focus(); focus();
assert.equal(requests[6].path, "/api/marketplace-navigation");
requests[6].reply({}, false);
await flush();
assert.equal(received.at(-1), "retry");
focus();
requests[7].reply(payload(undefined, 4));
await flush();
assert.equal(received.at(-1), 4);
release();
console.log("PASS menu bursts, account isolation, late messages, retry and cleanup");
