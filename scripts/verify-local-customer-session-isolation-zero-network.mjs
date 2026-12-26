// Invoke as a separate process. Exercise the real launcher without reading any
// local credential files, creating real sessions or sending network requests.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { mock } from "node:test";

const sessionPath = "/rest/v1/user_auth_sessions";
const existing = { user_id: "test-user", session_id: "readonly-customer-another-run" };
const runtime = { supabaseUrl: "http://127.0.0.1:54321", jwtSecret: "isolated-test-fixture-only" };
const mine = new Set();
let created = 0;
let removed = 0;
let checked = 0;
let withRealSession = false;

mock.method(fs, "readFile", async file => {
  if (file === "test-runtime.json") return JSON.stringify(runtime);
  assert.ok(String(file).endsWith(".env.local"));
  return "";
});
mock.method(globalThis, "fetch", async (input, init) => {
  const url = new URL(input);
  if (url.pathname === "/rest/v1/users") return Response.json([{ id: existing.user_id, username: "fixture" }]);
  // Simulate failure before the target module can load. Cleanup must still run.
  if (url.pathname === "/api/media-history") return new Response(null, {status: 401});
  assert.equal(url.pathname, sessionPath);
  if (init.method === "POST") {
    const {session_id: id} = JSON.parse(init.body);
    assert.ok(!withRealSession && id.startsWith("readonly-customer-") && id !== existing.session_id);
    mine.add(id);
    created++;
  } else if (init.method === "DELETE") {
    const filter = url.searchParams.get("session_id");
    assert.equal(filter, "eq." + [...mine][0]);
    assert.ok(mine.delete(filter.slice(3)));
    removed++;
  } else if (url.searchParams.has("session_id")) {
    checked++;
    return Response.json([...mine]);
  } else {
    return Response.json(withRealSession ? [existing, { ...existing, session_id: "ordinary" }] : [existing]);
  }
  return new Response(null, {status: 204});
});

process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH = "test-runtime.json";
process.env.LOCAL_ACCEPTANCE_USER_ID = existing.user_id;
process.env.LOCAL_NAV_ORIGIN = "http://127.0.0.1:5000";
for (withRealSession of [false, true]) {
  process.argv[2] = "scripts/unreachable-fixture.mjs";
  await assert.rejects(import("./with-local-customer-session.mjs?ordinary=" + withRealSession),
    /Local preview customer session could not be verified/u);
  assert.deepEqual({ created, removed, checked, remaining: mine.size }, { created: 1, removed: 1, checked: 1, remaining: 0 });
  assert.equal(process.env.R267_CUSTOMER_TOKEN, undefined);
}
console.log("PASS independent temporary login, cleanup on verification failure, existing sessions preserved");
