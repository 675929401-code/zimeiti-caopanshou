import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const labels = { text: '文案提取', video: '视频提取', format: '文字排版', segment: '智能分段' };
const testLink = 'https://www.douyin.com/video/7391234567890123456';
const recordId = '00000000-0000-4000-8000-000000000632';
const catalog = Object.fromEntries(['video', 'text', 'batch', 'search', 'formatter', 'segmenter'].map(key =>
  [key, { available: true, service: '界面验收', unitPrice: 0, currency: 'CNY', unit: '条' }]));

async function until(check, message) {
  const deadline = Date.now() + 12000;
  do {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  } while (Date.now() < deadline);
  assert.fail(message);
}

export async function main(args) {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  const identity = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || '{}');
  const proofPath = args.find(arg => arg.startsWith('--runtime-proof='))?.slice('--runtime-proof='.length);
  assert.equal(origin, 'http://127.0.0.1:5000');
  assert(token && identity.user?.id && proofPath);
  const proof = JSON.parse((await fs.readFile(proofPath, 'utf8')).replace(/^\uFEFF/u, ''));
  assert(proof.runningLatest && proof.sourceFingerprintCurrent && proof.processMatchesSource);
  assert.equal(proof.diskBuildId, proof.servedBuildId);
  assert.equal((await fs.readFile('.next/BUILD_ID', 'utf8')).trim(), proof.servedBuildId);
  const stamp = new Date().toISOString();
  const output = path.resolve('.codex-evidence/tools-workbench', stamp.replace(/[.:]/g, '-'));
  await fs.mkdir(output, { recursive: true });
  const report = { sourceVersion: proof.sourceVersion, buildId: proof.servedBuildId, passed: false, checks: [], interceptedWrites: [], blockedWrites: [], pageErrors: [], screenshots: [] };
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', serviceWorkers: 'block', acceptDownloads: false });
    await context.addCookies([{ name: 'auth_token', value: token, url: origin, httpOnly: true, sameSite: 'Lax' }]);
    const user = { ...identity.user, themePreference: 'soft-white', themeModePreference: 'light', themePreferenceExpiresAt: new Date(Date.now() + 3600000).toISOString() };
    await context.addInitScript(({ token: authToken, user: profile }) => {
      localStorage.setItem('auth_token', authToken);
      localStorage.setItem('auth_user', JSON.stringify(profile));
      sessionStorage.setItem('entered_app', '1');
      sessionStorage.setItem('trial_dialog_dismissed', '1');
      localStorage.setItem('user_theme_preference', 'soft-white');
      localStorage.setItem('user_theme_mode_preference', 'light');
      localStorage.setItem('user_theme_preference_expires_at', profile.themePreferenceExpiresAt);
    }, { token, user });
    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.continue();
      if (url.origin !== origin) return route.abort('blockedbyclient');
      const json = body => route.fulfill({ json: body });
      if (req.method() === 'POST' && url.pathname === '/api/extract') {
        const { extraction_mode: mode } = req.postDataJSON();
        report.interceptedWrites.push({ route: url.pathname, mode });
        return json({
          success: true,
          texts: mode === 'text' ? [{ row: 1, success: true, platform: '抖音', content: '效率工具文案验收结果。' }] : [],
          videos: mode === 'video' ? [{ row: 1, success: true, platform: '抖音', title: '效率工具视频验收结果', asset_id: recordId }] : [],
        });
      }
      if (req.method() === 'POST' && ['/api/formatter/history', '/api/segmenter/history'].includes(url.pathname)) {
        const body = req.postDataJSON();
        report.interceptedWrites.push({ route: url.pathname });
        return json({ operation_id: body.operation_id, state: 'saved', record: {
          id: recordId, title: body.title?.trim() || null, mode: body.mode,
          char_count: body.char_count ?? body.result_text.length, line_count: body.result_text.split('\n').length,
          segment_count: body.segment_count, created_at: stamp,
        } });
      }
      if (!['GET', 'HEAD'].includes(req.method())) {
        report.blockedWrites.push({ route: url.pathname, method: req.method() });
        return route.abort('blockedbyclient');
      }
      if (url.pathname === '/api/auth/me') return json({ user });
      if (url.pathname === '/api/tools/runtime-catalog') return json({ items: catalog });
      if (url.pathname === '/api/announcements/inbox') return json({ announcements: [], cursor: '' });
      if (url.pathname === '/api/popup-pushes') return json({ success: true, popups: [] });
      if (['/api/extract/history', '/api/formatter/history', '/api/segmenter/history'].includes(url.pathname)) {
        return json({ records: [], items: [], data: [], hasMore: false });
      }
      if (url.pathname.startsWith('/api/extract')) return route.abort('blockedbyclient');
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', error => report.pageErrors.push(error.message.slice(0, 400)));
    const capture = async name => {
      const file = name + '.png';
      await page.screenshot({ path: path.join(output, file), animations: 'disabled' });
      report.screenshots.push(file);
    };
    const tab = key => page.getByRole('tab', { name: labels[key], exact: true });
    const root = page.locator('[data-page="tools"]');
    const panel = () => page.getByRole('tabpanel');
    const artwork = key => root.locator(`[data-tool-art="${key}"][data-active="true"]`);
    const navigate = async key => {
      await tab(key).click();
      await until(() => root.getAttribute('data-tool-tab').then(value => value === key), 'Tool selection must update');
      assert.equal(await tab(key).getAttribute('aria-selected'), 'true');
      assert.equal(new URL(page.url()).searchParams.get('tab'), key);
      assert.equal(await panel().count(), 1);
      await until(() => artwork(key).evaluate(image => image.complete && image.naturalWidth > 0), 'Selected artwork must load');
    };
    await page.goto(origin + '/tools?tab=text', { waitUntil: 'domcontentloaded' });
    assert.equal(new URL(page.url()).pathname, '/tools');
    await tab('text').waitFor();
    assert.equal(await tab('text').getAttribute('aria-selected'), 'true');
    await panel().getByRole('textbox', { name: '文案分享文本或链接' }).waitFor();
    assert.equal(await root.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(255, 255, 255)');
    const colors = await root.locator('[data-tool-choice] svg').evaluateAll(icons => icons.map(icon => getComputedStyle(icon).color));
    assert.equal(new Set(colors).size, 4);
    await until(() => artwork('text').evaluate(image => image.complete && image.naturalWidth > 0), 'Text tool artwork must load');
    await capture('tools-text');
    await page.getByRole('button', { name: '输入分享链接', exact: true }).click();
    assert(await panel().getByRole('textbox', { name: '文案分享文本或链接' }).evaluate(input => input === document.activeElement));
    report.checks.push('white workspace, four tool colors and artwork, and feature-button focus');

    await panel().getByRole('textbox', { name: '文案分享文本或链接' }).fill(testLink);
    await panel().getByRole('button', { name: '提取文案', exact: true }).click();
    await panel().getByText('效率工具文案验收结果。', { exact: true }).first().waitFor();
    await panel().getByRole('button', { name: '历史记录', exact: true }).click();
    await panel().getByRole('button', { name: '返回提取', exact: true }).waitFor();
    await page.getByRole('button', { name: '输入分享链接', exact: true }).click();
    await until(() => panel().getByRole('textbox', { name: '文案分享文本或链接' }).evaluate(input => input === document.activeElement), 'Feature button must return from history to the editor');
    await panel().getByRole('button', { name: '批量与搜索', exact: true }).click();
    await panel().getByRole('button', { name: '返回单条', exact: true }).waitFor();
    await panel().getByRole('button', { name: '返回单条', exact: true }).click();
    report.checks.push('text submission, result, history and batch entry');

    const indicator = root.locator('[data-tool-indicator]');
    const before = await indicator.evaluate(node => node.getBoundingClientRect().top);
    const rail = page.getByRole('tablist', { name: '工具箱功能' });
    await rail.screenshot({ path: path.join(output, 'tab-motion-start.png'), animations: 'disabled' });
    report.screenshots.push('tab-motion-start.png');
    await navigate('video');
    const transition = await indicator.evaluate(node => {
      const animation = node.getAnimations().find(candidate => candidate.transitionProperty === 'transform');
      if (!animation) return false;
      animation.pause();
      animation.currentTime = 90;
      return true;
    });
    if (transition) {
      await rail.screenshot({ path: path.join(output, 'tab-motion-middle.png') });
      report.screenshots.push('tab-motion-middle.png');
      await indicator.evaluate(node => node.getAnimations().forEach(animation => animation.play()));
    }
    await until(() => indicator.evaluate((node, start) => node.getBoundingClientRect().top > start + 30, before), 'Indicator must move to the next tool');
    await rail.screenshot({ path: path.join(output, 'tab-motion-end.png'), animations: 'disabled' });
    report.screenshots.push('tab-motion-end.png');
    const frameLines = panel().locator('.toolbox-primary-pane > .toolbox-input-surface:visible, .toolbox-two-column > .toolbox-result-pane:visible');
    const borders = await frameLines.evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor];
    }));
    assert.deepEqual(borders, [
      ['1px', 'solid', 'rgb(157, 169, 185)'],
      ['1px', 'solid', 'rgb(157, 169, 185)'],
    ]);
    report.checks.push('clearly defined one-pixel video input and result outlines');
    await capture('tools-video');
    await panel().getByRole('textbox', { name: '视频分享文本或链接' }).fill(testLink);
    await panel().getByRole('button', { name: '开始提取', exact: true }).click();
    await panel().getByText('效率工具视频验收结果', { exact: true }).first().waitFor();
    report.checks.push('sliding indicator and independent video submission/result');

    await navigate('format');
    await panel().getByRole('textbox', { name: '原始文案' }).waitFor();
    await capture('tools-format');
    await panel().getByRole('textbox', { name: '原始文案' }).fill('  第一段文案。\n\n  第二段文案。  ');
    await panel().getByRole('button', { name: '开始排版', exact: true }).click();
    const formatted = panel().getByRole('textbox', { name: '排版结果' });
    await formatted.waitFor();
    assert.match(await formatted.inputValue(), /第一段文案。.*第二段文案。/s);
    await panel().getByText('已保存到账号历史', { exact: true }).first().waitFor();
    report.checks.push('local formatting and history receipt');

    await tab('format').focus();
    await page.keyboard.press('ArrowDown');
    await until(() => tab('segment').evaluate(node => node === document.activeElement), 'Keyboard must focus the next tool');
    await panel().getByRole('textbox', { name: '需要分段的文案' }).waitFor();
    await capture('tools-segment');
    await panel().getByRole('textbox', { name: '需要分段的文案' }).fill('今天我们来测试这段文案的结构。先介绍主题，再给出一条具体的建议。'.repeat(7));
    await panel().getByRole('button', { name: '开始分段', exact: true }).click();
    await panel().getByRole('button', { name: '已完成分段', exact: true }).waitFor();
    await panel().getByText('分段结果已保存到个人历史。', { exact: true }).first().waitFor();
    await page.goBack();
    await until(() => tab('format').getAttribute('aria-selected').then(value => value === 'true'), 'Back must return to the formatter');
    assert.match(await panel().getByRole('textbox', { name: '原始文案' }).inputValue(), /第一段文案/);
    report.checks.push('keyboard selection, local segmentation, history and retained input');

    for (const key of ['video', 'text', 'segment', 'format', 'video']) {
      await tab(key).evaluate(button => button.click());
      await until(() => root.getAttribute('data-tool-tab').then(value => value === key), 'Rapid selection must stay synchronized');
    }
    assert.equal(new URL(page.url()).searchParams.get('tab'), 'video');
    assert.equal(await panel().count(), 1);
    await tab('video').scrollIntoViewIfNeeded();
    const pressedTab = await tab('video').boundingBox();
    await page.mouse.move(pressedTab.x + pressedTab.width / 2, pressedTab.y + pressedTab.height / 2);
    await page.mouse.down();
    await until(() => tab('video').evaluate(button => {
      const transform = getComputedStyle(button).transform;
      return transform !== 'none' && new DOMMatrix(transform).a < 0.985;
    }), 'Pressed tab must visibly scale');
    await page.mouse.up();
    await until(() => tab('video').evaluate(button => getComputedStyle(button).transform === 'none'), 'Released tab must settle');
    report.checks.push('rapid selection, and real pointer press and release');

    await page.setViewportSize({ width: 390, height: 844 });
    await until(() => rail.getAttribute('aria-orientation').then(value => value === 'horizontal'), 'Mobile tools must use a horizontal rail');
    for (const key of Object.keys(labels)) {
      await navigate(key);
      await panel().locator('textarea:visible').first().waitFor();
      assert(await root.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'Mobile tool must fit the screen width');
    }
    await capture('tools-mobile');
    report.checks.push('all four tools fit and expose their input at 390px');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await navigate('text');
    assert.equal(await indicator.evaluate(node => getComputedStyle(node).transitionDuration), '0s');
    assert.equal(await artwork('text').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
    assert.deepEqual(await root.evaluate(node => node.getAnimations({ subtree: true }).filter(animation =>
      animation.playState === 'running' && animation.effect?.target?.matches('[data-tool-indicator]')).map(animation => animation.id)), []);
    for (const route of ['/', '/publish-center']) {
      await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
      assert.equal(await root.count(), 0);
      await until(() => page.evaluate(() => document.body.innerText.trim().length > 40), 'Adjacent page must render');
      assert.equal(new URL(page.url()).pathname, route);
    }
    report.checks.push('reduced motion and adjacent home and publishing routes');
    assert.deepEqual(report.pageErrors, []);
    assert.deepEqual(report.interceptedWrites.map(write => write.mode ?? write.route).sort(),
      ['/api/formatter/history', '/api/segmenter/history', 'text', 'video']);
    report.passed = true;
  } catch (error) {
    report.failure = error.message.slice(0, 1000);
    throw error;
  } finally {
    await browser.close();
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, output, checks: report.checks.length, fixtureWrites: report.interceptedWrites.length, pageErrors: report.pageErrors.length }));
  }
}
