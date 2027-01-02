// Real admin HTTP handlers and settlement code. Storage and authorization are in-memory fixtures.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, dependencies = {}) {
  const js = ts.transpileModule(fs.readFileSync("src/" + path + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, URL, Response, console, structuredClone, require(name) {
    if (name === "node:crypto") return crypto;
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    // Inert dependencies for the unrelated media handlers. No filesystem, database or fetch.
    if (path === "app/api/admin/models/route" && name.startsWith("@/lib/")) return {};
    throw Error("Unexpected import: " + name);
  }}, { filename: path });
  return exports;
}
class JsonResponse {
  static json(data, options) { return Object.assign(new JsonResponse(), { status: 200, data }, options); }
}
const model = {
  id: "model-id", model_name: "fixture", name: "fixture", api_endpoint: "https://example.invalid/v1",
  is_active: true, user_access: "available", api_protocol_config: { provider: "custom", protocol: "openai_chat", auth_scheme: "bearer" },
  token_billing_enabled: true, billing_mode: "token", input_cost_per_million: 8, output_cost_per_million: 20,
  cached_cost_per_million: 2, profit_margin: 0, max_context_tokens: 64000, token_rounding_unit: 0,
};
const policy = { creditsPerYuan: 50, tokenRoundingMin: 100, tokenRoundingMax: 10000 };
let authorized = false;
const api = {
  "next/server": { NextResponse: JsonResponse },
  "@/lib/server/admin-governance-authority": { authorizeAdminCapability: async (_, permission, options) => {
    if (permission === "models.manage") assert.equal(options.requireStepUp, true);
    else assert.equal(permission, "billing.view");
    return authorized ? { ok: true, actor: { userId: "admin" } } : { ok: false, response: { status: 403 } };
  }},
};
const charges = [], revenue = [], drafts = [];
const db = {
  from(table) {
    assert.equal(table, "llm_models");
    return { select() { return this; }, eq(column, id) { assert.equal(column, "id"); assert.equal(id, model.id); return this; },
      async maybeSingle() { return { data: structuredClone(model) }; } };
  },
  async rpc(name, args) {
    charges.push({ name, args });
    if (name === "settle_llm_credits_atomic") return { data: { success: true, operation_id: "stream", billing: args.p_billing, available: 100 } };
    assert.equal(name, "apply_wallet_operation_atomic");
    return { data: { success: true, operation_id: "direct", amount: args.p_amount, delta: -args.p_amount,
      wallet: "credits", operation_kind: args.p_operation_kind, balance_before: 100, balance_after: 100 - args.p_amount } };
  },
};
const storage = { "@/storage/database/supabase-client": { getSupabaseClient: () => db, getSupabaseAdminClient: () => db } };
const pricing = load("lib/text-model-pricing");
const activation = load("lib/model-activation-gate", { "@/lib/provider-secret": {} });
const validation = load("lib/llm-model-validation-gate", { "./model-activation-gate": activation });
const billing = load("lib/billing", { ...storage, "./db": {}, "./text-model-pricing": pricing });
const shared = { ...storage, "@/lib/billing": { ...billing, getBillingConfig: async () => policy }, "@/lib/text-model-pricing": pricing };
const handlers = load("app/api/admin/models/route", {
  ...api, ...shared, "@/lib/llm-model-validation-gate": validation, "@/lib/model-activation-gate": activation,
  "@/lib/text-credential-rotation": load("lib/text-credential-rotation"),
  "@/lib/llm-provider-contract": load("lib/llm-provider-contract"), "@/lib/model-price-rounding": load("lib/model-price-rounding"),
  "@/lib/model-exchange": { isExchangeType: type => type === "text" },
  "@/lib/model-retirement": { isPermanentlyRetiredModel: () => false },
  "@/lib/autodl-h3-selfhost": { assertAutodlH3SelfhostModelBinding() {} },
  "@/lib/server/model-pool-mutation-http": { modelPoolMutationRequest: () => ({}), resumeModelPoolMutationResponse: async () => null,
    modelPoolMutationFailure(error) { throw error; } },
  "@/lib/server/platform-configuration-compatibility": { async stageLegacyModelPoolUpsert(input) {
    assert.equal(input.actorId, "admin"); assert.equal(input.table, "llm_models");
    drafts.push(structuredClone(input.values));
    return { release: { status: "draft" } };
  }},
});
const preview = load("app/api/admin/billing-preview/route", { ...api, ...shared });
const settle = load("lib/llm-billing", { ...shared,
  "@/lib/llm-request-idempotency": load("lib/llm-request-idempotency", { ...storage,
    "./llm-conversation-reply-status": {}, "./story-director-overtime-gate": {} }),
  "@/lib/llm-credit-reservation": load("lib/llm-credit-reservation", shared),
  "@/lib/revenue": { recordRevenue: async row => { revenue.push(row); } },
});
const request = body => ({ nextUrl: new URL("https://example.invalid"), json: async () => structuredClone(body) });
const edit = patch => handlers.PUT(request({ model_type: "text", id: model.id, ...patch }));
const create = patch => handlers.POST(request({ model_type: "text", ...model, api_key: "fixture", ...patch }));
for (const mutate of [edit, create]) assert.equal((await mutate({})).status, 403);
authorized = true;
const protocol = model.api_protocol_config;
for (const mutate of [edit, create]) {
  for (const invalid of [
    { profit_margin: false }, { profit_margin: 100 }, { output_cost_per_million: "" },
    { token_rounding_unit: -1 }, { token_rounding_unit: 1.5 }, { api_protocol_config: [] },
    ...[-1, false, "invalid"].map(rate => ({ api_protocol_config: { ...protocol, cache_write_cost_per_million: rate } })),
  ]) assert.equal((await mutate(invalid)).status, 400, JSON.stringify(invalid));
}
assert.equal(drafts.length, 0);
const snapshot = () => settle.buildSelectedModelBillingSnapshot("public", model, policy);
const original = snapshot();
const change = { input_cost_per_million: 10, output_cost_per_million: 30, profit_margin: 20,
  api_protocol_config: { ...protocol, cache_write_cost_per_million: 12 } };
assert.equal((await create({ ...change, token_rounding_unit: 200 })).status, 202);
assert.equal(drafts[0].token_rounding_unit, 200);
const result = await edit(change);
assert.equal(result.status, 202);
assert.equal(result.data.published, false);
assert.equal(drafts[1].is_active, false);
assert.equal(snapshot().config.inputCostPerMillion, 8);
const estimate = await preview.GET({ nextUrl: new URL("https://example.invalid/?input=10&output=30&cache=2&writeRate=12&margin=20&prompt=20000&hit=10000&write=5000&completion=3000") });
assert.equal(estimate.data.credits, 13.75);
assert.equal(charges.length, 0);
// Simulate a separately authorized publication and activation. A draft cannot change a running request.
Object.assign(model, JSON.parse(JSON.stringify(drafts[1])), { is_active: true, user_access: "available" });
const updated = snapshot();
assert.equal(updated.priceSnapshot.cacheWriteCostPerMillion, 12);
assert.equal(updated.priceSnapshot.profitMargin, 20);
const charge = (user, key, selected, reservation) => settle.settleLlmUsage(user, "test", "fixture", 20000, 3000, 10000, undefined, {
  isAdmin: false, clientRequestId: key, phase: "response", billingSnapshot: selected, cacheWriteTokens: 5000, reservation,
});
const before = await charge("first", "order-0001", original);
assert.equal(before.billing.creditsCharged, 8);
const after = await charge("second", "order-0002", updated);
assert.equal(after.billing.creditsCharged, 13.75);
assert.equal(after.billing.actualCostRmb, 0.22);
assert.equal(after.billing.profitRmb, 0.055);
assert.equal(charges[1].args.p_user_id, "second");
assert.equal(charges[1].args.p_metadata.price_snapshot.cacheWriteCostPerMillion, 12);
assert.equal(charges[1].args.p_metadata.cache_write_tokens, 5000);
assert.equal(revenue[1].creditsCharged, estimate.data.credits);
const reservation = { recordId: "held", amount: 20, leaseOwner: "worker", leaseToken: 1 };
const stream = await charge("first", "order-0003", updated, reservation);
assert.equal(stream.billing.creditsCharged, estimate.data.credits);
assert.equal(charges[2].args.p_actual_amount, 13.75);
assert.equal(revenue[2].userId, "first");
assert.equal(revenue[2].taskId, "llm:order-0003:response");
assert.equal((await edit({ description: "changed title" })).status, 202);
assert.equal(drafts[2].api_protocol_config.cache_write_cost_per_million, 12);
assert.equal((await edit({ api_protocol_config: { ...protocol, cache_write_cost_per_million: 0 } })).status, 202);
assert.equal(drafts[3].api_protocol_config.cache_write_cost_per_million, 0);
assert.equal(charges.length, 3);
console.log("PASS isolated admin create/update, denial, draft, publication fixture, prior snapshot, preview, direct and stream debit, revenue");
