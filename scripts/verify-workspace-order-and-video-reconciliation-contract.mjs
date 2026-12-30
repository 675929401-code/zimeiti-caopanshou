import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = (pathname) => fs.readFileSync(pathname, "utf8");
const workspace = read("src/components/admin/WorkspaceModelsAdminTab.tsx");
const storyboard = read("src/components/storyboard-workbench.tsx");
const requestStatus = read("src/app/api/video/request-status/route.ts");
const admin = read("src/app/admin/page.tsx");

const parse = (source, name) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const storyboardAst = parse(storyboard, 'storyboard-workbench.tsx');
const workspaceAst = parse(workspace, 'WorkspaceModelsAdminTab.tsx');
function nodes(root, predicate) {
  const result = [];
  const visit = node => { if (predicate(node)) result.push(node); ts.forEachChild(node, visit); };
  visit(root);
  return result;
}
function productionFunction(tree, name) {
  const found = nodes(tree, ts.isFunctionDeclaration).filter(node => node.name?.text === name);
  assert.equal(found.length, 1, `PRODUCTION_FUNCTION_REQUIRED:${name}`);
  return found[0].getText(tree).replace(/^export\s+/u, '');
}
function productionInitializer(tree, name) {
  const found = nodes(tree, ts.isVariableDeclaration).filter(node => node.name.getText(tree) === name);
  assert.equal(found.length, 1, `PRODUCTION_INITIALIZER_REQUIRED:${name}`);
  assert.ok(found[0].initializer);
  return found[0].initializer;
}
function callback(tree, name) {
  const initializer = productionInitializer(tree, name);
  if (ts.isArrowFunction(initializer)) return initializer.getText(tree);
  assert.ok(ts.isCallExpression(initializer) && initializer.expression.getText(tree) === 'useCallback'
    && ts.isArrowFunction(initializer.arguments[0]), `PRODUCTION_CALLBACK_REQUIRED:${name}`);
  return initializer.arguments[0].getText(tree);
}
function context(scope = {}) {
  return vm.createContext({ URLSearchParams, process: { env: Object.freeze({}) },
    fetch() { throw new Error('NETWORK_FORBIDDEN'); },
    require(name) { throw new Error(`UNEXPECTED_IMPORT:${name}`); }, ...scope });
}
function evaluate(source, scope) {
  const code = ts.transpileModule(source, { fileName: 'fixture.tsx', compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  return vm.runInContext(code, scope, { timeout: 5000 });
}
const pureStoryboardSource = [
  productionFunction(parse(read('src/lib/video-charge-evidence.ts'), 'charge.ts'), 'confirmedVideoCharge'),
  ...['isActiveVideoStatus', 'videoNeedsRequestReconciliation', 'normalizeRemoteVideoStatus']
    .map(name => productionFunction(storyboardAst, name)),
].join('\n');
const reconciliationCallback = callback(storyboardAst, 'reconcileVideoRequest');
const videoButton = nodes(storyboardAst, ts.isJsxElement).find(node => {
  if (node.openingElement.tagName.getText(storyboardAst) !== 'button') return false;
  return node.openingElement.attributes.properties.some(attribute => ts.isJsxAttribute(attribute)
    && attribute.name.getText(storyboardAst) === 'onClick'
    && attribute.initializer?.getText(storyboardAst).includes('reconcileVideoRequest(card.id,'));
});
assert.ok(videoButton, 'PRODUCTION_VIDEO_ACTION_BUTTON_REQUIRED');
const clickAttribute = videoButton.openingElement.attributes.properties.find(attribute => ts.isJsxAttribute(attribute)
  && attribute.name.getText(storyboardAst) === 'onClick');
assert.ok(clickAttribute && ts.isJsxExpression(clickAttribute.initializer) && clickAttribute.initializer.expression);
const videoButtonLabel = videoButton.children.find(node => ts.isJsxExpression(node) && node.expression
  && ts.isConditionalExpression(node.expression) && node.expression.getText(storyboardAst).includes('重试视频'));
assert.ok(videoButtonLabel?.expression, 'PRODUCTION_VIDEO_ACTION_LABEL_REQUIRED');

const behaviorChecks = [];
const originalCard = () => ({ id: 'fixture-card', order: 1, videoStatus: 'queued',
  videoClientRequestId: 'fixture-request-original', videoClientRequestFingerprint: 'fixture-fingerprint-original' });
for (const [name, data, ok, expectedStatus, retryable, polls] of [
  ['unknown original request', { found: false, canResubmit: false }, true, 'queued', false, 0],
  ['confirmed missing original task', { found: false, canResubmit: true, sameRequestKeyRequired: true }, true, 'failed', true, 0],
  ['missing task without same-key permission', { found: false, canResubmit: true }, true, 'queued', false, 0],
  ['recovered existing task', { found: true, taskId: 'fixture-provider-task', businessTaskId: 'fixture-business-task',
    modelId: 'fixture-model', status: 'running' }, true, 'running', false, 1],
  ['unavailable status lookup', { error: 'fixture-status-unavailable' }, false, 'queued', false, 0],
]) {
  const card = originalCard();
  const requests = [];
  const polling = [];
  const reconciliationSet = new Set();
  const scope = context({ card, token: 'fixture-session', runRef: { current: { id: 'fixture-run', cards: [card] } },
    imageDownloadOwnerRef: { current: 'fixture-owner' }, scopeMountedRef: { current: true },
    contextReadyRef: { current: false }, navigationRef: { current: false },
    videoSubmissionsRef: { current: new Set() }, videoRequestReconciliationsRef: { current: reconciliationSet },
    localVideoInternalIdsRef: { current: new Set() },
    patchCard(id, patch) { assert.equal(id, card.id); Object.assign(card, patch); },
    async fetchStoryboardJson(url, options) {
      requests.push({ url, options });
      const lookup = new URL(url, 'http://fixture.invalid');
      assert.equal(lookup.pathname, '/api/video/request-status');
      assert.equal(lookup.searchParams.get('clientRequestId'), 'fixture-request-original');
      assert.equal(lookup.searchParams.get('surface'), 'storyboard-workbench');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.method, undefined, 'reconciliation remains a read');
      return { response: { ok, status: ok ? 200 : 503 }, data };
    },
    startPolling(...args) { polling.push(args); return Promise.resolve(null); },
    setNotice() {}, friendlyVideoError: message => message,
    generateVideo() { throw new Error('RECONCILIATION_PROVIDER_DISPATCH_FORBIDDEN'); },
    prepareAndGenerateVideo() { throw new Error('RECONCILIATION_RESUBMIT_FORBIDDEN'); },
  });
  evaluate(pureStoryboardSource, scope);
  const reconcile = evaluate(`(${reconciliationCallback});`, scope);
  await reconcile(card.id, 'auto');
  assert.equal(requests.length, 0, 'unready project must not query');
  scope.contextReadyRef.current = true;
  scope.navigationRef.current = true;
  await reconcile(card.id, 'manual');
  assert.equal(requests.length, 0, 'navigation must block manual refresh');
  assert.deepEqual(card, originalCard(), 'blocked reconciliation must not mutate the card');
  assert.equal(reconciliationSet.size, 0, 'blocked reconciliation must not acquire the lock');
  scope.navigationRef.current = false;
  await reconcile(card.id, 'auto');
  assert.equal(requests.length, 1, `${name}: one original-request lookup`);
  assert.equal(card.videoStatus, expectedStatus, name);
  assert.equal(card.videoRetryable, retryable, name);
  assert.equal(card.videoClientRequestId, 'fixture-request-original', `${name}: stable request preserved`);
  assert.equal(card.videoClientRequestFingerprint, 'fixture-fingerprint-original', `${name}: fingerprint preserved`);
  assert.equal(polling.length, polls, name);
  assert.equal(reconciliationSet.size, 0, `${name}: read lock released`);
  if (retryable) assert.equal(card.videoSameRequestKeyRequired, true);
  behaviorChecks.push(name);
}
for (const [name, patch, label, expectedCalls] of [
  ['manual original-request refresh', {}, '查原单', [['reconcile', 'fixture-card', 'manual']]],
  ['explicit confirmed-no-task retry', { videoStatus: 'failed', videoRetryable: true, videoSameRequestKeyRequired: true },
    '重试视频', [['generate', 'fixture-card']]],
]) {
  const calls = [];
  const card = { ...originalCard(), ...patch };
  const scope = context({ card, videoSubmissionsRef: { current: new Set() }, cancellingVideo: false,
    preparingVideoIds: new Set(), videoViewOnly: false, videoRequiresBoardSave: false,
    switchExistingCardMedia: () => false, showVideoMedia: false, cardVideoInputs: { usesStoryboardImage: false },
    reconcileVideoRequest: (...args) => calls.push(['reconcile', ...args]),
    prepareAndGenerateVideo: (...args) => calls.push(['generate', ...args]),
    needsStoryboardBoardExport: () => false, canRequestVideoTermination: () => false,
  });
  evaluate(pureStoryboardSource, scope);
  for (const key of ['activeTask', 'needsReceipt', 'postingVideo', 'resumeOnly', 'preparingSubmission']) {
    scope[key] = evaluate(productionInitializer(storyboardAst, key).getText(storyboardAst), scope);
  }
  assert.equal(evaluate(`(${videoButtonLabel.expression.getText(storyboardAst)});`, scope), label, name);
  const click = evaluate(`(${clickAttribute.initializer.expression.getText(storyboardAst)});`, scope);
  assert.deepEqual(calls, [], `${name}: render itself must not submit`);
  click();
  assert.deepEqual(calls, expectedCalls, `${name}: exact action branch`);
  behaviorChecks.push(name);
}
const retryAst = parse(read('src/lib/storyboard-video-retry.ts'), 'storyboard-video-retry.ts');
const retryScope = context();
const retry = evaluate(`const CLIENT_REQUEST_ID_PATTERN = ${productionInitializer(retryAst, 'CLIENT_REQUEST_ID_PATTERN').getText(retryAst)};
  ${productionFunction(retryAst, 'resolveStoryboardVideoSameKeyRetryAttempt')}; resolveStoryboardVideoSameKeyRetryAttempt;`, retryScope);
const stableAttempt = { currentFingerprint: 'fixture-fingerprint-original', previousFingerprint: 'fixture-fingerprint-original',
  previousRequestId: 'fixture-request-original', sameRequestKeyRequired: true };
assert.deepEqual(JSON.parse(JSON.stringify(retry(stableAttempt))), {
  clientRequestId: 'fixture-request-original', clientRequestFingerprint: 'fixture-fingerprint-original', reused: true,
});
assert.throws(() => retry({ ...stableAttempt, currentFingerprint: 'changed' }), /VIDEO_RETRY_FINGERPRINT_MISMATCH_NOT_DISPATCHED/u);
assert.throws(() => retry({ ...stableAttempt, previousRequestId: '' }), /VIDEO_RETRY_ORIGINAL_REQUEST_ID_REQUIRED_NOT_DISPATCHED/u);
const attemptScope = context({ card: { ...originalCard(), videoSameRequestKeyRequired: true },
  videoClientRequestFingerprint: 'fixture-fingerprint-original', videoClientAttemptScope: 'fixture-scope',
  resolveStoryboardVideoSameKeyRetryAttempt: retry,
  resolveBrowserClientAttempt() { throw new Error('SAME_KEY_RETRY_MUST_NOT_FALL_BACK_TO_A_NEW_ATTEMPT'); },
});
const actualAttemptSource = `(${productionInitializer(storyboardAst, 'videoClientAttempt').getText(storyboardAst)});`;
assert.deepEqual(JSON.parse(JSON.stringify(evaluate(actualAttemptSource, attemptScope))), {
  clientRequestId: 'fixture-request-original', clientRequestFingerprint: 'fixture-fingerprint-original', reused: true,
}, 'actual submit path uses the same-key helper before the ordinary attempt resolver');
attemptScope.videoClientRequestFingerprint = 'changed';
assert.throws(() => evaluate(actualAttemptSource, attemptScope), /VIDEO_RETRY_FINGERPRINT_MISMATCH_NOT_DISPATCHED/u);
behaviorChecks.push('manual retry reuses original identity and rejects changed payload or missing identity');

function workspaceEditor({ ids, lost = false, mode = 'manage', publicIds = ids }) {
  const catalogRows = values => values.map((id,order)=>({id, publicId:id, name:id, assigned:true, visibleNow:true, order}));
  const original = { id: 'storyboard-video', kind: 'video', models: catalogRows(['card-a','card-b']) };
  const requests = [];
  const errors = [];
  const notices = [];
  const update = name => value => { scope[name] = typeof value === 'function' ? value(scope[name]) : value; };
  const published = [];
  const scope = context({ canManage: true, token: 'fixture-session', currentOrderSaveState: 'dirty',
    published, notifyWorkspaceUpdate: topic => published.push(topic),
    surfaceId: 'storyboard-video', currentSurface: original, orderBases: { current: {} }, AbortSignal,
    workspaceCatalogReadbackSource: surface => surface === 'storyboard-video',
    loading: false, mutating: false, saving: { current: false }, catalogRead: { current: 0 },
    catalog: { surfaces:[original], publication: { status: 'published', version: 117 } },
    draftOrders: { 'video-page': ['other-b', 'other-a'] }, orderSaveStates: { 'video-page': 'dirty' },
    setDraftOrders: update('draftOrders'), setOrderSaveStates: update('orderSaveStates'),
    setPending: update('pending'), setPickerOpen: update('pickerOpen'), pickerOpen: true,
    setNotice: message => notices.push(message), setError: message => errors.push(message),
    messageOf: cause => cause.message, responseJson: response => response.json(),
    async fetch(url, options) {
      if(url === '/api/admin/workspace-models?readback=storyboard-video'){
        requests.push({url, method:'GET', cache:options.cache});
        if(!publicIds) throw new Error('directory unavailable');
        return {json:async()=>({models:publicIds.map(id=>({id,displayName:id,selectable:true}))})};
      }
      requests.push({ url, method: options.method, body: JSON.parse(options.body), cache: options.cache });
      if (lost) throw new Error('lost acknowledgement');
      return { json: async () => ({ published: true }) };
    },
    async load(silent) {
      requests.push({ silent });
      return ids && { access: { mode }, surfaces: [{ id: 'storyboard-video', models: catalogRows(ids) }] };
    },
  });
  const readbackAst=parse(read('src/lib/workspace-catalog-readback.ts'),'workspace-catalog-readback.ts');
  scope.compareWorkspaceDirectory = evaluate('(' + productionFunction(readbackAst, 'compareWorkspaceDirectory') + ')',scope);
  scope.editMatchesCatalog = evaluate('(' + productionFunction(workspaceAst, 'editMatchesCatalog') + ')', scope);
  for (const name of ['saveEdit', 'stageOrder', 'saveCurrentOrder', 'toggleAssignment']) {
    scope[name] = evaluate('(' + callback(workspaceAst, name) + ')', scope);
  }
  return { scope, requests, errors, notices };
}

function assertSingleSave(requests, edit, verified) {
  assert.deepEqual(requests, [
    { url: '/api/admin/workspace-models', method: 'POST', cache: 'no-store',
      body: { ...edit, kind: 'video', surface: 'storyboard-video', applyImmediately: true, expectedVersion: 117 } },
    { silent: true },
    ...(verified?[{url:'/api/admin/workspace-models?readback=storyboard-video',method:'GET',cache:'no-store'}]:[]),
  ]);
}

for (const mismatch of [false, true]) {
  const { scope, requests, errors } = workspaceEditor({ ids: mismatch ? ['card-a','card-b'] : ['card-b','card-a'] });
  scope.stageOrder([{ id: 'card-b' }, { id: 'card-a' }]);
  assert.equal(requests.length, 0);
  await scope.saveCurrentOrder();
  assertSingleSave(requests, { action: 'reorder', modelIds: ['card-b', 'card-a'] }, !mismatch);
  assert.deepEqual(Array.from(scope.draftOrders['video-page']), ['other-b', 'other-a']);
  assert.equal(scope.orderSaveStates['video-page'], 'dirty');
  assert.equal(scope.orderSaveStates['storyboard-video'], mismatch ? 'failed' : 'saved');
  assert.deepEqual(scope.published, mismatch ? [] : ['video']);
  assert.equal(Boolean(scope.draftOrders['storyboard-video']), mismatch);
  if (mismatch) assert.ok(errors.some(message => message.includes('模型列表已变化')));
}
behaviorChecks.push('one explicit order write, silent readback and isolated drafts on mismatch');

for (const enabled of [true, false]) {
  const expected = enabled ? ['card-a','card-b'] : ['card-a'];
  for (const fixture of [
    { ids: expected, success: true }, { ids: expected, lost: true, success: true },
    { ids: enabled ? ['card-a'] : ['card-a','card-b'], lost: true, success: false },
    { ids: expected, mode: 'read', success: false }, { ids: null, success: false },
  ]) {
    const { scope, requests, errors, notices } = workspaceEditor(fixture);
    const model = { id: 'card-b', name: 'B', kind: 'video' };
    const first = scope.toggleAssignment(model, enabled);
    assert.equal(scope.pending.enabled, enabled);
    await Promise.all([first, scope.toggleAssignment(model, enabled)]);
    assertSingleSave(requests, { action: 'assign', modelId: 'card-b', enabled },fixture.success);
    assert.equal(scope.pending, null);
    assert.equal(scope.saving.current, false);
    assert.equal(scope.pickerOpen, !(enabled && fixture.success));
    assert.equal(notices.some(Boolean), fixture.success);
    assert.deepEqual(scope.published, fixture.success ? ['video'] : []);
    assert.equal(errors.some(Boolean), !fixture.success);
  }
}
behaviorChecks.push('add and remove coalesce double clicks, reconcile lost replies and reject incomplete reads');

for(const publicIds of [['card-a','card-b'], null]){
  const {scope,requests,errors,notices}=workspaceEditor({ids:['card-b','card-a'],publicIds});
  scope.stageOrder([{id:'card-b'},{id:'card-a'}]);
  await scope.saveCurrentOrder();
  assertSingleSave(requests,{action:'reorder',modelIds:['card-b','card-a']},true);
  assert.equal(scope.orderSaveStates['storyboard-video'],'saved');
  assert.ok(errors.some(m=>m.includes('后台已保存')));
  assert.equal(notices.some(Boolean),false);
}
{
  const {scope,requests,errors}=workspaceEditor({ids:['card-b','card-a']});
  scope.stageOrder([{id:'card-b'},{id:'card-a'}]);
  scope.catalog.surfaces[0].models.push({id:'new',assigned:true});
  await scope.saveCurrentOrder();
  assert.equal(requests.length,0);
  assert.ok(errors.some(m=>m.includes('原模型列表或顺序已变化')));
  assert.ok(scope.draftOrders['storyboard-video']);
}
behaviorChecks.push('saved but divergent or unreadable public catalog, stale draft blocked without a write');
const stageStart = workspace.indexOf("const stageOrder");
const stageEnd = workspace.indexOf("const moveToIndex", stageStart);
assert.ok(stageStart >= 0 && stageEnd > stageStart, "WORKSPACE_LOCAL_ORDER_STAGE_REQUIRED");
const stageBody = workspace.slice(stageStart, stageEnd);
assert.doesNotMatch(stageBody, /fetch\(/u, "WORKSPACE_REORDER_MUST_NOT_WRITE_BEFORE_SAVE");
assert.match(stageBody, /setDraftOrders/u, "WORKSPACE_SURFACE_DRAFT_REQUIRED");
assert.match(stageBody, /\[targetSurface\]: "dirty"/u, "WORKSPACE_DIRTY_STATE_REQUIRED");

assert.match(workspace, /data-testid="workspace-model-order-save"/u, "WORKSPACE_EXPLICIT_SAVE_BUTTON_REQUIRED");
assert.match(workspace, /action: "reorder"[\s\S]*surface: targetSurface/u, "WORKSPACE_SURFACE_SCOPED_REORDER_REQUIRED");
assert.doesNotMatch(workspace, /PlatformConfigurationReleasePanel|workspace-model-releases|发布与版本|移除候选/u);
const server = read('src/lib/server/platform-configuration-compatibility.ts');
const editorServer = server.split('export async function saveWorkspaceModelMutation')[1];
assert.match(editorServer, /version !== expectedVersion[\s\S]*validateWorkspaceModelSnapshot[\s\S]*createPlatformConfigurationCandidate[\s\S]*previewPlatformConfigurationRelease[\s\S]*preview\.current\?\.releaseVersion[\s\S]*publishPlatformConfigurationRelease[\s\S]*discardPlatformConfigurationCandidate/u);

const runCommand = productionFunction(parse(server, 'compatibility.ts'), 'saveWorkspaceModelMutation');
for (const scenario of ['current', 'already-applied', 'stale-read', 'stale-preview', 'publish-failed', 'last-required']) {
  const calls = [];
  const scope = context({
    PlatformConfigurationError: class extends Error { constructor(code) { super(code); } },
    currentOrBootstrapWorkspace: async () => ({
      snapshot: { surfaces: { 'cover-studio': { assignedModelIds: scenario === 'already-applied' ? ['a'] :
        scenario === 'last-required' ? ['b'] : ['a', 'b'] } } },
      version: scenario === 'stale-read' ? 118 : 117, pool: {},
    }),
    applyWorkspaceModelCompatibilityMutation: () => ({ changed: true }),
    stableConfigurationJson: JSON.stringify,
    validateWorkspaceModelSnapshot: () => ({ ok: scenario !== 'last-required' }),
    createPlatformConfigurationCandidate: async () => { calls.push('created'); return { id: 'ours' }; },
    previewPlatformConfigurationRelease: async () => ({
      current: { releaseVersion: scenario === 'stale-preview' ? 118 : 117 }, previewSha256: 'digest',
    }),
    publishPlatformConfigurationRelease: async (_actor, _kind, id, hash) => {
      calls.push('publish ' + id + ' ' + hash);
      if (scenario === 'publish-failed') throw new Error('publish-failed');
    },
    discardPlatformConfigurationCandidate: async (_actor, _kind, id) => { calls.push('discard ' + id); },
  });
  const command = evaluate('(' + runCommand + ')', scope);
  const result = command({ actorId: 'actor', mutation: { action: 'assign', surface: 'cover-studio', modelId: 'b', enabled: false } }, 117);
  if (scenario.startsWith('stale-')) await assert.rejects(result, /WORKSPACE_CHANGED/u);
  else if (scenario === 'last-required') await assert.rejects(result, /WORKSPACE_LAST_MODEL/u);
  else if (scenario === 'publish-failed') await assert.rejects(result, /publish-failed/u);
  else await result;
  assert.deepEqual(calls, scenario === 'current' ? ['created', 'publish ours digest'] :
    scenario === 'stale-preview' ? ['created', 'discard ours'] :
    scenario === 'publish-failed' ? ['created', 'publish ours digest', 'discard ours'] : []);
}
behaviorChecks.push('server rejects concurrent edits, ignores duplicates and retires only its own unsuccessful candidate');

assert.match(requestStatus, /sameRequestKeyRequired: true/u, "VIDEO_RECONCILIATION_SAME_KEY_REQUIRED");
assert.match(requestStatus, /\.eq\('user_id', authorization\.user\.userId\)\.eq\('client_request_id', requestId\)/u, "VIDEO_RECONCILIATION_OWNER_SCOPE_REQUIRED");
assert.doesNotMatch(requestStatus, /generateVideo\(|generateVideoTask\(|from ['"]@\/lib\/video-adapter/u, "VIDEO_STATUS_LOOKUP_MUST_NOT_DISPATCH_PROVIDER");

const reconcileStart = storyboard.indexOf("const reconcileVideoRequest");
const reconcileEnd = storyboard.indexOf("useEffect(() => {", reconcileStart);
assert.ok(reconcileStart >= 0 && reconcileEnd > reconcileStart, "VIDEO_CLIENT_RECONCILIATION_REQUIRED");
const reconcileBody = storyboard.slice(reconcileStart, reconcileEnd);
assert.match(reconcileBody, /\/api\/video\/request-status/u, "VIDEO_REQUEST_STATUS_LOOKUP_REQUIRED");
assert.match(reconcileBody, /data\.found/u, "VIDEO_EXISTING_TASK_BIND_REQUIRED");
assert.match(reconcileBody, /data\.found === false && data\.canResubmit === true && data\.sameRequestKeyRequired === true/u, "VIDEO_CONFIRMED_NO_TASK_GATE_REQUIRED");
assert.doesNotMatch(reconcileBody, /generateVideo\(/u, "VIDEO_RECONCILIATION_MUST_NOT_AUTO_RESUBMIT");
assert.ok(behaviorChecks.includes('manual original-request refresh') && behaviorChecks.includes('explicit confirmed-no-task retry'),
  "VIDEO_MANUAL_REFRESH_AND_EXPLICIT_RETRY_BRANCHES_REQUIRED");
assert.ok(behaviorChecks.includes('manual retry reuses original identity and rejects changed payload or missing identity'),
  "VIDEO_RECOVERY_MUST_REUSE_STABLE_KEY");

assert.match(admin, /data-testid="admin-operation-toast"/u, "ADMIN_SAVE_FEEDBACK_REQUIRED");
assert.match(admin, /layoutStyles\.operationToast/u);
assert.match(read("src/app/admin/admin-layout.module.css"), /\.operationToast\s*\{[^}]*z-index:\s*260/u, "ADMIN_SAVE_FEEDBACK_MUST_CLEAR_MODAL_LAYER");
assert.match(admin, /aria-live=/u, "ADMIN_SAVE_FEEDBACK_ACCESSIBILITY_REQUIRED");

console.log(JSON.stringify({
  passed: true,
  networkCalls: 0,
  providerCalls: 0,
  walletCalls: 0,
  behaviorChecks,
  contracts: [
    "workspace order changes remain local until explicit save",
    "each workspace surface saves through validate preview publish and readback",
    "lost video responses reconcile by owned stable request id",
    "reconciliation never auto-resubmits a paid request",
    "confirmed missing tasks reuse the original idempotency key on explicit retry",
    "agent save feedback renders above the edit modal",
  ],
}, null, 2));
