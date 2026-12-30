// Run with node --import tsx. No browser session, credentials or network required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { SseEventStreamDecoder } from '../src/lib/sse-stream-decoder.ts';
import { confirmedVideoCharge, videoStatusOutcome } from '../src/lib/storyboard-video-batch.ts';
import { videoWaitNotice } from '../src/lib/video-task-progress.ts';
import { storyboardBillingReview } from '../src/lib/storyboard-history-export.ts';

// Execute the workbench's actual callbacks with a fake clock and in-memory transport.
const text = readFileSync('src/components/storyboard-workbench.tsx', 'utf8');
const tree = ts.createSourceFile('workbench.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const parts = [];
function collect(node) {
  if (ts.isFunctionDeclaration(node) && [
    'isActiveVideoStatus', 'videoNeedsRequestReconciliation', 'normalizeRemoteVideoStatus',
    'matchStoryboardVideoTask', 'hydrateRunVideoTasks',
  ].includes(node.name?.text)) parts.push(node.getText(tree));
  if (ts.isVariableDeclaration(node) && ['pollVideo', 'startPolling', 'reconcileVideoRequest'].includes(node.name.getText(tree))) {
    parts.push('const ' + node.name.getText(tree) + ' = ' + node.initializer.arguments[0].getText(tree) + ';');
  }
  if (ts.isCallExpression(node) && node.expression.getText(tree) === 'useEffect'
    && node.arguments[0].getText(tree).includes('reconcileVideoRequest(card.id, "auto")')) {
    parts.push('const monitor = ' + node.arguments[0].getText(tree) + ';');
  }
  ts.forEachChild(node, collect);
}
collect(tree);
const js = ts.transpileModule(parts.join('\n') +
  '\nglobalThis.api = { hydrateRunVideoTasks, monitor, pollVideo, startPolling, reconcileVideoRequest };',
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));
const fixture = () => {
  const card = { id: 'shot', order: 1, videoClientRequestId: 'new', videoStatus: 'queued' };
  const run = { id: 'project', cards: [card] };
  const requests = [], timers = new Set(), patches = [], events = [], replies = [];
  const ctx = {
    confirmedVideoCharge, videoStatusOutcome, storyboardBillingReview, videoWaitNotice, batchAuthorizationRef: { current: null }, updateVideoChannel() {},
    run, runRef: { current: run }, userId: 'u', token: 't', storageReady: true,
    imageDownloadOwnerRef: { current: 'u\0t' }, contextReadyRef: { current: true },
    scopeMountedRef: { current: true }, navigationRef: { current: false },
    videoSubmissionsRef: { current: new Set() }, videoRequestReconciliationsRef: { current: new Set() },
    awaitingVideoReceipt: true, localVideoInternalIdsRef: { current: new Set() },
    pollingTasksRef: { current: new Set() }, videoPollControllersRef: { current: new Map() },
    VIDEO_POLL_INTERVAL_MS: 8000, URLSearchParams, AbortController, DOMException, SseEventStreamDecoder,
    window: { setInterval(fn, ms) { assert.equal(ms, 8000); timers.add(fn); return fn; }, clearInterval(fn) { timers.delete(fn); } },
    patchCard(id, value, _runPatch, guard) {
      assert.equal(id, card.id);
      if (!guard || guard(run)) { patches.push(value); Object.assign(card, value); }
    },
    friendlyVideoError: String, isAbortError: err => err.name === 'AbortError',
    setNotice() {}, rememberVideoConfirmation() {}, clearBrowserClientAttempt() {}, cacheCompletedStoryboardVideo() {},
    abortableDelay: async ms => assert.equal(ms, 8000),
    fetchStoryboardJson: async (url, opts) => {
      requests.push(url);
      assert.equal(opts.method ?? 'GET', 'GET');
      const next = replies.shift();
      if (!next) throw Error('Unexpected lookup');
      return next;
    },
    openStoryboardStream: async url => {
      requests.push(url);
      const body = events.map(([type, data]) => 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n').join('');
      return { response: new Response(body), close() {} };
    },
    readMediaStreamWithDeadline: reader => reader.read(),
  };
  vm.runInNewContext(js, ctx);
  return { ctx, card, run, requests, timers, patches, events, replies, ...ctx.api };
};
const ok = data => ({ response: { ok: true }, data });
// Check an unconfirmed failed task exactly once. Never use the current picker
// model or turn a single click into indefinite monitoring.
for (const [reply, status, retry, paused] of [
  [ok({ status: "failed", retryable: true, billingState: "failed", priceCharged: 0 }), "failed", true, undefined],
  [ok({ status: "failed", retryable: true, billingState: "pending", priceCharged: 0 }), "failed", false, undefined],
  [ok({ status: "failed", retryable: true, billingState: "failed", priceCharged: null }), "failed", false, undefined],
  [ok({ status: "completed", videoUrl: "/original", priceCharged: 2 }), "done", false, undefined],
  [ok({ status: "processing" }), "running", false, true],
  [ok({ status: "??" }), "failed", false, undefined],
  [{ response: { ok: false, status: 503 }, data: {} }, "failed", false, undefined],
]) {
  const { card, requests, replies, startPolling } = fixture();
  Object.assign(card, { videoStatus: "failed", videoTaskId: "business", videoTaskModelId: "pm_original", videoRetryable: false });
  replies.push(reply);
  await Promise.all([1, 2].map(() => startPolling(card.id, "business", "pm_original", true)));
  assert.equal(requests.length, 1);
  assert.match(requests[0], /status\?taskId=business&modelId=pm_original&surface=storyboard-workbench/);
  assert.equal(card.videoStatus, status);
  assert.equal(card.videoRetryable, retry);
  assert.equal(card.videoMonitoringPaused, paused);
}
// The third and later in-flight monitors must leave connections for saves.
// Exercise real startPolling registration, ownership guards and cleanup.
for (const active of [0, 1, 2, 5, 11]) {
  const { ctx, card, requests, events, replies, startPolling } = fixture();
  for (let i = 0; i < active; i++) ctx.pollingTasksRef.current.add('other-' + i);
  card.videoTaskId = 'business';
  const done = { status: 'completed', videoUrl: '/result' };
  events.push(['status', done]);
  replies.push(ok({ status: 'processing' }), ok(done));
  await startPolling(card.id, 'business', 'pm_original');
  assert.equal(card.videoStatus, 'done');
  assert.equal(card.videoUrl, '/result');
  assert.equal(requests.filter(url => url.includes('/stream?')).length, active < 2 ? 1 : 0);
  assert.equal(requests.filter(url => url.includes('/status?')).length, active < 2 ? 0 : 2);
  assert.ok(requests.every(url => url.includes('taskId=business') && url.includes('surface=storyboard-workbench')));
  assert.equal(ctx.pollingTasksRef.current.size, active);
  assert.equal(ctx.videoPollControllersRef.current.size, 0);
}
const old = { batchId: 'project', cardIndex: 1, id: 'old-task', clientRequestId: 'old', status: 'completed', videoUrl: '/old' };
const current = { ...old, id: 'business', clientRequestId: 'new', taskIdExternal: 'vendor', videoUrl: '/result' };
{
  const { card, run, hydrateRunVideoTasks: hydrate } = fixture();
  assert.equal(hydrate(run, [old]), run, 'an old attempt in the same position must not steal a pending card');
  assert.equal(hydrate(run, [old, current]).cards[0].videoUrl, '/result');
  assert.equal(hydrate(run, [current]).cards[0].videoTaskId, 'business');
  Object.assign(card, { videoTaskId: 'business', videoStatus: 'done', videoUrl: '/result', videoContentUrl: '/prior' });
  assert.equal(hydrate(run, [{ ...current, status: 'running' }]), run);
  assert.equal(hydrate(run, [{ ...current, clientRequestId: 'conflict' }]), run);
  const expired = hydrate(run, [{ ...current, mediaAvailable: false, errorMessage: 'expired' }]).cards[0];
  assert.equal(expired.videoStatus, 'done');
  assert.equal(expired.videoUrl, undefined);
  assert.equal(expired.videoContentUrl, undefined);
  assert.equal(expired.videoError, 'expired');
  delete card.videoTaskId; delete card.videoClientRequestId;
  const legacy = { ...old, clientRequestId: undefined };
  assert.equal(hydrate(run, [legacy, { ...legacy, id: 'second' }]), run);
  assert.equal(hydrate(run, [legacy]).cards[0].videoTaskId, legacy.id);
}
{
  const { monitor, timers, requests, card, replies, events, patches } = fixture();
  replies.push({ response: { ok: false, status: 503 }, data: {} },
    ok({ found: true, taskId: 'vendor', businessTaskId: 'business', modelId: 'pm_original', status: 'processing' }));
  events.push(['heartbeat', {}], ['status', { status: 'processing' }], ['status', { status: 'completed', videoUrl: '/result' }]);
  const stop = monitor();
  await tick();
  assert.equal(card.videoStatus, 'queued');
  assert.equal(requests.length, 1);
  for (const retry of timers) retry();
  await tick();
  assert.equal(requests.length, 3);
  assert.equal(requests[0], requests[1]);
  assert.match(requests[0], /request-status\?clientRequestId=new&surface=storyboard-workbench/);
  assert.match(requests[2], /stream\?taskId=business&modelId=pm_original/);
  assert.ok(patches.some(p => p.videoStatus === 'running'));
  assert.equal(card.videoStatus, 'done');
  assert.equal(card.videoUrl, '/result');
  for (const retry of timers) retry();
  assert.equal(requests.length, 3);
  stop();
  assert.equal(timers.size, 0);
}
{
  const { monitor, timers, requests, replies, card } = fixture();
  replies.push(ok({ found: false, canResubmit: true, sameRequestKeyRequired: true }));
  const stop = monitor();
  await tick();
  for (const retry of timers) retry();
  assert.equal(requests.length, 1);
  assert.equal(card.videoStatus, 'failed');
  assert.equal(card.videoSameRequestKeyRequired, true);
  assert.equal(card.videoPriceCharged, undefined);
  assert.doesNotMatch(card.videoError, /未扣费/u);
  assert.equal(card.videoClientRequestId, 'new');
  stop();
}
for (const status of [401,403,404,429,503,200]) {
  const { monitor, timers, requests, card, replies, reconcileVideoRequest } = fixture();
  const max = status === 503 || status === 200 ? 5 : 1;
  const unresolved = { response: { ok: status === 200, status }, data: { found: false, canResubmit: false } };
  for (let i=0; i<max; ++i) replies.push(unresolved);
  const stop=monitor(); await tick();
  for (let i=0; i<12; ++i) { for (const retry of timers) retry(); await tick(); }
  assert.equal(requests.length,max);
  assert.equal(card.videoMonitoringPaused,true);
  assert.equal(card.videoRetryable,false);
  replies.push(unresolved);
  await reconcileVideoRequest(card.id,"manual");
  for (const retry of timers) retry(); await tick();
  assert.equal(requests.length,max+1);
  assert.equal(card.videoMonitoringPaused,true);
  replies.push(ok({found:true,businessTaskId:'original',modelId:'model',status:'processing'}));
  await reconcileVideoRequest(card.id,'manual');
  assert.equal(card.videoTaskId,'original');
  assert.equal(card.videoMonitoringPaused,true);
  assert.equal(requests.length,max+2);
  assert.ok(requests.every(url=>url.startsWith('/api/video/request-status?')));
  stop();
}
{
  const { monitor, requests, card } = fixture();
  card.videoStartedAt=Date.now()-901000;
  const stop=monitor();await tick();
  assert.equal(requests.length,0);
  assert.equal(card.videoMonitoringPaused,true);
  stop();
}
for (const [fields, message] of [
  [{status:'pending', processingStage:'confirming_submission', errorCode:'VIDEO_SUBMIT_OUTCOME_UNKNOWN'}, /尚未确认/],
  [{status:'processing', providerPollFailures:5}, /暂停自动查询/],
  [{status:'processing', startedAt:new Date(Date.now()-31*60_000).toISOString()}, /30 分钟/],
]) {
  const { card, events, pollVideo, requests } = fixture();
  card.videoTaskId = 'business';
  events.push(['status',fields]);
  await pollVideo(card.id, 'business', 'pm_original', new AbortController().signal);
  assert.equal(card.videoMonitoringPaused, true);
  assert.equal(card.videoTaskId,'business');
  assert.match(card.videoStatusDetail,message);
  assert.equal(requests.length,1);
}
for (const billingState of ['quote_exceeded', 'billing_review']) {
  const { card, events, pollVideo, requests } = fixture();
  card.videoTaskId = 'business';
  events.push(['status', { status: 'processing', billingState }]);
  await pollVideo(card.id, 'business', 'pm_original', new AbortController().signal);
  assert.equal(card.videoMonitoringPaused, true);
  assert.equal(card.videoBillingState, billingState);
  assert.equal(card.videoRetryable, false);
  assert.equal(card.videoTaskId, 'business');
  assert.equal(requests.length, 1, 'review must not restart the status loop');
}
for (const [reply, status, url] of [
  [{ status: 'done', video_url: '/late' }, 'done', '/late'],
  [{ status: 'completed', mediaAvailable: false }, 'done', undefined],
  [{ status: 'failed', errorMessage: 'failed', retryable: true }, 'failed', undefined],
  [{ status: 'canceled' }, 'cancelled', undefined],
]) {
  const { card, replies, pollVideo, requests } = fixture();
  card.videoTaskId = 'business';
  replies.push(ok({ status: 'completed' }), ok(reply));
  await pollVideo(card.id, 'business', 'pm_original', new AbortController().signal);
  assert.equal(card.videoStatus, status);
  assert.equal(card.videoUrl, url);
  assert.equal(requests.filter(url => url.startsWith('/api/video/status?')).length, 2);
}
for (const change of [{ videoTaskId: 'other' }, { videoClientRequestId: 'other' }, { videoMonitoringPaused: true }, { videoStatus: 'cancelled' }]) {
  const { card, events, pollVideo } = fixture();
  card.videoTaskId = 'business';
  events.push(['status', { status: 'completed', videoUrl: '/late' }]);
  const waiting = pollVideo(card.id, 'business', 'pm_original', new AbortController().signal);
  Object.assign(card, change);
  await waiting;
  assert.equal(card.videoUrl, undefined);
}
console.log('PASS storyboard reconciliation, history ownership, SSE, fallback, terminal and late response handling. No network.');
