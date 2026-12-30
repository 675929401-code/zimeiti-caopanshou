import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { tsImport } from 'tsx/esm/api';

// Run the actual component callbacks, draft serializer and browser
// attempt helper. Every HTTP, image/storage and browser effect is an in-memory
// fixture. No environment, real session, database or provider is reachable.
const componentPath = 'src/components/storyboard-workbench.tsx';
const componentSource = readFileSync(componentPath, 'utf8');
const tree = ts.createSourceFile(componentPath, componentSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const transpile = (source) => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const clone = (value) => JSON.parse(JSON.stringify(value));
const hash = (value) => createHash('sha256').update(value).digest('hex');

function callback(name) {
  let found;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      const value = node.initializer;
      const candidate = value && ts.isCallExpression(value) ? value.arguments[0] : value;
      if (candidate && ts.isArrowFunction(candidate)) found = candidate;
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(found, `actual ${name} callback must exist`);
  return found.getText(tree);
}

const helperNames = [
  'isWorkbenchRatio', 'stableImageRequestDigest', 'effectiveImageRatio', 'supportedImageRatios',
  'batchSettings', 'batchCardInput', 'assertBatchSnapshotCurrent', 'assertBatchAuthorization',
  'pendingShotImageNotice', 'storyboardImageSubmissionInput', 'imageAttemptNeedsResolution', 'isCompletedInlineImageReceipt',
  'hasValidatedImage', 'storyboardGeneratedReceiptFields', 'storyboardInlineReceiptFields',
  'isActiveVideoStatus', 'publicModelName', 'modelChannelCode', 'storyboardImageModelName',
  'storyboardImageModelSelectionIssue',
  'preferredStoryboardImageResolution', 'effectiveImageResolution',
  'storyboardImageFingerprintPayload', 'isStoryboardImageRequestSnapshot',
  'deriveStoryboardImageTraceId',
];
const helpers = tree.statements.filter((node) => (
  ts.isFunctionDeclaration(node) && helperNames.includes(node.name?.text)
) || (ts.isClassDeclaration(node) && node.name?.text === 'RetryableImageFileError'))
  .map((node) => node.getText(tree).replace(/^export\s/u, '')).join('\n');
const constantNames = ['WORKBENCH_RATIOS', 'MAX_REFERENCES', 'STRICT_GPT_IMAGE_PUBLIC_ID'];
const constants = tree.statements.filter(ts.isVariableStatement)
  .flatMap((node) => node.declarationList.declarations)
  .filter((node) => constantNames.includes(node.name.getText(tree)))
  .map((node) => `const ${node.getText(tree)};`).join('\n');
assert.equal(constantNames.length, (constants.match(/const /gu) || []).length);

function storageFixture(seed = []) {
  const entries = new Map(seed);
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: (key) => entries.delete(key),
  };
}

function actualModule(filename, globals = {}) {
  const compiledModule = { exports: {} };
  const forbidden = () => { throw new Error('fixture cannot import runtime services or use the network'); };
  runInNewContext(transpile(readFileSync(filename, 'utf8')), {
    module: compiledModule, exports: compiledModule.exports, require: forbidden, fetch: forbidden,
    crypto: webcrypto, TextEncoder, URL, ...globals,
  }, { filename });
  return compiledModule.exports;
}

// Import pure contracts with their transitive schemas; never load the page,
// route or service clients. The browser-attempt module still runs in its own VM.
const library = name => tsImport('../src/lib/' + name + '.ts', import.meta.url);
const contracts = Object.assign({}, ...await Promise.all([
  'image-model-capabilities', 'image-output-contract', 'storyboard-workspace-access',
  'storyboard-image-result-state', 'storyboard-chain-contract', 'storyboard-board-export',
  'storyboard-smart-continuity', 'storyboard-visual-asset-binding', 'storyboard-visual-asset-submission',
  'storyboard-image-failure-presentation', 'storyboard-continuous-production',
  'generated-image-client-delivery', 'generated-media-delivery', 'generated-image-reference',
].map(library)));
const persistence = await library('storyboard-local-persistence');
const normalModel = {
  id: 'fixture-nano-model', name: 'Nano Banana 2', family: 'gemini',
  supports_reference_input: true, max_reference_images: 3,
  resolution_options: ['1K', '2K', '4K'], default_resolution: '2K',
  available: true, priceReady: true, generationReady: true,
};

function fixture(options = {}) {
  const storage = options.storage || storageFixture();
  const probe = { requests: [], inspections: [], patches: [], notices: [], delays: [], saves: [], serialized: '' };
  const faults = { decode: [], ...options.faults };
  const runRef = { current: options.run ? clone(options.run) : {
    id: 'fixture-storyboard-run', title: 'Offline fixture', createdAt: 1, updatedAt: 1,
    ratio: '16:9', imageResolution: '2K', imageModelId: normalModel.id,
    videoModelId: '', videoResolution: '720p', videoDuration: 10,
    cards: [{ id: 'fixture-shot', order: 1, narration: '', imagePrompt: 'A simple blue cube.',
      videoPrompt: '', referenceImageUrls: [], imageStatus: 'idle', videoStatus: 'idle' }],
  } };
  const imageSubmissionsRef = { current: new Set() };
  const browser = { localStorage: storage, confirm: text => {
    assert.match(text, /重新生成分段.*分镜图[\s\S]*本次报价/u);
    probe.confirmations = (probe.confirmations || 0) + 1;
    return Boolean(probe.approveNewImage);
  } };
  const attempts = actualModule('src/lib/browser-client-attempt.ts', { window: browser });
  const globals = {
    exports: {}, crypto: webcrypto, TextEncoder, URL, Error, window: browser,
    // The callback only needs the timeout signal. No timer or real fetch starts.
    AbortSignal: { timeout: () => undefined },
    ...contracts, ...attempts,
    boardExportCacheRef: { current: new Map() },
    originalBoardBlobsRef: { current: new Map([['blob:first', {
      owner: options.wrongOwner ? 'other' : 'fixture-user\0offline-fixture-only', runId: 'fixture-storyboard-run',
      cardId: 'first-shot', recordId: 'a'.repeat(64), blob: new Blob(['img'], { type: 'image/png' }),
    }]]) },
    saveStoryboardBoardOriginal: input => contracts.saveStoryboardBoardOriginal({ ...input, request: async (url, init) => {
      assert.equal(url, '/api/image-workbench/persist');
      const body = JSON.parse(init.body);
      assert.equal(body.storyboardOriginal.cardId, 'first-shot');
      assert.equal(body.url, 'data:image/png;base64,aW1n');
      return Response.json({ assetId: 'prev-asset', key: 'prev.png' }, { status: options.rejectBinding ? 409 : 200 });
    } }),
    userId: 'fixture-user', contextReadyRef: { current: true }, navigationRef: { current: false },
    view: 'workbench', imageDownloadOwnerRef: { current: 'fixture-user\0offline-fixture-only' },
    imageSubmissionOperationsRef: { current: new Map() }, boardExportLocksRef: { current: new Set() },
    batchAuthorizationRef: { current: null }, visualAssetMutationRef: { current: false },
    ensureInitialReferencesAdopted: async () => true,
    verifyPlannedDirectorReferences: async () => () => {},
    validateStoryboardNarrationCapacity: () => ({ ok: true }), resolveVisualAssetUrls: async () => options.roleUrls || [],
    runRef, imageSubmissionsRef, submittedRunIdsRef: { current: new Set() },
    scopeMountedRef: { current: true },
    imageModels: [normalModel, { ...normalModel, id: 'fixture-other-model' }],
    token: 'offline-fixture-only',
    inferStoryboardNarration: () => '', archiveRunSnapshot() {}, storyboardImagePrice: () => 0.25,
    createStoryboardPersistenceSnapshot: persistence.createStoryboardPersistenceSnapshot,
    saveStoryboardProject: async snapshot => {
      probe.saves.push(clone(snapshot));
      probe.serialized = JSON.stringify(snapshot);
      return options.saveFailure !== true;
    },
    inspectStoryboardImageAttempt: async card => {
      probe.inspections.push(card.imageClientRequestId);
      return options.status ?? { state: 'provider_completed_pending_delivery', canRecover: true };
    },
    readOwnedStoryboardImage: async () => {
      if (!options.restored) throw new Error('fixture has no completed asset');
      return options.restored;
    },
    setNotice: (message) => probe.notices.push(message),
    setRun: (update) => {
      // Preserve React's immutable state semantics. generateImage holds the
      // pre-patch card, including its previous terminal state.
      runRef.current = typeof update === 'function' ? update(runRef.current) : update;
      probe.patches.push(clone(runRef.current.cards[0]));
      probe.serialized = JSON.stringify(persistence.createStoryboardPersistenceSnapshot(runRef.current));
    },
    delay: async (ms) => { probe.delays.push(ms); },
    fetch: async (url, init) => {
      if (url.startsWith('/api/media-history/content?recordId=')) {
        assert.ok(init.headers.Authorization);
        return new Response('img',{ status: options.expired ? 410 : 200, headers: { 'Content-Type':'image/png' } });
      }
      assert.equal(url, '/api/image/generate');
      assert.equal(init.method, 'POST');
      const body = JSON.parse(init.body);
      probe.requests.push(body);
      assert.ok(probe.saves.length > 0, 'project save is attempted before image provider dispatch');
      assert.equal(runRef.current.cards.find(card => card.id === 'fixture-shot').imageClientRequestId, body.clientIdempotencyKey,
        'the key is saved on the card before API submission');
      assert.ok(JSON.parse(probe.serialized).cards.find(card => card.id === 'fixture-shot').imageClientRequestFingerprint,
        'the actual draft serializer retains the fingerprint before API submission');
      if (options.beforeReply) await options.beforeReply();
      return { ok: true, json: async () => ({ cashCharged: 0.25, images: [options.legacyResult
        ? { url: 'https://fixture.invalid/completed-image.png' }
        : {
            url: 'https://fixture.invalid/completed-image.png',
            assetId: 'fixture-generated-asset', storageKey: 'images/generated/fixture.png',
            width: 1920, height: 1080,
          }] }) };
    },
    browserImageReady: async () => {
      if (faults.decode.shift()) throw new Error('offline decode failure');
      if (runRef.current.ratio === '9:16') return { width: 1080, height: 1920 };
      if (runRef.current.ratio === '1:1') return { width: 1024, height: 1024 };
      return { width: 1920, height: 1080 };
    },
  };
  runInNewContext(transpile(`${constants}\n${helpers}\n`
    + `const patchCard = ${callback('patchCard')};\nconst generateImage = ${callback('generateImage')};\n`
    + 'Object.assign(exports, { generateImage, stableImageRequestDigest, RetryableImageFileError, STRICT_GPT_IMAGE_PUBLIC_ID });'), globals);
  if (options.strict) {
    runRef.current.imageModelId = globals.exports.STRICT_GPT_IMAGE_PUBLIC_ID;
    globals.imageModels.push({ ...normalModel, id: runRef.current.imageModelId, family: 'gpt' });
  }
  return {
    probe, attempts, imageSubmissionsRef,
    send: () => globals.exports.generateImage('fixture-shot'),
    card: () => runRef.current.cards[0],
    saved: () => JSON.parse(probe.serialized),
    scope: () => `storyboard-image:${runRef.current.id}:fixture-shot`,
  };
}

let groups = 0;
// Exercise the actual generation callback and serializer with both a role and a prior shot.
{
  const role = 'https://fixture.invalid/actor.png', previous = 'https://fixture.invalid/prev.png';
  const parent = { id: 'first-shot', order: 1, imagePrompt: '厨房', sceneId: 'kitchen', imageStatus: 'done',
    imageUrl: previous, imageAssetId: 'prev-asset', imageStorageKey: 'prev.png', imageRecordId: 'a'.repeat(64),
    imageValidatedAt: 10, videoPrompt: '', videoStatus: 'idle', referenceImageUrls: [] };
  const follower = { id: 'fixture-shot', order: 2, sceneId: 'kitchen', narration: '', imagePrompt: '承接上一镜，端起盘子',
    videoPrompt: '', referenceImageUrls: [role], imageStatus: 'idle', videoStatus: 'idle',
    visualAssetSelectionMode: 'project', visualAssetRefsMode: 'explicit', visualAssetRefs: [
      { assetId: 'wife', role: 'character', referenceKinds: ['identity'], ownedReferenceUrl: role, boundReferenceUrl: role },
    ] };
  const run = { id: 'fixture-storyboard-run', title: 'Offline', createdAt: 10, updatedAt: 10, smartContinuity: true,
    ratio: '16:9', imageResolution: '2K', imageModelId: normalModel.id, videoModelId: '', videoResolution: '720p',
    videoDuration: 10, cards: [parent, follower], executionMode: 'reference',
    visualAssetPlan: { mode: 'selected', generationPolicy: { initialRequiredAssetIds: ['wife'] }, defaultAssetIds: ['wife'],
      assets: [{ id: 'wife', role: 'character', name: '妻子', identityLock: '短发',
        referencePrompts: [{ kind: 'identity', purpose: '保持角色外貌', prompt: '角色图' }],
        source: { kind: 'uploaded-image', assetId: 'asset-wife', storageKey: 'actor.png' } }] } };
  const make = () => fixture({ run, restored: { url: previous },
    roleUrls: [{ assetId: 'asset-wife', previewUrl: role, storageKey: 'actor.png' }] });
  const combined = make();
  await combined.send();
  assert.equal(combined.probe.requests.length, 1, JSON.stringify(combined.probe.notices));
  const body = combined.probe.requests[0];
  assert.deepEqual(body.referenceImageUrls, [role, previous]);
  assert.match(body.prompt, /第1张用于保持角色/);
  assert.match(body.prompt, /第2张是上一段/);
  assert.equal(body.referenceUsage, 'general');
  assert.equal(combined.saved().cards[1].imageRequestSnapshot.continuityRecordId, parent.imageRecordId);
  assert.deepEqual(combined.saved().cards[1].referenceImageUrls, [role]);
  // Verify both sources against the real board exporter with transport replaced.
  Object.assign(parent,{imageWidth:1920,imageHeight:1080,imageUrl:'blob:first',imageDeliveryMode:'inline_ephemeral',
    imageAssetId:undefined,imageStorageKey:undefined});
  const originalCase=async (extra,expected)=>{
    const flow=fixture({run,restored:{assetId:'prev-asset',storageKey:'prev.png',url:previous,width:1920,height:1080},
      roleUrls:[{assetId:'asset-wife',previewUrl:role,storageKey:'actor.png'}],...extra});
    await flow.send();
    assert.equal(flow.probe.requests.length,expected,JSON.stringify(flow.probe.notices));
    if(expected) {
      assert.deepEqual(flow.probe.requests[0].referenceImageUrls,[role,previous]);
      assert(!JSON.stringify(flow.saved()).includes('base64,aW1n'));
    }
  };
  await originalCase({},1);
  await originalCase({wrongOwner:true},0);
  await originalCase({rejectBinding:true},0);
  Object.assign(parent,{imageUrl:'/api/media-history/content?recordId='+parent.imageRecordId,imageDeliveryMode:'provider_url',
    imageRef:{schema:'generated_image_ref.v1',recordId:parent.imageRecordId}});
  await originalCase({},1);
  await originalCase({expired:true},0);
  groups++;
  parent.imageStatus = 'failed';
  const waiting = make();
  await waiting.send();
  assert.equal(waiting.probe.requests.length, 0);
  follower.sceneId = 'office';
  const cut = make();
  await cut.send();
  assert.equal(cut.probe.requests.length, 1);
  assert.deepEqual(cut.probe.requests[0].referenceImageUrls, [role]);
  assert.equal(cut.probe.requests[0].referenceUsage, 'character-identity');
  groups++;
}
const failed = fixture({ legacyResult: true, faults: { decode: [true, true] } });
assert.equal(await failed.send(), null);
assert.equal(failed.probe.requests.length, 1, JSON.stringify(failed.probe.notices));
assert.equal(failed.card().imageRecoveryReady, true, JSON.stringify(failed.card()));

const first = failed.probe.requests[0];
assert.equal(first.noRetry, true);
assert.equal(first.strictSingleSubmit, true);
assert.equal(first.resumeDeliveryOnly, false);
assert.match(first.clientIdempotencyKey, /^imgkey_[0-9a-f]{64}$/);
assert.equal(first.clientTraceId, first.clientIdempotencyKey.replace('imgkey_', 'imgtrace_'));
assert.equal(failed.imageSubmissionsRef.current.size, 0);
assert.deepEqual(failed.probe.inspections, [first.clientIdempotencyKey]);
assert.equal(failed.attempts.readBrowserClientAttempt(failed.scope()), null);
groups++;

// Explicit recovery may request delivery again but must not generate again.
assert.equal(await failed.send(), null);
assert.deepEqual(failed.probe.requests, [first, { ...first, resumeDeliveryOnly: true }]);
const saved = failed.saved();
assert.equal(saved.cards[0].imageClientRequestId, first.clientIdempotencyKey);
assert.equal(saved.cards[0].imageClientRequestFingerprint, failed.card().imageClientRequestFingerprint);
groups++;

const reloaded = fixture({ run: saved });
assert.ok(await reloaded.send(), JSON.stringify(reloaded.probe.notices));
assert.deepEqual(reloaded.probe.requests, [{ ...first, resumeDeliveryOnly: true }]);
assert.equal(reloaded.card().imageStatus, 'done');
assert.equal(reloaded.card().imageAssetId, 'fixture-generated-asset');
assert.equal(reloaded.card().imageStorageKey, 'images/generated/fixture.png');
assert.equal(reloaded.card().imagePriceCharged, 0.25);
assert.equal(reloaded.probe.confirmations, undefined, 'delivery recovery must not prompt for another purchase');
groups++;

assert.equal(await reloaded.send(), null);
assert.equal(reloaded.probe.confirmations, 1);
assert.equal(reloaded.probe.requests.length, 1, 'cancelling a remake must keep the original delivery');
assert.equal(reloaded.card().imageAssetId, 'fixture-generated-asset');
reloaded.probe.approveNewImage = true;
assert.ok(await reloaded.send(), JSON.stringify(reloaded.probe.notices));
assert.equal(reloaded.probe.confirmations, 2);
assert.notEqual(reloaded.probe.requests[1].clientIdempotencyKey, first.clientIdempotencyKey);
assert.equal(reloaded.probe.requests[1].resumeDeliveryOnly, false);
assert.equal(reloaded.card().imageAttemptOrdinal, 2);
groups++;

for (const change of ['prompt', 'modelId', 'aspectRatio', 'resolution', 'referenceImageUrls']) {
  const altered = clone(saved);
  const snapshot = altered.cards[0].imageRequestSnapshot;
  snapshot[change] = { prompt: 'Another scene', modelId: 'fixture-other-model', aspectRatio: '9:16',
    resolution: '4K', referenceImageUrls: ['https://fixture.invalid/reference.png'] }[change];
  const invalid = fixture({ run: altered });
  assert.equal(await invalid.send(), null);
  assert.equal(invalid.probe.requests.length, 0, change);
  assert.equal(invalid.card().imageRetryBlocked, true, change);
  assert.equal(invalid.card().imageClientRequestId, first.clientIdempotencyKey);
}
groups++;

const restored = { url: 'https://fixture.invalid/renewed.png', assetId: 'owned',
  storageKey: 'images/owned.png', width: 1920, height: 1080 };
const ready = fixture({ run: saved, status: { state: 'completed', assetId: restored.assetId }, restored });
assert.ok(await ready.send());
assert.equal(ready.card().imageUrl, restored.url);
assert.equal(ready.probe.requests.length, 0);
assert.equal(ready.probe.saves.length, 0);
groups++;

for (const state of ['processing', 'failed_unknown']) {
  const pending = fixture({ run: saved, status: { state } });
  assert.equal(await pending.send(), null);
  assert.equal(await pending.send(), null);
  assert.equal(pending.probe.requests.length, 0);
  assert.equal(pending.card().imageRetryBlocked, true);
}
groups++;

const unsaved = fixture({ saveFailure: true });
assert.equal(await unsaved.send(), null);
assert.equal(unsaved.probe.saves.length, 1);
assert.equal(unsaved.probe.requests.length, 0);
assert.equal(unsaved.card().imageClientRequestId, undefined);
assert.equal(unsaved.imageSubmissionsRef.current.size, 0);
groups++;

const strict = fixture({ strict: true, legacyResult: true, faults: { decode: [true] } });
assert.equal(await strict.send(), null);
assert.equal(strict.probe.requests.length, 1);
assert.equal(strict.probe.requests[0].strictSingleSubmit, true);
assert.equal(strict.probe.delays.length, 0);
assert.equal(strict.card().imageRecoveryReady, true);
groups++;

const started = Promise.withResolvers();
const release = Promise.withResolvers();
const concurrent = fixture({ beforeReply: () => { started.resolve(); return release.promise; } });
const sending = concurrent.send();
await Promise.race([started.promise, sending.then(() => assert.fail('Dispatch never started'))]);
assert.equal(await concurrent.send(), null);
release.resolve();
assert.ok(await sending);
assert.equal(concurrent.probe.requests.length, 1);
assert.equal(concurrent.imageSubmissionsRef.current.size, 0);
groups++;

const direct = fixture({ faults: { decode: [true] }, restored });
assert.ok(await direct.send());
assert.equal(direct.probe.requests.length, 1);
assert.equal(direct.card().imageUrl, restored.url);
groups++;

console.log(JSON.stringify({ passed: true, dynamicGroups: groups, parameterChangeCases: 5,
  componentSha256: hash(componentSource), providerRequests: 0, realNetworkRequests: 0, realDatabaseWrites: 0 }));
