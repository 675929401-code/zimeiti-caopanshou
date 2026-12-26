import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { JobInput } from '../src/commerce/server/jobs';

async function main() {
  const evidence = path.resolve('.codex-evidence');
  await mkdir(evidence, { recursive: true });
  process.env.COMMERCE_DATA_DIR = await mkdtemp(path.join(evidence, 'workspace-history-'));
  const { db, put } = await import('../src/commerce/server/store');
  const { createSession } = await import('../src/commerce/server/auth');
  const { GET } = await import('../src/app/api/commerce/jobs/route');

  const owner = 'workspace-owner';
  const other = 'workspace-other';
  const insert = (
    id: string,
    kind: JobInput['kind'],
    input: Partial<JobInput> = {},
    options: { owner?: string; historySurface?: string; assetIds?: string[] } = {},
  ) => {
    const actor = options.owner ?? owner;
    put('jobs', id, actor, {
      id,
      owner: actor,
      input: { kind, requestId: 'request-' + id, prompt: 'history fixture', ...input },
      model: { kind, displayName: 'fixture', publicPrice: 0 },
      status: 'succeeded',
      assetIds: options.assetIds || [],
      historySurface: options.historySurface,
    });
  };
  const request = (actor?: string, scoped = true) => new Request(
    'http://127.0.0.1:5000/api/commerce/jobs' + (scoped ? '?view=workspace' : ''),
    actor ? { headers: { cookie: 'commerce_session=' + actor } } : {},
  );
  const readIds = async (session: string, scoped = true) => {
    const result = await GET(request(session, scoped));
    assert.equal(result.status, 200);
    const data = await result.json() as { jobs: Array<{ id: string; historySurface?: string }> };
    assert.ok(data.jobs.every(job => !('historySurface' in job)));
    return data.jobs.map(job => job.id).sort();
  };

  try {
    const firstSession = createSession({ id: owner, mainUserId: 'member-a', name: 'test-a', role: 'user' });
    const secondSession = createSession({ id: other, mainUserId: 'member-b', name: 'test-b', role: 'user' });
    insert('old-image', 'image');
    insert('ordinary-image-revision', 'image', { imageRevisionQuoteId: 'revision' });
    const originalIds = ['second', 'deleted', 'someone-else', 'first'];
    insert('old-video', 'video', {}, { assetIds: originalIds });
    put('assets', 'first', owner, { id: 'first' });
    put('assets', 'second', owner, { id: 'second' });
    put('assets', 'someone-else', other, { id: 'someone-else' });
    insert('rolling-parent', 'video', { rollingPlan: { segments: [5, 5] } });
    insert('regular-chat', 'agent', { purpose: 'agent' });
    insert('detail-row', 'image', { detailRowId: 'screen-1' });
    insert('old-detail-row', 'image', { purpose: 'detail-set.generate' });
    insert('depth-video', 'video', { depthQuoteId: 'depth' });
    insert('old-depth-video', 'video', { purpose: 'depth-video-clone.generate' });
    insert('rolling-child', 'video', { rollingChild: true, rollingParentJobId: 'rolling-parent' });
    insert('old-canvas-image', 'image');
    insert('old-canvas-video', 'video');
    insert('new-canvas-image', 'image', {}, { historySurface: 'canvas' });
    insert('isolated-other-image', 'image', { requestId: 'request-old-canvas-video' }, { owner: other });
    insert('model-canary', 'image', { purpose: 'commerce-canary' });
    insert('card-canary', 'video', { purpose: 'commerce-card-canary' });
    put('workflows', 'first-workflow', owner, { steps: {
      completed: { jobId: 'old-canvas-image' },
      reserved: { requestId: 'request-old-canvas-video' },
    } });

    assert.equal((await GET(request())).status, 401);
    const independentJobs = ['old-image', 'old-video', 'ordinary-image-revision', 'regular-chat', 'rolling-parent'];
    assert.deepEqual(await readIds(firstSession), independentJobs);
    assert.deepEqual(await readIds(secondSession), ['isolated-other-image']);
    const previewIds = async (scoped: boolean) => {
      const response = await GET(request(firstSession, scoped));
      const data = await response.json() as { jobs: Array<{ id: string; assetIds: string[] }> };
      return data.jobs.find(row => row.id === 'old-video')?.assetIds;
    };
    assert.deepEqual(await previewIds(true), ['second', 'first']);
    assert.deepEqual(await previewIds(false), originalIds);
    const legacyList = await readIds(firstSession, false);
    assert.ok(['detail-row', 'depth-video', 'rolling-child', 'old-canvas-image', 'old-canvas-video', 'new-canvas-image']
      .every(id => legacyList.includes(id)));
    assert.ok(!legacyList.includes('model-canary') && !legacyList.includes('card-canary'));

    // Newer internal rows must not push genuine standalone results out of the list.
    for (let index = 0; index < 500; index++) {
      insert('new-detail-' + index, 'image', { detailRowId: String(index) });
    }
    assert.deepEqual(await readIds(firstSession), independentJobs);
    for (let index = 0; index < 500; index++) {
      insert('new-ordinary-image-' + index, 'image');
    }
    const independentWindow = await readIds(firstSession);
    assert.equal(independentWindow.length, 503);
    assert.ok(['old-video', 'regular-chat', 'rolling-parent'].every(id => independentWindow.includes(id)));
    console.log('PASS commerce standalone histories, legacy workflow ownership, account isolation and bounded list');
  } finally {
    db().close();
  }
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
