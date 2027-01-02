#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { computeLocalBuildFingerprint } from "./local-build-fingerprint.mjs";

// Browser acceptance for the account-notification delivery policy. The inbox
// and read receipt are kept in this browser process: no database, provider,
// billing, administrator write, or production endpoint is touched.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = String(process.env.LOCAL_NAV_ORIGIN || "http://127.0.0.1:5000").replace(/\/+$/u, "");
const VIEWPORT = { width: 1440, height: 900 };
const TOKEN = "notification-delivery-browser-fixture-token";
const FIXTURE_USER = {
  id: "notification-delivery-browser-fixture-user",
  username: "notification_delivery_fixture",
  displayName: "通知策略浏览器验收",
  email: "notification-delivery@example.invalid",
  role: "admin",
  status: "active",
  is_active: true,
  credits: 0,
  themePreference: "soft-white",
  theme_preference: "soft-white",
  themeModePreference: "light",
  theme_mode_preference: "light",
};
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PAID_PATH = /^\/api\/(?:chat|image\/generate|llm|storyboard\/(?:generate|render)|video\/generate|voice\/tts)(?:\/|$)/u;
const THEME_VISUALS = [
  { id: "soft-white", mode: "light", style: "01-ivory" },
  { id: "crystal-aurora", mode: "dark", style: "02-mist" },
  { id: "lattice", mode: "dark", style: "04-editorial" },
];
const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
const evidenceDir = path.join(ROOT, ".codex-evidence", "notification-delivery-policy-browser", stamp);
const reportPath = path.join(evidenceDir, "report.json");

function notice(id, title, createdAt) {
  return {
    id,
    type: "system",
    title,
    content: `${title}：这是一条只存在于浏览器内存中的验收消息。`,
    has_cami_code: false,
    is_read: false,
    created_at: createdAt,
    read_at: null,
    metadata: { fixture: true },
  };
}

function announcement(id, title, createdAt) {
  return {
    id,
    title,
    summary: `${title}摘要`,
    content: `${title}：这是一条只存在于浏览器内存中的验收公告。`,
    priority: "normal",
    status: "published",
    is_pinned: false,
    target_audience: "all",
    target_user_ids: [],
    require_ack: true,
    frequency_hours: 24,
    max_impressions: 3,
    link_url: "",
    link_text: "",
    created_at: createdAt,
    updated_at: createdAt,
    published_at: createdAt,
    push_revision: 1,
    revision: 1,
    isRead: false,
    is_read: false,
    read_at: null,
  };
}

const offlineNewest = notice("fixture-offline-newest", "离线未读一号", "2026-10-09T01:02:00.000Z");
const offlineOlder = notice("fixture-offline-older", "离线未读二号", "2026-10-09T01:01:00.000Z");
const onlineNewest = notice("fixture-online-newest", "在线新增三号", "2026-10-09T01:03:00.000Z");
let inbox = [offlineNewest, offlineOlder];
const accountReadOutcomes = ["http-failure", "invalid-200", "success"];
const announcementOfflineNewest = announcement("fixture-announcement-offline-newest", "离线公告一号", "2026-10-09T02:02:00.000Z");
const announcementOfflineOlder = announcement("fixture-announcement-offline-older", "离线公告二号", "2026-10-09T02:01:00.000Z");
const announcementOnlineNewest = announcement("fixture-announcement-online-newest", "在线公告三号", "2026-10-09T02:03:00.000Z");
let announcementInbox = [];
const announcementReadOutcomes = ["http-failure", "invalid-200", "success"];
const concurrentAccount = notice("fixture-concurrent-account", "并发账号提醒", "2026-10-09T03:01:00.000Z");
const concurrentAnnouncement = announcement("fixture-concurrent-announcement", "并发公告提醒", "2026-10-09T03:02:00.000Z");

const report = {
  schemaVersion: 1,
  suite: "notification-delivery-policy-browser-fixture",
  checkedAt: new Date().toISOString(),
  origin: ORIGIN,
  viewport: VIEWPORT,
  runtime: {},
  assertions: {},
  inboxReads: 0,
  announcementInboxReads: 0,
  readAttempts: [],
  announcementReadAttempts: [],
  fixtureMutations: [],
  escapedMutations: [],
  paidRequests: [],
  externalRequests: [],
  pageErrors: [],
  consoleErrors: [],
  serverErrors: [],
  screenshots: [],
  themeVisuals: [],
  databaseWrites: 0,
  businessWrites: 0,
  productionWrites: 0,
  paidCalls: 0,
  expectedContracts: [
    "HTTP 200 with success:false must not mutate local read state",
    "account and announcement toasts must be mutually exclusive without dropping the suppressed item",
  ],
  passed: false,
  failure: null,
};

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function unreadCount() {
  return inbox.filter((item) => !item.is_read).length;
}

function announcementUnreadCount() {
  return announcementInbox.filter((item) => !item.is_read).length;
}

async function assertTitle(surface, title, code) {
  await surface.getByText(title, { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(await surface.getByText(title, { exact: true }).count(), 1, code);
}

async function captureThemeSurface(page, surface, kind, theme) {
  await page.evaluate(({ id, mode }) => {
    document.documentElement.dataset.theme = id;
    document.documentElement.dataset.mode = mode;
  }, theme);
  await page.waitForTimeout(120);
  const metrics = await surface.evaluate((element, surfaceKind) => {
    const text = element.querySelector(surfaceKind === "reader" ? ".announcement-reader-body p" : ".announcement-toast-body p")
      || element.querySelector("p")
      || element;
    const backdrop = element.querySelector(surfaceKind === "reader" ? ".announcement-reader-body" : ".announcement-toast-body")
      || element;
    const parseRgb = (value) => {
      const channels = String(value).match(/[\d.]+/gu)?.slice(0, 3).map(Number) || [];
      return channels.length === 3 ? channels : null;
    };
    const luminance = (channels) => {
      const linear = channels.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const foreground = getComputedStyle(text).color;
    const background = getComputedStyle(backdrop).backgroundColor;
    const fg = parseRgb(foreground);
    const bg = parseRgb(background);
    const contrast = fg && bg
      ? (Math.max(luminance(fg), luminance(bg)) + 0.05) / (Math.min(luminance(fg), luminance(bg)) + 0.05)
      : 0;
    const rect = element.getBoundingClientRect();
    return {
      theme: document.documentElement.dataset.theme || "",
      mode: document.documentElement.dataset.mode || "",
      foreground,
      background,
      contrast,
      box: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      viewport: { width: innerWidth, height: innerHeight },
      horizontalOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    };
  }, kind);
  assert.equal(metrics.theme, theme.id, `THEME_NOT_APPLIED:${kind}:${theme.id}`);
  assert.ok(metrics.contrast >= 4.5, `TEXT_CONTRAST_BELOW_4_5:${kind}:${theme.id}:${metrics.contrast}`);
  assert.ok(metrics.box.left >= 0 && metrics.box.top >= 0, `SURFACE_CLIPPED_START:${kind}:${theme.id}`);
  assert.ok(metrics.box.right <= metrics.viewport.width + 1 && metrics.box.bottom <= metrics.viewport.height + 1, `SURFACE_CLIPPED_END:${kind}:${theme.id}`);
  if (kind === "toast") {
    assert.ok(Math.abs(metrics.viewport.width - metrics.box.right - 24) <= 1, "REMINDER_NOT_AT_RIGHT_EDGE");
    assert.ok(Math.abs(metrics.viewport.height - metrics.box.bottom - 24) <= 1, "REMINDER_NOT_AT_BOTTOM_EDGE");
  } else {
    assert.ok(Math.abs((metrics.box.left + metrics.box.right) / 2 - metrics.viewport.width / 2) <= 1, "READER_NOT_CENTERED_X");
    assert.ok(Math.abs((metrics.box.top + metrics.box.bottom) / 2 - metrics.viewport.height / 2) <= 1, "READER_NOT_CENTERED_Y");
  }
  assert.ok(metrics.horizontalOverflow <= 1, `PAGE_HORIZONTAL_OVERFLOW:${kind}:${theme.id}:${metrics.horizontalOverflow}`);
  const screenshot = path.join(evidenceDir, `theme-${theme.id}-${kind}.png`);
  await page.screenshot({ path: screenshot, fullPage: false });
  const relativeScreenshot = path.relative(ROOT, screenshot).split(path.sep).join("/");
  report.screenshots.push(relativeScreenshot);
  report.themeVisuals.push({ kind, style: theme.style, ...metrics, screenshot: relativeScreenshot });
}

await fs.mkdir(evidenceDir, { recursive: true });
let browser;
let context;
try {
  assert.equal(ORIGIN, "http://127.0.0.1:5000", "EXACT_LOCAL_ORIGIN_REQUIRED");
  const [versionResponse, receiptText, diskBuildId, sourceFingerprint] = await Promise.all([
    fetch(`${ORIGIN}/api/version`, { signal: AbortSignal.timeout(15_000) }),
    fs.readFile(path.join(ROOT, ".next", "local-source-fingerprint.v1.json"), "utf8"),
    fs.readFile(path.join(ROOT, ".next", "BUILD_ID"), "utf8").then((value) => value.trim()),
    Promise.resolve(computeLocalBuildFingerprint(ROOT)),
  ]);
  assert.equal(versionResponse.ok, true, `VERSION_HTTP_${versionResponse.status}`);
  const version = await versionResponse.json();
  const receipt = JSON.parse(receiptText);
  const servedBuildId = String(version.buildId || version.version || "");
  const sourceFingerprintCurrent = receipt.fingerprint === sourceFingerprint.fingerprint
    && receipt.fileCount === sourceFingerprint.fileCount;
  const runningLatest = sourceFingerprintCurrent
    && receipt.buildId === diskBuildId
    && servedBuildId === diskBuildId;
  report.runtime = {
    sourceVersion: version.sourceVersion || null,
    servedBuildId,
    diskBuildId,
    sourceFingerprint: sourceFingerprint.fingerprint,
    sourceFingerprintCurrent,
    runningLatest,
  };
  assert.equal(runningLatest, true, "RUNTIME_NOT_LATEST");

  const bundledChromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim()
    || "F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/.cache/ms-playwright/chromium-1228/chrome-win64/chrome.exe";
  browser = await fs.access(bundledChromium)
    .then(() => chromium.launch({ headless: true, executablePath: bundledChromium }))
    .catch(() => chromium.launch({ headless: true }));
  context = await browser.newContext({ viewport: VIEWPORT, locale: "zh-CN", reducedMotion: "reduce", serviceWorkers: "block" });

  await context.addInitScript(({ origin, token, user }) => {
    if (location.origin !== origin) return;
    // Keep the other tab signed in while this tab creates its own session state.
    sessionStorage.clear();
    localStorage.setItem("auth_token", token);
    localStorage.setItem("auth_user", JSON.stringify(user));
    localStorage.setItem("active_view", "marketplace");
    sessionStorage.setItem("entered_app", "1");
  }, { origin: ORIGIN, token: TOKEN, user: FIXTURE_USER });

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (!["http:", "https:"].includes(url.protocol)) return route.continue();
    if (url.origin !== ORIGIN) {
      report.externalRequests.push({ method, url: request.url() });
      return route.abort("blockedbyclient");
    }
    if (PAID_PATH.test(url.pathname)) {
      report.paidRequests.push({ method, pathname: url.pathname });
      return json(route, { error: "PAID_REQUEST_BLOCKED_BY_FIXTURE" }, 409);
    }

    if (method === "GET" && url.pathname === "/api/auth/me") return json(route, { user: FIXTURE_USER });
    if (method === "GET" && url.pathname === "/api/notifications/user") {
      report.inboxReads += 1;
      return json(route, { success: true, notifications: inbox, total: inbox.length, unreadCount: unreadCount() });
    }
    if (method === "PUT" && url.pathname === "/api/notifications/user") {
      const body = request.postDataJSON();
      const id = String(body?.notificationId || "");
      const outcome = accountReadOutcomes.shift() || "success";
      const attempt = { id, outcome };
      report.readAttempts.push(attempt);
      report.fixtureMutations.push({ method, pathname: url.pathname, body, interceptedBeforeServer: true });
      if (outcome === "http-failure") {
        return json(route, { error: "验收夹具模拟保存失败" }, 503);
      }
      if (outcome === "invalid-200") {
        return json(route, { success: false, error: "验收夹具模拟无效业务回执" }, 200);
      }
      inbox = inbox.map((item) => item.id === id
        ? { ...item, is_read: true, read_at: "2026-10-09T01:04:00.000Z" }
        : item);
      return json(route, {
        success: true,
        status: "read",
        notificationId: id,
        readAt: "2026-10-09T01:04:00.000Z",
      });
    }
    if (method === "GET" && url.pathname === "/api/announcements/inbox") {
      report.announcementInboxReads += 1;
      return json(route, {
        announcements: announcementInbox,
        unreadCount: announcementUnreadCount(),
        cursor: `fixture-${report.announcementInboxReads}`,
      });
    }
    if (method === "POST" && /^\/api\/announcements\/[^/]+\/read$/u.test(url.pathname)) {
      const id = decodeURIComponent(url.pathname.split("/").at(-2) || "");
      const body = request.postDataJSON();
      const outcome = announcementReadOutcomes.shift() || "success";
      const attempt = { id, revision: Number(body?.revision || 0), outcome };
      report.announcementReadAttempts.push(attempt);
      report.fixtureMutations.push({ method, pathname: url.pathname, body, interceptedBeforeServer: true });
      if (outcome === "http-failure") {
        return json(route, { error: "验收夹具模拟公告保存失败" }, 503);
      }
      if (outcome === "invalid-200") {
        return json(route, { success: false, error: "验收夹具模拟公告无效业务回执" }, 200);
      }
      announcementInbox = announcementInbox.map((item) => item.id === id
        ? { ...item, isRead: true, readAt: "2026-10-09T02:04:00.000Z", is_read: true, read_at: "2026-10-09T02:04:00.000Z" }
        : item);
      return json(route, {
        success: true,
        announcementId: id,
        revision: Number(body?.revision || 0),
        readAt: "2026-10-09T02:04:00.000Z",
        alreadyRead: false,
        status: "read",
      });
    }
    if (method === "POST" && url.pathname === "/api/announcements/events") {
      report.fixtureMutations.push({ method, pathname: url.pathname, body: request.postDataJSON(), interceptedBeforeServer: true, analytics: true });
      return json(route, { accepted: true }, 202);
    }
    if (method === "GET" && url.pathname === "/api/settings") {
      return json(route, { settings: { theme: "soft-white", theme_mode: "light" } });
    }
    if (method === "GET" && url.pathname === "/api/settings/appearance") {
      return json(route, { settings: { theme: "soft-white", theme_mode: "light" } });
    }
    if (method === "GET" && url.pathname === "/api/settings/layout") return json(route, { layout: null });
    if (method === "GET" && url.pathname === "/api/settings/ui-preferences") return json(route, { preferences: {} });
    if (method === "GET" && url.pathname === "/api/bots") {
      return json(route, { agents: [], navigationKeys: [] });
    }
    if (method === "GET" && url.pathname === "/api/credits") {
      return json(route, { credits: 0, cashBalance: 0, transactions: [] });
    }
    if (method === "GET" && url.pathname === "/api/member-permissions") {
      return json(route, {
        permission: {
          userId: FIXTURE_USER.id,
          role: "admin",
          featureNavigationKeys: ["marketplace", "toolbox"],
          agentNavigationKeys: [],
          revision: 1,
          checksum: "notification-delivery-browser-fixture",
          integrityValid: true,
          authorityStatus: "admin",
        },
      });
    }
    if (method === "GET" && url.pathname === "/api/video/active-tasks") return json(route, { activeTasks: [] });
    if (method === "POST" && url.pathname === "/api/product-usage/events") {
      report.fixtureMutations.push({ method, pathname: url.pathname, interceptedBeforeServer: true, telemetry: true });
      return json(route, { accepted: true }, 202);
    }
    if (method === "POST" && url.pathname === "/api/operation-events") {
      report.fixtureMutations.push({ method, pathname: url.pathname, interceptedBeforeServer: true, telemetry: true });
      return json(route, { accepted: true }, 202);
    }
    if (MUTATING_METHODS.has(method)) {
      report.escapedMutations.push({ method, pathname: url.pathname });
      return json(route, { error: "UNEXPECTED_MUTATION_BLOCKED_BY_FIXTURE" }, 409);
    }
    if (url.pathname.startsWith("/api/")) return json(route, {});
    return route.continue();
  });

  const page = await context.newPage();
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/ERR_BLOCKED_BY_CLIENT|Failed to load resource/iu.test(text)) return;
    report.consoleErrors.push(text);
  });
  page.on("response", (response) => {
    if (response.status() >= 500 && new URL(response.url()).pathname !== "/api/notifications/user") {
      report.serverErrors.push({ status: response.status(), pathname: new URL(response.url()).pathname });
    }
  });

  const navigation = await page.goto(ORIGIN, { waitUntil: "domcontentloaded", timeout: 60_000 });
  assert.equal(navigation?.status(), 200, `HOME_HTTP_${navigation?.status() ?? "NO_RESPONSE"}`);
  await page.waitForSelector(".marketplace-shell", { state: "visible", timeout: 30_000 });

  const accountToast = page.getByTestId("account-notification-toast");
  const accountReader = page.getByTestId("account-notification-dialog");
  await assertTitle(accountToast, offlineNewest.title, "LOGIN_ACCOUNT_USES_CORNER");
  assert.equal(await accountReader.isVisible(), false);
  assert.equal(await accountToast.getByRole("button", { name: "已知晓" }).count(), 0);
  await captureThemeSurface(page, accountToast, "toast", { id: "soft-white", mode: "light", style: "account" });
  await accountToast.getByRole("button", { name: "查看详情" }).click();
  await assertTitle(accountReader, offlineNewest.title, "ACCOUNT_DETAIL_LOST_ID");
  await accountReader.getByRole("button", { name: "关闭账号消息" }).click();
  await assertTitle(accountToast, offlineOlder.title, "CLOSED_ACCOUNT_REMINDER_REPEATED");
  assert.equal(inbox.find(item => item.id === offlineNewest.id)?.is_read, false);
  assert.equal(report.readAttempts.length, 0);
  await page.evaluate(() => window.dispatchEvent(new Event("open-account-notifications")));
  await assertTitle(accountReader, offlineNewest.title, "DISMISSED_MESSAGE_MUST_REMAIN_IN_INBOX");
  for (const message of [/保存失败/u, /无效业务回执/u]) {
    await accountReader.getByRole("button", { name: "已知晓" }).click();
    await accountReader.getByRole("alert").getByText(message).waitFor({ state: "visible" });
    await assertTitle(accountReader, offlineNewest.title, "ACCOUNT_FAILURE_CHANGED_DETAIL");
  }
  await accountReader.getByRole("button", { name: "已知晓" }).click();
  await accountReader.waitFor({ state: "hidden" });
  await assertTitle(accountToast, offlineOlder.title, "ACCOUNT_REMAINDER_LOST");
  assert.equal(inbox.find(item => item.id === offlineNewest.id)?.is_read, true);
  const accountReadCount = report.readAttempts.length;
  await accountToast.getByRole("button", { name: "暂时关闭站内信" }).click();
  await accountToast.waitFor({ state: "hidden" });
  assert.equal(report.readAttempts.length, accountReadCount);
  assert.equal(inbox.find(item => item.id === offlineOlder.id)?.is_read, false);
  report.assertions.accountCornerDetailAndReceipt = true;

  const firstDeposit = {
    ...notice("deposit-1", "钱包充值已到账", "2026-10-09T02:04:00.000Z"),
    type: "wallet_recharge", content: "现金 +¥427.05", metadata: {source: "cami_recharge"},
  };
  inbox = [firstDeposit];
  await page.evaluate(() => window.dispatchEvent(new Event("refresh-account-notifications")));
  await assertTitle(accountToast, firstDeposit.title, "DEPOSIT_MISSING");
  await accountToast.screenshot({path: path.join(evidenceDir, "deposit-toast.png")});
  await accountToast.getByRole("button", { name: "已阅读并关闭" }).click();
  await accountToast.waitFor({ state: "hidden" });
  assert.equal(inbox[0].is_read, true);
  assert.equal(report.readAttempts.at(-1).id, firstDeposit.id);
  // Reload with a new delivery session. Only the fixture inbox retains read status.
  await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === "/api/notifications/user" && r.request().method() === "GET"),
    page.reload({waitUntil: "domcontentloaded"}),
  ]);
  await page.waitForSelector(".marketplace-shell", { state: "visible" });
  await page.waitForTimeout(300);
  assert.equal(await accountToast.isVisible(), false, "READ_DEPOSIT_REPEATED_ON_LOGIN");
  assert.equal(await accountReader.isVisible(), false);
  report.assertions.readDepositDoesNotRepeat = true;

  const secondDeposit = { ...firstDeposit, id: "deposit-2", created_at: "2026-10-09T03:04:00.000Z", metadata: {source: "online_recharge"} };
  inbox = [secondDeposit, ...inbox];
  await page.evaluate(() => window.dispatchEvent(new Event("refresh-account-notifications")));
  await assertTitle(accountToast, secondDeposit.title, "NEW_DEPOSIT_MUST_STILL_NOTIFY");
  await accountToast.getByRole("button", { name: "查看详情" }).click();
  await assertTitle(accountReader, secondDeposit.title, "DEPOSIT_READER_LOST_ID");
  accountReadOutcomes.push("invalid-200", "success");
  await accountReader.getByRole("button", { name: "已阅读", exact: true }).click();
  await accountReader.getByRole("alert").getByText(/未保存/u).waitFor({state:"visible"});
  assert.equal(inbox[0].is_read, false);
  await accountReader.getByRole("button", { name: "重试保存已读" }).click();
  await accountReader.waitFor({ state: "hidden" });
  assert.equal(unreadCount(), 0);
  assert.deepEqual(report.readAttempts.slice(accountReadCount).map(x => x.id), ["deposit-1", "deposit-2", "deposit-2"]);
  report.assertions.nextDepositAndReadRetry = true;
  await page.close();

  inbox = [];
  const urgentLogin = { ...announcementOfflineNewest, priority: "urgent" };
  const normalInbox = { ...announcementOfflineOlder, require_ack: false };
  announcementInbox = [urgentLogin, normalInbox];
  const systemPage = await context.newPage();
  systemPage.on("pageerror", error => report.pageErrors.push(error.message));
  await systemPage.goto(ORIGIN, { waitUntil: "domcontentloaded" });
  await systemPage.locator(".marketplace-shell").waitFor({ state: "visible" });
  const reader = systemPage.getByTestId("announcement-reader");
  const toast = systemPage.getByTestId("announcement-online-toast");
  await assertTitle(reader, urgentLogin.title, "LOGIN_MUST_SELECT_CONFIGURED_PRESENTATION");
  await reader.getByRole("heading", { name: "应用广场弹窗" }).waitFor({ state: "visible" });
  const modalBox = await reader.boundingBox();
  assert.ok(modalBox && modalBox.width >= 760 && Math.abs(modalBox.x + modalBox.width / 2 - VIEWPORT.width / 2) <= 1, "MARKETPLACE_POPUP_MUST_BE_WIDE_AND_CENTERED");
  await systemPage.screenshot({ path: path.join(evidenceDir, "marketplace-popup.png") });
  assert.equal(await reader.getAttribute("data-tone"), "urgent");
  assert.equal(await reader.getByRole("button", { name: "下一条" }).count(), 0);
  for (const theme of THEME_VISUALS) await captureThemeSurface(systemPage, reader, "reader", theme);
  await systemPage.mouse.click(20, 20);
  assert.equal(await reader.isVisible(), true, "MODAL_MUST_SURVIVE_CLICK_OUTSIDE");
  await reader.getByRole("button", { name: "暂时关闭公告" }).click();
  await reader.waitFor({ state: "hidden" });
  assert.equal(report.announcementReadAttempts.length, 0);
  await assertTitle(toast, normalInbox.title, "DISMISSED_ANNOUNCEMENT_REPEATED");
  assert.equal(urgentLogin.is_read, false);
  assert.equal(await toast.getByRole("button", { name: "已知晓" }).count(), 0);
  const reloginPage = await context.newPage();
  await reloginPage.goto(ORIGIN, { waitUntil: "domcontentloaded" });
  const reloginReader = reloginPage.getByTestId("announcement-reader");
  const reloginToast = reloginPage.getByTestId("announcement-online-toast");
  await assertTitle(reloginToast, normalInbox.title, "NEW_TAB_REPEATED_CLOSED_REMINDER");
  assert.equal(await reloginReader.isVisible(), false);
  await reloginPage.evaluate(() => window.dispatchEvent(new Event("open-announcements")));
  await assertTitle(reloginReader, urgentLogin.title, "EXPLICIT_REOPEN_MUST_SHOW_UNREAD");
  await reloginPage.keyboard.press("Escape");
  await reloginReader.waitFor({ state: "hidden" });
  assert.equal(report.announcementReadAttempts.length, 0);
  await assertTitle(reloginToast, normalInbox.title, "ESCAPE_MUST_KEEP_OTHER_PENDING");
  await reloginPage.close();
  await systemPage.evaluate(() => window.dispatchEvent(new Event("open-announcements")));
  await assertTitle(reader, urgentLogin.title, "INBOX_TO_WRONG_DETAIL");
  for (const message of [/保存失败/u, /无效业务回执/u]) {
    await reader.getByTestId("announcement-mark-read").click();
    await reader.getByRole("alert").getByText(message).waitFor({ state: "visible" });
    await assertTitle(reader, urgentLogin.title, "ANNOUNCEMENT_FAILURE_CHANGED_DETAIL");
  }
  await reader.getByTestId("announcement-mark-read").click();
  await reader.waitFor({ state: "hidden" });
  await assertTitle(toast, normalInbox.title, "ANNOUNCEMENT_REMAINDER_LOST");
  report.assertions.configuredLoginAndClosePreserveUnread = true;
  report.assertions.systemSingleReadAndReceiptRetries = true;

  const long = {
    ...announcementOnlineNewest,
    require_ack: false,
    priority: "important",
    title: "工作台功能使用指南" + "完整说明与常见问题".repeat(7),
    summary: "这里先读本次通知摘要。",
    content: Array.from({ length: 42 }, (_, index) => "第 " + (index + 1) + " 段。" + "工作台本次维护安排、注意事项和草稿保存说明。".repeat(3)).join("\n\n") + "\n\n最后一段可以在弹窗里直接读到。",
  };
  announcementInbox = [long, ...announcementInbox];
  await systemPage.evaluate(() => window.dispatchEvent(new Event("refresh-announcements")));
  await assertTitle(toast, long.title, "ONLINE_ARRIVAL_NOT_IN_CORNER");
  assert.equal(await toast.getAttribute("aria-label"), "站内信");
  for (const theme of THEME_VISUALS) await captureThemeSurface(systemPage, toast, "toast", theme);
  await toast.getByRole("button", { name: "查看详情" }).click();
  await assertTitle(reader, long.title, "LONG_POPUP_LOST_ID");
  assert.equal(await reader.getByRole("button", { name: "公告中心", exact: true }).count(), 0);
  assert.equal(await reader.getByRole("button", { name: "查看完整公告", exact: true }).count(), 0);
  const articleBody = reader.getByRole("region", { name: "公告正文" });
  const fullCopy = articleBody.locator(".notice-copy");
  assert.equal(await fullCopy.textContent(), long.content);
  const initialUrl = systemPage.url();
  const readButton = reader.getByTestId("announcement-mark-read");
  const originalReadBox = await readButton.boundingBox();
  assert.ok(originalReadBox && originalReadBox.y + originalReadBox.height <= VIEWPORT.height);
  await systemPage.screenshot({ path: path.join(evidenceDir, "announcement-fulltext-top.png") });
  await articleBody.focus();
  await systemPage.keyboard.press("End");
  await articleBody.evaluate(element => new Promise(resolve => {
    const reachedEnd = () => element.scrollTop + element.clientHeight >= element.scrollHeight - 3;
    if (reachedEnd()) { resolve(); return; }
    const check = () => { if (reachedEnd()) { element.removeEventListener("scroll", check); resolve(); } };
    element.addEventListener("scroll", check);
    setTimeout(() => { element.removeEventListener("scroll", check); resolve(); }, 800);
  }));
  const geometry = await articleBody.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element.querySelector(".notice-copy"));
    return { scrollTop: element.scrollTop, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
      textBottom: range.getBoundingClientRect().bottom, visibleBottom: rect.bottom };
  });
  assert.ok(geometry.scrollHeight > geometry.clientHeight + 100 && geometry.scrollTop > 0, "LONG_ARTICLE_MUST_SCROLL");
  assert.ok(geometry.textBottom <= geometry.visibleBottom + 1, "LAST_LINE_MUST_BE_VISIBLE");
  assert.deepEqual(await readButton.boundingBox(), originalReadBox, "READ_ACTION_MOVED_DURING_SCROLL");
  await systemPage.screenshot({ path: path.join(evidenceDir, "announcement-fulltext-bottom.png") });
  const originalReadCount = report.announcementReadAttempts.length;
  await readButton.click();
  await reader.waitFor({ state: "hidden" });
  assert.equal(systemPage.url(), initialUrl, "READ_ACTION_MUST_STAY_ON_ORIGINAL_PAGE");
  assert.deepEqual(report.announcementReadAttempts.slice(originalReadCount), [{ id: long.id, revision: 1, outcome: "success" }]);
  await systemPage.goto(ORIGIN + "/announcements?id=" + encodeURIComponent(long.id), { waitUntil: "domcontentloaded" });
  const archived = systemPage.getByTestId("announcement-reading-center");
  await archived.getByTestId("announcement-read-status").filter({ hasText: "已知晓" }).waitFor({ state: "visible" });
  report.assertions.longAnnouncementFullTextScrollAndExactReceipt = true;
  await systemPage.close();

  const olderPinned = { ...announcement("fixture-old-marketplace", "旧置顶升级公告", "2026-10-09T01:00:00.000Z"), priority: "urgent", is_pinned: true };
  const currentMajor = announcement("fixture-current-marketplace", "最新平台升级公告", "2026-10-09T03:30:00.000Z");
  announcementInbox = [olderPinned, currentMajor];
  const updatesPage = await context.newPage();
  await updatesPage.goto(ORIGIN, { waitUntil: "domcontentloaded" });
  const updatesReader = updatesPage.getByTestId("announcement-reader");
  await assertTitle(updatesReader, currentMajor.title, "OLDER_PINNED_MUST_NOT_BLOCK_LATEST_MARKETPLACE_NOTICE");
  const newestMajor = announcement("fixture-next-marketplace", "新一条平台升级公告", "2026-10-09T03:31:00.000Z");
  announcementInbox.unshift(newestMajor);
  await Promise.all([
    updatesPage.waitForResponse((response) => new URL(response.url()).pathname === "/api/announcements/inbox"),
    updatesPage.evaluate(() => window.dispatchEvent(new Event("refresh-announcements"))),
  ]);
  await assertTitle(updatesReader, currentMajor.title, "NEW_NOTICE_MUST_NOT_REPLACE_A_DIFFERENT_OPEN_ARTICLE");
  await updatesReader.getByRole("button", { name: "暂时关闭公告" }).click();
  await assertTitle(updatesReader, newestMajor.title, "NEW_NOTICE_MUST_OPEN_AFTER_OLD_DIALOG_CLOSES");
  const revisionTwo = { ...newestMajor, title: "新一条平台升级公告 V2", revision: 2, push_revision: 2, last_pushed_at: "2026-10-09T03:32:00.000Z" };
  announcementInbox[0] = revisionTwo;
  await updatesPage.evaluate(() => window.dispatchEvent(new Event("refresh-announcements")));
  await assertTitle(updatesReader, revisionTwo.title, "REPUSH_MUST_DISPLAY_NEW_REVISION");
  const beforeRevisionRead = report.announcementReadAttempts.length;
  await updatesReader.getByTestId("announcement-mark-read").click();
  await updatesReader.waitFor({ state: "hidden" });
  assert.deepEqual(report.announcementReadAttempts.slice(beforeRevisionRead), [{ id: newestMajor.id, revision: 2, outcome: "success" }]);
  await updatesPage.reload({ waitUntil: "domcontentloaded" });
  await updatesPage.locator(".marketplace-shell").waitFor({ state: "visible" });
  await updatesPage.getByTestId("announcement-online-toast").waitFor({ state: "visible" });
  assert.equal(await updatesReader.isVisible(), false, "ACKED_LATEST_MUST_NOT_REPLAY_OR_PROMOTE_OLD_BACKLOG");
  await updatesPage.close();
  report.assertions.newestWinsNextDialogAndRepushSavesExactRevision = true;

  inbox = [concurrentAccount];
  announcementInbox = [{ ...concurrentAnnouncement, require_ack: false }];
  const overlapPage = await context.newPage();
  await overlapPage.goto(ORIGIN, { waitUntil: "domcontentloaded" });
  const accountReminder = overlapPage.getByTestId("account-notification-toast");
  const announcementReminder = overlapPage.getByTestId("announcement-online-toast");
  await assertTitle(accountReminder, concurrentAccount.title, "ACCOUNT_REMINDER_MUST_USE_SHARED_CORNER_FIRST");
  assert.equal(await announcementReminder.isVisible(), false, "CORNER_REMINDERS_MUST_NOT_OVERLAP");
  const readsBeforeDismissal = report.readAttempts.length + report.announcementReadAttempts.length;
  await accountReminder.getByRole("button", { name: "暂时关闭站内信" }).click();
  await assertTitle(announcementReminder, concurrentAnnouncement.title, "SHARED_CORNER_MUST_RELEASE_PENDING_NOTICE");
  assert.equal(report.readAttempts.length + report.announcementReadAttempts.length, readsBeforeDismissal);
  await overlapPage.close();
  report.assertions.concurrentCornerRemindersUseOneSurfaceAndKeepUnread = true;

  const anonymous = await browser.newContext({ viewport: VIEWPORT, locale: "zh-CN", serviceWorkers: "block" });
  try {
    await anonymous.route("**/*", route => {
      const u = new URL(route.request().url());
      if (u.origin !== ORIGIN) return route.abort("blockedbyclient");
      if (!["GET", "HEAD"].includes(route.request().method())) return json(route, { accepted: true }, 202);
      return route.continue();
    });
    const guest = await anonymous.newPage();
    for (const route of ["/tools?tab=segment", "/cover", "/profile?tab=notifications", "/publish-center", "/commerce"]) {
      await guest.goto(ORIGIN + route, { waitUntil: "domcontentloaded" });
      await guest.waitForURL(url => url.pathname === "/" && url.searchParams.get("login") === "1", { timeout: 15_000 });
      await guest.locator("#login-account").waitFor({ state: "visible" });
    }
    await guest.goto(ORIGIN + "/help", { waitUntil: "domcontentloaded" });
    assert.equal(new URL(guest.url()).pathname, "/help");
    report.assertions.anonymousBookmarksUseHomepageLogin = true;
  } finally { await anonymous.close(); }

  assert.deepEqual(report.escapedMutations, [], "UNEXPECTED_BROWSER_MUTATIONS");
  assert.deepEqual(report.paidRequests, [], "PAID_REQUESTS_DURING_NOTIFICATION_FIXTURE");
  assert.deepEqual(report.pageErrors, [], "BROWSER_PAGE_ERRORS");
  assert.deepEqual(report.consoleErrors, [], "BROWSER_CONSOLE_ERRORS");
  assert.deepEqual(report.serverErrors, [], "UNEXPECTED_SERVER_ERRORS");
  report.passed = true;
} catch (error) {
  report.failure = {
    name: error instanceof Error ? error.name : "Error",
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  };
  throw error;
} finally {
  if (context) await context.close().catch(() => undefined);
  if (browser) await browser.close().catch(() => undefined);
  report.checkedAt = new Date().toISOString();
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ ...report, reportPath: path.relative(ROOT, reportPath).split(path.sep).join("/") }, null, 2));
}
