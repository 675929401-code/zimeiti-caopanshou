import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('tsx/package.json'))('esbuild');
const origin = process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin, 'http://127.0.0.1:5000');
const auth = { Authorization: 'Bearer ' + process.env.LOCAL_NAV_ADMIN_TOKEN, 'x-admin-step-up': process.env.LOCAL_ADMIN_STEP_UP_TOKEN };
const response = await fetch(origin + '/api/admin/models?scope=exchange-sheet', { headers: auth });
assert.equal(response.status, 200);
const inventory = await response.json();
assert.ok(Array.isArray(inventory.rows) && inventory.rows.length);
const letters = inventory.rows.map(row => String(row[3] || ""));
assert.equal(letters[0], "A");
assert.deepEqual(letters.filter(Boolean), letters.filter(Boolean).toSorted(), "relay export channel order");
const noScope = await fetch(origin + '/api/admin/models?scope=exchange-sheet', { headers: { Authorization: auth.Authorization } });
assert.equal(noScope.status, 403);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', bypassCSP: true });
  await context.route('**/*', async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== origin) return route.abort();
    return route.continue({ headers: { ...req.headers(), ...auth } });
  });
  await context.addInitScript(({ token, user }) => {
    localStorage.setItem('auth_token', token);
    localStorage.setItem('auth_user', JSON.stringify(user));
    sessionStorage.setItem('entered_app', '1');
  }, { token: process.env.LOCAL_NAV_ADMIN_TOKEN, user: JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user });
  const page = await context.newPage();
  await page.goto(origin + '/admin?tab=models', { waitUntil: 'domcontentloaded' });
  const channelControls = page.getByRole('group', {name:'按渠道筛选'});
  const typeLabels = { drawing:'生成／绘图', text:'对话', video:'视频' };
  for (const [type,label] of Object.entries(typeLabels)) {
    const tab = page.locator(`[data-model-type-filter="${type}"]`);
    await tab.click();
    await channelControls.waitFor();
    const expected = inventory.rows.filter(row=>row[5]===label && row[3]==='A').length;
    const channelA = channelControls.locator('[data-model-channel-filter="A"]');
    assert.equal(Number(await channelA.locator('span').innerText()),expected);
    await channelA.focus();
    await page.keyboard.press('Enter');
    assert.equal(await channelA.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('[data-model-channel-group]').count(),1);
    assert.equal(await page.locator('[data-model-channel-group="A"] [data-model-card]').count(),expected);
  }
  const search = page.getByRole('textbox',{name:'搜索模型'});
  await search.fill('codex-unmatched-catalog-search');
  await page.getByText(/当前筛选下没有匹配的/u).waitFor();
  await page.getByRole('button',{name:'清除筛选'}).click();
  assert.equal(await channelControls.locator('[data-model-channel-filter="all"]').getAttribute('aria-pressed'),'true');
  const groupOrder = await page.locator('[data-model-channel-group]').evaluateAll(groups=>groups.map(group=>group.getAttribute('data-model-channel-group')));
  const letteredGroups = groupOrder.filter(group=>/^[A-Z]$/u.test(group || ''));
  assert.deepEqual(letteredGroups,letteredGroups.toSorted());
  const allVideos = await page.locator('[data-model-card]').count();
  assert.equal(await page.locator('[data-video-channel-health-summary]').count(),0);
  for (const label of ['启用通道','最近正常','需排查记录','无终态证据']) {
    assert.equal(await page.getByText(label,{exact:true}).count(),0);
  }
  const checkedCard = page.locator('[data-model-card]').filter({has:page.getByRole('button',{name:'连接检查（不生成）',exact:true})}).first();
  await checkedCard.waitFor();
  const singleDetails = checkedCard.locator('summary').filter({hasText:'维护记录与检测详情'});
  if (await singleDetails.count()) {
    await singleDetails.click();
    await singleDetails.click();
  }
  await channelControls.locator('[data-model-channel-filter="C"]').click();
  await page.getByRole('button',{name:'调整模型排序'}).click();
  assert.equal(await page.locator('[data-model-channel-group]').count(),0);
  assert.equal(await page.locator('[data-model-card]').count(),allVideos,'排序视图使用类型下的完整列表');
  assert.equal(await page.locator('[data-model-card]').first().getAttribute('draggable'),'true');
  assert.equal(await page.getByTestId('save-model-order').isDisabled(),true);
  await page.getByRole('button',{name:'返回渠道分组'}).click();
  assert.equal(await channelControls.locator('[data-model-channel-filter="C"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-model-card]').first().getAttribute('draggable'),'false');
  await channelControls.locator('[data-model-channel-filter="all"]').click();
  await page.locator('[data-model-channel-group="A"]').first().scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'模型资源池不应横向溢出');
  await fs.mkdir(".codex-evidence/model-intake-20261210",{recursive:true});
  await page.screenshot({path:".codex-evidence/model-intake-20261210/admin-model-channel-groups.png"});
  await page.getByRole('button', { name: '批量导入与导出', exact: true }).click({timeout:45000});
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '导出中转站 Excel' }).click()]);
  const file = await download.path();
  const archive = require('fflate').unzipSync(new Uint8Array(await fs.readFile(file)));
  const workbookXml = Buffer.from(archive['xl/workbook.xml']).toString('utf8');
  const sheetOrder = [...workbookXml.matchAll(/<sheet name="([^"]+)"/gu)].map(match=>match[1]);
  assert.deepEqual(sheetOrder,['生图模型','对话模型','视频模型','价格明细','填写说明']);
  await dialog.locator('input[type=file]').setInputFiles({ name:'目录.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await fs.readFile(file) });
  await dialog.getByText(new RegExp(inventory.rows.length+' 条仅查阅')).waitFor();
  const [blank] = await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'下载固定模板'}).click()]);
  assert.equal(blank.suggestedFilename(),'中转站模型固定模板.xlsx');
  await dialog.locator('input[type=file]').setInputFiles({name:blank.suggestedFilename(),mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await fs.readFile(await blank.path())});
  await dialog.getByText(/1 条待补资料/u).waitFor();
  const desktopFile = process.argv[2];
  if (desktopFile) {
    await dialog.locator('input[type=file]').setInputFiles(path.resolve(desktopFile));
    await dialog.getByText(new RegExp(path.basename(desktopFile)+' · 0 条待导入')).waitFor();
  }
  const script=await build({stdin:{contents:"export {writeModelXlsx,readModelWorkbook} from './src/lib/model-exchange-xlsx';export {sheetToModelManifest,SHEET_HEADERS} from './src/lib/model-exchange-sheet';export {readModelIntake} from './src/lib/model-intake-sheet';",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'modelBook',platform:'browser',tsconfig:'tsconfig.json'});
  await page.addScriptTag({content:script.outputFiles[0].text});
  const mixed=await page.evaluate(rows=>{
    const api=window.modelBook;
    const picked=[['对话','元/百万Token'],['生成／绘图','元/次'],['视频','元/输出秒'],['视频','元/百万Token']].map(([kind,unit])=>rows.find(r=>r[5]===kind&&r[8]===unit&&r[24]&&r[30]==='已启用'&&r[29]==='已配置'));
    if(picked.some(r=>!r)) throw Error('three configured model types required');
    const candidates=picked.map((r,i)=>{const copy=r.slice(); copy[0]='导入';copy[6]='Workbook acceptance '+i;copy[7]='workbook-local-acceptance-'+i;return copy;});
    const sample=api.writeModelXlsx(candidates);
    const workbook=api.readModelWorkbook(sample);
    if (!workbook.prices || workbook.prices.length <= 4) throw Error('pricing must be split into a separate table');
    const projected=api.readModelIntake(workbook.models,workbook.prices);
    if (projected.manifest.models.length!==4) throw Error('mixed pricing did not normalize');
    const legacy=api.sheetToModelManifest([[...api.SHEET_HEADERS,'API 密钥'],...candidates.map(row=>[...row,'workbook-secret-sentinel'])]);
    if(JSON.stringify(legacy).includes('workbook-secret-sentinel'))throw Error('display-only key entered request');
    return Array.from(sample);
  },inventory.rows);
  await dialog.locator('input[type=file]').setInputFiles({name:'新增三类.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(mixed)});
  await dialog.getByRole('button',{name:'预检清单'}).click();
  await dialog.getByRole('table').waitFor();
  const statuses=await dialog.locator('tbody tr td:last-child').allTextContents();
  if(await dialog.getByRole('button',{name:'保存为候选'}).isDisabled()) throw Error('三类预检：'+statuses.join(' / '));
  assert.equal(statuses.length,4);
  const mixedIntake=await page.evaluate(rows=>{
    const api=window.modelBook;
    const model=rows.find(r=>r[5]==='视频'&&r[8]==='元/输出秒'&&r[30]==='已启用');
    const pending=Array(api.SHEET_HEADERS.length).fill('');
    pending[0]='待补资料';pending[5]='视频';pending[6]='缺资料模型';pending[7]='pending-example';
    const group=[...model];group[0]='核对变更';group[36]='截图确认的新分组';
    return Array.from(api.writeModelXlsx([pending,group]));
  },inventory.rows);
  await dialog.locator('input[type=file]').setInputFiles({name:'采集.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(mixedIntake)});
  await dialog.getByText('待补资料与变更核对（2 条）').click();
  await dialog.getByText(/与当前配置有差异：站点分组/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'保存为候选'}).isDisabled(),true);
  await dialog.locator('input[type=file]').setInputFiles({name:'错误.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.getByRole('button',{name:'保存为候选'}).isDisabled(),true);
  let scanned = 0;
  let failed = 0;
  let skipped = 0;
  let observed = 0;
  if (process.env.MODEL_INTAKE_SCAN_A === "1") {
    await dialog.getByText("中转站 A · 目录变化", {exact:true}).click();
    const check = page.waitForResponse(response => response.url().endsWith("mode=relay-catalog"), {timeout:90000});
    await dialog.getByRole("button", {name: "免费检查 A 站"}).click();
    const response = await check;
    assert.equal(response.status(), 200);
    const catalog = await response.json();
    assert.ok(catalog.checked > 0 && catalog.observed > 0 && catalog.baselineSaved, "LIVE_RELAY_CATALOG_REQUIRED");
    scanned = catalog.checked;
    failed = catalog.failed;
    skipped = catalog.skipped;
    observed = catalog.observed;
    assert.equal(catalog.failures.length, failed);
    if (failed) {
      await dialog.getByText(/查看目录读取失败的原因/).click();
      await dialog.getByText(catalog.failures[0].reason, {exact:false}).first().waitFor();
    }
    await dialog.getByText(/已保存本次基线/).waitFor();
    const available = dialog.getByRole("checkbox", {name: /^采集 /u});
    if (await available.count()) {
      await available.first().check();
      const [intake] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", {name:/导出所选采集项/u}).click()]);
      await dialog.locator("input[type=file]").setInputFiles({name:"A站-待采集模型.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:await fs.readFile(await intake.path())});
      await dialog.getByText(/1 条待补资料/u).waitFor();
    }
  }
  await fs.mkdir(".codex-evidence/model-intake-20261210",{recursive:true});
  await page.screenshot({path:".codex-evidence/model-intake-20261210/admin-intake.png"});
  for(const tab of ["workspace-models","agents"]){
    const res=await page.goto(origin + "/admin?tab=" + tab,{waitUntil:"domcontentloaded"});
    assert.equal(res.status(),200);
    await page.getByText(tab==="workspace-models"?"工作台配置":"智能体管理",{exact:true}).first().waitFor({timeout:12000});
  }
  console.log(JSON.stringify({passed:true,exported:inventory.rows.length,channelsByType:true,keyboardFilter:true,fullOrderView:true,videoSummaryRemoved:true,singleModelCheckAvailable:true,bulkPreview:4,pendingAndGroupComparison:true,privateKeyExcluded:true,desktopSheetRead:Boolean(desktopFile),scanned,failed,skipped,observed,noModelConfigurationWrites:true}));
} finally { await browser.close(); }
