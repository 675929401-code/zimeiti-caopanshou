#!/usr/bin/env node
// Run through with-local-admin-session.mjs and with-local-admin-step-up-session.mjs.
// Default is read-only. --roundtrip-local adds and removes one unassigned local image model.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const origin = process.env.LOCAL_NAV_ORIGIN;
const auth = process.env.LOCAL_NAV_ADMIN_TOKEN;
const step = process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
const identity = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || '{}');
assert.equal(origin, 'http://127.0.0.1:5000');
assert.ok(auth && step && identity.user?.id);
const db = new URL(process.env.DATABASE_URL);
assert.equal(db.host + db.pathname, '127.0.0.1:54322/zimeiti_local');
const write = process.argv.includes('--roundtrip-local');
const out = path.resolve('.codex-evidence', 'workspace-edit-' + Date.now());
await fs.mkdir(out, { recursive: true });
const endpoint = '/api/admin/workspace-models';
const headers = { Authorization: 'Bearer ' + auth, 'x-admin-step-up': step };
async function api(suffix = '', command) {
  const response = await fetch(origin + endpoint + suffix, {
    method: command ? 'POST' : 'GET', headers: { ...headers, 'Content-Type': 'application/json', Origin: origin },
    body: command && JSON.stringify(command), cache: 'no-store', signal: AbortSignal.timeout(30000),
  });
  assert.ok(response.ok, 'catalog HTTP ' + response.status);
  const result = await response.json();
  if (!command && !suffix) assert.equal(result.access.mode, 'manage');
  return result;
}
const projects = {
  storyboard: ['storyboard-image', 'storyboard-video'], 'free-canvas': ['free-canvas-image', 'free-canvas-video'],
  video: ['video-page'], film: ['film-studio-image', 'film-studio-video'],
  'publish-center': ['publish-center-image', 'publish-center-video'], cover: ['cover-studio'],
};
const surface = 'cover-studio';
const assignments = catalog => Object.fromEntries(catalog.surfaces.map(s => [s.id, s.models.filter(m => m.assigned).map(m => m.id)]));
const baseline = await api();
const publicIds = async () => (await api('?readback=' + surface)).models.map(m => m.id);
const beforePublic = await publicIds();
const original = assignments(baseline);
const candidate = baseline.surfaces.find(s => s.id === surface).models.find(m => !m.assigned && m.publishable);
const report = { surfaces: {}, writes: [], releaseRequests: 0, pageErrors: [], restored: false };
console.log(JSON.stringify({ out, initialCounts: Object.fromEntries(Object.entries(original).map(([key, ids]) => [key, ids.length])), candidate: Boolean(candidate) }));
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', serviceWorkers: 'block' });
await context.addInitScript(({ token, user }) => {
  localStorage.setItem('auth_token', token);
  localStorage.setItem('auth_user', JSON.stringify(user));
  sessionStorage.setItem('entered_app', '1');
}, { token: auth, user: identity.user });
let allowed;
await context.route('**/*', async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || /^\/api\/(image|video)\/generate/u.test(url.pathname)) return route.abort();
  if (url.pathname.includes('workspace-model-releases')) report.releaseRequests++;
  if (url.pathname === endpoint && request.method() === 'POST') {
    const body = request.postDataJSON();
    if (!write || allowed === undefined || body.action !== 'assign' || body.modelId !== candidate?.id ||
        body.surface !== surface || body.enabled !== allowed || !body.applyImmediately) return route.abort();
    allowed = undefined;
    report.writes.push(body.enabled ? 'add' : 'remove');
    // Hold the write long enough to observe the optimistic UI before the server replies.
    if (!body.enabled) {
      await page.waitForTimeout(120);
      report.removedBeforeResponse = await editor.locator('[data-model-assignment="' + candidate.id + '"]').count() === 0
        && await editor.locator('table').isVisible();
    }
  }
  return route.continue({ headers: { ...request.headers(), ...headers } });
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', error => report.pageErrors.push(error.name));
const editor = page.locator('[data-workspace-config-root]');
const open = editor.getByRole('button', { name: '从模型池添加' });
const bar = id => editor.locator('[data-testid="workspace-model-order-save-bar"][data-surface-id="' + id + '"]');
const ids = () => editor.locator('[data-model-row]').evaluateAll(rows => rows.map(r => r.dataset.modelRow));
const expected = enabled => enabled ? { ...original, [surface]: [...original[surface], candidate.id] } : original;
async function checkMembership(enabled) {
  const saved = await api();
  assert.deepEqual(assignments(saved), expected(enabled), 'every other surface and order must remain untouched');
  // Public identifiers are opaque. Compare membership changes against the exact original projection.
  const currentPublic = await publicIds();
  assert.deepEqual(currentPublic.filter(id => beforePublic.includes(id)), beforePublic);
  assert.equal(currentPublic.length, beforePublic.length + Number(enabled));
  assert.equal(currentPublic.filter(id => !beforePublic.includes(id)).length, Number(enabled));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await bar(surface).waitFor();
  assert.deepEqual(await ids(), expected(enabled)[surface], 'refresh must retain assignment and order');
}
let attempted = false;
try {
  for (const [project, surfaces] of Object.entries(projects)) {
    await page.goto(origin + '/admin?tab=workspace-models&project=' + project, { waitUntil: 'domcontentloaded' });
    if (project === 'publish-center') await page.getByRole('button', { name: '智能体素材模型', exact: true }).click();
    for (const id of surfaces) {
      if (id !== surfaces[0]) await page.getByTestId('workspace-tab-surface-' + id).click();
      await bar(id).waitFor();
      const rendered = await ids();
      assert.deepEqual(rendered, original[id], 'assigned ' + id);
      assert.doesNotMatch(await editor.innerText(), /模型发布闭环|发布与版本|已发布\s*v\d|待发布\s*v\d|数据库门禁|按预览发布/u);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await open.click();
      const dialog = page.getByRole('dialog', { name: '从模型池添加' });
      await dialog.waitFor();
      const candidates = await dialog.locator('[data-model-candidate]').count();
      assert.equal(candidates, baseline.surfaces.find(s => s.id === id).models.filter(m => !m.assigned).length);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(el => el === document.activeElement, await open.elementHandle(), { timeout: 2500 });
      report.surfaces[id] = { assigned: rendered.length, candidates };
      if (id === 'storyboard-image' || id === surface) await page.screenshot({ path: path.join(out, id + '.jpg') });
      console.log(id, JSON.stringify(report.surfaces[id]));
    }
  }
  if (write) {
    assert.ok(candidate, 'need an eligible unassigned cover model for this optional check');
    assert.deepEqual(assignments(await api()), original);
    for (const enabled of [true, false]) {
      let button;
      if (enabled) {
        await open.click();
        button = page.locator('[data-model-candidate="' + candidate.id + '"]').getByRole('button', { name: '添加', exact: true });
      } else {
        button = editor.locator('[data-model-assignment="' + candidate.id + '"]');
      }
      await button.scrollIntoViewIfNeeded();
      allowed = enabled;
      attempted = true;
      const reply = page.waitForResponse(r => new URL(r.url()).pathname === endpoint && r.request().method() === 'POST');
      await button.click();
      const response = await reply;
      assert.equal(response.status(), 200, 'save ' + JSON.stringify(await response.json()));
      await editor.getByRole('status').filter({ hasText: enabled ? '已添加' : '已移除' }).waitFor();
      assert.equal(await editor.locator('[data-model-row="' + candidate.id + '"]').count(), Number(enabled));
      await checkMembership(enabled);
      console.log(enabled ? 'added' : 'removed', 'admin, public list and reload matched');
    }
    assert.deepEqual(report.writes, ['add', 'remove']);
    assert.equal(report.removedBeforeResponse, true);
  }
  assert.equal(report.releaseRequests, 0);
  assert.deepEqual(report.pageErrors, []);
} catch (error) {
  await page.screenshot({ path: path.join(out, 'failure.jpg') }).catch(() => {});
  console.log('page failure', new URL(page.url()).pathname, 'editor', await editor.count(), 'lock', await page.getByText('解锁后编辑').count());
  throw error;
} finally {
  await browser.close();
  if (attempted) {
    const latest = await api();
    const all = assignments(latest);
    if (all[surface].includes(candidate.id)) {
      assert.deepEqual(all, expected(true), 'stop cleanup on other changes');
      await api('', { action: 'assign', kind: 'image', surface, modelId: candidate.id, enabled: false,
        applyImmediately: true, expectedVersion: latest.publication.version });
    }
    assert.deepEqual(assignments(await api()), original);
    report.restored = true;
  }
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
