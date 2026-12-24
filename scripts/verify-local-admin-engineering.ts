import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { engineeringSessionToken, localSuperAdmin, verifiedStepUpToken } from "../src/lib/server/local-admin-engineering";

// Only isolated fixture settings. No database connections, user or token reads.
const env = {
  LOCAL_RUNTIME_PROFILE: "local-acceptance",
  LOCAL_ACCEPTANCE_PREVIEW: "true",
  SHARED_CONFIGURATION_ENABLED: "1",
  SHARED_CONFIGURATION_ID: "local-acceptance",
  COZE_SUPABASE_URL: "http://127.0.0.1:54321",
  SHARED_CONFIGURATION_SUPABASE_URL: "http://127.0.0.1:54321",
  SHARED_CONFIGURATION_SERVICE_ROLE_KEY: "offline-placeholder",
  DATABASE_URL: "postgresql://127.0.0.1:54322/zimeiti_local",
};
const previous = { ...process.env };
const actor = { adminLevel: "super_admin", integrityValid: true, profileActive: true, authorityStatus: "ready" } as Parameters<typeof localSuperAdmin>[1];
function req(extra: Record<string, string> = {}) {
  return { headers: new Headers({ host: "127.0.0.1:5000", origin: "http://127.0.0.1:5000",
    "sec-fetch-site": "same-origin", authorization: "Bearer account-a-login-1", ...extra }) } as NextRequest;
}
try {
  Object.assign(process.env, env);
  const nonce = randomBytes(32).toString("base64url");
  const cookie = engineeringSessionToken(nonce, "account-a-login-1");
  assert.ok(localSuperAdmin(req(), actor));
  assert.equal(verifiedStepUpToken(req(), cookie), cookie);
  assert.equal(verifiedStepUpToken(req({ authorization: "", cookie: "auth_token=account-a-login-1" }), cookie), cookie);
  for (const invalid of [{ adminLevel: "admin" }, { integrityValid: false }, { profileActive: false }, { authorityStatus: "missing" }]) {
    assert.equal(localSuperAdmin(req(), { ...actor, ...invalid } as typeof actor), false);
  }
  const untrusted: Record<string, string>[] = [
    { host: "localhost:5000" }, { host: "127.0.0.1:5001" },
    { origin: "https://example.org" }, { "sec-fetch-site": "cross-site" },
  ];
  for (const headers of untrusted) {
    const request = req(headers);
    assert.equal(localSuperAdmin(request, actor), false);
    assert.equal(verifiedStepUpToken(request, cookie), "");
  }
  for (const authorization of ["", "Bearer account-b", "Bearer account-a-login-2"]) {
    assert.equal(verifiedStepUpToken(req({ authorization }), cookie), "");
  }
  assert.equal(verifiedStepUpToken(req(), cookie.slice(0, -1)), "");
  const changed = cookie.slice(0, -1) + (cookie.endsWith("x") ? "y" : "x");
  assert.equal(verifiedStepUpToken(req(), changed), "");
  for (const key of Object.keys(env)) {
    delete process.env[key];
    assert.equal(localSuperAdmin(req(), actor), false, key);
    assert.equal(verifiedStepUpToken(req(), cookie), "", key);
    assert.equal(verifiedStepUpToken(req(), nonce), nonce);
    Object.assign(process.env, env);
  }
  console.log("Local engineering mode checks passed for role, environment, origin, login binding and tampering.");
} finally {
  for (const key of Object.keys(env)) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
}
