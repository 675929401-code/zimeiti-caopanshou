// Run via scripts/with-local-admin-session.mjs. No form submissions, external
// requests, account exports or screenshots. Only measure rendered navigation.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { panelLayouts } from "../src/app/admin/admin-panel-layout.ts";

// Synthetic GET responses only. No step-up, balance access or account mutation.
async function checkDossier(page, origin) {
  const counts = { login: 0, chats: 0, billing: 0 };
  const members = ["example-a", "example-b"].map(id => ({
    id, name: id, role: "user", isActive: true, memberStatus: "active", credits: 0,
  }));
  let releaseLate;
  let lateStarted;
  const late = new Promise(resolve => { releaseLate = resolve; });
  const started = new Promise(resolve => { lateStarted = resolve; });
  await page.route(origin + "/api/admin/**", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === "/api/admin/users") return route.fulfill({ json: { totalCount: members.length, users: members } });
    if (pathname === "/api/admin/user-transactions" || pathname === "/api/admin/users/lifecycle") {
      counts.billing++;
      return route.abort();
    }
    if (pathname === "/api/admin/user-chats" && searchParams.has("user_id")) {
      counts.chats++;
      return route.fulfill({ json: { total: 17 } });
    }
    if (pathname !== "/api/admin/login-logs" || !searchParams.has("userId")) return route.fallback();
    const n = ++counts.login;
    if (n === 1) return route.fulfill({ status: 503, json: {} });
    if (n === 3) { lateStarted(); await late; }
    const today = n === 3 ? 999 : searchParams.get("userId") === "example-a" ? 3 : 7;
    return route.fulfill({ json: { logs: [], summary: { today, total: today, success: today, failed: 0 } } });
  });
  await page.goto(origin + "/admin?tab=users", { waitUntil: "domcontentloaded" });
  const button = name => page.getByRole("button", { name, exact: true });
  const open = id => page.getByRole("row").filter({ hasText: id }).getByRole("button", { name: "运营档案" }).click();
  const dialog = page.getByRole("dialog", { name: "学员 360° 运营档案" });
  const text = name => dialog.getByText(name, { exact: true });
  await open("example-a");
  await text("17个会话").waitFor();
  await text("登录记录暂时无法读取").waitFor();
  assert.equal(await text("0次").count(), 0);
  await button("重试读取登录记录").click();
  await text("3次").waitFor();
  await dialog.getByRole("button", { name: "登录记录", exact: true }).click();
  await text("暂无登录记录").waitFor();
  assert.deepEqual(counts, { login: 2, chats: 1, billing: 0 });
  await button("刷新登录记录").click();
  await Promise.race([started, page.waitForTimeout(3000).then(() => { throw Error("Login refresh did not start"); })]);
  await button("关闭运营档案").click();
  await open("example-b");
  await text("7次").waitFor();
  releaseLate();
  await page.waitForTimeout(120);
  assert.equal(await text("999次").count(), 0);
  assert.ok(await text("7次").isVisible());
  assert.deepEqual(counts, { login: 4, chats: 2, billing: 0 });
  await button("关闭运营档案").click();
  console.log("PASS independent retry, no duplicate tab read, no locked finance requests, late member response");
}

export async function main() {
  const origin = "http://127.0.0.1:5000";
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token && process.env.LOCAL_NAV_ORIGIN === origin, "Requires local admin launcher");
  const browser = await chromium.launch({ headless: true, channel: process.platform === "win32" ? "msedge" : undefined });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block", viewport: { width: Number(process.env.WIDTH || 1440), height: 900 },
    });
    const extraReads = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (["/api/admin/users", "/api/admin/categories", "/api/admin/agents", "/api/llm-models"].includes(path)) extraReads.push(path);
    });
    const errors = [], seen = new Set(), projects = new Set();
    page.on("pageerror", e => errors.push(e.name));
    await page.context().addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true }]);
    await page.addInitScript(value => {
      localStorage.setItem("auth_token", value);
      sessionStorage.setItem("entered_app", "1");
      sessionStorage.setItem("trial_dialog_dismissed", "1");
    }, token);
    await page.route("**/*", route => {
      const req = route.request();
      if (new URL(req.url()).origin !== origin || !["GET", "HEAD", "OPTIONS"].includes(req.method())) return route.abort();
      return route.continue();
    });
    const primary = "admin-primary-nav-", secondary = "admin-subnav-", project = "admin-workspace-project-";
    const ids = (prefix, scope = page) => scope.locator('[data-testid^="' + prefix + '"]').evaluateAll(els => els.map(e => e.dataset.testid));
    async function inspect(tab, key) {
      const expected = panelLayouts[tab];
      assert.ok(expected, "Unregistered layout for " + tab);
      const panel = page.locator('[data-admin-page="' + tab + '"]' + (key ? '[data-admin-project="' + key + '"]' : "")
        + ' [data-admin-layout="' + expected + '"]');
      await panel.waitFor();
      await panel.locator("[data-admin-loading]").first().waitFor({ state: "hidden" });
      await page.waitForFunction(t => new URL(location.href).searchParams.get("tab") === t, tab);
      const metrics = await panel.evaluate(el => {
        const main = el.closest("main"), container = el.closest("[data-admin-page]").getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return {
          titled: !!el.getAttribute("aria-label"), readable: el.innerText.trim().length > 1,
          broken: el.innerText.includes("暂时无法显示"), overflow: Math.max(main.scrollWidth - main.clientWidth, document.documentElement.scrollWidth - innerWidth),
          offset: Math.abs((box.left - container.left) - (container.right - box.right)) / 2,
          selected: !!document.querySelector('aside [aria-current="page"]'),
        };
      });
      assert.ok(metrics.titled && metrics.readable && metrics.selected && !metrics.broken
        && metrics.overflow <= 1 && metrics.offset <= 2, (key || tab) + " " + JSON.stringify(metrics));
      seen.add(tab);
      if (key) projects.add(key);
      console.log("PASS", tab, key || "", expected);
    }

    await page.goto(origin + "/admin?tab=operating-dashboard", { waitUntil: "domcontentloaded" });
    await inspect("operating-dashboard");
    assert.deepEqual(extraReads, [], "Dashboard fetched unrelated directories");
    console.log("PASS dashboard without directory fetches");
    // Exercise a transient network failure before this browser has cached Cami.
    // Only the user-controlled recovery button may reload the current document.
    if (process.argv.includes("--interrupt-panel")) {
      await page.getByTestId("admin-primary-nav-benefit-packages").click();
      await inspect("benefit-packages");
      const chunks = /\/_next\/static\/chunks\/[^/]+\.js(?:\?|$)/;
      const interrupt = route => route.abort("failed");
      await page.route(chunks, interrupt);
      await page.getByTestId("admin-subnav-cami").click();
      const reload = page.getByRole("button", { name: "刷新页面恢复", exact: true });
      await reload.waitFor({ timeout: 6000 });
      assert.ok(await page.getByTestId("admin-primary-nav-users").isVisible());
      await page.unroute(chunks, interrupt);
      await Promise.all([page.waitForEvent("domcontentloaded"), reload.click()]);
      await inspect("cami");
      assert.equal(await reload.count(), 0);
      console.log("PASS user-initiated panel recovery");
    }
    if (process.argv.includes("--interrupt-panel")) {
      // A deep link initially expands its own section, even without a prior click.
      const previous = page.getByTestId(primary + "benefit-packages");
      const models = page.getByTestId(primary + "models");
      const previousY = (await previous.boundingBox()).y;
      let reads = 0;
      await page.route("**/api/admin/models", route => ++reads === 1
        ? route.fulfill({ status: 503, json: { error: "temporary" } }) : route.fallback());
      await models.click();
      await inspect("models");
      assert.equal(await previous.getAttribute("aria-expanded"), "true");
      assert.ok(Math.abs((await previous.boundingBox()).y - previousY) < 2, "sidebar jumped");
      await page.getByRole("button", {name: "重读目录"}).click();
      await page.locator("[data-model-card]").first().waitFor();
      assert.equal(reads, 2);
      assert.equal(await page.locator("[data-model-card] [aria-label$=展开价格]").count(), 0);
      await previous.click();
      assert.equal(await previous.getAttribute("aria-expanded"), "false");
      assert.equal(await models.getAttribute("aria-expanded"), "true");
      await inspect("models");
      await models.click();
      console.log("PASS multiple branches and isolated catalog retry without privilege change");
    }
    const roots = await ids(primary);
    for (const id of roots) {
      const tab = id.slice(primary.length);
      const button = page.getByTestId(id);
      const expanded = await button.getAttribute("aria-expanded");
      if (expanded !== "true") await button.click();
      if (expanded === null) {
        await inspect(tab);
        continue;
      }
      const branch = page.locator("#admin-branch-" + tab);
      await branch.waitFor();
      if (tab === "workspace-models") {
        const toggles = branch.locator("button[aria-controls^=admin-workspace-group-]");
        if (await toggles.count() > 1) {
          for (const toggle of [toggles.nth(0), toggles.nth(1)]) {
            if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
          }
          assert.equal(await toggles.nth(0).getAttribute("aria-expanded"), "true");
          assert.equal(await toggles.nth(1).getAttribute("aria-expanded"), "true");
        }
        for (const code of (await ids(project)).filter(k => k !== project + "navigation")) {
          const link = page.getByTestId(code);
          if (!await link.isVisible()) {
            const group = await link.evaluate(el => el.closest("ul").id);
            await page.locator('button[aria-controls="' + group + '"]').click();
          }
          await link.click();
          await inspect(tab, code.slice(project.length));
        }
      } else {
        for (const child of await ids(secondary, branch)) {
          await page.getByTestId(child).click();
          await inspect(child.slice(secondary.length));
        }
      }
    }
    assert.deepEqual(seen, new Set(Object.keys(panelLayouts)));
    assert.equal(projects.size, 13);
    if (process.argv.includes("--interrupt-panel")) await checkDossier(page, origin);
    assert.deepEqual(errors, []);
    console.log("PASS", roots.length, "groups,", seen.size, "panels,", projects.size, "projects");
  } finally {
    await browser.close();
  }
}
