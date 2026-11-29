#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

if (process.argv.includes("--patrol-fixture")) {
  const { runAdminPatrolBrowserFixture } = await import("./lib/admin-ops-browser-fixture.mjs");
  await runAdminPatrolBrowserFixture("brand");
  process.exit(0);
}

const origin = String(process.env.LOCAL_NAV_ORIGIN || "http://127.0.0.1:5000").replace(/\/+$/u, "");
const token = String(process.env.LOCAL_NAV_ADMIN_TOKEN || "").trim();
const viewport = { width: 1440, height: 900 };
const runId = `${new Date().toISOString().replace(/[:.]/gu, "-")}-${process.pid}`;
const evidenceDir = path.resolve(".codex-evidence", "theme-command-brand-live", runId);
const allowedTelemetryWrites = new Set([
  "/api/announcements/events",
  "/api/product-usage/events",
  "/api/operation-events",
]);

assert.equal(origin, "http://127.0.0.1:5000", "FIXED_LOCAL_ORIGIN_REQUIRED");
assert.ok(token, "LOCAL_ADMIN_TOKEN_REQUIRED");
await mkdir(evidenceDir, { recursive: true });

const report = {
  schemaVersion: 1,
  checkedAt: new Date().toISOString(),
  origin,
  viewport,
  runtime: null,
  opsPatrol: null,
  brandCenter: null,
  adjacentPages: [],
  screenshots: [],
  blockedWrites: [],
  externalRequests: [],
  serverErrors: [],
  pageErrors: [],
  consoleErrors: [],
  requestFailures: [],
  ok: false,
};

const browser = await chromium.launch({ headless: true });
try {
  const versionResponse = await fetch(`${origin}/api/version`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(versionResponse.ok, true, `VERSION_HTTP_${versionResponse.status}`);
  report.runtime = await versionResponse.json();

  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce", colorScheme: "light" });
  await context.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript((sessionToken) => {
    localStorage.setItem("auth_token", sessionToken);
    sessionStorage.setItem("entered_app", "1");
  }, token);
  await context.route("**/*", async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      report.externalRequests.push({ method, origin: url.origin, pathname: url.pathname });
      await route.abort("blockedbyclient");
      return;
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      report.blockedWrites.push({ method, pathname: url.pathname, telemetry: allowedTelemetryWrites.has(url.pathname) });
      await route.fulfill({ status: allowedTelemetryWrites.has(url.pathname) ? 204 : 409, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue({ headers: { ...request.headers(), Authorization: `Bearer ${token}` } });
  });

  const page = await context.newPage();
  page.on("pageerror", (error) => report.pageErrors.push(error.message.slice(0, 500)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/ERR_ABORTED|AbortError|user aborted/iu.test(message.text())) {
      report.consoleErrors.push(message.text().slice(0, 500));
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 500) {
      const url = new URL(response.url());
      report.serverErrors.push({ status: response.status(), pathname: url.pathname });
    }
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "";
    if (!/ERR_ABORTED|BLOCKED_BY_CLIENT/iu.test(failure)) {
      const url = new URL(request.url());
      report.requestFailures.push({ method: request.method(), pathname: url.pathname, failure });
    }
  });

  await page.goto(origin + "/admin?tab=dashboard", { waitUntil: "domcontentloaded" });
  await page.getByTestId("admin-primary-nav-users").waitFor();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("tab") === "users");
  assert.equal(await page.getByTestId("ops-patrol-panel").count(), 0);
  report.opsPatrol = { retired: true };

  await page.goto(`${origin}/admin?tab=general`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const brandCenter = page.getByTestId("platform-brand-settings");
  await brandCenter.waitFor({ state: "visible", timeout: 45_000 });
  const brandMetrics = await brandCenter.evaluate((node) => {
    const preview = node.querySelector('[data-testid="brand-live-preview"]');
    const advanced = node.querySelector('[data-testid="brand-advanced-assets"]');
    return {
      stickyActions: node.querySelectorAll('[data-testid="brand-actions-sticky"]').length,
      bottomActions: node.querySelectorAll('[data-testid="brand-actions-bottom"]').length,
      primaryLogoCards: node.querySelectorAll('[data-testid="brand-asset-logo_square"]').length,
      advancedOpen: advanced?.hasAttribute("open") || false,
      advancedCards: advanced?.querySelectorAll('[data-testid^="brand-asset-"]').length || 0,
      previewBackground: preview ? getComputedStyle(preview).backgroundImage : "",
      pageOverflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    };
  });
  assert.equal(brandMetrics.stickyActions, 1, "BRAND_ACTION_BAR_NOT_UNIQUE");
  assert.equal(brandMetrics.bottomActions, 0, "BRAND_DUPLICATE_BOTTOM_ACTIONS");
  assert.equal(brandMetrics.primaryLogoCards, 1, "BRAND_PRIMARY_LOGO_CARD_COUNT");
  assert.equal(brandMetrics.advancedOpen, false, "BRAND_ADVANCED_ASSETS_SHOULD_START_COLLAPSED");
  assert.equal(brandMetrics.advancedCards, 5, "BRAND_ADVANCED_ASSET_COUNT");
  assert.match(brandMetrics.previewBackground, /linear-gradient/iu, "BRAND_GRADIENT_PREVIEW_MISSING");
  assert.equal(brandMetrics.pageOverflowX, 0, "BRAND_PAGE_HORIZONTAL_OVERFLOW");
  const brandScreenshot = path.join(evidenceDir, "brand-center-1440x900.png");
  await page.screenshot({ path: brandScreenshot, fullPage: false });
  report.screenshots.push(brandScreenshot);
  report.brandCenter = { ...brandMetrics, screenshot: brandScreenshot };

  for (const tab of ["users", "theme"]) {
    await page.goto(`${origin}/admin?tab=${tab}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator('.admin-light-shell[data-admin-theme="soft-white"][data-mode="light"]').waitFor({ state: "visible", timeout: 45_000 });
    await page.waitForFunction(() => (document.querySelector(".admin-light-shell")?.textContent?.trim().length || 0) > 100, null, { timeout: 45_000 });
    const pageState = await page.evaluate(() => ({
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      textLength: document.querySelector(".admin-light-shell")?.textContent?.trim().length || 0,
      adminTheme: document.querySelector(".admin-light-shell")?.getAttribute("data-admin-theme") || "",
    }));
    assert.equal(pageState.overflowX, 0, `${tab}:ADJACENT_PAGE_HORIZONTAL_OVERFLOW`);
    assert.ok(pageState.textLength > 20, `${tab}:ADJACENT_PAGE_EMPTY`);
    assert.equal(pageState.adminTheme, "soft-white", `${tab}:ADMIN_THEME_DRIFT`);
    report.adjacentPages.push({ tab, ...pageState });
  }

  assert.equal(report.serverErrors.length, 0, "SERVER_5XX_DETECTED");
  assert.equal(report.pageErrors.length, 0, "PAGE_ERRORS_DETECTED");
  assert.equal(report.consoleErrors.length, 0, "CONSOLE_ERRORS_DETECTED");
  assert.equal(report.requestFailures.length, 0, "REQUEST_FAILURES_DETECTED");
  assert.equal(report.externalRequests.length, 0, "EXTERNAL_REQUESTS_DETECTED");
  assert.equal(report.blockedWrites.filter((entry) => !entry.telemetry).length, 0, "BUSINESS_WRITE_ATTEMPT_DETECTED");
  report.ok = true;
} finally {
  await browser.close();
  await writeFile(path.join(evidenceDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

console.log(JSON.stringify({ ok: report.ok, evidenceDir, runtime: report.runtime, opsPatrol: report.opsPatrol, adjacentPages: report.adjacentPages.map((entry) => entry.tab) }, null, 2));
