#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
const before = process.argv.find((value) => value.startsWith('--before='))?.slice(9);
function mapRestored(file, lastFrameUrl) {
  const source = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let initializer;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'restoredCard') initializer = node.initializer.getText(tree);
    ts.forEachChild(node, visit);
  }
  visit(tree); assert.ok(initializer);
  const context = vm.createContext({
    t: { status: 'processing', taskIdExternal: 'original-task', modelId: 'pm_original', firstFrameUrl: 'https://owned.example/first.png', lastFrameUrl, createdAt: '2026-09-02T00:00:00Z' },
    nextLocalId: { current: 1 }, currentBatchId: { current: 'original-batch' }, merged: [],
  });
  vm.runInContext(ts.transpileModule(`globalThis.result = ${initializer};`, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return context.result;
}
// A historical --before file can still be supplied to reproduce the old bug.
if (before) {
  const old = mapRestored(path.resolve(before), 'https://owned.example/last.png');
  assert.equal(old.lastFrameUrl, '', 'Old callback must reproduce the lost last frame');
}

// Exercise the actual GET handler with a column-aware local fixture. A field
// omitted from either database projection must not magically reach the editor.
const read = file => fs.readFileSync(path.resolve(file), 'utf8');
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const userId = 'test-member';
const fields = {
  model_id: 'private', first_frame_url: 'owned:first', last_frame_url: 'owned:last',
  reference_image_url: 'owned:reference', aspect_ratio: '9:16', duration_seconds: 8,
  resolution: '720P', prompt: 'original draft', batch_id: 'batch', card_index: 2,
};
let reads = 0;
let previews = 0;
function from(table) {
  assert.equal(table, 'video_tasks');
  reads++;
  const filters = {};
  let columns;
  return {
    select(list) { columns = list.split(',').map(key => key.trim()); return this; },
    eq(key, value) { filters[key] = value; return this; },
    is(key, value) { filters[key] = value; return this; },
    in(key, values) { assert.ok(values.includes('processing')); filters[key] = 'processing'; return this; },
    gte(key, value) { assert.equal(key, 'completed_at'); assert.ok(Date.parse(value)); return this; },
    order() { return this; },
    get data() {
      assert.equal(filters.user_id, userId);
      assert.equal(filters.history_hidden_at, null);
      const status = filters.status;
      const rows = [
        { ...fields, status, id: status },
        { ...fields, status, id: 'no-tail', last_frame_url: null },
        { ...fields, status, id: 'forbidden', last_frame_url: 'owned:other-user' },
        { ...fields, status, id: 'other-workspace' },
      ];
      return rows.map(row => Object.fromEntries(columns.map(key => [key, row[key]])));
    },
  };
}
const ports = {
  'next/server': { NextResponse: { json: (data, options) => ({data, options}) } },
  '@/storage/database/supabase-client': { getSupabaseClient: () => ({from}) },
  '@/lib/current-api-user': { authorizeCurrentApiUser: request => request },
  '@/lib/video-submission-reconciliation': { reconcileStaleVideoSubmissionsForUser: () => ({expiredCount: 0}) },
  '@/lib/server/video-workspace-source': {
    readShortDramaVideoBatches: () => [],
    videoTaskHistoryCategory: task => task.id === 'other-workspace' ? 'storyboard' : 'video-production',
  },
  '@/lib/video-access-ticket': { createVideoAccessUrl: ({ taskId }) => 'playback:' + taskId },
  '@/lib/public-model-dto': { toPublicModelId: () => 'pm_original' },
  '@/lib/video-task-progress': { videoTaskPercent: () => 40 },
  '@/lib/autodl-h3-assets': {
    parseAutodlH3AssetRef: value => value.startsWith('owned:'),
    signAutodlH3OwnedAssetRefForUser: input => {
      previews++;
      if (input.userId !== userId || input.category !== 'image' || input.assetRef === 'owned:other-user') throw Error('denied');
      return 'preview:' + input.assetRef.slice(6);
    },
  },
};
const handler = {};
vm.runInNewContext(compile(read('src/app/api/video/active-tasks/route.ts')), {
  exports: handler, require: name => { assert.ok(Object.hasOwn(ports, name), name); return ports[name]; },
});
assert.equal(await handler.GET({ ok: false, response: 'denied' }), 'denied');
assert.equal(reads, 0);
const response = await handler.GET({ ok: true, user: { userId, role: 'student' } });
assert.equal(reads, 2);
assert.equal(previews, 4, "A single refresh checks each distinct asset only once");
await handler.GET({ ok: true, user: { userId, role: "student" } });
assert.equal(previews, 8, "A later request must check ownership again");
assert.equal(response.options.headers['Cache-Control'], 'private, no-store');

const page = ts.createSourceFile('page.tsx', read('src/app/video/page.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let mapping;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(page) === 'recovered'
      && node.initializer?.getText(page).startsWith('rows.flatMap(')) mapping = node.initializer.getText(page);
  ts.forEachChild(node, visit);
}
visit(page);
assert.ok(mapping, 'Missing refresh mapping');
for (const rows of [response.data.activeTasks, response.data.recentlyCompleted]) {
  assert.equal(rows.length, 3);
  assert.equal(rows[0].lastFrameUrl, 'preview:last', rows[0].status + ' lost the original last frame');
  assert.equal(rows[0].firstFrameUrl, 'preview:first');
  assert.equal(rows[2].lastFrameUrl, '', 'An inaccessible asset must not be returned');
  const cards = vm.runInNewContext(compile(mapping), {
    rows, models: [], nextLocalId: { current: 1 }, emptyCard: () => ({}),
    videoTaskPercent: () => 40, recoveredVideoBusinessTaskId: row => row.taskId,
    isActiveVideoTaskStatus: value => ['processing', 'finalizing'].includes(value),
  });
  const [first, missing, forbidden] = cards;
  assert.equal(first.firstFrameUrl, 'preview:first');
  assert.equal(first.lastFrameUrl, 'preview:last');
  assert.equal(first.referenceImageUrl, 'preview:reference');
  assert.equal(first.aspectRatio, fields.aspect_ratio);
  assert.equal(first.durationSeconds, fields.duration_seconds);
  assert.equal(first.resolution, fields.resolution);
  assert.equal(first.prompt, fields.prompt);
  assert.equal(first.taskId, rows[0].id);
  assert.equal(first.modelId, 'pm_original');
  assert.equal(first.status, rows[0].status === 'completed' ? 'finalizing' : 'processing');
  assert.equal(missing.lastFrameUrl, '');
  assert.equal(forbidden.lastFrameUrl, '');
}
assert.equal(response.data.activeTasks[0].status, 'processing');
assert.equal(response.data.recentlyCompleted[0].status, 'completed');
assert.equal(response.data.recentlyCompleted[0].videoUrl, 'playback:completed');
console.log('PASS active and completed task recovery, frame ownership, original settings and model, no resubmission');
