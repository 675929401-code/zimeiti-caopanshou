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
    await page.locator('[data-picker="video"]').click();
    const model = page.locator('.sbw-video-model-list button[data-model-selectable="true"]').nth(1);
    await model.click();
    const modelId = await model.getAttribute("data-model-id");
    // Keep the new draft unnamed. Giving it a title explicitly opts into account autosave.
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "添加分镜", exact: true }).click();
    const longText = marker.repeat(2000);
    for (let i = 1; i <= 6; i++) {
      await image(i).fill(longText);
      await video(i).fill(longText);
    }
    await page.waitForTimeout(1600);
    assert.equal(await cards.count(), 6);
    // Unsubmitted cards can only be recovered on explicit request in this
    // account's session. A normal reload always opens a new, blank workspace.
    const locations = await page.evaluate(({ text, id }) => {
      const keys = Object.keys(sessionStorage).filter(key => sessionStorage.getItem(key).includes(text));
      return [Object.values(localStorage).some(value => value.includes(text)), keys.length,
        keys.every(key => key.startsWith("storyboard_workspace_recovery_v1:")),
        keys.every(key => key.includes(":" + encodeURIComponent(id) + ":")), keys.every(key => key.includes(":unsubmitted:"))];
    }, { text: marker, id: user.id });
    assert.deepEqual(locations, [false, 1, true, true, true], "未提交输入必须只保存在当前账户的标签页草稿中");
    await reload();
    await page.getByRole("button", { name: "恢复上次输入", exact: true }).click();
    assert.equal(await cards.count(), 6);
    assert.ok(await image(1).inputValue() === longText && await video(6).inputValue() === longText, "手动恢复时长文丢失");
    await reload();
    await page.locator('[data-picker="video"]').click();
    await page.locator(`.sbw-video-model-list button[data-model-id="${modelId}"].is-active`).waitFor();
    await page.keyboard.press("Escape");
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
    const namedSave = page.waitForResponse(response => new URL(response.url()).pathname === "/api/storyboard/projects"
      && response.request().method() === "POST" && response.ok(), { timeout: 10000 });
    await title.fill("命名项目自动保存回归");
    await image(1).fill("仅命名后自动保存");
    await namedSave;
    assert.equal(fixture.latestDocument()?.title, "命名项目自动保存回归");
    await reload();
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
    console.log(JSON.stringify({ shortPrompt: "blank", manualRecovery: "restored", namedProject: "autosaved", immediateReload: "blank", longTextCharacters: 12 * longText.length, legacyDraft: "removed for owner only", preferences: "retained", videoHandoffAndBack: "passed", savedProjectFixture: "restored", externalRequests: 0, pageErrors: errors, blockedMutations: mutations }));
  } finally { await browser.close(); }
}
