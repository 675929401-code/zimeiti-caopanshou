import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, mocks = {}) {
  const context = { exports: {}, Blob, URLSearchParams, fetch: () => { throw new Error('Unexpected live fetch'); },
    require(name) { if (Object.hasOwn(mocks, name)) return mocks[name]; throw new Error(name); },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context, { filename: path });
  return context.exports;
}
const resolutionPricing = load('src/lib/image-resolution-pricing.ts');
const helper = load('src/lib/cover-generation-attempt.ts', {
  '@/lib/image-workbench-attempt-guard': {},
  '@/lib/cover-composition': {},
  '@/lib/image-resolution-pricing': resolutionPricing,
  '@/lib/generated-image-client-delivery': {},
  '@/lib/cover-durable-attempt': {},
});
const download = helper.fetchCoverResultBlob;
let calls = 0, lastUrl, response = new Response('fixture-image', { headers: { 'content-type': 'image/png' } });
const fetcher = async (url, options) => {
  calls += 1;
  lastUrl = url;
  assert.match(url, /^(?:\/api\/(?:media-history|cover\/history)\/content\?|\/cover-generated-samples\/)/u);
  assert.equal(options.headers?.Authorization, url.startsWith('/api/') ? 'Bearer synthetic-session' : undefined);
  assert.equal(options.cache, 'no-store');
  assert.equal(options.method, undefined);
  return response;
};
const task = { historyRecordId: 'image_workbench_synthetic', url: 'https://untrusted.example/file.png' };
assert.equal(await (await download(task, 'synthetic-session', fetcher)).text(), 'fixture-image');
assert.equal(calls, 1);
await assert.rejects(() => download(task, '', fetcher), /登录/);
await assert.rejects(() => download({ url: '//untrusted.example/file.png' }, 'synthetic-session', fetcher), /历史凭据/);
await assert.rejects(() => download({ url: '/cover-generated-samples/../api/auth/me' }, 'synthetic-session', fetcher), /历史凭据/);
assert.equal(calls, 1);
response = new Response('denied', { status: 403 });
await assert.rejects(() => download(task, 'synthetic-session', fetcher), /下载失败/);
response = new Response('<html>', { headers: { 'content-type': 'text/html' } });
await assert.rejects(() => download(task, 'synthetic-session', fetcher), /有效图片/);
response = new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(31 * 1024 * 1024) } });
await assert.rejects(() => download(task, 'synthetic-session', fetcher), /下载上限/);
response = new Response('', { headers: { 'content-type': 'image/png' } });
await assert.rejects(() => download(task, 'synthetic-session', fetcher), /大小异常/);
response = new Response('demo', { headers: { 'content-type': 'image/jpeg' } });
assert.equal(await (await download({ url: '/cover-generated-samples/demo.jpg' }, 'synthetic-session', fetcher)).text(), 'demo');

const assetId = '00000000-0000-4000-8000-000000000013';
const archivedTask = { ...task, assetId };
response = new Response('archived-image', { headers: { 'content-type': 'image/png' } });
assert.equal(await (await download(archivedTask, 'synthetic-session', fetcher)).text(), 'archived-image');
assert.equal(lastUrl, '/api/cover/history/content?assetId=' + assetId + '&download=1');
response = new Response('unavailable', { status: 503 });
await assert.rejects(() => download(archivedTask, 'synthetic-session', fetcher), /原件暂不可读取，历史记录仍保留/u);

let actor = 'owner', hidden = false, storageReads = 0, scopedReads = 0;
const content = load('src/app/api/cover/history/content/route.ts', {
  'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
  '@/app/api/media-history/content/route': { GET: async () => { storageReads++; return new Response('actual-owner-file'); } },
  '@/lib/current-api-user': { authorizeCurrentApiUser: async () => actor
    ? { ok: true, user: { userId: actor } } : { ok: false, response: new Response('login', { status: 401 }) } },
  '@/storage/database/supabase-client': { getSupabaseClient: () => ({ from(table) {
    assert.equal(table, 'cover_generation_history');
    const filters = {};
    const query = { select() { return query; }, eq(key, value) { filters[key] = value; return query; },
      is(key, value) { filters[key] = value; return query; }, async maybeSingle() {
        scopedReads++;
        assert.deepEqual(filters, { asset_id: assetId, user_id: actor, hidden_at: null });
        return { data: actor === 'owner' && !hidden ? { asset_id: assetId } : null };
      } };
    return query;
  } }) },
});
const request = suffix => ({ nextUrl: new URL('http://localhost/api/cover/history/content?assetId=' + assetId + (suffix || '')) });
assert.equal(await (await content.GET(request())).text(), 'actual-owner-file');
hidden = true;
assert.equal((await content.GET(request())).status, 404);
actor = 'other-account'; hidden = false;
assert.equal((await content.GET(request())).status, 404);
assert.equal((await content.GET(request('&recordId=unrelated'))).status, 400);
actor = '';
assert.equal((await content.GET(request())).status, 401);
assert.equal(scopedReads, 3);
assert.equal(storageReads, 1);
console.log(JSON.stringify({ passed: true, cases: 16, actualHelper: true, actualCoverContentRoute: true, realUpstreamCalls: 0 }));
