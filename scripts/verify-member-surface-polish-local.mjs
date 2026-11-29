import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";

const origin = "http://127.0.0.1:5000";
const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
assert.ok(token, "Run with the local read-only session launcher");
const baseline = process.argv.includes("--baseline");
const runtime = await (await fetch(origin + "/api/version")).json();
const output = path.resolve(process.env.MEMBER_SURFACE_EVIDENCE || ".codex-evidence/member-surfaces", runtime.sourceVersion);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.platform === "win32" ? "msedge" : undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
const report = { runtime, baseline, pages: [], errors: [], consoleErrors: [], failedResponses: [], interceptedWrites: [] };
await context.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true, sameSite: "Lax" }]);
await context.addInitScript(value => {
  sessionStorage.setItem("entered_app", "1");
  localStorage.setItem("auth_token", value);
  localStorage.setItem("active_view", "marketplace");
}, token);
await context.route("**/*", async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin && /^https?:$/.test(url.protocol)) return route.abort();
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
    report.interceptedWrites.push(url.pathname);
    return route.fulfill({ status: 200, json: { success: true } });
  }
  return route.continue();
});
const page = await context.newPage();
page.on("pageerror", err => report.errors.push(err.message));
page.on("console", msg => { if (msg.type() === "error") report.consoleErrors.push(msg.text().slice(0, 300)); });
page.on("response", res => {
  if (res.status() >= 400) report.failedResponses.push([new URL(res.url()).pathname, res.status()]);
});
async function skin(theme) {
  // Inspect each CSS theme without writing the member's saved preference.
  await page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = theme === "soft-white" ? "light" : "dark";
  }, theme);
  await page.waitForTimeout(350);
}
async function open(route, selector) {
  assert.ok((await page.goto(origin + route, { waitUntil: "domcontentloaded" }))?.ok(), route);
  await page.locator(selector).first().waitFor({ state: "visible", timeout: 25000 });
  await skin("soft-white");
}
async function sample(selector) {
  return page.locator(selector).first().evaluate(el => {
    const s = getComputedStyle(el);
    return { color: s.color, field: s.backgroundColor, image: s.backgroundImage, line: s.borderTopColor,
      focus: s.outlineColor, selection: getComputedStyle(el, "::selection").backgroundColor };
  });
}
const check = (pass, message) => { if (!baseline) assert.ok(pass, message); };
try {
  await open("/", ".marketplace-agent-grid [data-agent-card-id]");
  const dismiss = page.getByRole("button", { name: "关闭系统公告", exact: true });
  if (await dismiss.last().isVisible()) await dismiss.last().click();
  const category = page.locator(".marketplace-category-bar button[data-agent-category]");
  await category.nth(2).click();
  assert.equal(await category.nth(2).getAttribute("aria-pressed"), "true");
  await category.first().click();
  const market = await sample(".marketplace-depth");
  const tab = await sample(".category-tab[aria-pressed=true]");
  const action = await sample(".new-chat-btn");
  check(market.image === "none", "The catalog must use a continuous field");
  await page.mouse.move(2, 2);
  await page.waitForTimeout(750);
  await page.screenshot({ path: path.join(output, "应用广场.png") });

  // A returning member opens a real conversation. The transport above blocks mutations.
  const history = page.locator(".sidebar-conv-item").filter({ has: page.locator("img") }).first();
  await history.click();
  const historyName = ".sidebar-conv-item.active .sidebar-conv-name";
  await page.locator(historyName).waitFor();
  await page.waitForTimeout(350);
  const selected = await sample(historyName);
  const expectedInk = await page.locator(historyName).evaluate(el => {
    const probe = document.createElement("span");
    probe.style.color = "var(--creation-nav-text)";
    el.appendChild(probe);
    const ink = getComputedStyle(probe).color;
    probe.remove();
    return ink;
  });
  check(selected.color === expectedInk && tab.color === expectedInk, "History and category must use the navigation ink");
  check(selected.selection === "rgb(210, 233, 223)", "Text highlight should follow the jade palette");
  await page.locator(".sidebar-shell").screenshot({ path: path.join(output, "对话历史.png") });
  report.pages.push({ route: "/", market, tab, action, selected, expectedInk });

  for (const [route, selector] of [
    ["/cover", "[data-main-cover-workbench]"], ["/tools", "[data-page=tools]"], ["/tools/utility", "[data-page=tools-utility]"],
    ["/storyboard-workbench", ".sbw-root.sbw-editor"], ["/storyboard-workbench/history", ".sbw-root"],
    ["/storyboard-workbench/visual-assets", ".sbw-root"], ["/video", ".secondary-workbench"],
    ["/tools/video/kling-video", ".secondary-workbench"], ["/voice-studio/workspace", ".vs-studio-shell"],
    ["/voice-studio/voices", ".vs-studio-shell"], ["/voice-studio/imitate", ".vs-studio-shell"],
    ["/help", ".help-page"], ["/publish-center", "[data-testid=publishing-studio]"],
    ["/creation-center", "[data-page=creation-center]"], ["/announcements", "[data-testid=announcement-reading-center]"],
    ["/media-history?source=cover-studio", ".media-history-page"], ["/tools/image", "[data-official-tool-directory=true]"],
    ["/tools/video/video-edit", "[data-testid=local-video-editor]"],
    ["/tools/video/aliyun-erase-subtitles", "[data-testid=subtitle-remover-workbench]"],
    ["/youcai", "[data-testid=manju-content]"], ["/commerce", "[data-testid=commerce-workspace]"],
  ]) {
    await open(route, selector);
    const style = await sample(selector);
    const marker = await page.locator('[data-workbench-actions-scope="main"]').count();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    report.pages.push({ route, style, marker, overflow });
    assert.ok(!overflow, route + " horizontal overflow");
    if (route.startsWith("/youcai") || route.startsWith("/commerce")) {
      assert.equal(marker, 0, route);
      continue;
    }
    if (route === "/cover") {
      await page.locator('button[data-scenario]').nth(1).click();
      assert.equal(await page.locator('button[data-scenario]').nth(1).getAttribute("aria-pressed"), "true");
      await page.locator('button[data-scenario]').first().click();
      for (const theme of ["lattice", "crystal-aurora", "soft-white"]) {
        await skin(theme);
        check((await sample(selector)).image === "none", theme + " cover seam");
      }
      for (const width of [1440, 1920]) {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 1080 });
        const y = await page.locator('nav[aria-label="封面制作方式"]').evaluate(nav => {
          const header = document.querySelector("[data-main-cover-workbench] .sub-page-header");
          return Math.floor((header.getBoundingClientRect().bottom + nav.getBoundingClientRect().top) / 2);
        });
        const png = await page.screenshot({ path: path.join(output, width === 1440 ? "封面工作台.png" : "封面工作台-1920.png") });
        const row = await sharp(png).extract({ left: 64, top: y, width: width - 128, height: 1 }).removeAlpha().raw().toBuffer();
        const colors = new Set();
        for (let i = 0; i < row.length; i += 3) colors.add(row.readUIntBE(i, 3));
        report.pages.at(-1).seam ??= {};
        report.pages.at(-1).seam[width] = colors.size;
        check(colors.size === 1, width + "px cover gap contains a visible grid");
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    if (route !== "/publish-center") {
      check(style.image === "none", route + " workbench field");
    }
  }
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses.filter(([, status]) => status >= 500), []);
  report.passed = true;
} finally {
  await writeFile(path.join(output, "browser.json"), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ output, passed: !!report.passed, routes: report.pages.length, errors: report.errors.length }));
}
