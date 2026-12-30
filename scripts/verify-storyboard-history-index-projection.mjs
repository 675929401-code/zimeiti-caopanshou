import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as archive from "../src/lib/storyboard-video-archive-policy.ts";
import { isVideoHistoryExplicitlyHidden } from "../src/lib/video-history-policy.ts";
import { resolveMediaHistoryRetention } from "../src/lib/media-history-contract.ts";
import { videoWaitNotice } from "../src/lib/video-task-progress.ts";
import { videoTokenBillingMessage } from "../src/lib/video-history-presentation.ts";

// Exercise the real history projection and hydration boundary. All fixtures stay
// in memory; neither recovery nor index normalization can call a real endpoint.
const componentPath = "src/components/storyboard-workbench.tsx";
const source = readFileSync(componentPath, "utf8");
const tree = ts.createSourceFile(componentPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const route = readFileSync('src/app/api/media-history/route.ts', 'utf8');
const api = ts.createSourceFile('route.ts', route, ts.ScriptTarget.Latest, true);
const { confirmedVideoCharge } = await import("../src/lib/storyboard-video-batch.ts");
const sandbox = {
  confirmedVideoCharge,
  ...archive, isVideoHistoryExplicitlyHidden, resolveMediaHistoryRetention, videoTokenBillingMessage, videoWaitNotice,
  mediaHistoryProjectUuid: () => null, shortDramaProjects: new Map(), isCurrentDigitalHumanTask: () => false,
  publicModelBaseName: () => 'model', publicVariantLabel: () => 'variant',
  stripVideoModelOperationalAnnotation: name => name, correctVideoModelBindingDisplayName: name => name,
  videoTaskHistoryCategory: row => archive.isStoryboardVideoTask(row) ? 'storyboard-workbench' : 'video-production',
  classifyVideoProviderError: () => ({ publicMessage: 'fixture' }), upstreamMediaExpiry: () => null,
  fetch: () => { networkRequests++; throw new Error('NETWORK_FORBIDDEN'); },
};
let networkRequests = 0;
function declarations(ast, names) {
  const items = ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text));
  assert.equal(items.length, names.length);
  return items.map(n => n.getText(ast)).join('\n');
}
function statement(name) {
  const found = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(api) === name) found.push(node.getText(api));
    ts.forEachChild(node, visit);
  }
  visit(api);
  assert.equal(found.length, 1, name);
  return 'const ' + found[0] + ';';
}
const code = [
  declarations(tree, ['normalizeRemoteVideoStatus', 'matchStoryboardVideoTask', 'hydrateRunVideoTasks']),
  declarations(api, ['loadVideoRows', 'safeStatus', 'relationModel', 'previewContract', 'retainedMediaHistoryItem']),
  'globalThis.hydrate = hydrateRunVideoTasks; globalThis.load = loadVideoRows;',
  'globalThis.project = (videoRows, count) => {',
  'const videoPage = {rows:videoRows}, videoExcludedPage = {count}, sourceEnumerationFailed = false;',
  'const retainedImages = [], retainedDeliveredImages = [];',
  ...['retainedVideos','videos','retainedExpiredCount','archivedSourceCount','expiredCount'].map(statement),
  'return {videos,expiredCount}; };',
].join('\n');
vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, sandbox);
const clone = value => JSON.parse(JSON.stringify(value));
const tasks = [
  { id: "segment-1-first", batchId: "batch", cardIndex: 1, status: "completed", canRetry: false },
  { id: "segment-1-retry", batchId: "batch", cardIndex: 1, status: "failed", canRetry: true },
  { id: "segment-2", batchId: "batch", cardIndex: 2, status: "completed" },
];
const originals = clone(tasks);
const now = Date.now(), recent = new Date(now - 60000).toISOString(), earlier = new Date(now - 90000).toISOString();
const row = { task_label: '分镜工作台', status: 'completed', completed_at: recent, created_at: earlier,
  user_id: 'owner', provider_result_url: 'https://fixture.invalid/source.mp4', batch_id: 'batch' };
const rows = tasks.map(task => ({ ...row, status:task.status, card_index: task.cardIndex, id: task.id }));
const items = clone(sandbox.project(rows, 0).videos);
assert.deepEqual(items.map(item => item.segment), ['分镜 01','分镜 01','分镜 02']);
assert.deepEqual(items.map(item => item.id), tasks.map(task => 'video:' + task.id));
assert.ok(items.every(item => item.retryPath === ''), 'storyboard retries cannot be redirected into ordinary video');
for (const value of [undefined, null, 0, -1, 1.5, "1", NaN, Infinity]) {
  assert.equal(sandbox.project([{...rows[0],card_index:value}], 0).videos[0].segment, row.task_label);
}
const saved = { ...rows[0], storage_url:'object://tencent_cos/videos/scoped/storyboard-delivery/owner/clip.mp4',
  source_expired_at: recent, history_hidden_at: recent };
const records = [
  saved, { ...saved, id:'archived',history_hidden_at:null }, { ...saved, id:'removed',history_hidden_at:earlier },
  { ...saved, id:'expired',storyboard_archive_expires_at:earlier }, { ...saved, id:'no-object',storage_url:null },
  { ...saved, id:'wrong-key',storage_url:'object://tencent_cos/outside-prefix' },
  { ...saved, id:'another-account', user_id:'other' },
];
let owner;
const db = { from(table) {
  assert.equal(table, 'video_tasks');
  return {
    select(fields) { assert.ok(fields.includes('history_hidden_at')); return this; },
    eq(key,value) { assert.equal(key,'user_id'); owner=value; return this; },
    or(filters) { assert.ok(filters.includes('source_expired_at.not.is.null')); return this; },
    order() { return this; },
    range() { return {data:records.filter(record => record.user_id === owner)}; },
  };
} };
const visible = await sandbox.load(db, 'owner');
assert.equal(owner,'owner');
assert.deepEqual(clone(visible.rows.map(r=>r.id)), ['segment-1-first','archived']);
const result = sandbox.project(visible.rows, 6);
assert.equal(result.expiredCount,4);
assert.equal(result.videos.length,2);
assert.ok(result.videos.every(item => item.status==='completed' && item.preview.available
  && item.downloadPath === item.previewPath && item.previewPath.startsWith('/api/video/storage/')));
assert.equal(sandbox.project([{...row,status:'billing_pending'}],0).videos[0].status,'processing');
const missing = sandbox.project([{...row,provider_result_url:''}],0).videos[0];
assert.equal(missing.status,'completed');
assert.ok(!missing.preview.available && !missing.downloadPath && missing.errorMessage);
assert.deepEqual(tasks, originals, "DTO normalization must not mutate DB-shaped task records");
const run = { id: "batch", cards: [
  { id: "card-1", order: 1, videoStatus: "idle" },
  { id: "card-2", order: 2, videoStatus: "idle" },
] };
const hydrated = sandbox.hydrate(run, [tasks[0], tasks[2]]);
assert.equal(hydrated.cards[0].videoTaskId, "segment-1-first", "hydration must still match DB index 1 to card order 1");
assert.equal(hydrated.cards[1].videoTaskId, "segment-2");
assert.equal(hydrated.cards[0].videoRetryable, false);
const retryRun = {...run, cards:[{...run.cards[0], videoTaskId:'segment-1-retry'}]};
assert.equal(sandbox.hydrate(retryRun,tasks).cards[0].videoRetryable,true);
assert.equal(sandbox.hydrate(run,tasks).cards[0].videoTaskId, undefined, "never guess between multiple legacy attempts");
assert.deepEqual(tasks, originals);
assert.match(source, /<MediaHistoryWorkspace\s+workspaceCategory="storyboard-workbench"/u);
assert.equal(run.cards[0].videoTaskId, undefined);
assert.equal(source.includes("sbw-history-page-navigation"), false, "history must not render a second navigation strip");
const pageCss = readFileSync("src/app/storyboard-workbench/storyboard-history-page.css", "utf8");
assert.match(pageCss, /\.sbw-root\s+\[hidden\]\s*\{\s*display:\s*none\s*!important/u);
assert.equal(pageCss.includes("sbw-history-page-navigation"), false);
assert.equal(networkRequests, 0);
console.log(JSON.stringify({ passed: true, checks: ["one-based segment labels", "archive and removal visibility", "owner isolation", "expired count", "pending billing", "missing delivery", "same-segment attempts retained", "invalid indices unnumbered", "retry eligibility preserved", "DB-shaped tasks immutable", "one-based hydration preserved", "single history navigation", "hidden workbench retained"], networkRequests }, null, 2));
