// This verifier exercises payloads without a bundler or a stylesheet loader.
const { preserveUnchangedVideoEditPayload } = (() => {
  const previous = require.extensions[".css"];
  require.extensions[".css"] = () => {};
  try {
    return require("../src/components/unified-model-dialog") as typeof import("../src/components/unified-model-dialog");
  } finally {
    if (previous) require.extensions[".css"] = previous;
    else delete require.extensions[".css"];
  }
})();
import { checkBillingChange, textRateWarnings } from "../src/components/admin/model-billing-change";
import type { UnifiedModel } from "../src/components/unified-models-tab";
import { marginFromCostMarkup } from "../src/lib/text-model-pricing";
import { relayTier } from "../src/lib/suanlicheng-jimeng";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { readModelCandidateReceipt, modelCandidateRequestUncertain, modelCandidateSaveMessage } from "../src/components/admin/model-candidate-receipt";
import { modelMutationAttempt } from "../src/components/admin/model-mutation-request";

const tabFile = "src/components/unified-models-tab.tsx";
const tabSource = fs.readFileSync(tabFile, "utf8");
const tabAst = ts.createSourceFile(tabFile, tabSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const expressions = new Map<string, ts.Expression>();
function collect(node: ts.Node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) expressions.set(node.name.text, node.initializer);
  ts.forEachChild(node, collect);
}
collect(tabAst);
const receiptBody = { staged: true, published: false, result: { release: { id: "fixture-release-105", release_version: 105 } } };
const response = (status: number, body: unknown) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

function harness(fetcher: (url: string, init?: RequestInit) => unknown) {
  const state = { requests: [] as Array<{ url: string; method: string }>, closed: 0, refreshes: 0, notices: [] as Array<Record<string, unknown>>, alerts: [] as string[], focus: "", saves: [] as boolean[], draft: null as Record<string, unknown> | null };
  const context = vm.createContext({ URLSearchParams, token: "fixture-only", canManageModels: true, candidateUncertain: false,
    candidateWriteLock: { current: false }, saveAttempt: { current: null }, modelMutationAttempt, editingModel: null, authHeaders: {},
    quickAddText: "https://fixture.invalid/v1 fixture-model 售价1.2", quickAddBusy: false,
    pendingOrderType: "video", pendingOrders: [{ id: "video-fixture", sort_order: 10 }], orderSaveState: "dirty",
    readModelCandidateReceipt, modelCandidateRequestUncertain, modelCandidateSaveMessage, withoutModelSecret: (value: unknown) => value,
    fetch: (url: string, init?: RequestInit) => { state.requests.push({ url, method: init?.method || "GET" }); return fetcher(url, init); },
    checkBillingChange: () => ({ changed: false }), textRateWarnings, confirm: () => true,
    setShowDialog: (value: boolean) => { if (!value) state.closed++; }, setEditingModel() {},
    setModelPoolReleaseRefreshKey: () => { state.refreshes++; }, loadModels: async () => {}, onModelsChange() {},
    setFocusReleaseId: (id: string) => { state.focus = id; }, alert: (value: string) => state.alerts.push(value),
    setCandidateSaving: (value: boolean) => state.saves.push(value), setModelSaveError() {},
    setCandidateNotice: (value: Record<string, unknown>) => state.notices.push(value),
    setCandidateUncertain: (value: boolean) => { context.candidateUncertain = value; },
    setPasteOpen() {}, setQuickAddText() {}, setQuickAddBusy() {}, setQuickAddMsg() {}, setDialogModelType() {}, setModelDraft: (value: Record<string, unknown>) => { state.draft = value; },
    setModels() {}, setPendingOrderType() {}, setPendingOrders() {}, setOrderSaveState() {}, setTimeout() {},
  });
  for (const name of ["handleSave", "handleDelete", "handleQuickAdd", "savePendingOrder"]) {
    const expression = expressions.get(name);
    assert.ok(expression, `${name}:PRODUCTION_HANDLER_REQUIRED`);
    const arrow = ts.isCallExpression(expression) ? expression.arguments[0] : expression;
    const js = ts.transpileModule(`globalThis.${name} = ${arrow.getText(tabAst)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    vm.runInContext(js, context);
  }
  return { context, state };
}

async function main() {
  const checks: string[] = [];
  const base = { id: "fixture", model_name: "example", is_active: true, sort_order: 1 };
  const textModel: UnifiedModel = { ...base, model_type: "text", profit_margin: 0, input_cost_per_million: 3,
    api_protocol_config: {cache_write_cost_per_million: 12} };
  const risk = { model_type: "text", input_cost_per_million: 2, cached_cost_per_million: 3, output_cost_per_million: 0, profit_margin: 20 };
  assert.match(textRateWarnings(risk).join(" "), /¥0\.5.*50%.*输出成本为零/u);
  assert.match(textRateWarnings({ ...risk, input_cost_per_million: 0 })[0], /无法覆盖/u);
  assert.deepEqual(textRateWarnings({ ...risk, output_cost_per_million: 8, profit_margin: marginFromCostMarkup(50) }), []);
  assert.deepEqual(textRateWarnings({ ...risk, cached_cost_per_million: "", output_cost_per_million: null }), []);
  assert.deepEqual(textRateWarnings({ ...risk, model_type: "video" }), []);
  assert.match(checkBillingChange(risk, textModel).details.join(" "), /缓存命中售价低于/u);
  assert.equal(checkBillingChange({ name: "new name" }, textModel).changed, false);
  const change = checkBillingChange({ profit_margin: marginFromCostMarkup(20), api_protocol_config: {} }, textModel);
  assert.equal(change.details.length, 2);
  assert.match(change.details.join(" "), /20%.*毛利率.*16.666667%/u);
  assert.match(change.details.join(" "), /缓存写入成本.*12.*未设/u);
  const video: UnifiedModel = { ...base, model_type: "video", api_protocol_config: { token_cost_prices_per_million: { "720p:reference_video": 4 } } };
  assert.match(checkBillingChange({ api_protocol_config: { token_cost_prices_per_million: { "720p:reference_video": 0 } } }, video).details.join(" "), /720p:reference_video.*4.*0/u);
  checks.push("markup-write-cost-and-tier-diff-no-false-positives-on-partial-patch");
  assert.deepEqual(readModelCandidateReceipt(receiptBody), { id: "fixture-release-105", version: 105 });
  for (const invalid of [{}, { success: true, model: { id: "legacy-success" } }, { ...receiptBody, published: true }, { ...receiptBody, result: { release: {} } }]) {
    assert.throws(() => readModelCandidateReceipt(invalid));
  }
  checks.push("candidate-receipt-required-not-http-success");
  let releaseFetch: ((value: unknown) => void) | undefined;
  const concurrent = harness(() => new Promise(resolve => { releaseFetch = resolve; }));
  const first = concurrent.context.handleSave({ model_type: "text" });
  const second = concurrent.context.handleSave({ model_type: "text" });
  assert.equal(concurrent.state.requests.length, 1, "SYNCHRONOUS_DOUBLE_CLICK_MUST_NOT_CREATE_TWO_CANDIDATES");
  assert.deepEqual(concurrent.state.saves, [true]);
  releaseFetch!(response(202, receiptBody));
  await Promise.all([first, second]);
  assert.equal(concurrent.state.closed, 1);
  assert.equal(concurrent.state.focus, "fixture-release-105");
  assert.equal(concurrent.state.notices.at(-1)?.kind, "staged");
  assert.deepEqual(concurrent.state.saves, [true, false]);
  checks.push("single-dispatch-pending-lock-valid-staged-receipt-focus");

  for (const [name, result] of [["empty-success", () => response(200, {})], ["server-error", () => response(503, { error: "fixture-service-error" })], ["network-unknown", () => Promise.reject(new Error("fixture-network-error"))]] as const) {
    const sample = harness(result);
    await sample.context.handleSave({ model_type: "video" });
    assert.equal(sample.state.closed, 0);
    assert.equal(sample.context.candidateUncertain, true);
    assert.equal(sample.state.notices.at(-1)?.kind, "unknown");
    await sample.context.handleSave({ model_type: "video" });
    assert.equal(sample.state.requests.length, 1, `${name}:NO_BLIND_RESUBMISSION`);
    checks.push(`${name}-preserved-form-and-no-blind-retry`);
  }
  const rejected = harness(() => response(400, { error: "fixture-invalid-input" }));
  await rejected.context.handleSave({ model_type: "text" });
  assert.equal(rejected.context.candidateUncertain, false);
  assert.equal(rejected.state.notices.at(-1)?.kind, "rejected");
  assert.equal(rejected.state.closed, 0);
  checks.push("explicit-input-rejection-remains-editable");

  const refresh = harness(() => response(202, receiptBody));
  refresh.context.loadModels = async () => { throw new Error("fixture-readback-network-error"); };
  await refresh.context.handleSave({ model_type: "drawing" });
  assert.equal(refresh.state.notices.at(-1)?.kind, "staged");
  assert.equal((refresh.state.notices.at(-1)?.receipt as { id: string }).id, "fixture-release-105");
  assert.equal(refresh.context.candidateUncertain, false);
  checks.push("known-saved-candidate-survives-directory-refresh-error");

  const failedRead = harness(() => response(202, receiptBody));
  failedRead.context.loadModels = async () => false;
  await failedRead.context.handleSave({model_type: "text"});
  assert.match(String(failedRead.state.notices.at(-1)?.message), /无需重新保存/u);
  assert.equal(failedRead.state.requests.length, 1);
  checks.push("candidate-receipt-retained-after-failed-catalog-read");
  const retired = harness(() => { throw Error("no directory refresh"); });
  const target = { id: "video-fixture", model_type: "video", name: "fixture video" };
  let rows = [target, { ...target, model_type: "drawing" }, { ...target, id: "other" }];
  let accepted = 0;
  let finish!: () => void;
  Object.assign(retired.context, {
    pendingOrders: [], focusedModel: null, modelRead: { current: 2 },
    normalizeDisplayText: (name: string) => name, setRemoving() {}, setRemoval() {}, setLoading() {}, setEmptyChannel() {},
    setModels: (fn: (previous: typeof rows) => typeof rows) => { rows = fn(rows); },
    removeModelRow: async (args: { id: string; type: string; commit: () => void }) => {
      assert.equal(args.id, target.id);
      assert.equal(args.type, "video");
      accepted++;
      await new Promise<void>(resolve => { finish = resolve; });
      args.commit();
    },
  });
  retired.context.confirm = () => false;
  await retired.context.handleDelete(target);
  assert.equal(accepted, 0);
  retired.context.confirm = () => true;
  const deleting = retired.context.handleDelete(target);
  await retired.context.handleDelete(target);
  assert.equal(accepted, 1);
  assert.equal(rows.length, 3);
  finish();
  await deleting;
  assert.deepEqual(rows.map(row => row.model_type + ":" + row.id), ["drawing:video-fixture", "video:other"]);
  assert.equal(retired.context.modelRead.current, 3);
  assert.equal(retired.state.requests.length, 0);
  assert.equal(retired.state.focus, "");
  assert.deepEqual(retired.state.saves, [true, false]);
  checks.push("delete-cancel-single-dispatch-receipt-only-preserves-other-types-no-directory-refresh");

  const parsed = harness((_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(body), ["text"], "QUICK_PARSE_MUST_NOT_SUBMIT_CREDENTIALS");
    return response(422, { requiresDetails: true, code: "DETAIL_CONFIGURATION_REQUIRED", parsed: { base: "https://fixture.invalid", model: "fixture-video", price: 1.2 } });
  });
  await parsed.context.handleQuickAdd();
  assert.equal(parsed.state.draft?.model_name, "fixture-video");
  assert.equal(parsed.state.draft?.api_endpoint, "https://fixture.invalid/v1");
  assert.equal(parsed.state.draft?.cost_per_use, 1.2);
  assert.equal(parsed.state.notices.length, 0, "PARSED_INPUT_MUST_NOT_CLAIM_SAVED_CANDIDATE");
  assert.equal(parsed.state.refreshes, 0);
  checks.push("quick-parse-requires-details-no-credential-no-persistence-claim");

  const sort = harness((_url, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (init?.method === "PATCH") return response(202, receiptBody);
    if (body.action === "validate") return response(200, { ok: true, release: { id: body.releaseId, status: "validated", snapshot_sha256: "c".repeat(64) } });
    if (body.action === "publish") throw new Error("fixture-lost-publish-response");
    return response(200, { preview: { previewSha256: "a".repeat(64), candidate: { releaseId: "fixture-release-105", snapshotSha256: "c".repeat(64) } } });
  });
  await sort.context.savePendingOrder();
  assert.equal(sort.state.requests.length, 4);
  assert.equal(sort.context.candidateUncertain, true);
  assert.equal(sort.state.notices.at(-1)?.kind, "unknown");
  assert.equal((sort.state.notices.at(-1)?.receipt as { id: string }).id, "fixture-release-105");
  assert.match(String(sort.state.notices.at(-1)?.message), /勿重复保存/u);
  checks.push("sort-unknown-publish-retains-candidate-and-no-false-rollback");
  const malformedSort = harness(() => response(202, {}));
  await malformedSort.context.savePendingOrder();
  assert.equal(malformedSort.context.candidateUncertain, true);
  assert.equal(malformedSort.state.notices.at(-1)?.kind, "unknown");
  checks.push("sort-missing-receipt-blocks-blind-retry");

  const dialogFile = "src/components/unified-model-dialog.tsx";
  const dialogSource = fs.readFileSync(dialogFile, "utf8");
  const ast = ts.createSourceFile(dialogFile, dialogSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let saveExpression: ts.ArrowFunction | undefined;
  let initialForm: ts.Expression | undefined;
  function inspect(node: ts.Node) {
    if (ts.isArrowFunction(node) && node.body.getText(ast).includes('const endpoint = form.model_type === "text"')) saveExpression = node;
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "[form, setForm]" && node.initializer && ts.isCallExpression(node.initializer)) initialForm = node.initializer.arguments[0];
    ts.forEachChild(node, inspect);
  }
  inspect(ast);
  assert.ok(saveExpression && initialForm);
  const alerts: string[] = [];
  const payloads: Array<Record<string, unknown>> = [];
  const dialogContext = vm.createContext({ restoring: false, avatarUploading: false, reuseSourceId: "", editBaseline: { current: null }, preserveUnchangedVideoEditPayload, marginFromCostMarkup, relayTier, modelType: "video", BILLING_MODES: { video: [{ value: "per_use" }] }, saving: false, saveBlocked: false,
    modelEndpointError: () => null, isEdit: false, apiKeyConfigured: false, model: null, alert: (text: string) => alerts.push(text), onSave: (value: Record<string, unknown>) => payloads.push(value) });
  vm.runInContext(ts.transpileModule(`globalThis.form = ${initialForm.getText(ast)}; globalThis.save = ${saveExpression.getText(ast)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, dialogContext);
  Object.assign(dialogContext.form, { api_endpoint: "https://fixture.invalid/v1", model_name: "fixture-video", name: "Fixture", api_key: "not-a-real-key", provider: "fixture", protocol_type: "openai_compatible" });
  dialogContext.save();
  assert.equal(payloads.length, 0);
  assert.match(alerts.at(-1)!, /未知成本不能用0代替/u);
  Object.assign(dialogContext.form, { cost_price: 0, cost_per_use: 0, provider: "", protocol_type: "" });
  dialogContext.save();
  assert.equal(payloads.length, 0);
  assert.match(alerts.at(-1)!, /主动选择/u);
  Object.assign(dialogContext.form, { provider: "fixture", protocol_type: "openai_compatible" });
  dialogContext.save();
  assert.equal(payloads.length, 1, "EXPLICIT_CONFIRMED_ZERO_REMAINS_VALID");
  assert.equal(payloads[0].cost_price, 0);
  assert.ok(!("restore_model" in payloads[0]));
  Object.assign(dialogContext, { restoring: true, model: { updated_at: "2026-12-11T00:00:00Z" } });
  dialogContext.save();
  assert.equal(payloads[1].restore_model, true);
  assert.equal(payloads[1].restore_updated_at, dialogContext.model.updated_at);
  checks.push("explicit-restore-with-physical-revision");
  assert.doesNotMatch(dialogSource, /保存后自动启用/u);
  checks.push("unknown-cost-empty-explicit-zero-and-protocol-choice-contract");
  const report = { passed: true, actualProductionHandlers: true, checks, providerCalls: 0, databaseWrites: 0, networkCalls: 0 };
  fs.mkdirSync(".codex-evidence/admin-full-acceptance-20261030-9592a6d0/models", { recursive: true });
  fs.writeFileSync(".codex-evidence/admin-full-acceptance-20261030-9592a6d0/models/zero-network.json", JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
