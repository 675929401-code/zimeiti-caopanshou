import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const origin = 'http://127.0.0.1:5000';
const output = path.resolve('.codex-evidence', 'commerce-delivery-alignment');
const checklist = path.resolve('..', '00_新窗口启动入口', '带货创作整站重建-新窗口开工清单.md');
const screen = (id, index, finalPrompt) => ({
  id, index, final_prompt: finalPrompt, module_purpose: '卖点图 / 功效', aspect_ratio: '1:1',
  canvas: { ratio: '1:1', size: '1200x1200', reason: '合成验收' },
  referenced_image_asset_ids: ['fixture-reference'],
});
const edited = screen('screen-1', 1, '新规格：500 毫升');
const second = screen('screen-2', 2, '展示杯盖');
const legacy = screen('screen-1', 1, '旧商品旧规格');
const stale = screen('screen-1', 1, '旧规格：350 毫升');
const projectId = 'f1f6b56e-81a2-4890-aaa6-55b0d42ca1d4';
const currentAnalysis = 'fixture-current-analysis';
const olderAnalysis = 'fixture-previous-analysis';

function rowResult(row, asset) {
  return { row, jobId: asset, requestId: asset, job: { id: asset, status: 'succeeded', assetIds: [asset] } };
}

function fixtureSession(showNewRun) {
  const run = (id, sourceAnalysisJobId, rows) => ({ id, status: 'completed', sourceAnalysisJobId, rows });
  const runs = [
    run('run-history', olderAnalysis, [rowResult(legacy, 'older-product')]),
    run('run-stale', currentAnalysis, [rowResult(stale, 'stale-first'), rowResult(second, 'current-second')]),
  ];
  if (showNewRun) runs.push(run('run-corrected', currentAnalysis, [rowResult(edited, 'current-first')]));
  return {
    id: projectId, revision: showNewRun ? 2 : 1, assets: [], references: [], rows: [edited, second],
    analysisJobId: currentAnalysis, runs,
    config: {
      generation_mode: 'set', image_count: 2, output_language: 'zh', output_format: 'PNG',
      resolution: '1K', export_width: 200, single_image_type: '首图 / 主视觉', extra_instruction: '',
    },
  };
}

async function survey(context, report) {
  const plan = await fs.readFile(checklist, 'utf8');
  const entries = [...plan.matchAll(/^\| (\d\d) \| [^|]+ \| ([^|]+) \| `(\/commerce[^`]+)` \|/gmu)]
    .map(([, id, label, route]) => ({ id, label: label.trim(), route }));
  assert.equal(entries.length, 43, 'Expected 43 documented display entries');
  const screenshots = new Set(['01', '02', '03', '16', '27', '38', '39']);
  for (let start = 0; start < entries.length; start += 3) {
    await Promise.all(entries.slice(start, start + 3).map(async (entry) => {
      const page = await context.newPage();
      const row = { ...entry, status: 0, finalRoute: '', overflow: null, surfacedLabel: false, errors: [] };
      page.on('pageerror', error => row.errors.push(error.message.slice(0, 220)));
      try {
        const response = await page.goto(origin + entry.route, { waitUntil: 'domcontentloaded', timeout: 20_000 });
        row.status = response?.status() ?? 0;
        await page.locator('.commerce-root').first().waitFor({ timeout: 5_000 });
        await page.waitForTimeout(screenshots.has(entry.id) ? 1200 : 440);
        const url = new URL(page.url());
        row.finalRoute = url.pathname + url.search;
        const ui = await page.locator('body').evaluate(body => ({
          text: body.innerText, overflow: Math.max(0, body.scrollWidth - window.innerWidth),
          headings: Array.from(body.querySelectorAll('h1, h2, h3')).filter(el => el.getClientRects().length).slice(0, 9).map(el => el.textContent),
        }));
        row.overflow = ui.overflow;
        row.surfacedLabel = ui.text.includes(entry.label);
        row.headings = ui.headings;
        if (screenshots.has(entry.id)) await page.screenshot({ path: path.join(output, 'entry-' + entry.id + '.png') });
      } catch (error) {
        row.errors.push(String(error.message).split('\n')[0]);
      } finally {
        report.entries.push(row);
        await page.close();
      }
    }));
  }
  report.entries.sort((a, b) => a.id.localeCompare(b.id));
}

async function verifyDetail(context, report) {
  const page = await context.newPage();
  const colorTile = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#e0b57f' } }).png().toBuffer();
  let showNewRun = false;
  const fetchedAssets = [];
  await page.route('**/api/commerce/detail-sets?**', route => route.fulfill({ json: { session: fixtureSession(showNewRun) } }));
  await page.route('**/api/commerce/detail-sets', route => route.fulfill({ json: { sessions: [] } }));
  await page.route('**/api/commerce/assets/*', route => {
    fetchedAssets.push(new URL(route.request().url()).pathname.split('/').at(-1));
    return route.fulfill({ contentType: 'image/png', body: colorTile });
  });
  const projectRoute = '/commerce/toolbox/ecommerce-image-set?projectId=' + projectId;
  await page.goto(origin + projectRoute);
  await page.getByRole('button', { name: '生成结果', exact: true }).click();
  const prepare = page.getByRole('button', { name: '准备连续长图与编号切片' });
  assert.equal(await prepare.isDisabled(), true, 'Stale first-screen output must not enter the delivery');
  await page.getByText('还有 1 屏缺少与当前方案一致的成图。', { exact: false }).waitFor();
  await page.getByRole('button', { name: '查看 1 屏待更新图片' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '全部已生成' }).count(), 0);
  await page.getByRole('button', { name: '保存当前方案 1 张' }).waitFor();
  assert.ok(await page.getByRole('link', { name: '保存图片', exact: true }).count() >= 3, 'Old runs stay individually downloadable');
  await page.screenshot({ path: path.join(output, 'detail-stale-fixture.png') });

  showNewRun = true;
  await page.reload();
  await page.getByRole('button', { name: '生成结果', exact: true }).click();
  const firstVersion = page.getByRole('combobox', { name: '第1屏历史版本' }).last();
  assert.equal(await firstVersion.inputValue(), 'run-corrected');
  await firstVersion.selectOption('run-stale');
  assert.equal(await prepare.isDisabled(), true, 'Explicitly selecting stale history disables export');
  await firstVersion.selectOption('run-corrected');
  fetchedAssets.splice(0);
  await prepare.click();
  const exported = page.getByRole('link', { name: '商详-连续长图.png', exact: false });
  await exported.waitFor();
  assert.match(await exported.innerText(), /200×400/u);
  assert.deepEqual(fetchedAssets, ['current-first', 'current-second']);
  await page.screenshot({ path: path.join(output, 'detail-export-fixture.png') });
  report.detail = { passed: true, fixture: true, orderedAssets: fetchedAssets, width: 200, height: 400 };
  await page.close();
}

async function verifyQuote(context, kind) {
  const page = await context.newPage();
  let quotes = 0;
  const submissions = [];
  const model = {
    id: 'fixture-' + kind + '-model', displayName: '报价验收模型', publicPrice: 1.01,
    configurationSelectable: true, generationReady: true, modeCompatible: true, capabilities: { available: true },
  };
  await page.route('**/api/commerce/models?kind=' + kind + '&**', route => route.fulfill({ json: {
    models: [model], defaultCompatibleModelId: model.id, configurationReady: true, userSelectable: true,
  } }));
  await page.route('**/api/commerce/quotes?estimate=1', route => route.fulfill({ json: { quote: { payableTotal: 1.01 } } }));
  await page.route('**/api/commerce/quotes', route => {
    quotes++;
    return route.fulfill({ status: 201, json: { quote: {
      id: 'test-quote-' + quotes, model, inputFingerprint: 'frozen-input-' + quotes, payableTotal: 1.2345,
      expiresAt: Date.now() + 60_000,
    } } });
  });
  await page.route('**/api/commerce/jobs', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { jobs: [] } });
    submissions.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { job: {
      id: 'fixture-job', input: { kind, prompt: '本地报价测试' },
      model, status: 'queued', assetIds: [], createdAt: Date.now(), updatedAt: Date.now(),
    } } });
  });
  const label = kind === 'image' ? '图片' : '视频';
  await page.goto(origin + '/commerce/toolbox/' + kind + '-generation' + (kind === 'video' ? '?mode=generate' : ''));
  await page.getByRole('textbox', { name: label + '创作要求' }).fill('拍摄蓝色水杯的桌面特写，本地验收样本。');
  const generate = page.getByRole('button', { name: new RegExp('立即生成' + label, 'u') });
  async function chooseQuote(accepted) {
    await Promise.all([
      page.waitForEvent('dialog', { timeout: 10_000 }).then(async dialog => {
        assert.match(dialog.message(), /报价验收模型.*本次应付 ¥1\.2345/su);
        assert.deepEqual(submissions, []);
        if (accepted) await dialog.accept();
        else await dialog.dismiss();
      }),
      generate.click({ timeout: 10_000 }),
    ]);
  }
  await chooseQuote(false);
  await page.getByText('已取消，未提交生成任务。').waitFor();
  assert.deepEqual(submissions, []);

  const [created] = await Promise.all([
    page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/commerce/jobs', { timeout: 10_000 }),
    chooseQuote(true),
  ]);
  const request = created.postDataJSON();
  assert.equal(request.quoteId, 'test-quote-2');
  assert.equal(request.inputFingerprint, 'frozen-input-2');
  assert.ok(request.clientRequestId);
  await page.getByText('任务已提交，结果会保存到带货创作资产库。').waitFor();
  assert.equal(submissions.length, 1);
  await page.screenshot({ path: path.join(output, kind + '-quote-fixture.png') });
  await page.close();
  return { kind, passed: true, fixture: true, quotations: quotes, recordsBeforeConfirmation: 0, enteredQueueAfterConfirmation: 1 };
}

async function verifyHomepageCatalog(context, report) {
  const page = await context.newPage();
  const live = await fetch(origin + '/api/commerce/home-catalog').then(response => response.json());
  const baseline = live.catalog;
  let published = { scenarios: [], imageSkills: [], quickTools: [] };
  await page.route('**/api/commerce/home-catalog', route => route.fulfill({ json: { ok: true, catalog: published } }));
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  async function open(pathname) {
    const catalogRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/commerce/home-catalog');
    await page.goto(origin + pathname);
    await catalogRead;
  }

  await open('/commerce');
  await page.getByRole('textbox', { name: '首页创作要求' }).waitFor();
  await page.locator('.cs-scene-grid').waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('navigation', { name: '快捷工具' }).count(), 0);
  await open('/commerce/toolbox/image-generation?tool=white-background');
  await page.getByRole('textbox', { name: '图片创作要求' }).waitFor();
  await page.locator('.ca-skill-chip').getByText('商品白底图').waitFor();
  assert.equal(await page.locator('.cs-scenes-nav section button').count(), 0);

  const original = baseline.imageSkills.find(skill => skill.id === 'white-background');
  assert.ok(original, 'Expected published default white background skill');
  published = {
    scenarios: [],
    quickTools: [],
    imageSkills: [{ ...original, name: '运营验收白底图', description: '保留商品包装和标识', category: '验收分类',
      displayOverrides: { description: true, category: true } }],
  };
  await open('/commerce/toolbox/image-generation?tool=white-background');
  const sidebar = page.locator('.cs-scenes-nav');
  await sidebar.getByRole('button', { name: /运营验收白底图.*保留商品包装和标识/u }).waitFor();
  await sidebar.getByRole('heading', { name: '验收分类' }).waitFor();
  await page.locator('.ca-skill-chip').getByText('运营验收白底图').waitFor();
  assert.equal(await sidebar.locator('section button').count(), 1);
  assert.ok(await page.locator('.ca-image-example img').first().getAttribute('src'));
  assert.deepEqual(pageErrors, []);
  await page.screenshot({ path: path.join(output, 'home-catalog-override-fixture.png') });
  report.homepageCatalog = { passed: true, fixture: true, allHiddenGroups: 3, legacyImageLink: true, displayOverrides: true };
  await page.close();
}

async function verifyRemixEntries(context, report) {
  const page = await context.newPage();
  const opens = [];
  await page.route('**/api/commerce/prompt-assist', async route => {
    if (route.request().method() !== 'POST') return route.abort('blockedbyclient');
    opens.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: '复核用项目读取失败' } });
  });
  const waitForShots = () => page.waitForURL(url => url.pathname === '/commerce/toolbox/hot-video-remix' && url.searchParams.get('mode') === 'shots');
  const waitForProject = () => page.getByRole('dialog', { name: '参考视频拆解' }).getByText('复核用项目读取失败').waitFor();
  await page.goto(origin + '/commerce');
  await page.locator('.cs-scene-grid').getByRole('button', { name: /爆款裂变/u }).click();
  await waitForShots();
  await waitForProject();
  await page.getByRole('button', { name: '批量剪辑', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('mode') === 'batch');
  await page.locator('[aria-label="爆款视频二创工作台"]').waitFor();
  // The lesson opens a separate editor. Hold the canvas list so a fast response
  // cannot hide a dependency on canvas ownership or a timing race.
  let resumeList;
  const pendingList = new Promise(resolve => { resumeList = resolve; });
  const listRequested = page.waitForRequest(request =>
    request.method() === 'GET' && new URL(request.url()).pathname === '/api/commerce/canvases');
  await page.route('**/api/commerce/canvases', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    await pendingList;
    await route.fulfill({ json: { ownerId: 'lesson-fixture', canvases: [] } });
  });
  try {
    await page.goto(origin + '/commerce/canvas');
    await page.getByRole('button', { name: '播放视频教程 2', exact: true }).click();
    await page.getByRole('button', { name: '操作步骤' }).click();
    await listRequested;
    await page.getByRole('button', { name: '打开智能编导' }).click();
    await waitForShots();
    await waitForProject();
  } finally {
    resumeList();
  }
  assert.ok(opens.length >= 2 && opens.every(body => body.action === 'open-reference' && body.approach === 'shots'));
  await page.goto(origin + '/commerce/toolbox/hot-video-remix');
  await page.locator('[aria-label="爆款视频二创工作台"]').waitFor();
  assert.equal(new URL(page.url()).search, '');
  await page.goto(origin + '/commerce/toolbox/depth-video-clone');
  await page.getByRole('textbox', { name: '深度复刻补充说明' }).waitFor();
  report.remixNavigation = { passed: true, homepage: 'shots', canvasLesson: 'shots', slowCanvasList: true, batch: true, defaultBatch: true, dedicatedDepth: true };
  await page.close();
}

export async function main() {
  assert.equal(process.env.LOCAL_NAV_ORIGIN, origin);
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token, 'Run with the local administrator session wrapper');
  const identity = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
  const version = await fetch(origin + '/api/version').then(res => res.json());
  const browserExecutable = 'F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/.cache/ms-playwright/chromium-1228/chrome-win64/chrome.exe';
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
  const report = { sourceVersion: version.sourceVersion, buildId: version.buildId, viewport: [1440, 900], entries: [], blockedWrites: {} };
  async function isolatedContext() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    await context.addCookies([{ name: 'auth_token', value: token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    await context.addInitScript(({ token, identity, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_user', JSON.stringify(identity));
      sessionStorage.setItem('entered_app', '1');
    }, { token, identity, origin });
    await context.route('**/*', async route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin === origin && ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        // These GETs may resume earlier tasks. Do not touch any real job during the UI survey.
        if (target.pathname === '/api/commerce/detail-sets') return route.fulfill({ json: { sessions: [] } });
        if (target.pathname === '/api/commerce/depth-video-clones') return route.fulfill({ json: { sessions: [] } });
        return route.continue();
      }
      if (target.origin === origin) {
        const event = request.method() + ' ' + target.pathname;
        report.blockedWrites[event] = (report.blockedWrites[event] || 0) + 1;
      }
      return route.abort('blockedbyclient');
    });
    return context;
  }
  async function runIsolated(check) {
    const context = await isolatedContext();
    try { return await check(context); }
    finally { await context.close(); }
  }
  try {
    const headers = { Authorization: 'Bearer ' + token };
    const status = async route => (await fetch(origin + route, { headers, redirect: 'manual' })).status;
    const homepageOverview = await fetch(origin + '/api/admin/commerce/home-catalog', { headers });
    const { overview } = homepageOverview.ok ? await homepageOverview.json() : {};
    const health = await fetch(origin + '/api/commerce/health').then(response => response.json());
    report.runtime = Object.fromEntries(['runtimeMode', 'configurationReady', 'configurationMode', 'readyForPaidJobs', 'providerAcceptance', 'overallComplete'].map(key => [key, health[key]]));
    report.admin = {
      configurationOverview: await status('/api/admin/commerce'),
      homepageConfiguration: homepageOverview.status,
      homepageGroups: overview?.groups.map(group => ({
        kind: group.kind, entries: group.items.length,
        withPublishedOverrides: group.items.filter(item => item.entry?.publishedPayload).length,
      })),
      developerSession: await status('/api/auth/dev-session'),
    };
    const quoteOnly=process.argv.includes('--quote-only');
    if (!process.argv.includes('--detail-only')&&!quoteOnly) await runIsolated(context => survey(context, report));
    if (!process.argv.includes('--survey-only')) {
      if (!quoteOnly) await runIsolated(context => verifyDetail(context, report));
      report.quote = [];
      for (const kind of ['image', 'video']) {
        report.quote.push(await runIsolated(context => verifyQuote(context, kind)));
      }
      if (!quoteOnly) {
        await runIsolated(context => verifyHomepageCatalog(context, report));
        await runIsolated(context => verifyRemixEntries(context, report));
      }
    }
  } catch (error) {
    report.error = String(error.message).split('\n')[0];
    throw error;
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify({ sourceVersion: report.sourceVersion, buildId: report.buildId, entries: report.entries.length, detail: report.detail, quote: report.quote, homepageCatalog: report.homepageCatalog, remixNavigation: report.remixNavigation, admin: report.admin }));
}
