import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync('src/lib/video-task-status.ts', 'utf8');
const start = source.indexOf('async function readLocalVideoTaskSnapshot(');
const end = source.indexOf('// GET /api/video/status', start);
let tickets = 0;
function policy(file) {
 const scope = { exports: {} };
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'),
   { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, scope);
 return scope.exports;
}
const archive = policy('src/lib/storyboard-video-archive-policy.ts');
const availability = { exports: {}, require: name => {
 if (name === './storyboard-video-archive-policy') return archive;
 if (name === './video-history-policy') return policy('src/lib/video-history-policy.ts');
 throw Error(name);
} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/video-playback-availability.ts', 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, availability);
const sandbox = { exports: {}, ...archive, ...availability.exports, ...policy('src/lib/video-charge-evidence.ts'), NextResponse: { json: (body) => body }, createVideoAccessUrl: async () => { tickets++; return '/ticket'; } };
vm.runInNewContext(ts.transpileModule(source.slice(start, end) + '\nexports.snapshot = readLocalVideoTaskSnapshot;', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, sandbox);
const cases = [];
sandbox.videoTaskPercent = () => null;
for (const [extra, accepted, canCancel] of [
  [{}, false, true],
  [{provider_dispatch_started_at:'2026-01-01'}, false, false],
  [{provider_dispatch_receipt:{attempt:'sent'}}, false, false],
  [{task_id_external:'fixture-remote-1'}, true, false],
  [{provider_acknowledged_at:'2026-01-01'}, true, false],
  [{status:'pending', submission_error_code:'VIDEO_SUBMIT_OUTCOME_UNKNOWN'},false,false],
]) {
  const output = await sandbox.exports.snapshot({task:{ id:'vt_fixture', status:'queued', ...extra }, taskId:'vt_fixture'});
  assert.equal(output.providerAccepted,accepted);
  assert.equal(output.canCancelQueued,canCancel);
  assert.equal(JSON.stringify(output).includes('fixture-remote-1'), false);
  cases.push({ snapshot: Object.keys(extra), accepted, canCancel });
}
for (const flags of [{}, { source_expired_at: '2026-10-12' }, { history_hidden_at: '2026-10-12' }, { source_expired_at: 'x', history_hidden_at: 'x' }]) {
 const previous = tickets;
 const result = await sandbox.exports.snapshot({ task: { id: 'owned', status: 'completed', price_charged: 25, billing_state: 'settled', ...flags }, taskId: 'owned', userId: 'owner', userRole: 'student' });
 assert.equal(result.status, 'completed'); assert.equal(result.priceCharged, 25); assert.equal(result.billingState, 'settled');
 const available = !flags.source_expired_at && !flags.history_hidden_at;
 assert.equal(result.mediaAvailable, available); assert.equal(result.videoUrl, available ? '/ticket' : ''); assert.equal(tickets - previous, available ? 1 : 0);
 assert.equal(result.mediaUnavailableReason, flags.history_hidden_at ? 'history_hidden' : flags.source_expired_at ? 'source_expired' : null);
 assert.equal(result.retryable, false);
 cases.push({ flags, result: 'PASS' });
}
const archived = {
 task_label: '分镜工作台-测试', id: 'vt_test', status: 'completed', completed_at: new Date().toISOString(),
 storage_url: 'object://tencent_cos/videos/scoped/storyboard-delivery/test.mp4',
};
const expiredAt = '2026-01-01T00:00:00Z';
for (const [flags, reason] of [
 [{ source_expired_at: expiredAt }, null],
 [{ source_expired_at: expiredAt, history_hidden_at: expiredAt }, null],
 [{ source_expired_at: expiredAt, storage_url: '' }, 'source_expired'],
 [{ history_hidden_at: expiredAt }, 'history_hidden'],
 [{ storyboard_archive_expires_at: expiredAt }, 'archive_expired'],
 [{ storage_url: '' }, 'media_missing'],
 [{ storage_url: '', provider_result_url: 'https://fixture.invalid/video' }, null],
]) {
 const previous = tickets;
 const result = await sandbox.exports.snapshot({ task: { ...archived, ...flags }, taskId: archived.id,
   userId: 'owner', userRole: 'student', storyboard: true });
 assert.equal(result.status, 'completed');
 assert.equal(result.mediaUnavailableReason, reason);
 assert.equal(result.videoUrl, reason ? '' : '/ticket');
 assert.equal(tickets - previous, reason ? 0 : 1);
 cases.push({ flags, result: 'PASS' });
}

// The same external ID can be returned by two providers to the same owner.
const lookupSource = source.slice(source.indexOf('async function readOwnedVideoStatusRow('),
  source.indexOf('async function resolveOwnedVideoTaskStatus('));
vm.runInNewContext(ts.transpileModule(lookupSource + '\nexports.lookup = readOwnedVideoStatusRow;',
 { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, sandbox);
const owned = ['a', 'b'].map(letter => ({ id: 'vt_' + letter.repeat(40), user_id: 'owner', task_id_external: 'duplicate' }));
const db = { from() {
 let rows = owned;
 return { select(){return this;}, eq(key, value){rows = rows.filter(row => row[key] === value);return this;},
   order(){return this;}, async limit(n){return {data: rows.slice(0, n)};}, async maybeSingle(){return {data: rows[0]};} };
} };
const lookup = sandbox.exports.lookup;
assert.ok((await lookup(db, 'owner', 'duplicate', false)).error);
assert.equal((await lookup(db, 'owner', 'duplicate', false, owned[1].id)).task, owned[1]);
assert.equal((await lookup(db, 'owner', owned[0].id, false)).task, owned[0]);
assert.ok(!(await lookup(db, 'other', 'duplicate', false, owned[1].id)).task);
assert.ok(!(await lookup(db, 'owner', 'changed', false, owned[1].id)).task);
assert.match(source, /!advanceProvider \|\| \(existingTask.status === "completed"[\s\S]*existingTask.source_expired_at \|\| existingTask.history_hidden_at/u);
const report = { ok: true, tests: cases.length, ticketCalls: tickets, productionDatabaseCalls: 0, networkCalls: 0, realBrowserDecodeTested: false, cases };
if (process.env.VIDEO_TEST_EVIDENCE_DIR) { fs.mkdirSync(process.env.VIDEO_TEST_EVIDENCE_DIR, { recursive: true }); fs.writeFileSync(path.join(process.env.VIDEO_TEST_EVIDENCE_DIR, 'status-availability-report.json'), JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report, null, 2));
