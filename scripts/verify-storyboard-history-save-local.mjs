// Local preview only. Use scripts/with-local-admin-session.mjs. All projects,
// file handles and video endpoints are fixtures. No writable server route.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import ffmpeg from "ffmpeg-static";
import { installStoryboardBrowserFixture } from "./storyboard-browser-fixture.mjs";

export async function main() {
  const origin = "http://127.0.0.1:5000";
  assert.equal(process.env.LOCAL_NAV_ORIGIN, origin);
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert(token);
  const movie = execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=c=slateblue:s=320x180:d=1",
    "-an", "-c:v", "libx264", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"], { windowsHide: true });
  const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
  const errors = [], mutations = [], automatic = [], grants = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    await context.addCookies([{ name: "auth_token", value: token, url: origin, httpOnly: true }]);
    const getModel = async path => (await (await context.request.get(origin + path, { maxRedirects: 0 })).json()).models[0];
    const image = await getModel("/api/cover-models"), video = await getModel("/api/video/models");
    const now = Date.now() - 8500;
    const project = {
      id: "sbw-local-history-check", title: "暮色里的街巷", updatedAt: now, createdAt: now - 500,
      ratio: "16:9", imageRatio: "16:9", imageResolution: "1K", videoDuration: 10, videoResolution: "720p",
      imageModelId: image.id, videoModelId: video.id,
      cards: [1, 2, 3].map(order => ({
        id: "test-shot-" + order, order, label: "分段" + order, narration: "这段口播用于确认分段 " + order + "。这是一段足够长的原文，历史只显示一行，完整内容仍可查阅。",
        imagePrompt: "傍晚的街巷 " + (order === 2 ? 1 : order), videoPrompt: "镜头沿街移动 " + (order === 2 ? 1 : order), imageExactText: "",
        ...(order === 2 ? { samePromptCardId: "test-shot-1" } : {}),
        referenceImageUrls: [], imageStatus: "idle", videoStatus: "idle",
        ...(order === 2 ? { imageStatus: "running", imageSubmittedAt: now, imageModelIdUsed: image.id,
          imageClientRequestId: "sbw-image-test-wait-123", imageClientTraceId: "sbw-image-test-wait-123", imageRetryBlocked: true }
          : { videoStatus: "done", videoStartedAt: now, videoTaskId: "vt_" + String(order).repeat(40),
            videoTaskModelId: video.id, videoTaskDuration: 10, videoBillingState: "settled", videoPriceCharged: 0.6,
            videoUrl: "/api/video/storage/vt_" + String(order).repeat(40) + "?surface=storyboard-workbench" }),
      })),
    };
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.name));
    page.on("download", event => { automatic.push("unexpected"); void event.cancel(); });
    await page.addInitScript(() => {
      window.saveChecks = { attempts: [], completed: [], cancel: false };
      Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: async ({ suggestedName }) => {
        const state = window.saveChecks;
        state.attempts.push({ name: suggestedName, activated: navigator.userActivation.isActive });
        if (state.cancel) throw new DOMException("cancel", "AbortError");
        const chunks = [];
        return { name: suggestedName, createWritable: async () => ({
          write: async chunk => { chunks.push(chunk); },
          close: async () => {
            const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
            state.completed.push({ name: suggestedName, length: bytes.length, head: Array.from(bytes.slice(0, 8)) });
          },
          abort: async () => { chunks.length = 0; },
        }) };
      } });
    });
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin !== origin) return route.abort();
      if (path === "/api/image/status") return route.fulfill({ json: { state: "processing" } });
      if (path === "/api/video/active-tasks") return route.fulfill({ json: { activeTasks: [] } });
      if (path === "/api/video/history") return route.fulfill({ json: { tasks: [], total: 0 } });
      if (path === "/api/video/access-ticket") {
        const download = url.searchParams.get("scope") === "download";
        if (download) grants.push(url.searchParams.get("surface"));
        return route.fulfill({ json: { url: "/api/video/proxy" + (download ? "-download" : "") +
          "?media_ticket=fixture&surface=storyboard-workbench" } });
      }
      if (path === "/api/video/proxy" || path === "/api/video/proxy-download")
        return route.fulfill({ contentType: "video/mp4", body: movie });
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        if (/generate|submit|cancel|charge|persist|upload/.test(path)) mutations.push(path);
        return route.abort();
      }
      return route.continue();
    });
    await installStoryboardBrowserFixture(page, { origin, token, user: { role: "student" }, initialProjects: [project] });
    await page.route("**/api/storyboard/projects**", route => {
      const req = route.request();
      if (req.method() !== "GET" || new URL(req.url()).searchParams.has("id")) return route.fallback();
      const saved = new Date(now).toISOString();
      return route.fulfill({ json: { projects: [{ ...project, createdAt: saved, updatedAt: saved,
        submittedAt: saved, revision: 2, cardCount: 3,
        // A short live wait belongs in the workbench. Only the overdue index row needs attention.
        cards: project.cards.map(card => card.order === 2 ? { ...card, imageSubmittedAt: now - 16 * 60_000 } : card),
      }], nextOffset: null } });
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const history = () => page.locator(".sbw-history-action button").click();
    const expand = () => button("展开项目 " + project.title).click();
    const jump = () => button("定位项目 " + project.title).click();
    const checkSaved = async (count, zip = false) => {
      await page.waitForFunction(n => window.saveChecks.completed.length >= n, count);
      const { attempts, completed } = await page.evaluate(() => window.saveChecks);
      assert(attempts.every(a => a.activated));
      const file = completed[count - 1];
      if (zip) {
        assert(file.name.endsWith(".zip"));
        assert.deepEqual(file.head.slice(0, 2), [80, 75]);
      } else {
        assert(file.name.endsWith(".mp4"));
        assert.equal(file.length, movie.length);
        assert.deepEqual(file.head, [...movie.slice(0, 8)]);
      }
    };
    await page.goto(origin + "/storyboard-workbench", { waitUntil: "domcontentloaded" });
    const draft = page.getByRole("textbox", { name: "分段1生图提示词", exact: true });
    await draft.fill("尚未保存的本地分镜");
    await history();
    let protectedDraft = false;
    page.once("dialog", async dialog => {
      protectedDraft = dialog.type() === "confirm" && dialog.message().includes("保存当前编辑");
      await dialog.dismiss();
    });
    await jump();
    assert(protectedDraft, "switching projects must offer to save current edits");
    await button("关闭历史").click();
    assert.equal(await draft.inputValue(), "尚未保存的本地分镜");
    await draft.fill("");
    await history();
    await expand();
    const drawer = page.getByRole("dialog", { name: "创作历史" });
    assert.doesNotMatch(await drawer.innerText(), /已结算|继续编辑|分段 00/);
    const opening = button("在工作台查看分段 1").locator("small");
    assert.match(await opening.textContent(), /^这段口播用于确认分段 1/);
    assert.match(await button("在工作台查看分段 1").getAttribute("title"), /完整内容仍可查阅/);
    assert(await opening.evaluate(el => {
      const css = getComputedStyle(el);
      return css.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth
        && el.clientWidth > 0 && el.clientHeight <= parseFloat(css.lineHeight) + 1;
    }), "long opening must use a single line next to the previews");
    assert.equal((await drawer.innerText()).match(/定位/g)?.length, 1);
    for (const order of [1, 2, 3]) await button("在工作台查看分段 " + order).waitFor();
    await button("只看待处理").click();
    const peer = button("预览同提示词的分段 1 成片");
    await peer.waitFor();
    assert.equal(await button("在工作台查看分段 1").count(), 0);
    await peer.focus();
    const scroll = () => peer.evaluate(el => el.closest('[role="dialog"]').querySelector('[class*="scroll"]').scrollTop);
    const position = await scroll();
    await peer.press("Enter");
    await page.getByRole("heading", { name: /暮色里的街巷 · 分段 001 · 视频/ }).waitFor();
    await button("关闭预览").click();
    await peer.waitFor();
    assert.equal(await scroll(), position);
    assert.equal(await button("只看待处理").getAttribute("aria-pressed"), "true");
    await button("只看待处理").click();
    await button("预览分段 001 视频").click();
    await page.evaluate(() => { window.saveChecks.cancel = true; });
    await button("视频另存为").click();
    await page.getByText("已取消下载", { exact: true }).last().waitFor();
    assert.equal(grants.length, 0, "no ticket when the user cancels");
    await page.evaluate(() => { window.saveChecks.cancel = false; });
    await button("视频另存为").click();
    await checkSaved(1);
    await button("关闭预览").click();
    await button("下载已完成视频 2/3").click();
    await checkSaved(2, true);
    page.once("dialog", dialog => dialog.accept());
    await jump();
    const cards = page.locator(".sbw-shot-card");
    await page.locator("#sbw-card-test-shot-3").waitFor();
    await page.locator("#sbw-card-test-shot-2 .sbw-card-details:focus").waitFor();
    assert.equal(await cards.count(), 3);
    for (const order of [1, 2, 3]) {
      const card = page.locator("#sbw-card-test-shot-" + order);
      assert((await card.locator("textarea").evaluateAll(nodes => nodes.map(n => n.value))).includes(project.cards[order - 1].videoPrompt));
    }
    await page.locator("#sbw-card-test-shot-2 .sbw-wait-meter").waitFor();
    await history();
    await expand();
    await button("在工作台查看分段 3").click();
    await page.locator("#sbw-card-test-shot-3 .sbw-card-details:focus").waitFor();
    await history();
    await jump();
    await page.locator("#sbw-card-test-shot-2 .sbw-card-details:focus").waitFor();
    const save = page.locator("#sbw-card-test-shot-1").getByRole("button", { name: "视频另存为" });
    await save.click();
    await checkSaved(3);
    await page.locator("#sbw-card-test-shot-1").getByRole("button", { name: "放大播放视频" }).click();
    const lightbox = page.getByRole("dialog", { name: "视频放大预览" });
    await lightbox.getByRole("button", { name: "另存为" }).click();
    await checkSaved(4);
    await lightbox.getByRole("button", { name: "关闭预览" }).click();
    await page.evaluate(() => { Object.defineProperty(window, "showSaveFilePicker", { value: undefined }); });
    await save.click();
    const manual = page.getByRole("dialog", { name: "另存为", exact: true });
    await manual.locator("a[download]").click();
    await manual.getByRole("button", { name: "关闭" }).click();
    await manual.waitFor({ state: "hidden" });
    await page.route("**/api/media-history?*", route => route.fulfill({ json: { items: [1, 3].map(order => {
      const task = "vt_" + String(order).repeat(40);
      const path = "/api/video/storage/" + task + "?surface=storyboard-workbench";
      return { id: "video:" + task, kind: "video", categoryKey: "storyboard-workbench", project: project.title,
        title: "历史视频 " + order, segment: "分段 1", status: "completed", createdAt: new Date(now).toISOString(),
        previewPath: path, downloadPath: path };
    }), pagination: { total: 2, currentCount: 2 } } }));
    await page.goto(origin + "/media-history?source=storyboard-workbench", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /^(?:下载到电脑|视频另存为)$/ }).first().click();
    await checkSaved(1);
    await page.evaluate(() => {
      window.savedNames = [];
      window.showDirectoryPicker = async () => ({
        name: "测试目录",
        getFileHandle: async (name, config) => {
          const exists = window.savedNames.includes(name);
          if (!config?.create) {
            if (exists) return { name };
            throw new DOMException("not found", "NotFoundError");
          }
          if (exists) throw new Error("Refusing to overwrite");
          return { name, createWritable: async () => ({
            write: async blob => { if (!blob.size) throw new Error("empty"); },
            close: async () => { window.savedNames.push(name); },
            abort: async () => {},
          }) };
        },
      });
    });
    await button("选择已加载作品").click();
    await button("下载所选").click();
    await page.waitForFunction(() => window.savedNames.length === 2);
    const names = await page.evaluate(() => window.savedNames);
    assert.equal(names[1], names[0].replace(".mp4", " (1).mp4"));
    assert(grants.length >= 9 && grants.every(v => v === "storyboard-workbench"));
    assert.deepEqual([errors, mutations, automatic], [[], [], []]);
    console.log(JSON.stringify({ shots: 3, focused: [3, 2], verifiedFiles: 7, collisionSafe: true, cancelledBeforeTicket: true,
      automaticDownloads: automatic.length, mutations: mutations.length, errors }));
  } finally { await browser.close(); }
}
