import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

// Run via with-local-admin-session against the local preview. Measurements use CSS pixels.
export async function main() {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  assert.equal(origin, "http://127.0.0.1:5000");
  const dir = process.env.ADMIN_LAYOUT_EVIDENCE;
  assert.ok(dir, "Set ADMIN_LAYOUT_EVIDENCE to the output directory");
  const baseline = process.argv.includes("--baseline");
  const label = baseline ? "before" : "after";
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  const { user } = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY);
  const browser = await chromium.launch({ channel: process.env.ADMIN_LAYOUT_BROWSER || "msedge", headless: true });
  const output = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN", serviceWorkers: "block" });
    await ctx.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true, sameSite: "Lax" }]);
    await ctx.addInitScript(({ token, user }) => {
      localStorage.setItem("auth_token", token);
      localStorage.setItem("auth_user", JSON.stringify(user));
      sessionStorage.setItem("entered_app", "1");
    }, { token, user });
    await ctx.route("**/*", route => {
      const url = new URL(route.request().url());
      return ["http:", "https:"].includes(url.protocol) && url.origin !== origin ? route.abort() : route.continue();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", err => errors.push(err.name));
    const workspace = "workspace-models&project=";
    const targets = [
      ["cover", workspace + "cover", "#workspace-editor tbody tr"],
      ["film", workspace + "film", "#workspace-editor tbody tr"],
      ["publishing", workspace + "publish-center", '[aria-label="已显示平台顺序"] li'],
      ["brand", "general", '[data-testid="platform-brand-settings"]'],
      ["members", "users", '[data-testid="admin-member-workspace"]'],
      ["announcements", "announcements", "#announcement-admin-title"],
      ["packages", "benefit-packages", '[data-testid="member-package-template-manager"] header h2'],
      ["white-label", "white-label", ".wl-admin-header"],
    ];
    for (const width of (baseline ? [1440] : [1440, 1280])) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, query, marker] of targets) {
        await page.goto(origin + "/admin?tab=" + query, { waitUntil: "domcontentloaded" });
        await page.locator(marker).first().waitFor({ timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        const measurement = await page.waitForFunction(selector => {
          const box = element => element && element.getBoundingClientRect();
          const header = document.querySelector('[data-testid="workspace-page-header"]');
          const rows = [...document.querySelectorAll(selector)].map(box);
          const main = document.querySelector("main");
          if (!rows[0]?.height || !main) return null;
          return { headerHeight: header && Math.round(box(header).height), firstY: Math.round(rows[0].top), visible: rows.filter(row => row.top >= 0 && row.bottom <= innerHeight).length, mainOverflow: main.scrollWidth - main.clientWidth, overflow: document.documentElement.scrollWidth - innerWidth };
        }, marker);
        const dimensions = await measurement.jsonValue();
        await measurement.dispose();
        output.push({ name, width, ...dimensions });
        if (query.startsWith(workspace) && width === 1440) {
          await page.screenshot({ path: path.join(dir, label + "-" + name + ".png"), mask: [page.locator(".admin-light-shell > header .truncate[title]")], maskColor: "#e5eae8" });
        }
        if (!baseline) {
          assert.ok(dimensions.overflow <= 1 && dimensions.mainOverflow <= 1, name + ": horizontal overflow");
          if (query.startsWith(workspace)) {
            assert.ok(dimensions.headerHeight <= 115 && dimensions.visible >= 2, name + ": first-screen density");
            await page.keyboard.press("Tab");
            await page.getByTestId("workspace-member-entry").focus();
            assert.ok(await page.getByTestId("workspace-member-entry").evaluate(el => el.matches(":focus-visible")));
          }
          if (name === "film") {
            await page.getByTestId("workspace-tab-surface-film-studio-video").click();
            await page.waitForFunction(() => document.querySelector('[data-testid="workspace-tab-surface-film-studio-video"]')?.getAttribute("aria-selected") === "true");
          }
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await fs.writeFile(path.join(dir, label + ".json"), JSON.stringify(output, null, 2));
  }
}
