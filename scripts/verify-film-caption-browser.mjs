// Isolated React regression. All origins are intercepted. Never signs in or contacts a service.
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
import { buildCaptionFixture } from "./film-caption-test-page.mjs";
const output = process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-caption-browser";
await mkdir(output, { recursive: true });

const { js, css, html } = await buildCaptionFixture();
const shots = ["夜班列车", "窗外的灯", "回程"].map((title, i) => ({
  id: "00000000-0000-4000-8000-00000000000" + i, sequence: i + 1, title,
  narration: ["下一站，是我们第一次见面的地方。", "", "窗外的灯渐渐远了。"][i], aspectRatio: "16:9", durationSeconds: 4,
  metadata: {}, revision: 1,
}));
const assets = shots.map((shot, i) => ({
  id: "11111111-0000-4000-8000-00000000000" + i, shotId: shot.id, assetRole: "video", mimeType: "video/mp4",
  stableUri: "object://tencent_cos/virtual-" + i, previewUrl: "", byteSize: 8192, metadata: {},
}));
const clips = shots.map((shot, i) => ({
  id: "caption-0" + i, shotId: shot.id, assetId: assets[i].id, enabled: true, startSeconds: i === 0 ? 0.5 : 0,
  endSeconds: [3.5, 0.3, 2.7][i],
}));
let saved = structuredClone(clips);
let revision = 4;
let saveMode = "ok";
let mutations = 0;
let assembly = null;
let receipt = "pending";
const requests = [];
const { createMediaTempDir, runFfmpeg } = require("../src/lib/video-postprocess.ts");
const temp = await createMediaTempDir("film-browser-fixture-");
async function fixtureVideo(duration) {
  const file = path.join(temp, "preview-" + duration + ".mp4");
  await runFfmpeg(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=240x426:rate=30:duration=" + duration,
    "-an", "-c:v", "libx264", "-threads", "2", "-crf", "27", "-movflags", "+faststart", file]);
  return { name: "本机-" + duration + ".mp4", mimeType: "video/mp4", buffer: await readFile(file) };
}
let media;
let tooShort;
try {
  media = await fixtureVideo(5);
  tooShort = await fixtureVideo(1);
} finally {
  await require("node:fs/promises").rm(temp, { recursive: true, force: true });
}
let generation = 0;
let expired = false;
function rotate(value) {
  expired = value;
  generation++;
  for (const asset of assets) asset.previewUrl = "/video.mp4?turn=" + generation;
}
let stage = "setup";
const issues = [];
const checks = [];
const passed = (label) => { checks.push(label); stage = label; };
const browser = await chromium.launch({ headless: true, downloadsPath: path.resolve(output, "downloads") });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 }, locale: "zh-CN", reducedMotion: "reduce" });
const page = await context.newPage();
page.setDefaultTimeout(7000);
page.on("pageerror", (e) => issues.push(e.message));
page.on("console", (msg) => { if (msg.type() === "error" && !msg.text().includes("Failed to load resource")) issues.push(msg.text()); });
await context.route("**/*", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== "https://film-edit.test") {
    issues.push("unexpected request: " + url.origin);
    return route.abort();
  }
  if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: js });
  if (url.pathname === "/app.css") return route.fulfill({ contentType: "text/css", body: css });
  if (url.pathname === "/video.mp4" && media) {
    if (expired || Number(url.searchParams.get("turn")) !== generation) return route.fulfill({status: 403, body:"expired"});
    const range = request.headers().range?.match(/bytes=(\d+)-(\d*)/);
    const start = Number(range?.[1] || 0), end = Number(range?.[2] || media.buffer.length - 1);
    return route.fulfill({ status:range?206:200, contentType:"video/mp4", headers:{"accept-ranges":"bytes", "cache-control":"no-store", ...(range ? {"content-range":"bytes "+start+"-"+end+"/"+media.buffer.length}:{})},body:media.buffer.subarray(start,end+1) });
  }
  if (url.pathname.endsWith("/production")) {
    if (request.method() === "GET") return route.fulfill({ json: {
      shots, assets, jobs: [], timeline: saved, timelineSaved: true, projectRevision: revision,
    } });
    const body = request.postDataJSON();
    mutations++;
    if (body.action === "save_timeline") {
      if (body.expectedProjectRevision !== revision) return route.fulfill({ status: 409, json: { error: "版本冲突", code: "PROJECT_REVISION_CONFLICT" } });
      if (saveMode === "cut") return route.abort("connectionreset");
      if (saveMode === "wrong") return route.fulfill({ json: { timeline: [], projectRevision: revision + 1,
        timelineUpdatedAt: "2026-01-02", updatedAt: "2026-01-02" } });
      saved = structuredClone(body.clips);
      return route.fulfill({ json: { timeline: saved, projectRevision: ++revision,
        timelineUpdatedAt: "2026-01-02", updatedAt: "2026-01-02" } });
    }
    if (body.action === "assemble_final") {
      assembly = body;
      requests.push(body.clientRequestId);
      const job = { id: "job-fixture", publicJobId: "sdj_fixture", clientRequestId: body.clientRequestId,
        stage: "final_assembly", requestPayload: { captionDigest: body.captionDigest, burnSubtitles: body.burnSubtitles },
        state: "running" };
      if (receipt === "pending") return route.fulfill({ status: 202, json: { job } });
      if (receipt === "lost") return route.abort("connectionreset");
      if (receipt === "html") return route.fulfill({ status: 200, contentType: "text/html", body: "<html>offline</html>" });
      job.state = "succeeded";
      job.resultPayload = { finalAssetId: "final", subtitleAssetId: "srt" };
      const shared = { provider: "tencent_cos", jobId: job.id, shotId: null, byteSize: 10 };
      const exportAsset = { ...shared, assetRole: "export", stableUri: "object://tencent_cos/fixture.mp4", mimeType: "video/mp4", id: "final",
        metadata: { captionDigest: body.captionDigest, subtitlesBurned: body.burnSubtitles, subtitleAssetId: "srt" } };
      const subtitle = { ...shared, assetRole: "subtitle", stableUri: "object://tencent_cos/fixture.srt", id: "srt",
        checksumSha256: body.captionDigest, metadata: { format: "srt" } };
      if (receipt === "mismatch") subtitle.jobId = "unrelated";
      if (receipt === "other") job.clientRequestId = "not-the-same";
      return route.fulfill({ status: 201, json: { job, assets: [exportAsset, subtitle] } });
    }
    issues.push("forbidden action " + body.action);
    return route.abort();
  }
  if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
  issues.push("unexpected request " + url.pathname);
  return route.abort();
});
const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
const editor = page.getByTestId("film-caption-editor");
const field = page.getByLabel("当前片段字幕");
const picker = page.getByRole("group", { name: "按成片顺序选择片段" }).getByRole("button");
const root = page.getByTestId("film-studio-timeline-editor");
const open = async () => {
  await button(/字幕校对/).click();
  await editor.waitFor();
};
async function layout(width) {
  await page.setViewportSize({ width, height: width > 1350 ? 900 : 800 });
  const measurements = await editor.evaluate((element) => {
    const input = element.querySelector("textarea");
    const computed = getComputedStyle(input);
    const child = [...element.querySelectorAll("button, textarea, input")].filter((el) => !el.hidden && !el.disabled && el.getBoundingClientRect().width < 28);
    return { font: Number.parseFloat(computed.fontSize), overflow: document.documentElement.scrollWidth - window.innerWidth,
      small: child.map((el) => el.textContent), internalOverflow: element.scrollWidth - element.clientWidth };
  });
  assert.ok(measurements.font >= 14, JSON.stringify(measurements));
  assert.ok(measurements.overflow <= 1, JSON.stringify(measurements));
  assert.ok(measurements.internalOverflow <= 1, JSON.stringify(measurements));
  assert.deepEqual(measurements.small, []);
  await root.screenshot({ path: path.join(output, "字幕校对-" + width + ".png"), animations: "disabled" });
}
async function soak() {
  const start = Date.now(), duration = 60_000 * Number(process.env.FILM_SOAK_MINUTES || "1");
  const target = process.env.FILM_SOAK_UNTIL ? Date.parse(process.env.FILM_SOAK_UNTIL) : start + duration;
  if (!Number.isFinite(target) || target <= start || target > start + 12 * 3600000) throw Error("Invalid end time");
  if (!/^[\p{L}\d_-]+$/u.test(process.env.FILM_SOAK_RUN || "首轮")) throw Error("Invalid run name");
  const id = process.env.FILM_SOAK_RUN || "首轮";
  const report = { start: new Date(start), target: new Date(target), status: "running", rounds: [], session: "isolated", externalRequests: 0 };
  const saveReport = async () => writeFile(path.join(output,id+"-浏览器耐久.json"), JSON.stringify(report,null,2));
  const value = "记住这班车，下一站就到家。";
  try {
    await page.goto("https://film-edit.test/");
    await open();
    await field.fill(value);
    for(let cycle=0; ;cycle++) {
      const stats = { cycle, at: new Date(), elapsed: Math.round((Date.now()-start)/1000) };
      const ratio = ["16:9","9:16","1:1","3:4","4:3","21:9"][cycle % 6];
      shots[0].aspectRatio = ratio;
      stats.ratio = ratio;
      rotate(false);
      await button("刷新素材").click();
      await page.waitForFunction((turn) => {
        const v = document.querySelector('[data-testid="film-caption-screen"] video');
        return v && v.src.endsWith("turn="+turn) && v.readyState >= 1 && Math.abs(v.currentTime - 0.5)<0.04;
      },generation);
      await button("播放片段").click();
      await page.waitForFunction(() => {
        const video = document.querySelector('[data-testid="film-caption-screen"] video');
        return video && video.currentTime > 0.75 && !video.paused;
      });
      await button("暂停片段").click();
      assert.equal(await field.inputValue(),value);
      stats.played = true;
      if (!cycle) await root.screenshot({ path: path.join(output,id+"-视频预览.png") });
      await page.getByLabel("字幕预览进度").press("End");
      assert.equal(await page.getByLabel("字幕预览进度").inputValue(),"2999");
      await button("播放片段").click();
      await page.waitForFunction(() => {
        const v=document.querySelector('[data-testid="film-caption-screen"] video');
        return v && v.currentTime < 0.95 && !v.paused;
      });
      await page.waitForFunction(() => {
        const v=document.querySelector('[data-testid="film-caption-screen"] video');
        return v && v.paused && Math.abs(v.currentTime-0.5)<0.04;
      });
      stats.cutBoundary = true;
      rotate(true);
      await button("刷新素材").click();
      await editor.getByText(/视频暂不可用/).waitFor();
      assert.equal(await field.inputValue(),value);
      assert.equal(await button("播放片段").isEnabled(),false);
      await page.getByLabel("字幕预览进度").press("End");
      assert.equal(await page.getByLabel("字幕预览进度").inputValue(),"2999");
      stats.expiredFallback = true;
      const chooser = editor.locator('input[type="file"]');
      if (cycle % 3 === 0) {
        await chooser.setInputFiles(tooShort);
        await editor.getByText(/短于出点/).waitFor();
      }
      await chooser.setInputFiles(media);
      await page.waitForFunction(() => {
        const v=document.querySelector('[data-testid="film-caption-screen"] video');
        return v && v.src.startsWith("blob:") && v.readyState >= 2;
      });
      assert.equal(await button("生成统一成片").isEnabled(), false);
      await button("播放片段").click();
      await page.waitForFunction(() => {
        const v=document.querySelector('[data-testid="film-caption-screen"] video');
        return v && v.currentTime > .65 && !v.paused;
      });
      await button("暂停片段").click();
      const box = await editor.getByTestId("film-caption-screen").boundingBox();
      const [w,h] = ratio.split(":").map(Number);
      assert.ok(Math.abs(box.width/box.height-w/h)<.01);
      await button("结束本机校对").click();
      await editor.getByText(/视频暂不可用/).waitFor();
      assert.equal(await field.inputValue(),value);
      stats.localProof = true;
      if (cycle % 6 === 0) {
        const [download] = await Promise.all([page.waitForEvent("download"), button("导出草稿 SRT").click()]);
        const text = await readFile(await download.path(), "utf8");
        assert.ok(text.replaceAll("\n","").includes(value));
        await download.delete();
        await button("切换步骤").click();
        await editor.waitFor({state:"detached"});
        await button("切换步骤").click();
        await editor.waitFor();
        assert.equal(await field.inputValue(),value);
        stats.reopenedAndDownloaded = true;
      }
      await page.setViewportSize({width:[1440,1280,1024,1920][cycle%4],height:[900,800,768,1080][cycle%4]});
      await picker.nth(1).click();
      assert.equal(await field.inputValue(),"");
      await picker.nth(0).click();
      assert.equal(await field.inputValue(),value);
      stats.overflow = await page.evaluate(() => document.documentElement.scrollWidth-window.innerWidth);
      assert.ok(stats.overflow<2);
      assert.equal(mutations,0);
      assert.deepEqual(issues,[]);
      stats.nodes = await page.locator("*").count();
      stats.seconds = Math.round((Date.now()-start)/1000);
      report.rounds.push(stats);
      await saveReport();
      const remaining = target-Date.now();
      if(remaining < 7000)break;
      await delay(Math.min(remaining-4700, Math.max(1000, Number(process.env.FILM_SOAK_DELAY || 45000))));
    }
    assert.ok(Math.max(...report.rounds.map(r => r.nodes)) - Math.min(...report.rounds.map(r => r.nodes)) <= 12);
    report.status="passed";
    report.mutations=mutations;
    report.elapsedSeconds=Math.round((Date.now()-start)/1000);
    await saveReport();
    console.log(JSON.stringify({success:true,rounds:report.rounds.length,seconds:report.elapsedSeconds,mutations,issues}));
  } catch(error) {
    report.status="failed";
    report.problem = String(error.message).slice(0,220);
    report.issues = issues;
    await saveReport();
    await page.screenshot({path:path.join(output,id+"-耐久排错.png")});
    throw error;
  }
}
async function regression() {
  await page.goto("https://film-edit.test/");
  await open();
  assert.equal(await field.inputValue(), shots[0].narration);
  assert.equal(await picker.count(), 3);
  assert.equal(await button("播放片段").isEnabled(), false);
  await field.focus();
  await field.press("Tab");
  assert.ok(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== "none"));
  for (const width of [1440, 1280, 1024, 1440]) await layout(width);
  passed("桌面布局、键盘焦点和无视频校对");
  await field.fill("清晨的第一班车，已经开到小镇的车站。".repeat(12));
  const marker = page.getByLabel("字幕预览进度");
  const visibleCue = () => editor.locator('button[aria-current="true"]').evaluate((button) => {
    const box = button.getBoundingClientRect(), list = button.parentElement.getBoundingClientRect();
    return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
  });
  await marker.press("End");
  assert.ok(await visibleCue());
  await marker.press("Home");
  assert.ok(await visibleCue());
  await button("恢复旁白").click();
  passed("长字幕进度跳到开头和结尾时，时间码列表自动跟随");
  const upload = editor.locator('input[type="file"]');
  const video = editor.locator("video");
  await upload.setInputFiles({ name: "假视频.mp4", mimeType: "video/mp4", buffer: Buffer.from("#EXTM3U playlist fixture") });
  await editor.getByText(/文件格式不符/).waitFor();
  assert.equal(await video.count(), 0);
  await upload.setInputFiles(tooShort);
  await editor.getByText(/短于出点/).waitFor();
  assert.ok(await button("生成统一成片").isDisabled());
  await upload.setInputFiles(media);
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
  await button("播放片段").click();
  await button("暂停片段").waitFor();
  await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0.65);
  await button("暂停片段").click();
  const localUrl = await video.getAttribute("src");
  assert.ok(localUrl.startsWith("blob:"));
  await picker.nth(2).click();
  assert.equal(await video.count(), 0);
  await picker.nth(0).click();
  assert.equal(await video.getAttribute("src"), localUrl);
  await root.screenshot({ path: path.join(output, "本机选片-横版.png") });
  await button("结束本机校对").click();
  await video.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(async (url) => fetch(url).then(() => false, () => true), localUrl), true);
  assert.equal(await button("生成统一成片").isEnabled(), true);
  assert.equal(mutations, 0);
  passed("本机 MP4 真实播放、短片和伪文件提示、镜头隔离、回收预览、不允许误合成");
  shots[0].aspectRatio = "9:16";
  await button("刷新素材").click();
  await page.waitForFunction(() => {
    const bounds = document.querySelector('[data-testid="film-caption-screen"]').getBoundingClientRect();
    return Math.abs(bounds.width / bounds.height - 9 / 16) < 0.01;
  });
  await upload.setInputFiles(media);
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
  await root.screenshot({ path: path.join(output, "本机选片-竖版.png") });
  await button("结束本机校对").click();
  shots[0].aspectRatio = "16:9";
  await button("刷新素材").click();
  await picker.nth(1).click();
  assert.equal(await field.inputValue(), "");
  assert.equal(await editor.getByText("这个片段保留画面和声音，不显示字幕。").count(), 1);
  await field.fill("街对面的灯一盏盏亮了起来。");
  await button(/段建议检查/).waitFor();
  await button("清空字幕").click();
  await picker.nth(0).click();
  await field.fill("改写的开场。");
  await button("恢复旁白").click();
  assert.equal(await field.inputValue(), shots[0].narration);
  await field.fill("回家吧。");
  await button("切换步骤").click();
  await editor.waitFor({ state: "detached" });
  await button("切换步骤").click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "回家吧。");
  passed("留白、自定义、恢复旁白、切换步骤保稿");
  await button("成片时间线").click();
  await button("片段下移").first().click();
  await page.getByLabel("添加视频 TAKE 到时间线").selectOption(assets[0].id);
  await page.getByRole("checkbox", { name: "启用", exact: true }).nth(2).uncheck();
  await open();
  assert.equal(await picker.count(), 3);
  await picker.nth(2).click();
  assert.equal(await field.inputValue(), shots[0].narration);
  await field.fill("重复镜头的新台词。");
  await button("切换步骤").click();
  await editor.waitFor({ state: "detached" });
  await button("切换步骤").click();
  await field.waitFor();
  assert.equal(await picker.nth(2).getAttribute("aria-pressed"), "true");
  assert.equal(await field.inputValue(), "重复镜头的新台词。");
  await picker.nth(1).click();
  assert.equal(await field.inputValue(), "回家吧。");
  const [download] = await Promise.all([page.waitForEvent("download"), button("导出草稿 SRT").click()]);
  const draft = await readFile(await download.path(), "utf8");
  assert.equal(draft, "1\n00:00:00,300 --> 00:00:03,300\n回家吧。\n\n2\n00:00:03,300 --> 00:00:07,300\n重复镜头的新台词。");
  assert.equal(mutations, 0);
  passed("重排、禁用、重复镜头、按当前草稿无请求导出");
  await button("剪辑副本").click();
  const [backup] = await Promise.all([page.waitForEvent("download"), button("下载副本").click()]);
  const backupBytes = await readFile(await backup.path());
  const data = JSON.parse(backupBytes.toString("utf8"));
  assert.equal(data.projectId, "owned-project");
  assert.equal(data.clips[1].captionText, "回家吧。");
  assert.equal(data.clips[2].enabled, false);
  assert.equal(data.clips[3].captionText, "重复镜头的新台词。");
  assert.equal(data.clips[0].endSeconds, 0.3);
  assert.doesNotMatch(backupBytes.toString("utf8"), /isolated-ui|object:\/\/|previewUrl|blob:|token|Authorization/);
  await field.fill("保留直到明确确认");
  const copyPanel = page.getByRole("region", { name: "本机剪辑副本" });
  const chooseCopy = (item) => copyPanel.locator('input[type="file"]').setInputFiles({
    name: "本机副本.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(item)),
  });
  await chooseCopy({ ...data, projectId: "not-this-project" });
  await copyPanel.getByText(/其他项目/).waitFor();
  await chooseCopy({ ...data, clips: [{ ...data.clips[0], startSeconds: 0.3 }] });
  await copyPanel.getByText(/格式不正确/).waitFor();
  await chooseCopy({ ...data, clips: [{ ...data.clips[0], previewUrl: "https://unexpected.invalid" }] });
  await copyPanel.getByText(/格式不正确/).waitFor();
  await chooseCopy({ ...data, clips: [{ ...data.clips[0], assetId: assets[0].id }] });
  await button("恢复为草稿").click();
  await copyPanel.getByRole("alert").filter({ hasText: /无法恢复/ }).waitFor();
  assert.equal(await field.inputValue(), "保留直到明确确认");
  await chooseCopy({ ...data, revision: 2 });
  await copyPanel.getByText(/两个版本不同/).waitFor();
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("恢复为草稿").click();
  assert.equal(await field.inputValue(), "保留直到明确确认");
  await chooseCopy(data);
  await copyPanel.getByText(/副本版本 4/).waitFor();
  await root.screenshot({ path: path.join(output, "本机副本-待确认.png") });
  page.once("dialog", (dialog) => dialog.accept());
  await button("恢复为草稿").click();
  await page.getByText(/已从本机副本恢复草稿/).waitFor();
  assert.equal(await field.inputValue(), "回家吧。");
  assert.equal(mutations, 0);
  passed("副本下载与还原、跨项目拒绝、损坏和错属素材拒绝、旧版本警示、取消不丢稿");
  for (const mode of ["wrong", "cut"]) {
    saveMode = mode;
    await button("保存时间线").click();
    await page.getByRole("alert").filter({ hasText: /保存/ }).waitFor();
    assert.equal(await field.inputValue(), "回家吧。");
  }
  saveMode = "ok";
  await button("保存时间线").click();
  await page.getByText("时间线和字幕已保存到项目版本 5。").waitFor();
  assert.equal(saved[1].captionText, "回家吧。");
  assert.equal(saved[3].captionText, "重复镜头的新台词。");
  assert.equal(saved[2].enabled, false);
  await page.reload();
  await open();
  await picker.nth(1).click();
  assert.equal(await field.inputValue(), "回家吧。");
  passed("错回执与断网保稿、保存回读和刷新恢复");
  await field.fill("不能覆盖的新草稿");
  revision++;
  await button("刷新素材").click();
  await page.getByText(/本页修改还在/).waitFor();
  assert.equal(await field.inputValue(), "不能覆盖的新草稿");
  assert.equal(await button("保存时间线").isEnabled(), false);
  assert.equal(await button("生成统一成片").isEnabled(), false);
  page.once("dialog", (dialog) => dialog.accept());
  await button("放弃修改并更新").click();
  await button("保存时间线").waitFor();
  assert.equal(await field.inputValue(), "回家吧。");
  passed("跨窗口版本冲突、禁止覆盖、明确放弃");
  await page.getByLabel("将字幕嵌入画面").uncheck();
  page.once("dialog", (dialog) => dialog.accept());
  await button("生成统一成片").click();
  await page.getByText("合成正在执行", { exact: true }).waitFor();
  assert.equal(assembly.burnSubtitles, false);
  assert.deepEqual(assembly.timeline, saved);
  assert.equal(assembly.captionDigest, createHash("sha256").update(draft).digest("hex"));
  assert.equal(assembly.expectedProjectRevision, revision);
  assert.equal(mutations, 4);
  passed("确认后提交当前时间线、烧录选项、版本和字幕摘要");
  for (const mode of ["lost", "html", "other", "mismatch", "complete"]) {
    receipt = mode;
    page.once("dialog", (dialog) => dialog.accept());
    const amount = requests.length;
    await button("生成统一成片").click();
    if (mode === "complete") {
      await page.getByText("统一成片已完成并写入稳定存储，可在最近一次成片中下载。").waitFor();
    } else {
      await page.getByRole("alert").filter({ hasText: /复用本次请求编号/ }).waitFor();
      assert.equal(await page.getByText(/统一成片已完成/).count(), 0);
    }
    assert.equal(requests.length, amount + 1);
    assert.equal(requests.at(-1), requests[0]);
  }
  await field.fill("另一版字幕");
  receipt = "pending";
  page.once("dialog", (dialog) => dialog.accept());
  await button("生成统一成片").click();
  await page.getByText("合成正在执行", { exact: true }).waitFor();
  assert.notEqual(requests.at(-1), requests[0]);
  passed("断网和错回执不报成功，确认后复用原请求编号，改稿产生新编号");
  await button("成片时间线").click();
  await page.getByLabel("出点", { exact: true }).first().fill("0");
  assert.equal(await button("保存时间线").isEnabled(), false);
  assert.equal(await button(/字幕校对/).isEnabled(), false);
  await page.getByLabel("出点", { exact: true }).first().fill("0.3");
  await button("保存时间线").click();
  await page.getByText("时间线和字幕已保存到项目版本 7。").waitFor();
  saved = [];
  await page.reload();
  await page.getByText(/从上方添加已完成的视频/).waitFor();
  assert.equal(await button("生成统一成片").isEnabled(), false);
  passed("无效裁剪阻断，空时间线刷新后不自动回填");
  assert.deepEqual(issues, []);
  const report = { passed: true, checks, isolated: true, syntheticPosts: mutations, businessWrites: 0, networkRequests: 0 };
  await writeFile(path.join(output, "浏览器编辑回归.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
try {
  if (process.env.FILM_SOAK_MINUTES || process.env.FILM_SOAK_UNTIL) await soak();
  else await regression();
} catch (error) {
  console.error("Last completed stage", stage, issues);
  await page.screenshot({ path: path.join(output, "失败定位.png"), fullPage: true });
  throw error;
} finally { await browser.close(); }
