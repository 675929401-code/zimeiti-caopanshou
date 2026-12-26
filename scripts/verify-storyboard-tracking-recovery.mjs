// Run with node --import tsx. No browser session, credentials or network required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { SseEventStreamDecoder } from '../src/lib/sse-stream-decoder.ts';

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
  assert.equal(card.videoClientRequestId, 'new');
  stop();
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
