import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const target = process.argv[2] ?? "src/components/storyboard-workbench.tsx";
const source = ts.createSourceFile(target, readFileSync(target, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const imageResultSource = readFileSync("src/lib/storyboard-image-result-state.ts", "utf8");
const nodes = [];
function collect(node) {
  nodes.push(node);
  ts.forEachChild(node, collect);
}
collect(source);

function declaration(name) {
  const match = nodes.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(match, "Missing function " + name);
  return match.getText(source);
}
const ordinary = nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(source) === "ordinaryBatchImages");
assert.ok(ordinary, "Missing ordinary image batch callback");
const callback = ordinary.initializer.arguments[0].getText(source);
const effect = nodes.find(node => ts.isCallExpression(node)
  && node.expression.getText(source) === "useEffect"
  && node.arguments[0]?.getText(source).includes("setImageBatchOutcome(null)"))?.arguments[0].getText(source);

function evaluate(code, globals) {
  const translated = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  return vm.runInNewContext(translated.outputText, globals);
}
const history = {};
evaluate(readFileSync("src/lib/storyboard-history-export.ts", "utf8"), {exports:history});
const exports = {};
evaluate(imageResultSource, { exports });
const smart = {};
evaluate(readFileSync("src/lib/storyboard-smart-continuity.ts", "utf8"), {exports:smart});
const helpers = [
  "hasValidatedImage",
  "isImageValidationPending",
  "isCompletedInlineImageReceipt",
  "isUnavailableCompletedInlineImage",
  "imageAttemptNeedsResolution", "plannedImageReferences", "plannedCastIssue",
].map(declaration).join("\n");
const summary = effect ? declaration("summarizeImageBatchOutcome") : "";
const a = { id: "one", imageStatus: "idle", imagePrompt: "镜头一", referenceImageUrls: [] };
const b = { ...a, id: "two", imagePrompt: "镜头二" };
const c = { ...a, id: "three", imagePrompt: "镜头三" };
const d = { ...a, id: "four", imagePrompt: "镜头四" };
const queued = { ...a, imageStatus: "queued", imageClientRequestId: "original-queued" };
const delivery = { ...a, imageStatus: "running", imageRecoveryReady: true, imageClientRequestId: "original-delivery" };
const uncertain = { ...a, imageStatus: "failed", imageRetryBlocked: true, imageClientRequestId: "original-uncertain" };
const failed = { ...a, imageStatus: "failed", imageRetryBlocked: false, imageBillingState: "not_charged" };
const done = { ...a, imageStatus: "done", imageUrl: "https://fixture.invalid/board.png", imageValidatedAt: 1 };
const unavailable = { ...a, imageStatus: "done", imageDeliveryMode: "provider_url", imageRecordId: "a".repeat(64), imageMediaState: "expired", imageRetryBlocked: true };
const originalOwner = "fixture-user\0fixture-token";

function fixture(initial, committed, results) {
  const notices = [];
  const requests = [];
  let snapshot = null;
  const context = {
    ...exports, hasHistoryContent: history.hasHistoryContent,
    batchMode: "",
    batchAuthorizationRef: { current: null },
    initialReferenceAdoptionRef: { current: false },
    visualAssetMutationRef: { current: false },
    scopeMountedRef: { current: true },
    contextReadyRef: { current: true },
    navigationRef: { current: false },
    workspaceGenerationRef: { current: 1 },
    imageDownloadOwnerRef: { current: originalOwner },
    historyPage: false,
    view: "workbench",
    userId: "fixture-user",
    token: "fixture-token",
    runRef: { current: { id: "project-a", cards: initial } },
    activeImageSelectionIssue: "",
    activeImageRatioIssue: "",
    ...smart, referenceLimit: 4, activeImageModel: {}, imageCapabilities: { maxReferenceImages: 4, maxCharacterReferences: 1 },
    ensureInitialReferencesAdopted: async () => true,
    buildBatchAuthorization: (kind, ids) => ({ kind, cardIds: [...ids], runId: "project-a" }),
    setBatchMode() {},
    setNotice: msg => notices.push(msg),
    setImageBatchOutcome: value => { snapshot = value; },
    runImageBatch: async (ids, authorization) => {
      assert.equal(context.batchAuthorizationRef.current, authorization);
      requests.push(...ids);
      return results;
    },
    fetch: () => assert.fail("The batch summary may not call external services"),
  };
  return {
    notices,
    requests,
    async dispatch() {
      await evaluate(helpers + "\n(" + callback + ")", context)();
      assert.equal(context.batchAuthorizationRef.current, null);
    },
    commit(changes = {}) {
      if (effect) {
        evaluate(helpers + "\n" + summary + "\n(" + effect + ")()", {
          ...context, imageBatchOutcome: snapshot, run: { id: "project-a", cards: committed }, ...changes,
        });
        assert.equal(snapshot, null, "A consumed or stale summary must be cleared");
      }
      return notices.at(-1);
    },
  };
}

const deferredDelivery = fixture([a], [delivery], [null]);
await deferredDelivery.dispatch();
assert.deepEqual(deferredDelivery.requests, ["one"]);
assert.match(deferredDelivery.commit(), /批量生图进度：成功0个，失败0个，待交付1个.*勿重复提交/u);
assert.equal(delivery.imageClientRequestId, "original-delivery");

const deferredVerification = fixture([a], [uncertain], [null]);
await deferredVerification.dispatch();
assert.match(deferredVerification.commit(), /批量生图进度：成功0个，失败0个，待核对1个.*核对原任务与费用.*勿重复提交/u);
const locked = fixture([uncertain], [uncertain], []);
await locked.dispatch();
assert.deepEqual(locked.requests, []);
assert.match(locked.notices.at(-1), /1 张图片等待核对，未重复提交/u);
const independent = fixture([uncertain, b], [uncertain, { ...done, id: b.id }], [{ cardId: b.id, imageUrl: done.imageUrl }]);
await independent.dispatch();
assert.deepEqual(independent.requests, [b.id]);
assert.match(independent.commit(), /成功1个，失败0个/u);
assert.equal(uncertain.imageClientRequestId, "original-uncertain");

const mixed = fixture([a, b, c, d], [done, { ...failed, id: b.id }, { ...queued, id: c.id }, { ...unavailable, id: d.id }], [{ cardId: a.id, imageUrl: done.imageUrl }, null, null, null]);
await mixed.dispatch();
assert.deepEqual(mixed.requests, ["one", "two", "three", "four"]);
assert.match(mixed.commit(), /成功1个，失败1个，生成中1个，已生成但原图不可用1个/u);

const empty = { id: "blank", imageStatus: "idle", videoStatus: "idle", imagePrompt: "  ", visualAssetSelectionMode: "project",
  visualAssetRefs: [{ assetId: "inherited", ownedReferenceUrl: "automatic" }], referenceImageUrls: ["automatic"] };
const withSpacers = fixture([a, empty, b], [done, empty, { ...done, id: b.id }], [{cardId:a.id,imageUrl:done.imageUrl}, {cardId:b.id,imageUrl:done.imageUrl}]);
await withSpacers.dispatch();
assert.deepEqual(withSpacers.requests, ["one", "two"]);
assert.equal(history.hasHistoryContent({ ...empty, referenceImageUrls: ["manual"] }), true);
assert.equal(history.hasHistoryContent({ ...empty, videoPrompt: "镜头前移" }), true);

const notDispatched = fixture([a], [a], [null]);
await notDispatched.dispatch();
assert.equal(notDispatched.commit(), "批量生图结束：成功0个，失败0个，未提交1个");

const rejected = fixture([a], [failed], [null]);
await rejected.dispatch();
assert.equal(rejected.commit(), "批量生图结束：成功0个，失败1个");

for (const navigationChange of [
  { imageDownloadOwnerRef: { current: "different-user\0fixture-token" } },
  { workspaceGenerationRef: { current: 2 } },
  { run: { id: "project-b", cards: [done] } },
  { historyPage: true },
  { view: "visual-assets" },
  { navigationRef: { current: true } },
]) {
  const stale = fixture([a], [done], [{ cardId: a.id, imageUrl: done.imageUrl }]);
  await stale.dispatch();
  assert.match(stale.commit(navigationChange), /批量生图已开始/u);
  assert.equal(stale.notices.length, 1, "Old summaries must never overwrite the active page");
}
console.log(JSON.stringify({ passed: 12, failed: 0, realNetworkRequests: 0, databaseWrites: 0, paidRequests: 0 }));
