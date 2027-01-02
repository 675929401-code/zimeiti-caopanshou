import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isTextCredentialRotation } from "../src/lib/text-credential-rotation";

const current = { id: "fixture-model", provider: "relay", max_context_tokens: 0,
  is_active: true, is_hidden: false, user_access: "available", token_billing_enabled: true };
const input = { model_type: "text", id: current.id, api_key: "fixture" };
assert.equal(isTextCredentialRotation(input, current, "fixture"), true);
for (const field of ["max_context_tokens", "restore_model", "model_name", "api_endpoint", "api_protocol_config",
  "billing_mode", "input_cost_per_million", "profit_margin", "is_active", "user_access"]) {
  assert.equal(isTextCredentialRotation({ ...input, [field]: 0 }, current, "fixture"), false);
}
for (const patch of [{ is_hidden: true }, { is_active: false }, { user_access: "pending" },
  { id: "mismatch" }, { provider: "retired_configuration" }, { token_billing_enabled: false }]) {
  assert.equal(isTextCredentialRotation(input, { ...current, ...patch }, "fixture"), false);
}
assert.equal(isTextCredentialRotation(input, current, undefined), false);
assert.equal(isTextCredentialRotation(input, current, "  "), false);
assert.equal(isTextCredentialRotation({ ...input, model_type: "video" }, current, "fixture"), false);
const api = readFileSync("src/app/api/admin/models/route.ts", "utf8");
const stage = readFileSync("src/lib/server/platform-configuration-compatibility.ts", "utf8");
const pos = api.indexOf("if (rotatingCredential) {");
assert.ok(pos > api.indexOf("const rotatingCredential = isTextCredentialRotation("));
assert.ok(pos < api.indexOf('updateFields.billing_mode = "token"', pos));
assert.match(api, /rotatingCredential && fields\.max_context_tokens === 0/);
assert.match(stage, /input\.credentialOnly && scopedBase \? scopedBase\.snapshot/);
assert.match(stage, /previous\.credentialRef !== credentialRef\(input\.table, legacyId\)/);
assert.match(stage, /previous\.configuration\.billingMode !== entry\.configuration\.billingMode/);
console.log("PASS credential-only rotation, legacy automatic context, inactive/mixed/changed targets blocked");
