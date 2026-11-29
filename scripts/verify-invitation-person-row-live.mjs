#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const origin = String(process.env.LOCAL_NAV_ORIGIN || "http://127.0.0.1:5000").replace(/\/$/u, "");
const token = String(process.env.LOCAL_NAV_ADMIN_TOKEN || "").trim();
const identity = JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || "{}");
assert.equal(origin, "http://127.0.0.1:5000", "INVITATION_ROW_ACCEPTANCE_REQUIRES_PRIMARY_LOCAL_PREVIEW");
assert.ok(token, "LOCAL_ADMIN_SESSION_REQUIRED");
assert.equal(identity?.user?.role, "admin", "LOCAL_ADMIN_IDENTITY_REQUIRED");

const evidenceDir = path.resolve(".codex-evidence/invitation-person-row/live");
await fs.mkdir(evidenceDir, { recursive: true });
const report = {
  observedAt: new Date().toISOString(),
  origin,
  viewport: { width: 1440, height: 900 },
  policy: { productionWrites: 0, paidCalls: 0, businessWrites: 0 },
  invitations: null,
  adjacentPages: [],
  consoleErrors: [],
  pageErrors: [],
  requestFailures: [],
};

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: report.viewport, serviceWorkers: "block" });
  await context.addCookies([
    { name: "auth_token", value: token, url: origin, httpOnly: true, sameSite: "Lax" },
  ]);
  await context.addInitScript(({ authToken, authUser }) => {
    localStorage.setItem("auth_token", authToken);
    localStorage.setItem("auth_user", JSON.stringify(authUser));
    sessionStorage.setItem("entered_app", "1");
  }, { authToken: token, authUser: identity.user });
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      report.policy.businessWrites += 1;
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on("pageerror", (error) => report.pageErrors.push(String(error.message).slice(0, 300)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/ERR_BLOCKED_BY_CLIENT|net::ERR_ABORTED/u.test(message.text())) {
      report.consoleErrors.push(message.text().slice(0, 300));
    }
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "";
    if (/ERR_BLOCKED_BY_CLIENT|ERR_ABORTED/u.test(failure)) return;
    report.requestFailures.push({ method: request.method(), path: new URL(request.url()).pathname, failure });
  });

  const response = await page.goto(`${origin}/admin?tab=invitations`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  assert.equal(response?.status(), 200, "INVITATION_PAGE_HTTP_FAILED");
  await page.getByTestId("admin-invitation-attribution").waitFor({ state: "visible", timeout: 45_000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="invitation-attribution-row"]').length > 0,
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(1_000);
  const rows = page.getByTestId("invitation-attribution-row");
  const rowCount = await rows.count();
  assert.ok(rowCount >= 2, "AT_LEAST_TWO_INVITATION_ROWS_REQUIRED_FOR_GROUPING_ACCEPTANCE");
  await page.waitForTimeout(500);

  const first = rows.nth(0);
  const second = rows.nth(1);
  assert.equal(await first.getAttribute("data-expanded"), "false", "FIRST_RELATION_STARTS_COLLAPSED");
  assert.equal(await page.getByTestId("invitation-row-details").count(), 0);
  assert.equal(await page.getByTestId("invitation-security-policy").isVisible(), false);
  assert.doesNotMatch(
    await page.getByTestId("admin-invitation-attribution").innerText(),
    /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/iu,
    "INTERNAL_IDS_ARE_HIDDEN_IN_THE_LIST",
  );

  const layout = await page.evaluate(() => ({
    backgroundImage: getComputedStyle(document.querySelector(".admin-light-shell")).backgroundImage,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2,
    collapsedRowHeight: document.querySelector('[data-testid="invitation-attribution-row"]').getBoundingClientRect().height,
  }));
  assert.equal(layout.horizontalOverflow, false, "INVITATION_PAGE_MUST_NOT_OVERFLOW_DESKTOP_VIEWPORT");
  assert.equal(layout.backgroundImage, "none", "ADMIN_BACKGROUND_HAS_NO_GRID");
  assert.ok(layout.collapsedRowHeight < 100, "INVITATION_LIST_ROWS_ARE_COMPACT");

  const firstDetail = first.getByRole("button", { name: /^(查看详情|处理奖励)$/u });
  await firstDetail.focus();
  await firstDetail.press("Enter");
  assert.equal(await first.getAttribute("data-expanded"), "true");
  assert.equal(await first.getByTestId("invitation-row-details").count(), 1);
  await second.getByRole("button", { name: /^(查看详情|处理奖励)$/u }).click();
  assert.equal(await first.getAttribute("data-expanded"), "false", "OPENING_NEXT_PERSON_MUST_CLOSE_PREVIOUS_PERSON");
  assert.equal(await second.getAttribute("data-expanded"), "true");
  assert.equal(await page.getByTestId("invitation-row-details").count(), 1);
  const detail = second.getByTestId("invitation-row-details");
  const verification = detail.getByText("核对信息", { exact: true });
  assert.equal(await detail.getByText("邀请人账号编号", { exact: true }).isVisible(), false);
  await verification.click();
  await detail.getByText("邀请人账号编号", { exact: true }).waitFor();
  assert.equal(await second.getAttribute("data-expanded"), "true", "NESTED_CONTROL_MUST_NOT_COLLAPSE_ROW");
  await second.getByRole("button", { name: "收起详情", exact: true }).click();
  assert.equal(await page.getByTestId("invitation-row-details").count(), 0);

  await page.screenshot({ path: path.join(evidenceDir, "invitations-1440x900.png"), fullPage: true });
  report.invitations = { rowCount, layout, keyboardToggle: true, oneOpenAtATime: true, nestedActionIsolation: true };

  for (const target of ["users", "credits"]) {
    const adjacentResponse = await page.goto(`${origin}/admin?tab=${target}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    assert.equal(adjacentResponse?.status(), 200, `ADJACENT_${target.toUpperCase()}_HTTP_FAILED`);
    await page.waitForFunction(() => document.body.innerText.trim().length > 120, null, { timeout: 30_000 });
    await page.waitForTimeout(500);
    const metrics = await page.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2,
      bodyTextLength: document.body.innerText.trim().length,
    }));
    assert.equal(metrics.horizontalOverflow, false, `ADJACENT_${target.toUpperCase()}_DESKTOP_OVERFLOW`);
    report.adjacentPages.push({ target, http: adjacentResponse.status(), ...metrics });
    await page.screenshot({ path: path.join(evidenceDir, `${target}-1440x900.png`), fullPage: false });
  }

  await context.close();
} finally {
  await browser.close();
}

assert.equal(report.policy.businessWrites, 0, "VISUAL_ACCEPTANCE_MUST_NOT_EXECUTE_BUSINESS_WRITES");
assert.deepEqual(report.pageErrors, [], "PAGE_ERRORS_DETECTED");
assert.deepEqual(report.consoleErrors, [], "CONSOLE_ERRORS_DETECTED");
assert.deepEqual(report.requestFailures, [], "NETWORK_FAILURES_DETECTED");
await fs.writeFile(path.join(evidenceDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(JSON.stringify({
  ok: true,
  rowCount: report.invitations.rowCount,
  collapsedRowHeight: report.invitations.layout.collapsedRowHeight,
  oneOpenAtATime: report.invitations.oneOpenAtATime,
  adjacentPages: report.adjacentPages.map((entry) => entry.target),
  businessWrites: report.policy.businessWrites,
  evidenceDir,
}, null, 2));
