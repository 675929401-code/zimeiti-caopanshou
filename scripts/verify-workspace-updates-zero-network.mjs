// Node 24. No credentials, service connections, database writes, browser profiles or generated media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import vm from "node:vm";
import ts from "typescript";
import { notifyWorkspaceUpdate, observeWorkspaceUpdates, observeModelDirectory } from "../src/lib/workspace-updates.ts";
import { memberDirectoryResponse } from "../src/lib/server/member-directory-response.ts";

const inbox = [];
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: {
  setItem(key, newValue) { inbox.push({ key, newValue }); },
}, configurable: true });
const reads = [];
globalThis.fetch = (url, options) => new Promise(resolve => reads.push({
  signal: options.signal, resolve, request: new Request("https://fixture.invalid" + url, options),
}));
const applied = [], failures = [];
const listen = token => observeModelDirectory({
  topic: "video", url: "/models", token,
  apply: (data, initial) => applied.push([token, data.models[0].id, initial]),
  fail: (status, initial) => failures.push([status, initial]),
});
const deliver = async (read, id, status = 200) => {
  const response = memberDirectoryResponse(read.request, { models: [{ id }] });
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.match(response.headers.get("vary"), /Authorization/);
  read.resolve(response);
  await wait(0);
};
const send = async topic => { notifyWorkspaceUpdate(topic); await wait(110); };
const stop = listen("fixture-alpha");
assert.equal(reads[0].request.headers.get("x-storyboard-directory"), "1");
assert.equal(reads[0].request.headers.get("authorization"), "Bearer fixture-alpha");
await deliver(reads[0], "first");
await send("image");
assert.equal(reads.length, 1);
notifyWorkspaceUpdate("models");
notifyWorkspaceUpdate("video");
await send("video");
assert.equal(reads.length, 2);
assert.ok(inbox.every(hint => !JSON.stringify(hint).includes("fixture-alpha")));
await deliver(reads[1], "first", 304);
assert.equal(applied.length, 1);
document.visibilityState = "hidden";
document.dispatchEvent(new Event("visibilitychange"));
window.dispatchEvent(Object.assign(new Event("storage"), inbox.at(-1)));
await wait(100);
assert.equal(reads.length, 2);
document.visibilityState = "visible";
document.dispatchEvent(new Event("visibilitychange"));
assert.equal(reads.length, 3);
await send("video");
assert.ok(reads[2].signal.aborted);
await deliver(reads[3], "second");
await deliver(reads[2], "obsolete");
assert.deepEqual(applied, [["fixture-alpha", "first", true], ["fixture-alpha", "second", false]]);
navigator.onLine = false;
await send("models");
assert.equal(reads.length, 4);
navigator.onLine = true;
window.dispatchEvent(new Event("online"));
await deliver(reads[4], "second", 304);
await send("video");
reads[5].resolve(Response.json({ models: null }));
await wait(0);
assert.deepEqual(failures, [[0, false]]);
await send("video");
assert.equal(reads[6].request.headers.has("if-none-match"), false);
await deliver(reads[6], "second");
await send("video");
stop();
const stopNext = listen("fixture-beta");
assert.ok(reads[7].signal.aborted);
assert.equal(reads[8].request.headers.has("if-none-match"), false);
await deliver(reads[8], "member-b");
await deliver(reads[7], "obsolete-account");
assert.deepEqual(applied.at(-1), ["fixture-beta", "member-b", true]);
for (const status of [401, 403]) {
  await send("models");
  reads.at(-1).resolve(new Response(null, { status }));
  await wait(0);
  assert.deepEqual(failures.at(-1), [status, false]);
}
stopNext();
const count = reads.length;
await send("video");
assert.equal(reads.length, count);
let menus = 0, admin = 0;
const stopMenu = observeWorkspaceUpdates("menu", () => ++menus);
const stopAdmin = observeWorkspaceUpdates("models", () => ++admin);
await send("permissions");
assert.equal(menus, 1);
await send("image");
assert.equal(admin, 1);
stopMenu();
stopAdmin();
let periodic = 0;
navigator.onLine = false;
const stopCheck = observeWorkspaceUpdates("cover-styles", () => ++periodic, 20, false);
navigator.onLine = true;
window.dispatchEvent(new Event("online"));
await wait(60);
stopCheck();
assert.ok(periodic > 0);

// Exercise the same implementations used in the two production route handlers.
function implementation(file, name) {
  const program = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const declaration = program.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(declaration, name);
  return declaration.getText(program).replace(/^export /, "");
}
function run(source, bindings) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return vm.runInNewContext(js, bindings);
}
const rows = { agents: [{id:"old", updated_at: "1"}, {id:"latest", updated_at:"2"}], categories: [{id:"cat", visibility:"public"}] };
let now = 0, queries = 0, invalidations = 0;
const db = { from: key => ({
  select() { return this; }, is() { return this; }, order() { ++queries; return {data: rows[key]}; },
}) };
const stamp = run(implementation("src/app/api/square-layout/route.ts", "readSquareStamp") + "\nreadSquareStamp",
  { watches:new WeakMap(), Date: {now: () => now}, createHash, invalidateBotsCache: () => ++invalidations });
const [one, same] = await Promise.all([stamp(db), stamp(db)]);
assert.equal(one, same);
assert.equal(queries, 2);
rows.agents.shift();
now += 2100;
const two = await stamp(db);
assert.notEqual(two, one);
rows.categories[0].visibility = "private";
now += 2100;
assert.notEqual(await stamp(db), two);
assert.equal(invalidations, 2);
console.log("PASS workspace notifications, conditional reads, account isolation, recovery, removal and category updates");
