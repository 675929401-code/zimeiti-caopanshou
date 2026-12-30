// Run with scripts/with-local-admin-session.mjs. Isolated preferences and project
// fixtures. Only GET requests to the local preview can leave the test context.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { installStoryboardBrowserFixture } from "./storyboard-browser-fixture.mjs";

export async function main(args = []) {
  const origin = "http://127.0.0.1:5000";
  assert.equal(process.env.LOCAL_NAV_ORIGIN, origin);
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert(token);
  const browser = await chromium.launch({ headless: true, channel: process.platform === "win32" ? "msedge" : undefined });
  const errors = [], blocked = [];
  const counts = {};
  let inboxReads = 0;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    await context.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true }]);
    await context.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/notifications/user" && req.method() === "GET") {
        inboxReads++;
        return route.fulfill({ json: { unreadCount: 1, hasMore: false, nextCursor: null, notifications: [{
          id: "fixture-still-unread", type: "system", title: "分镜测试", content: "站内信不应挡住生成按钮",
          is_read: false, created_at: new Date().toISOString(), read_at: null, has_cami_code: false,
        }] } });
      }
      if (url.pathname === "/api/announcements/inbox" && req.method() === "GET") return route.fulfill({ json: { announcements: [] } });
      if (req.method() === "GET" || req.method() === "HEAD") return route.continue();
      if (/generate|submit|cancel|charge|persist|upload/.test(url.pathname)) blocked.push(url.pathname);
      return route.abort();
    });
    if (args.includes("--capture-requests")) return await captureModelRequests(context, origin, token, blocked);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    page.on("pageerror", err => errors.push(err.name));
    await installStoryboardBrowserFixture(page, { origin, token, user: { role: "student" } });
    await page.goto(origin + "/storyboard-workbench", { waitUntil: "domcontentloaded" });
    const rail = page.locator("aside[data-sbi-panel]");
    const trigger = kind => rail.locator('[data-picker="' + kind + '"]');
    const panel = kind => rail.locator(".sbw-" + kind + "-model-section");
    const rows = kind => panel(kind).locator('button[data-model-selectable="true"]');
    const open = async kind => {
      await trigger(kind).click();
      await rows(kind).first().waitFor();
      assert.equal(await rail.locator(".sbw-model-section:visible").count(), 1);
      assert.equal(await rail.getAttribute("data-sbi-panel"), kind === "image" ? "image" : "settings");
      if (kind === "video") await panel("video").locator("input[type=search]:focus").waitFor();
    };
    const close = async () => {
      await page.keyboard.press("Escape");
      await trigger("image").waitFor();
    };
    await rail.locator(".sbi-advice").waitFor();
    await rows("video").first().waitFor();
    assert.equal(await panel("image").isVisible(), false);
    for (const kind of ["video", "image"]) {
      await open(kind);
      const list = panel(kind);
      assert.equal(await list.locator("[data-model-favorites]").count(), 0, kind);
      const star = list.locator("[data-model-star]").first();
      await star.click();
      await list.locator("[data-model-favorites]").click();
      assert.equal(await rows(kind).count(), 1, "must show the saved model of this type");
      if (kind === "image") {
        await close();
        assert(await trigger(kind).evaluate(el => el.matches(":focus")));
      } else {
        await rows(kind).first().click();
        assert(await panel("video").isVisible());
        assert.equal(await rows(kind).count(), 1, "keep the video favorites filter while switching");
        await list.locator("[data-model-favorites]").click();
      }
      await open(kind);
      const ids = await rows(kind).evaluateAll(buttons => buttons.map(el => el.dataset.modelId));
      assert(ids.length && new Set(ids).size === ids.length);
      counts[kind] = ids.length;
      for (const id of ids) {
        if (!(await list.isVisible())) await open(kind);
        const row = list.locator('button[data-model-id="' + id + '"]');
        await row.click();
        await trigger(kind).waitFor();
        assert.equal(await rail.getAttribute("data-sbi-panel"), "settings");
        assert.equal(await row.getAttribute("aria-pressed"), "true");
        assert(await panel("video").isVisible());
        assert(!(await panel("image").isVisible()));
        assert(await (kind === "image" ? trigger(kind) : row).evaluate(el => el.matches(":focus")));
      }
      await open(kind);
      await list.locator("[data-model-favorites]").click();
      const last = list.locator('[data-model-star][aria-pressed="true"]');
      const lastId = await last.getAttribute("data-model-star");
      await last.press("Enter");
      await list.locator(".sbi-star-hint").waitFor();
      assert.equal(await list.locator(":focus").getAttribute("data-model-star"), lastId);
      assert.equal(await rows(kind).count(), ids.length);
      if (kind === "video") {
        await list.locator("input[type=search]").fill("No-such-model-908070");
        await list.locator(".model-filter-empty button").click();
        assert.equal(await rows(kind).count(), ids.length);
        // Keep one video favorite while checking the empty image collection.
        await star.click();
      }
      await close();
    }
    await open("video");
    await panel("video").locator("[data-model-favorites]").click();
    assert.equal(await rows("video").count(), 1);
    await close();
    for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      for (const kind of ["settings", "image", "video"]) {
        if (kind !== "settings") await open(kind);
        if (kind !== "image") {
          assert(await panel("video").isVisible());
          assert(await rail.locator(".sbw-video-model-list").evaluate(list => list.clientHeight >= 54), "video rows visible at " + width);
        }
        const overflows = await rail.evaluate(el => [el, ...el.querySelectorAll(".sbi-inspector, .sbi-section, .sbi-choice, .sbw-model-section:not([hidden])")].filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.className));
        assert.deepEqual(overflows, [], width + " " + kind + " " + overflows);
        if (kind !== "settings") await close();
      }
    }
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
    assert(inboxReads > 0, "desktop editor must keep loading the inbox");
    assert.equal(await page.locator('[data-platform-popup="account-toast"]:visible').count(), 0);
    await page.close();
    await checkResumedWait(context, origin, token);
    assert.deepEqual(blocked, []);
    console.log(JSON.stringify({ ...counts, widths: 4, errors, blocked, resumedMeters: 2, submitted: 0 }));
  } finally { await browser.close(); }
}

// The page receives two running tasks on resume. No generation route can
// reach a provider. Verify the same UI used by real progress and polling.
async function checkResumedWait(context, origin, token) {
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const failures = [];
  page.on("pageerror", e => failures.push(e.name));
  const image = await page.request.get(origin + "/api/cover-models", { maxRedirects: 0 });
  const video = await page.request.get(origin + "/api/video/models", { maxRedirects: 0 });
  const im = (await image.json()).models[0], vm = (await video.json()).models[0];
  const stamp = Date.now() - 26000;
  const taskId = "vt_" + "7".repeat(40);
  const running = {
    id: "sbw-local-resumed-proof", title: "分镜进度测试", updatedAt: stamp, createdAt: stamp - 100,
    ratio: "16:9", imageRatio: "16:9", imageResolution: "1K", videoDuration: 10, videoResolution: "720p",
    imageModelId: im.id, videoModelId: vm.id,
    cards: [1, 2].map(order => ({
      id: "wait-test-" + order, order, label: "分段" + order, narration: "雨后的小巷",
      imagePrompt: "小狗坐在窗边。", imageExactText: "", videoPrompt: "小狗慢慢转头。",
      referenceImageUrls: [],
      ...(order === 1 ? {
        imageStatus: "running", imageSubmittedAt: stamp, imageModelIdUsed: im.id,
        imageClientRequestId: "sbw-image-test-wait-123", imageClientTraceId: "sbw-image-test-wait-123",
        imageRetryBlocked: true, videoStatus: "idle",
      } : {
        imageStatus: "done", imageWidth: 640, imageHeight: 360, imageValidatedAt: stamp,
        imageUrl: "https://media.example.invalid/frame.svg", imageAssetId: "owned_wait_board", imageStorageKey: "fixture/board.svg",
        videoStatus: "running", videoStartedAt: stamp, videoTaskId: taskId, videoProgress: 42,
        videoTaskModelId: vm.id, videoTaskModelName: vm.displayName, videoTaskDuration: 10,
        videoClientRequestId: "fixture-original-request-001", videoClientRequestFingerprint: "fixture-original-fingerprint",
        videoStatusDetail: "测试处理中", videoBillingState: "pending",
      }),
    })),
  };
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.origin === "https://media.example.invalid") return route.fulfill({ contentType: "image/svg+xml", body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#bcd"/></svg>' });
    if (url.origin !== origin) return route.abort();
    if (path === "/api/storyboard/image") return route.fulfill({ json: { url: running.cards[1].imageUrl, assetId: "owned_wait_board", storageKey: "fixture/board.svg", width: 640, height: 360 } });
    if (path === "/api/image/status") return route.fulfill({ json: { state: "processing", message: "测试中" } });
    if (path === "/api/video/stream" || path === "/api/video/status") {
      const result = { taskId, status: "processing", progress: 42, message: "正在生成" };
      return route.fulfill(path.endsWith("stream") ? { contentType: "text/event-stream",
        body: "event: processing\ndata: " + JSON.stringify(result) + "\n\n" } : { json: result });
    }
    if (path === "/api/video/active-tasks") return route.fulfill({ json: { activeTasks: [] } });
    if (path === "/api/video/history") return route.fulfill({ json: { tasks: [], total: 0 } });
    if (req.method() !== "GET" && /generate|submit|charge/.test(path)) failures.push(path);
    return route.fallback();
  });
  await installStoryboardBrowserFixture(page, { origin, token, initialProjects: [running], resetStorage: false, user: { role: "student" } });
  await page.goto(origin + "/storyboard-workbench?projectId=" + running.id, { waitUntil: "domcontentloaded" });
  const meter = page.locator(".sbw-wait-meter:visible");
  await meter.first().waitFor();
  await page.locator(".sbw-image-wait .sbw-wait-meter").waitFor();
  await page.locator(".sbw-realtime-state .sbw-wait-meter").waitFor();
  const labels = page.locator(".sbw-wait-label small:first-child");
  const before = await labels.allTextContents();
  await page.waitForFunction(text => {
    const nodes = [...document.querySelectorAll(".sbw-wait-label small:first-child")];
    return nodes.length === 2 && nodes.every((el,i) => el.textContent !== text[i]);
  }, before);
  const img = page.locator(".sbw-image-wait .sbw-wait-meter");
  const vid = page.locator(".sbw-realtime-state .sbw-wait-meter");
  assert.equal(await img.getByRole("progressbar").getAttribute("aria-valuenow"), null);
  assert.match(await vid.innerText(), /预计还需/);
  assert.equal(await vid.getByRole("progressbar").getAttribute("aria-valuenow"), "42");
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    const status = await meter.evaluateAll(items => items.map(el => {
      const parent = el.closest(".sbw-shared-media-frame").getBoundingClientRect();
      const bar = el.querySelector('[role=progressbar]').getBoundingClientRect();
      return bar.width > 100 && bar.height >= 3 && bar.y >= parent.y && bar.bottom <= parent.bottom + 1 &&
        el.scrollWidth <= el.clientWidth + 1;
    }));
    assert.deepEqual(status, [true, true], "progress visible at " + width);
  }
  assert.deepEqual(failures, []);
  assert.match(await img.innerText(), /预计还需/);
  await page.getByRole("button", { name: "停止等待", exact: true }).first().waitFor();

  await page.close();
}

// Only run on explicit --capture-requests. A fresh, in-memory project per
// model avoids carrying a prior task, draft or billing identity across cases.
async function captureModelRequests(context, origin, token, blocked) {
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const problems = [], captured = [], ids = {};
  page.on("pageerror", e => problems.push(e.name));
  const entry = origin + "/storyboard-workbench";
  const open = async (tab, kind) => {
    await tab.locator('[data-picker="' + kind + '"]').click();
    const rows = tab.locator(".sbw-" + kind + '-model-section button[data-model-selectable="true"]');
    await rows.first().waitFor();
    return rows;
  };
  const overview = await context.newPage();
  await installStoryboardBrowserFixture(overview, { origin, token, user: { role: "student" } });
  await overview.goto(entry, { waitUntil: "domcontentloaded" });
  for (const kind of ["image", "video"]) {
    const rows = await open(overview, kind);
    ids[kind] = await rows.evaluateAll(buttons => buttons.map(b => b.dataset.modelId));
    await overview.keyboard.press("Escape");
  }
  await overview.close();
  const cases = [];
  for (const kind of ["image", "video"]) {
    assert(ids[kind].length && ids[kind].length === new Set(ids[kind]).size);
    for (const model of ids[kind]) cases.push({ kind, model });
  }
  const stamp = Date.now();
  const board = { imageStatus: "done", imageWidth: 640, imageHeight: 360, imageValidatedAt: stamp,
    imageUrl: "https://media.example.invalid/frame.svg", imageAssetId: "owned_input_board", imageStorageKey: "fixture/board.svg" };
  const projects = cases.map(({ kind }, index) => ({
    id: "sbw-model-binding-" + index, title: "模拟分镜", updatedAt: stamp, createdAt: stamp - 100,
    ratio: "16:9", imageRatio: "16:9", imageResolution: "1K", videoDuration: 10, videoResolution: "720p",
    imageModelId: ids.image[0], videoModelId: ids.video[0],
    cards: [{ id: "test-card-" + index, order: 1, label: "分段1", narration: "窗边的小狗",
      imagePrompt: "柔和光线下的小狗坐在窗边。", imageExactText: "", videoPrompt: "小狗慢慢转头，镜头缓缓推近。",
      referenceImageUrls: [], videoStatus: "idle", ...(kind === "image" ? { imageStatus: "idle" } : board) }],
  }));
  // The context already aborts ALL real writes. The page only substitutes
  // synthetic receipts and images. An unexpected POST must fail this test.
  const denied = { state: "rejected", task_submitted: false, upstreamCalled: false, billed: false,
    requestAccepted: false, canResubmit: true, sameKeyCanResubmit: false,
    error: "测试拦截，未提交", error_code: "ACCEPTANCE_BINDING_CAPTURED" };
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (url.origin === "https://media.example.invalid") return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#bcd"/></svg>' });
    if (url.origin !== origin) return route.abort();
    if (path === "/api/storyboard/image") return route.fulfill({ json: { url: board.imageUrl,
      assetId: board.imageAssetId, storageKey: board.imageStorageKey, width: 640, height: 360 } });
    if (path === "/api/image/status") return route.fulfill({ json: denied });
    if (path === "/api/video/active-tasks") return route.fulfill({ json: { activeTasks: [] } });
    if (path === "/api/video/history") return route.fulfill({ json: { tasks: [], total: 0 } });
    if (path === "/api/cash/balance") return route.fulfill({ json: { balance: 100 } });
    if (path === "/api/video/generate" || path === "/api/image/generate") {
      captured.push({ path, data: req.postDataJSON(), key: req.headers()["idempotency-key"], saved: fixture.latestDocument() });
      return route.fulfill({ status: 422, json: denied });
    }
    return route.fallback();
  });
  const fixture = await installStoryboardBrowserFixture(page, { origin, token, initialProjects: projects, resetStorage: false, user: { role: "student" } });
  page.on("dialog", d => d.type() === "confirm" ? d.accept() : d.dismiss());
  const keys = new Set();
  let linked = 0;
  for (const [index, { kind, model }] of cases.entries()) {
    const path = "/api/" + kind + "/generate";
    const project = projects[index];
    try {
      await page.goto(entry + "?projectId=" + project.id, { waitUntil: "domcontentloaded", timeout: 20000 });
      const card = page.locator('[data-sbw-card-id="' + project.cards[0].id + '"]');
      await card.waitFor();
      await open(page, kind);
      const row = page.locator(".sbw-" + kind + '-model-section button[data-model-id="' + model + '"]');
      const expectsImage = kind === "video" && /分镜图 ·/.test(await row.getAttribute("aria-label"));
      await row.click();
      await page.locator(".sbi-advice").waitFor();
      const cap = page.locator(".sbw-token-budget-input");
      if (kind === "video" && await cap.count()) await cap.first().fill("1.00");
      const post = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "POST");
      const [receipt] = await Promise.all([post, card.locator("button.is-" + kind + "-command").click({timeout:4500})]);
      // Finish the controlled rejection before navigating to the next in-memory project.
      assert.equal(receipt.status(), 422);
      assert.equal((await receipt.json()).error_code, denied.error_code);
      assert.equal(captured.length, index + 1);
      const { data, key, saved } = captured[index];
      assert.equal(captured[index].path, path);
      assert.equal(saved.id, project.id, "save first");
      assert.equal(saved[kind + "ModelId"], model);
      assert.equal(kind === "image" ? data.modelId : data.model_id, model);
      assert(data.prompt.includes("小狗"));
      const id = kind === "image" ? data.clientIdempotencyKey : data.client_request_id;
      assert(id && !keys.has(id));
      keys.add(id);
      if (kind === "image") {
        assert.equal(data.historySurface, "storyboard-workbench");
        assert(data.aspectRatio && data.resolution && data.clientTraceId);
      } else {
        assert.equal(key, id);
        assert.equal(data.surface, "storyboard-workbench");
        assert.equal(data.batch_id, project.id);
        assert(data.duration > 0 && data.resolution_tier && data.aspect_ratio);
        assert(data.tokenBilling || Number.isInteger(data.quoted_video_charge_fen));
        const hasBoard = Boolean(data.image_ref || data.image_url || data.image_storage_key);
        assert.equal(hasBoard, expectsImage, "image workflow must match submitted input");
        if (hasBoard) linked++;
      }
    } catch (error) {
      const action = page.locator(".sbw-shot-card button.is-" + kind + "-command").first()
        .evaluate(el => [el.innerText, el.title], undefined, { timeout: 1000 }).catch(() => []);
      console.log(JSON.stringify({ kind, index, captured: captured.length, state: await action, selected: await page.locator('[data-picker="' + kind + '"]').innerText({ timeout: 1000 }).catch(() => null),
        guidance: (await page.locator(".sbw-notice:visible, [role=alert]:visible, .sbw-parameter-info:visible, [role=dialog]:visible").allInnerTexts()).join(" ").slice(0,370),
        problems, writes: fixture.projectWrites.length, blocked, message: error.message.slice(0,280) }));
      throw error;
    }
  }
  await page.close();
  assert.equal(captured.length, cases.length);
  assert.deepEqual(problems, []);
  assert.deepEqual(blocked, []);
  console.log(JSON.stringify({ selectedImages: ids.image.length, selectedVideos: ids.video.length, linked, intercepted: captured.length,
    videosQuotedInFen: captured.reduce((sum, item) => sum + (item.data.quoted_video_charge_fen || 0), 0),
    videosPayPerToken: captured.filter(item => item.data.tokenBilling).length,
    savedBeforeSubmit: true, uniqueKeys: keys.size, providerRequests: 0, realProjectWrites: 0 }));
}
