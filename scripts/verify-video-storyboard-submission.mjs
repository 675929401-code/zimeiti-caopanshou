import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as videoCatalog from '../src/lib/video-page-catalog.ts';
import * as timing from '../src/lib/video-model-capabilities.ts';
import * as inputs from '../src/lib/ai-video-page-capabilities.ts';
import * as contract from '../src/lib/video-input-contract.ts';
import * as selection from '../src/lib/storyboard-video-model-selection.ts';
import { hasHistoryContent } from '../src/lib/storyboard-history-export.ts';
import { storyboardVideoPromptViolation } from '../src/lib/storyboard-single-frame-video-prompt.ts';
import { StoryboardVideoBatch, planIndependentVideos, channelPauseMessage } from '../src/lib/storyboard-video-batch.ts';
import { getImageModelCapabilities } from '../src/lib/image-model-capabilities.ts';
import { isPublicVideoAssetUrl } from '../src/lib/video-public-url.ts';
import { requiresVideoTaskTracking, persistVideoTaskCheckpoint, finishVideoTaskCheckpoint } from '../src/lib/video-task-checkpoint.ts';

import { storyboardSubmitGlobals } from './storyboard-submit-fixture.mjs';
import * as modelStatus from '../src/lib/video-model-public-status.ts';
import { readVideoDurationBehavior } from '../src/lib/video-duration-behavior.ts';
import { parsePublicImageResolutionPrices } from '../src/lib/image-resolution-pricing.ts';
import { getVideoMediaUnavailable, videoCompletedDeliveryPatch } from '../src/lib/video-media-availability.ts';
import { videoGenerateAudioForSubmission } from '../src/lib/video-generate-audio-state.ts';
import { parseGeneratedImageReferenceUri } from '../src/lib/generated-image-reference.ts';
import { videoWorkflowImageRequestFields } from '../src/lib/video-workflow-draft.ts';
import { videoSubmissionConfirmationSignal } from '../src/lib/video-task-progress.ts';
import { evaluateWorkspaceModelCompatibility } from '../src/lib/workspace-model-policy.ts';
const asset = 'https://fixture.example.invalid/reference.png';
const parse = (filename) => ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, filename.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const baseGlobals = { ...videoCatalog, ...timing, ...inputs, ...modelStatus, readVideoDurationBehavior, parsePublicImageResolutionPrices, getVideoMediaUnavailable, videoGenerateAudioForSubmission, ...contract, ...selection, getImageModelCapabilities, isPublicVideoAssetUrl, exports: {}, URL, URLSearchParams, AbortController, AbortSignal, DOMException, TextEncoder, Error, TypeError, crypto: webcrypto };

function declarations(tree, names) {
  return tree.statements.filter((node) => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)).map((node) => node.getText(tree).replace(/^export\s/u, '')).join('\n');
}
function callback(tree, name) {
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
  assert.ok(found, `actual ${name} handler`);
  return found.getText(tree);
}

// Execute the real POST input contract without wallet, storage or dispatch.
// Authentication and the operator gate are covered in verify-video-route-submit-integration.
const backendTree = parse('src/app/api/video/generate/route.ts');
const post = backendTree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'POST');
const statements = post.body.statements.find(ts.isTryStatement).tryBlock.statements;
const start = statements.findIndex(n => ts.isVariableStatement(n) && n.declarationList.declarations[0].name.getText(backendTree) === 'inputContract');
assert.ok(start >= 0 && ts.isIfStatement(statements[start + 2]) && statements[start + 2].expression.getText(backendTree) === 'inputViolation');
const gate = statements.slice(start, start + 3).map(n => n.getText(backendTree)).join('\n');
function inputRequest(selectedModel, body) {
  const context = { ...baseGlobals, selectedModel, trimmedPrompt: body.prompt?.trim() ?? '',
    image_url: body.image_url, last_frame_url: body.last_frame_url, reference_image_url: body.reference_image_url,
    referenceImageUrls: body.reference_image_urls ?? [], referenceAudioUrls: body.reference_audio_urls ?? [],
    audio_url: body.audio_url, source_video_url: body.source_video_url,
    NextResponse: { json: (data, init) => Response.json(data, init) } };
  return runInNewContext(transpile("(() => {\n" + gate + "\nreturn NextResponse.json({accepted:true}); })()"), context);
}
function rawModel(config = {}) {
  return { id: 'fixture-model', supports_image_input: false, requires_image: false, is_active: true, api_protocol_config: { supports_prompt: true, workflow_input_mode: 'text', ...config } };
}
function dto(row, overrides = {}) {
  const input = contract.getVideoInputContract(row);
  return { id: row.id, displayName: 'Synthetic video', publicPrice: 1, capabilities: {
    ...input, workflowInputMode: input.mode, supportsImageInput: row.supports_image_input, requiresImage: row.requires_image,
    available: true, availabilityMessage: '', durationMode: 'fixed', defaultDuration: 5, minDuration: 5, maxDuration: 5, nativeDurations: [5],
    resolutionOptions: ['720p'], defaultResolution: '720p', resolutionPrices: ['720p=1'], aspectRatios: ['16:9'], workspaceSurfaces: ['ai-video', 'storyboard'], ...overrides,
  } };
}
const pageTree = parse('src/app/video/page.tsx');
const pageHelpers = declarations(pageTree, ['normalizePublicVideoModel', 'submittedBusinessTaskId', 'videoCacheSubmissionBinding', 'videoPageQuotedChargeFen', 'taskImageInputs', 'videoClientAttemptScope', 'isActiveVideoTaskStatus']);
async function runPage(row, taskPatch = {}, options = {}) {
  const probe = { requests: [], notices: [], states: [], cleared: [] };
  const saved = new Map();
  let tasks = [{ localId: 1, cardIndex: 1, batchId: 'synthetic-batch', batchTopic: 'fixture', status: 'idle', prompt: '合成视频任务', negativePrompt: '', firstFrameUrl: '', lastFrameUrl: '', referenceImageUrl: '', referenceImageUrls: [], referenceAudioUrls: [], sourceVideoUrl: '', taskId: '', ...taskPatch }];
  const globals = { ...baseGlobals,
    tasks, parseGeneratedImageReferenceUri, videoWorkflowImageRequestFields, videoSubmissionConfirmationSignal, refreshHistoryFirstPage() {}, tokenChargeConsent: null, selectedAspectRatio: { value: '16:9' }, selectedModelId: row.id, selectedResolution: '720p', aspectRatio: { value: '16:9' }, duration: 5,
    modelsLoading: false, taskHeading: task => "任务" + task.cardIndex, tasksRef: { get current() { return tasks; } }, submissionLocksRef: { current: new Set() }, trackingStorageError: '',
    requiresVideoTaskTracking, persistVideoTaskCheckpoint, finishVideoTaskCheckpoint,
    localStorage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) },
    identity: { userId: 'synthetic-user' },
    auth: options.anonymous ? null : { token: 'offline-fixture-only' },
    setTasks: (update) => { tasks = update(tasks); probe.states.push(tasks); },
    toast: { error: (message) => probe.notices.push(message), info: (message) => probe.notices.push(message), success() {} },
    buildClientRequestFingerprint: async () => 'fixture-fingerprint', resolveBrowserClientAttempt: () => ({ clientRequestId: 'fixture-request-id' }), clearBrowserClientAttempt: (...args) => probe.cleared.push(args),
    cancelledRef: { current: new Set(taskPatch.status === 'cancelled' ? [1] : []) }, videoDraftKey: 'fixture-draft',
    videoCompletedDeliveryPatch,
    latestStoryboardHandoffRef: { current: null }, writeVideoPageDraft() {}, sseRefs: { current: new Map() }, syncTaskToConversation() {}, loadHistory() {},
    isAmbiguousAutodlH3SubmissionStatus: (status) => status >= 500, reportVideoSubmitFailed() {}, classifyVideoError: String,
    fetch: async (url, init) => {
      assert.equal(url, '/api/video/generate');
      const body = JSON.parse(init.body);
      probe.requests.push({ body, headers: init.headers });
      const validated = await inputRequest(row, body);
      if (!validated.ok) return validated;
      if (options.response) return Response.json(options.response.body, { status: options.response.status });
      return Response.json({ task_id: 'synthetic-task', model_id: row.id, status: 'queued' });
    },
  };
  runInNewContext(transpile(`${pageHelpers}\nexports.model = normalizePublicVideoModel(${JSON.stringify(dto(row, options.capabilities))});`), globals);
  globals.models = options.missingModel ? [] : [globals.exports.model];
  globals.selectedModel = globals.exports.model;
  const generate = runInNewContext(transpile(`const submitVideoTask = ${callback(pageTree, 'submitVideoTask')}; const generate = ${callback(pageTree, 'generate')}; generate;`), globals);
  await generate(1);
  probe.finalTask = tasks[0];
  return probe;
}

const boardTree = parse('src/components/storyboard-workbench.tsx');
const boardHelpers = declarations(boardTree, ['firstText', 'firstNumber', 'firstOptionalNumber', 'firstOptionalBoolean', 'firstBoolean', 'stringList', 'numberList', 'isWorkbenchRatio', 'normalizeVideoModel', 'normalizeImageFamily', 'normalizeImageModel', 'isStoryboardVideoModel']);
function boardModel(input) {
  const globals = { ...baseGlobals, WORKBENCH_RATIOS: ['16:9', '9:16', '1:1', '4:3', '3:4'] };
  runInNewContext(transpile(`${boardHelpers}\nexports.model = normalizeVideoModel(${JSON.stringify(input)}); exports.image = normalizeImageModel; exports.inSurface = isStoryboardVideoModel;`), globals);
  return globals.exports;
}
async function runBoard(row, overrides = {}, cardPatch = {}, options = {}) {
  const model = boardModel(dto(row, overrides)).model;
  const probe = { requests: [], notices: [], patches: [], assetWrites: 0 };
  const card = { id: 'synthetic-card', order: 1, imagePrompt: 'single frame', videoPrompt: '合成视频任务', narration: '', imageUrl: asset, imageStorageKey: 'synthetic/owned-image', referenceImageUrls: [], imageStatus: 'done', imageValidatedAt: 1, videoStatus: 'idle', ...cardPatch };
  const current = { id: 'synthetic-run', cards: [card], videoModelId: row.id, videoDuration: 5, videoResolution: '720p', ratio: '16:9' };
  const globals = { ...baseGlobals, runRef: { current }, videoModels: [model], token: 'offline-fixture-only',
    videoSubmissionsRef: { current: new Set() }, submittedRunIdsRef: { current: new Set() }, videoSectionsRef: { current: {} }, videoSubmissionControllersRef: { current: new Map() },
    isActiveVideoStatus: (status) => ['running', 'queued'].includes(status), hasValidatedImage: (input) => input.imageStatus === 'done' && Boolean(input.imageValidatedAt),
    setNotice: (message) => probe.notices.push(message), effectiveVideoDuration: (_model, value) => value, effectiveVideoResolution: (_model, value) => value,
    inferStoryboardNarration: () => '', narrationCharacterCount: (value) => value.length, submittedVideoPrompt: (value) => value,
    publicModelName: (value) => value.name, archiveRunSnapshot() {}, setExpandedVideoCards() {}, window: { setTimeout() {} }, STRICT_AUTODL_H3_SELFHOST_PUBLIC_ID: 'fixture-other-model',
    patchCard: (_id, patch) => { probe.patches.push(patch); Object.assign(globals.runRef.current.cards[0], patch); },
    isMultiPanelStoryboardPrompt: () => false, isPublicHttpMediaUrl: isPublicVideoAssetUrl,
    persistImage: async () => { probe.assetWrites++; throw new Error('protected inputs must stop before asset processing'); },
    buildClientRequestFingerprint: async () => 'fixture-fingerprint', resolveBrowserClientAttempt: () => ({ clientRequestId: 'fixture-request-id' }), clearBrowserClientAttempt() {},
    isAbortError: () => false, friendlyVideoError: (value) => value, normalizeRemoteVideoStatus: (value) => value, startPolling: async () => 'fixture-polling',
    fetch: async (url, init) => { assert.equal(url, '/api/video/generate'); const body = JSON.parse(init.body); probe.requests.push({ body, headers: init.headers }); const validated = await inputRequest(row, body); if (!validated.ok) return validated; if (options.response) return Response.json(options.response.body, { status: options.response.status }); return Response.json({ task_id: 'synthetic-task', status: 'queued' }); },
  };
  Object.assign(globals, storyboardSubmitGlobals(globals), { setRun() {}, createStoryboardPersistenceSnapshot: run => run, saveStoryboardProject: async () => true });
  const generate = runInNewContext(transpile(`${declarations(boardTree, ['storyboardCardVideoInputIssue'])}\nconst generateVideo = ${callback(boardTree, 'generateVideo')}; generateVideo;`), globals);
  await generate(card.id);
  probe.finalCard = globals.runRef.current.cards[0];
  return probe;
}

async function main() {
  const text = rawModel();
  const image = { ...rawModel({ workflow_input_mode: 'flexible_image', max_reference_images: 1 }), supports_image_input: true, requires_image: true };
  const silent = { ...image, api_protocol_config: { ...image.api_protocol_config, supports_prompt: false } };
  assert.equal((await inputRequest(text, { prompt: '' })).status, 422);
  assert.equal((await inputRequest(text, { prompt: '   ' })).status, 422);
  assert.equal((await inputRequest(silent, { prompt: '', image_url: asset })).status, 200);
  assert.equal((await inputRequest(silent, { image_url: asset })).status, 200);
  assert.equal((await inputRequest(silent, { prompt: '' })).status, 422, 'optional prompt never removes image requirements');
  const authGuard = statements.find(n => ts.isIfStatement(n) && n.getText(backendTree).includes('401'));
  assert.ok(authGuard, 'route still rejects missing authorization');

  const plain = await runPage(text, { firstFrameUrl: asset, referenceAudioUrls: [asset] });
  const resubmitted = await runPage(text, { status: 'cancelled', taskId: 'old', waitStopped: true, storageUrl: 'old', providerPollFailures: 9 });
  assert.equal(resubmitted.requests.length, 1);
  assert.equal(resubmitted.finalTask.taskId, 'synthetic-task');
  assert.equal(resubmitted.finalTask.status, 'queued');
  assert.equal(resubmitted.finalTask.storageUrl, '');
  assert.equal(resubmitted.finalTask.waitStopped, false);
  assert.equal(resubmitted.finalTask.providerPollFailures, 0);
  assert.equal(plain.finalTask.taskId, 'synthetic-task', JSON.stringify(plain.notices));
  assert.equal(plain.requests.length, 1, JSON.stringify(plain.notices));
  assert.equal(plain.requests[0].body.image_url, '', 'hidden stale media is not submitted for text-only models');
  assert.deepEqual(plain.requests[0].body.reference_audio_urls, []);
  const silentPage = await runPage(silent, { prompt: '', referenceImageUrl: asset });
  assert.equal(silentPage.requests.length, 1);
  assert.equal(silentPage.requests[0].body.prompt, '');
  assert.equal(silentPage.requests[0].headers['Idempotency-Key'], silentPage.requests[0].body.client_request_id);
  const tooMany = await runPage(image, { referenceImageUrl: asset, referenceImageUrls: ['https://fixture.example.invalid/second.png'] });
  assert.equal(tooMany.requests.length, 0);
  assert.ok(tooMany.notices.some(message => /最多支持 1 张/.test(message)));
  for (const url of ['blob:pending', 'http://127.0.0.1:5000/local.png']) assert.equal((await runPage(image, { referenceImageUrl: url })).requests.length, 0);
  assert.equal((await runPage(text, {}, { anonymous: true })).requests.length, 0);
  assert.equal((await runPage(text, {}, { missingModel: true })).requests.length, 0);
  const audio = { ...image, api_protocol_config: { ...image.api_protocol_config, workflow_input_mode: 'multi_image_audio', supports_audio_input: true, max_reference_audios: 1 } };
  assert.equal((await runPage(audio, { referenceImageUrl: asset, referenceAudioUrls: [asset, 'https://fixture.example.invalid/second.mp3'] })).requests.length, 0);

  const terminalFailure = { status: 502, body: { status: 'failed', business_task_id: 'vt_fixture_terminal', retryable: true, price: 0, billing_state: 'failed', error: '当前首尾帧输入不完整' } };
  const failedPage = await runPage(text, {}, { response: terminalFailure });
  assert.equal(failedPage.finalTask.status, 'failed');
  assert.equal(failedPage.finalTask.taskId, 'vt_fixture_terminal');
  assert.equal(failedPage.finalTask.clientRequestId, '');
  assert.equal(requiresVideoTaskTracking(failedPage.finalTask), false);
  assert.equal(failedPage.cleared.length, 1);
  const ambiguousPage = await runPage(text, {}, { response: { status: 502, body: { error: 'Gateway timeout' } } });
  assert.equal(requiresVideoTaskTracking(ambiguousPage.finalTask), true);
  assert.equal(ambiguousPage.cleared.length, 0);
  const failedBoard = await runBoard(image, {}, {}, { response: terminalFailure });
  assert.equal(failedBoard.finalCard.videoStatus, 'failed');
  assert.equal(failedBoard.finalCard.videoTaskId, 'vt_fixture_terminal');
  assert.equal(failedBoard.finalCard.videoClientRequestId, undefined);
  assert.match(failedBoard.finalCard.videoError, /首尾帧/);
  const missingReceipt = await runBoard(image, {}, {}, { response: {
    status: 502, body: { ...terminalFailure.body, price: undefined, billing_state: undefined },
  } });
  assert.equal(missingReceipt.finalCard.videoStatus, 'failed');
  assert.equal(missingReceipt.finalCard.videoRetryable, false);
  assert.equal(missingReceipt.finalCard.videoClientRequestId, 'fixture-request-id');
  const ambiguousBoard = await runBoard(image, {}, {}, { response: { status: 502, body: { error: 'Gateway timeout' } } });
  assert.equal(ambiguousBoard.finalCard.videoStatus, 'queued');
  assert.equal(ambiguousBoard.finalCard.videoClientRequestId, 'fixture-request-id');

  const normalBoard = await runBoard(image);
  assert.equal(normalBoard.requests.length, 1);
  assert.equal(normalBoard.finalCard.videoTaskId, 'synthetic-task', JSON.stringify(normalBoard.notices));
  assert.equal(normalBoard.requests[0].body.image_url, asset);
  assert.equal(normalBoard.requests[0].body.image_storage_key, 'synthetic/owned-image');
  assert.equal(normalBoard.requests[0].headers['Idempotency-Key'], normalBoard.requests[0].body.client_request_id);
  assert.equal((await runBoard(image, {}, { videoPrompt: '' })).requests.length, 0);
  const silentBoard = await runBoard(silent, {}, { videoPrompt: '' });
  assert.equal(silentBoard.requests.length, 1);
  assert.equal(silentBoard.requests[0].body.prompt, '');
  assert.equal(normalBoard.requests[0].body.quoted_video_charge_fen, 123);
  assert.equal(normalBoard.requests[0].headers['x-workspace-surface'], 'storyboard-workbench');
  const unsettled = await runBoard(image, {}, {}, { response: {
    status: 502, body: { ...terminalFailure.body, retryable: false, billing_state: 'pending' },
  } });
  assert.equal(unsettled.finalCard.videoClientRequestId, 'fixture-request-id');
  assert.equal(unsettled.finalCard.videoRetryable, false);
  // Exercise the current batch handler with its actual prompt and button guards.
  const batchNames = new Set(['videoPromptRequired', '{ ready: pendingVideos, skipped: skippedVideos }', 'batchVideoBlockedReason']);
  const batchDeclarations = [];
  function collectBatch(node) {
    if (ts.isVariableDeclaration(node) && batchNames.has(node.name.getText(boardTree))) batchDeclarations.push('const ' + node.getText(boardTree) + ';');
    ts.forEachChild(node, collectBatch);
  }
  collectBatch(boardTree);
  assert.equal(batchDeclarations.length, batchNames.size);
  const button = readFileSync('src/components/storyboard-workbench.tsx','utf8');
  assert.match(button, /onClick=\{[^}]*batchVideos\(\)\} disabled=\{Boolean\(batchVideoBlockedReason\)\}/);
  for (const supportsPrompt of [true, false]) {
    let calls = 0;
    const run = { id:'board', cards: [{ id:'shot', order:1, imageStatus:'done', imageUrl:asset, videoStatus:'idle', videoPrompt:'' }] };
    const batch = { ...baseGlobals, hasHistoryContent, run, runRef:{current:run}, activeVideoModel:{supportsPrompt},
      planIndependentVideos, storyboardVideoPromptViolation, channelPauseMessage, channelPausesRef:{current:new Map()},
      needsStoryboardVideoSubmission:c=>c.videoStatus==='idle', activeChannelPause:'', isActiveVideoStatus:()=>false,
      resolveStoryboardAutomaticVideoInputs:()=>({usesStoryboardImage:true}), imageAttemptNeedsResolution:()=>false,
      storyboardCardVideoInputIssue:()=>'', batchSettings:()=> 'fixture', batchCardInput:c=>c.id, navigationRef:{current:false},
      videoChargeInMinorUnits:price=>Math.round(price*100), compactVideoModelName:()=> 'test', activeVideoResolution:'720p',
      window:{confirm:summary=>{assert.match(summary,/仅提交分段 1/);return true;}},
      batchMode:'', activeVideoSelectionIssue:'', batchVideoInputIssue:'', batchVideoMissingImages:0,
      batchVideoRatioMismatches:0, videoBatchPreflightRef:{current:false}, workspaceGenerationRef:{current:1},
      batchAuthorizationRef:{current:null}, buildBatchAuthorization: () => ({runId:run.id, settings:'fixture',
        inputs:new Map([['shot','shot']]), clips:new Map([['shot',{duration:5,price:1}]])}),
      userId:'owner', token:'fixture', setNotice() {}, setVideoBatchOutcome() {}, setBatchMode() {},
      runVideoBatch: async ids => { assert.equal(ids.join(), 'shot'); calls++; const queue = new StoryboardVideoBatch(); queue.dispatched.add('shot'); return queue; },
    };
    const handler = runInNewContext(transpile(batchDeclarations.join('\n') + '\n(' + callback(boardTree,'batchVideos') + ');'), batch);
    await handler();
    assert.equal(calls, supportsPrompt ? 0 : 1);
    assert.equal(batch.videoBatchPreflightRef.current, false);
  }
  const firstFrameOnly = { ...image, api_protocol_config: { ...image.api_protocol_config, requires_first_frame: true } };
  assert.equal((await runBoard(firstFrameOnly)).requests.length, 1, 'a single required first frame is satisfied by the storyboard image');
  const legacyFirstFrameOnly = { ...firstFrameOnly, api_protocol_config: { max_reference_images: 1, requires_first_frame: true } };
  assert.equal((await runBoard(legacyFirstFrameOnly)).requests.length, 1, 'derived frame mode does not invent a required last frame');
  assert.equal((await runBoard(audio)).requests.length, 1, 'optional audio does not block a valid single-image task');
  for (const overrides of [{ available: false, availabilityMessage: '合成渠道暂停' }, { minReferenceImages: 2, maxReferenceImages: 4 }, { workflowInputMode: 'first_last_frame', requiresFirstFrame: true, requiresLastFrame: true }, { workflowInputMode: 'multi_image_audio', supportsAudioInput: true, minReferenceAudios: 1, maxReferenceAudios: 1 }]) {
    const protectedBoard = await runBoard(image, overrides);
    assert.equal(protectedBoard.requests.length, 0);
    assert.equal(protectedBoard.assetWrites, 0);
    assert.equal(protectedBoard.patches.length, 0, 'unsupported input stops before erasing old results');
    assert.ok(protectedBoard.notices.length > 0);
  }
  const normalized = boardModel(dto(image, { minReferenceImages: 2, maxReferenceImages: 4, workflowInputMode: 'multi_image' }));
  assert.equal(normalized.model.minReferenceImages, 2);
  assert.equal(normalized.model.maxReferenceImages, 4);
  assert.equal(normalized.model.referenceInputMode, 'multi_image');
  assert.equal(normalized.inSurface(normalized.model), true, 'incompatible general models stay visible with a mode-specific disabled reason');
  assert.match(selection.storyboardVideoModelSelectionIssue(normalized.model, {}), /至少需要\s*2\s*张/);
  const imageDto = { id: 'synthetic-image', displayName: 'Nano Banana 2', capabilities: { family: 'gemini', supportsImageInput: true, supportsReferenceInput: true, maxReferenceImages: 2, maxCharacterReferences: 1, referenceInputMode: 'multi', identityReferenceLevel: 'single-subject', resolutionOptions: ['1K', '2K'], defaultResolution: '1K' } };
  const imageModel = normalized.image(imageDto);
  assert.equal(getImageModelCapabilities(imageModel).maxReferenceImages, 2, 'explicit public limit overrides name-based inference');
  assert.equal(getImageModelCapabilities(imageModel).maxCharacterReferences, 1);
  // Workspace eligibility and the per-card input restriction are separate.
  const twoFrames = { ...image, api_protocol_config: { ...image.api_protocol_config,
    workflow_input_mode: 'first_last_frame', requires_first_frame: true, requires_last_frame: true } };
  assert.equal(evaluateWorkspaceModelCompatibility('video', twoFrames, 'storyboard-video').compatible, true);
  assert.match(selection.storyboardVideoInputModeIssue(boardModel(dto(twoFrames)).model), /尾帧/);
  assert.equal(selection.storyboardVideoInputModeIssue(boardModel(dto(firstFrameOnly)).model), '');
  assert.equal(selection.storyboardVideoInputModeIssue(boardModel(dto(audio)).model), '');
  const textRequest = await runBoard(text);
  assert.equal(textRequest.requests.length, 1, JSON.stringify(textRequest.notices));
  assert.ok(!textRequest.requests[0].body.image_url && !textRequest.requests[0].body.image_storage_key);
  const result = { passed: true, actualFrontendHandlers: ['video.generate', 'storyboard.generateVideo', 'storyboard.batchVideos'], actualBackendInputGate: true, actualWorkspacePolicy: true, providerRequests: 0, realDatabaseWrites: 0 };
  if (process.env.LOCAL_SUBMISSION_EVIDENCE === '1') {
    mkdirSync('.codex-evidence/video-storyboard-submission-20260902', { recursive: true });
    writeFileSync('.codex-evidence/video-storyboard-submission-20260902/fixture.json', JSON.stringify(result, null, 2));
  }
  console.log(JSON.stringify(result));
}
await main();
