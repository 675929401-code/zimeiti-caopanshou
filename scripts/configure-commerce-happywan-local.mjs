// Run through with-local-admin-session and with-local-admin-step-up-session.
// Dry run by default. Apply only an explicitly reviewed diff. No provider or billing requests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
const origin = process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin, 'http://127.0.0.1:5000');
const db = new URL(process.env.DATABASE_URL);
assert.equal(db.host + db.pathname, '127.0.0.1:54322/zimeiti_local');
const token = process.env.LOCAL_NAV_ADMIN_TOKEN, step = process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
assert.ok(token && step);
const headers = { Authorization: 'Bearer ' + token, 'x-admin-step-up': step, 'Content-Type': 'application/json', Origin: origin };
const releases = '/api/admin/workspace-model-releases';
const editor = '/api/admin/workspace-models';
async function api(path, command) {
  const response = await fetch(origin + path, { headers, method: command ? 'POST' : 'GET',
    body: command && JSON.stringify(command), signal: AbortSignal.timeout(45000), cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw Error(path + ' ' + response.status + ' ' + (result.code || result.error));
  return result;
}
const folder = '.codex-evidence/workspace-sync-' + Date.now();
await mkdir(folder, { recursive: true });
const state = await api(releases);
assert.equal(state.runtimeEnforcement.ready, true);
const source = state.current;
const catalog = await api(editor);
assert.equal(catalog.access.mode, 'manage');
assert.equal(Number(source.release_version), catalog.publication.version);
const next = structuredClone(source.snapshot);
const poolPath = '/api/admin/model-pool-releases';
const pool = (await api(poolPath)).current;
assert.ok(pool?.id && pool.snapshot_sha256 && pool.status==='published');
const enabled = new Set(pool.snapshot.models.filter(m=>m.catalogState==='enabled').map(m=>m.kind+':'+m.id));
for (const surface of Object.values(next.surfaces)) for (const id of surface.assignedModelIds)
  assert.ok(enabled.has(surface.kind+':'+id),'Existing assignment no longer available; abort without changing it');
next.modelPoolRelease={releaseId:pool.id,snapshotSha256:pool.snapshot_sha256};
console.log('pool version',pool.release_version);
const targets = ['commerce-video','commerce-generation-video'];
const wanted = new Set(['toapis-happywan','toapis-happywan-prime']);
const ids = s => s.models.filter(m => m.assigned).map(m => m.id);
const additions = {};
for (const s of catalog.surfaces) {
  const current = next.surfaces[s.id];
  assert.deepEqual(ids(s), current.orderedModelIds, 'editor and live configuration disagree on ' + s.id);
  if (!targets.includes(s.id)) continue;
  const choices = s.models.filter(m => wanted.has(m.id));
  assert.equal(choices.length, wanted.size, 'Both local HappyWan routes must exist');
  console.log(s.id,JSON.stringify(choices.map(m=>[m.id,m.assigned,m.publishable,m.compatible,m.priceReady,m.active,m.hidden,m.catalogDisplayable])));
  const eligible = choices.filter(m => !m.assigned && m.publishable && m.compatible && m.active && !m.hidden &&
    m.priceReady && m.catalogDisplayable && m.kind === current.kind);
  const models=eligible;
  assert.equal(models.length+choices.filter(m=>m.assigned).length,wanted.size,'A local deployment is not eligible');
  additions[s.id] = models.map(({ id, name }) => ({ id, name }));
  for (const m of models) {
    assert.ok(!current.assignedModelIds.includes(m.id));
    current.assignedModelIds.push(m.id);
    current.orderedModelIds.push(m.id);
  }
}
assert.deepEqual(Object.keys(additions).sort(),[...targets].sort());
const hash = createHash('sha256').update(JSON.stringify({ base: source.id, pool: pool.id, additions })).digest('hex');
console.log(folder, hash);
console.log(Object.fromEntries(Object.entries(additions).map(([k, v]) => [k, v.length])));
await writeFile(folder + '/change.json', JSON.stringify({ base: source.id, hash, additions, before: source.snapshot }, null, 2));
const apply = process.argv.find(arg => arg.startsWith('--apply='));
if (apply && Object.values(additions).some(rows => rows.length)) {
  assert.equal(apply, '--apply=' + hash);
  const candidate = await api(releases, { action: 'draft', snapshot: next, changeNote: '仅为本机带货普通视频与复刻补入 HappyWan 和 HappyWan Prime，保留原顺序' });
  const releaseId = candidate.release.id;
  const normalize = surfaces => Object.fromEntries(Object.entries(surfaces).map(([key, s]) =>
    [key, { ...s, assignedModelIds: [...s.assignedModelIds].sort() }]));
  try {
    const { release } = await api(releases, { action: 'validate', releaseId });
    assert.equal(release.status, 'validated');
    assert.deepEqual(normalize(release.snapshot.surfaces), normalize(next.surfaces));
    const { preview } = await api(releases + '?previewReleaseId=' + encodeURIComponent(releaseId));
    assert.equal(preview.current.releaseId, source.id);
    assert.deepEqual(preview.diff.modelPoolRelease.after,next.modelPoolRelease);
    assert.equal((await api(poolPath)).current.id,pool.id);
    assert.ok(preview.diff.surfaces.every(s=>!s.assignments.removed.length && s.assignments.added.every(id=>targets.includes(s.surface)&&wanted.has(id))));
    await api(releases, { action: 'publish', releaseId, previewSha256: preview.previewSha256 });
  } catch (e) {
    const latest = await api(releases);
    if (latest.current.id !== releaseId) {
      await api(releases, { action: 'discard', releaseId }).catch(() => {});
      throw e;
    }
  }
  const after = (await api(releases)).current;
  assert.equal(after.id, releaseId);
  assert.deepEqual(normalize(after.snapshot.surfaces), normalize(next.surfaces));
  const readback = await api(editor);
  for (const s of readback.surfaces) assert.deepEqual(ids(s), next.surfaces[s.id].orderedModelIds);
  console.log('readback', after.release_version, readback.surfaces.length);
}
