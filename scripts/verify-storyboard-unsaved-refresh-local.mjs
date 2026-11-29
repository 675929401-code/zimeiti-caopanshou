import assert from "node:assert/strict";
import { chromium } from "playwright";
import { installStoryboardBrowserFixture } from "./storyboard-browser-fixture.mjs";

export async function main() {
  const origin = "http://127.0.0.1:5000";
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  const { user } = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY);
  const browser = await chromium.launch({ headless: true, channel: process.platform === "win32" ? "msedge" : undefined });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const mutations = [];
    await context.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin && /^https?:$/.test(url.protocol)) return route.abort();
      if (["GET", "HEAD", "OPTIONS"].includes(req.method())) return route.continue();
      mutations.push(`${req.method()} ${url.pathname}`);
      return route.abort();
    });
    await context.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true }]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const fixture = await installStoryboardBrowserFixture(page, { origin, token, user, resetStorage: false });
    const entry = `${origin}/storyboard-workbench`;
    const cards = page.locator(".sbw-shot-card");
    const title = page.getByRole("textbox", { name: "项目名称", exact: true });
    const image = i => page.getByRole("textbox", { name: `分段${i}生图提示词`, exact: true });
    const video = i => page.getByRole("textbox", { name: `分段${i}视频提示词`, exact: true });
    const legacyKey = `storyboard:page-draft:v1:${user.id}`;
    const marker = "刷新回归长文";
    async function blank() {
      await image(1).waitFor();
      assert.equal(await cards.count(), 3, "普通入口应显示三张分镜卡");
      assert.equal(await title.inputValue(), "未命名分镜项目");
      for (const field of await cards.locator("textarea").all()) {
        assert.equal((await field.inputValue()).length, 0, "刷新恢复了未保存的分镜正文");
      }
    }
    async function reload() {
      await page.reload({ waitUntil: "domcontentloaded" });
      await blank();
    }
    await page.goto(entry, { waitUntil: "domcontentloaded" });
    await blank();
    await image(1).fill("9999");
    await page.waitForTimeout(600);
    await reload();
    await page.evaluate(key => {
      localStorage.setItem(key, JSON.stringify({ version: 1, draft: { title: "旧版项目", cards: [{ order: 1, imagePrompt: "旧版未保存" }] } }));
      localStorage.setItem(key + "-other-account", "保留");
    }, legacyKey);
    await reload();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), legacyKey), null);
    assert.equal(await page.evaluate(key => localStorage.getItem(key + "-other-account"), legacyKey), "保留");
    const model = page.locator('.sbw-video-model-list button[data-model-selectable="true"]').nth(1);
    await model.click();
    const modelId = await model.getAttribute("data-model-id");
    await title.fill("刷新回归长文项目");
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "添加分镜", exact: true }).click();
    const longText = marker.repeat(2000);
    for (let i = 1; i <= 6; i++) {
      await image(i).fill(longText);
      await video(i).fill(longText);
    }
    await page.waitForTimeout(1600);
    assert.equal(await cards.count(), 6);
    const containsMarker = await page.evaluate(text => [localStorage, sessionStorage].some(storage => Object.values(storage).some(value => value.includes(text))), marker);
    assert.equal(containsMarker, false, "长文进入了浏览器持久化或会话存储");
    await reload();
    await page.locator(`.sbw-video-model-list button[data-model-id="${modelId}"].is-active`).waitFor();
    await image(1).fill("立即刷新");
    await reload();
    await video(1).fill("仅此一段交给视频");
    await image(2).fill("第二段只留原页");
    await page.getByRole("button", { name: "将分段1送入视频草稿", exact: true }).click();
    await page.getByRole("button", { name: "确认追加", exact: true }).waitFor();
    assert.ok(await page.getByText("仅此一段交给视频", { exact: true }).isVisible());
    assert.equal(await page.getByText("第二段只留原页", { exact: true }).count(), 0);
    await page.goBack();
    await image(2).waitFor();
    assert.equal(await image(2).inputValue(), "第二段只留原页", "同标签后退应能继续源稿");
    await reload();
    assert.equal(fixture.projectWrites.length, 0, "普通编辑创建了账户项目");
    await title.fill("显式保存回归");
    await image(1).fill("主动保存的分镜");
    await page.getByRole("button", { name: "保存项目", exact: true }).click();
    await page.getByText("项目已保存", { exact: true }).waitFor();
    const saved = fixture.latestDocument();
    assert.ok(saved?.id);
    await page.goto(`${entry}?projectId=${encodeURIComponent(saved.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector('[aria-label="分段1生图提示词"]')?.value === "主动保存的分镜");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector('[aria-label="分段1生图提示词"]')?.value === "主动保存的分镜");
    await page.goto(entry, { waitUntil: "domcontentloaded" });
    await blank();
    assert.equal(fixture.latestDocument().cards[0].imagePrompt, "主动保存的分镜");
    assert.deepEqual(errors, []);
    assert.deepEqual(mutations.filter(item => /storyboard|generate|billing/.test(item)), []);
    console.log(JSON.stringify({ shortPrompt: "cleared", immediateReload: "cleared", longTextCharacters: 12 * longText.length, legacyDraft: "removed for owner only", preferences: "retained", videoHandoffAndBack: "passed", savedProjectFixture: "restored", externalRequests: 0, pageErrors: errors, blockedMutations: mutations }));
  } finally { await browser.close(); }
}
