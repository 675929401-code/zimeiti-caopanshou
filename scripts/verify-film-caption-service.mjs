// Run with node --import tsx scripts/verify-film-caption-service.mjs.
// Executes the actual domain functions and FFmpeg with memory-only repositories.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promises as fs, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { TencentCOSProvider } = require("../src/storage/object/providers/tencent-cos.ts");
const { filmSourceReadLimit } = require("../src/lib/short-drama/film-delivery-limits.ts");
const adapter = new TencentCOSProvider();
const media = require("../src/lib/video-postprocess.ts");
const contracts = require("../src/lib/short-drama/production-contracts.ts");
const captions = require("../src/lib/short-drama/timeline-captions.ts");
const { inspectFilmTimeline } = require("../src/features/film-studio-project/film-timeline.ts");
const digest = (value) => createHash("sha256").update(value).digest("hex");
const projectId = "c13e0000-0000-4000-8000-000000000001";
const owner = "fixture-owner";
const auth = { userId: owner, db: {} };
const shot = {
  id: "b45e0000-0000-4000-8000-000000000002", title: "内部标题", narration: "测试原旁白",
  sequence: 1, aspectRatio: "9:16", durationSeconds: 3, metadata: {}, revision: 1,
};
const source = {
  id: "d12a0000-0000-4000-8000-000000000003", assetRole: "video", provider: "tencent_cos",
  shotId: shot.id, objectKey: "videos/scoped/short-drama/2026/12/30/source.mp4", stableUri: "object://tencent_cos/videos%2Fscoped%2Fshort-drama%2F2026%2F12%2F30%2Fsource.mp4",
  previewUrl: "", metadata: { durationSeconds: 3 }, byteSize: 0,
};
const clip = { id: "edited-cut-1", shotId: shot.id, assetId: source.id, startSeconds: 0.4, endSeconds: 1.2, enabled: true };
const timeline = [ { ...clip, captionText: "第一次出场" }, { ...clip, id: "edited-cut-2", captionText: "" },
  { ...clip, id: "edited-cut-3", enabled: false, captionText: "跳过我" },
  { ...clip, id: "edited-cut-4", startSeconds: 0, endSeconds: 0.6 } ];
let project = { id: projectId, revision: 1, status: "active", sourcePayload: { episodes: [{ title: "保留原剧本" }] } };
const objects = new Map();
const assets = [source];
const jobs = [];
let saves = 0, reads = 0, uploads = 0, settlements = 0, claims = 0, corrupt = false;
class ProductionError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
function checkOwner(user, id) { assert.equal(user, owner); assert.equal(id, projectId); }
class Projects {
  async getProject(user, id) { return user === owner && id === projectId ? structuredClone(project) : null; }
  async updateProject(user, id, input) {
    checkOwner(user, id);
    assert.equal(input.expectedRevision, project.revision);
    saves++;
    project = { ...project, revision: project.revision + 1, sourcePayload: structuredClone(input.sourcePayload), updatedAt: new Date().toISOString() };
    return structuredClone(project);
  }
}
const repo = {
  async assertProductionMigrationReady(user, id) { checkOwner(user, id); },
  async listProduction(user, id) { checkOwner(user, id); return { shots: [shot], assets, jobs }; },
  async createJob(user, input) {
    checkOwner(user, input.projectId);
    const saved = jobs.find((job) => job.clientRequestId === input.clientRequestId);
    if (saved) {
      if (input.inputHash !== saved.inputHash) throw new ProductionError(409, "IDEMPOTENCY_CONFLICT", "不同内容");
      return { job: saved, replayed: true };
    }
    const job = { ...input, id: "job-" + jobs.length, publicJobId: "film-test-" + jobs.length, state: "queued", progress: 0 };
    jobs.push(job);
    return { job, replayed: false };
  },
  async claimLocalJobExecution(user, id, key) {
    checkOwner(user, id);
    const job = jobs.find((item) => item.id === key);
    if (job.state !== "queued") return null;
    claims++;
    job.state = "running";
    return job;
  },
  async getJob(user, id, key) { checkOwner(user, id); return jobs.find((item) => item.publicJobId === key); },
  async listAssetsForJob(user, id, key) { checkOwner(user, id); return assets.filter((asset) => asset.jobId === key); },
  async updateJob(user, id, key, patch) {
    checkOwner(user, id);
    return Object.assign(jobs.find((item) => item.id === key), patch);
  },
  async createAsset(input) {
    checkOwner(input.userId, input.projectId);
    const item = { ...input, id: "asset-" + assets.length };
    assert.equal(input.checksumSha256, digest(objects.get(input.objectKey)));
    assert.equal(input.byteSize, objects.get(input.objectKey).length);
    assets.push(item);
    return item;
  },
  async createSettlement(input) {
    checkOwner(input.userId, input.projectId);
    assert.equal(input.cashCharged, 0);
    assert.equal(input.creditsCharged, 0);
    assert.equal(input.costAmount, 0);
    settlements++;
  },
};
let uploadFault = "";
let readFault = "";
const readLimits = [];
// Run actual bounded reads and stream completion, replacing only the network SDK.
adapter.cos = {
  getObject({ Key, Output }, callback) {
    if (readFault === "missing") return callback({ statusCode: 404, code: "NoSuchKey" });
    if (readFault === "timeout") return callback({ message: "STORAGE_READ_TIMEOUT" });
    if (readFault === "unknown") return callback({ message: "do not expose private storage details" });
    if (readFault === "too-large") return callback({ message: "STORAGE_OBJECT_TOO_LARGE" });
    const data = corrupt ? Buffer.from("wrong") : objects.get(Key);
    Output.write(data.subarray(0, 2));
    Output.end(data.subarray(2));
    callback(null, { statusCode: 200 });
  },
};
const storageManager = {
  async readBounded(key, limit, timeout, provider) {
    assert.equal(provider, "tencent_cos");
    assert.equal(timeout, 45000);
    assert.ok(objects.has(key));
    readLimits.push(limit);
    reads++;
    return adapter.readBounded(key, limit, timeout);
  },
  async upload(bytes, filename, mime, options) {
    checkOwner(options.userId, options.meta.projectId);
    assert.equal(options.requireOwnershipRecord, true);
    assert.equal(options.strictProvider, true);
    assert.equal(options.providerType, "tencent_cos");
    assert.ok(["application/x-subrip; charset=utf-8", "video/mp4"].includes(mime));
    const key = "short-drama/final/2026/12/30/" + filename;
    assert.equal(objects.has(key), false);
    objects.set(key, bytes);
    uploads++;
    return { key, size: uploadFault && key.endsWith(uploadFault) ? 0 : bytes.length };
  },
  async getSignedUrl() { return ""; },
};
function domain(name) {
  const mod = { exports: {} };
  const source = readFileSync("src/lib/short-drama/" + name + ".ts", "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, {
    exports: mod.exports, Buffer, TextDecoder, Error, RangeError, Date,
    require(key) {
      if (key === "node:crypto") return { createHash };
      if (key === "./repository") return { ShortDramaProjectRepository: Projects };
      if (key === "./production-repository") return { ShortDramaProductionError: ProductionError, ShortDramaProductionRepository: { fromAuth: () => repo } };
      if (key === "@/storage/object") return { storageManager };
      if (["./render-timeline", "./final-assembly", "./idempotency", "./production-contracts", "./film-delivery-limits"].includes(key)) {
        return require("../src/lib/short-drama/" + key.slice(2) + ".ts");
      }
      return new Proxy({}, { get() { throw new Error("Unexpected dependency: " + key); } });
    },
  });
  return mod.exports;
}
const service = domain("production-service");
const downloads = domain("production-download");
const get = () => service.getProductionState({ auth, projectId });
const save = (clips, revision = project.revision, context = auth) => service.saveProductionTimeline({
  projectId, auth: context,
  body: contracts.SaveProductionTimelineRequestSchema.parse({ action: "save_timeline", clips, expectedProjectRevision: revision }),
});
const assemble = (patch = {}, context = auth) => service.assembleProductionFinal({
  auth: context, projectId,
  body: contracts.AssembleProductionFinalRequestSchema.parse({ action: "assemble_final", clientRequestId: "final-assembly-0001", ...patch }),
});

// Connect the browser to the real service, compiler, renderer, bounded reader
// and download logic. Only the account, database and object transport are fixtures.
async function verifyBrowserDelivery() {
  const { chromium } = await import("playwright");
  const { buildCaptionFixture } = await import("./film-caption-test-page.mjs");
  const { js, css, html } = await buildCaptionFixture();
  const output = path.resolve(process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-caption-delivery");
  const downloadsPath = path.join(output, "delivery-downloads");
  await fs.mkdir(downloadsPath, { recursive: true });
  const browser = await chromium.launch({ headless: true, downloadsPath });
  const requests = [], errors = [];
  let previewMode = "expired";
  const checks = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: "zh-CN" });
    await ctx.route("**/*", async (route) => {
      const req = route.request(), url = new URL(req.url());
      try {
        assert.equal(url.origin, "https://film-proof.test");
        if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: js });
        if (url.pathname === "/app.css") return route.fulfill({ contentType: "text/css", body: css });
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/expired.mp4") return route.fulfill({ status: 403, body: "expired" });
        if (url.pathname === "/refreshed.mp4") {
          const exported = assets.find((item) => item.assetRole === "export");
          return route.fulfill({ contentType: "video/mp4", body: objects.get(exported.objectKey) });
        }
        const endpoint = "/api/short-drama/projects/owned-project/production";
        assert.equal(req.headers().authorization, "Bearer isolated-ui");
        if (url.pathname === endpoint + "/download") {
          const id = url.searchParams.get("assetId");
          const file = await downloads.readOwnedFilmDownload(auth, projectId, id);
          requests.push("download_" + file.extension);
          return route.fulfill({ contentType: file.contentType, body: file.bytes });
        }
        assert.equal(url.pathname, endpoint);
        if (req.method() === "GET") {
          const production = await get();
          production.assets = production.assets.map((asset) => ({
            ...asset, previewUrl: asset.assetRole === "export" ? "/" + previewMode + ".mp4" : "/expired.mp4",
          }));
          return route.fulfill({ json: production });
        }
        const body = contracts.ProductionActionRequestSchema.parse(req.postDataJSON());
        requests.push(body.action);
        assert.ok(["save_timeline", "assemble_final"].includes(body.action));
        const result = body.action === "save_timeline"
          ? await service.saveProductionTimeline({ projectId, auth, body })
          : await service.assembleProductionFinal({ auth, projectId, body });
        return route.fulfill({ status: result.status, json: result.body });
      } catch (error) {
        if (error.status === 410 && ["FILM_SUBTITLE_SOURCE_MISSING", "FILM_EXPORT_SOURCE_MISSING"].includes(error.code)) {
          requests.push(error.code);
          return route.fulfill({ status: 410, json: { code: error.code, error: error.message } });
        }
        errors.push(error.code || error.message);
        return route.fulfill({ status: 500, json: { error: "验收请求失败" } });
      }
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const readDownload = async (name) => {
      const [file] = await Promise.all([page.waitForEvent("download"), button(name).click()]);
      assert.equal(await file.failure(), null);
      return fs.readFile(await file.path());
    };
    await page.goto("https://film-proof.test/");
    await page.getByTestId("film-studio-timeline-editor").getByText("预览暂不可用", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: /字幕校对/ }).click();
    const field = page.getByLabel("当前片段字幕");
    const caption = "晚安。";
    await field.fill(caption);
    const draft = await readDownload("导出草稿 SRT");
    await button("保存时间线").click();
    await page.getByText(/时间线和字幕已保存到项目版本/).waitFor();
    assert.equal(project.sourcePayload.productionTimeline[0].captionText, caption);
    await page.reload();
    await page.getByRole("button", { name: /字幕校对/ }).click();
    assert.equal(await field.inputValue(), caption);
    checks.push("浏览器编辑和下载原稿，服务端校验保存，刷新后读回");
    const priorSettlements = settlements;
    page.once("dialog", (d) => d.accept());
    await button("生成统一成片").click();
    await page.getByRole("status").filter({ hasText: /统一成片已完成/ }).waitFor();
    const master = page.getByTestId("film-studio-final-master");
    await master.waitFor();
    const srt = await readDownload("下载字幕 SRT");
    const movie = await readDownload("下载整片");
    const job = jobs.at(-1);
    const archived = assets.find((item) => item.id === job.resultPayload.finalAssetId);
    assert.equal(settlements, priorSettlements + 1);
    assert.equal(job.billingSnapshot.modelInvoked, false);
    assert.equal(job.state, "succeeded");
    assert.equal(archived.metadata.subtitlesBurned, true);
    assert.equal(archived.metadata.frameCount, 66);
    assert.ok(movie.equals(objects.get(archived.objectKey)));
    assert.equal(digest(movie), archived.checksumSha256);
    assert.ok(srt.equals(draft));
    assert.equal(digest(srt), archived.metadata.captionDigest);
    assert.deepEqual(requests, ["save_timeline", "assemble_final", "download_srt", "download_mp4"]);
    assert.deepEqual(errors, []);
    checks.push("当前剪辑合成一份有字幕的 MP4，浏览器下载的文件和存储原件逐字节相等",
      "浏览器导出草稿与同一成片的 SRT 逐字节相等，未调用生成服务");
    await master.getByText(/预览暂不可用/).waitFor();
    assert.equal(await master.getByText(/原文件缺失/).count(),0);
    previewMode = "refreshed";
    await button("刷新素材").click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-testid="film-studio-final-master"] video');
      return v && v.readyState >= 1 && Math.abs(v.duration - 2.2) < 0.04;
    });
    readFault = "missing";
    await button("下载字幕 SRT").click();
    await master.getByText(/原配套字幕已无法取回/).waitFor();
    await button("下载整片").click();
    await master.getByText(/原文件缺失/).waitFor();
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 880 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await master.screenshot({ path: path.join(output, "成片和字幕缺失提示.png") });
    readFault = "";
    assert.ok((await readDownload("重新核对原字幕")).equals(draft));
    assert.ok((await readDownload("重新核对原文件")).equals(movie));
    assert.equal(await master.getByText(/原配套字幕已无法取回|原文件缺失/).count(), 0);
    assert.deepEqual(requests.slice(4), ["FILM_SUBTITLE_SOURCE_MISSING", "FILM_EXPORT_SOURCE_MISSING", "download_srt", "download_mp4"]);
    assert.deepEqual(errors, []);
    assert.equal(settlements, priorSettlements + 1);
    checks.push("临时预览失效时刷新地址恢复播放，原件缺失时分别提示，恢复后人工核对两份原件且未再次合成");
    const result = { passed: true, checks, requests, isolated: true, database: "memory", storage: "SDK transport replaced",
      realFfmpeg: true, frames: 66, durationSeconds: 2.2, mp4Sha256: digest(movie), srtSha256: digest(srt), businessWrites: 0 };
    await fs.writeFile(path.join(output, "浏览器到实际合成服务.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error({ requests, errors });
    throw error;
  } finally { await browser.close(); }
}

const temporary = await media.createMediaTempDir("film-service-test-");
try {
  const file = path.join(temporary, "source.mp4");
  await media.runFfmpeg(["-v", "error", "-f", "lavfi", "-i", "color=c=0x152849:s=360x640:d=3:r=24", "-c:v", "libx264", "-an", file]);
  const video = await fs.readFile(file);
  source.byteSize = video.length;
  source.checksumSha256 = digest(video);
  objects.set(source.objectKey, video);
  const MB = 1024 * 1024;
  assert.equal(filmSourceReadLimit(source.objectKey), 128 * MB);
  assert.equal((await adapter.readBounded(source.objectKey, 128 * MB, 45_000)).length, video.length);
  await assert.rejects(adapter.readBounded(source.objectKey, 128 * MB + 1, 45_000), /STORAGE_READ_LIMIT_INVALID/);
  await assert.rejects(adapter.readBounded(source.objectKey, 2, 45_000), /STORAGE_OBJECT_TOO_LARGE/);
  for (const other of ["videos/scoped/storyboard-delivery/2026/12/30/source.mp4", "private/source.mp4",
    "videos/scoped/short-drama/2026/12/30/source.txt", "videos/scoped/short-drama/2026/12/30/sub/source.mp4",
    "videos/scoped/short-drama/2026/12/30/source.mp4?download=1", "videos/scoped/short-drama/random.mp4"]) {
    assert.equal(filmSourceReadLimit(other), 25 * MB);
    await assert.rejects(adapter.readBounded(other, 25 * MB + 1, 45_000), /STORAGE_READ_LIMIT_INVALID/);
  }
  source.byteSize = 128 * MB + 1;
  await assert.rejects(assemble({ timeline }), { code: "FINAL_ASSEMBLY_SOURCE_TOO_LARGE" });
  source.byteSize = video.length;
  assert.equal((await get()).timelineSaved, false);
  await assert.rejects(save(timeline, 1, { userId: "another" }), { code: "PROJECT_NOT_FOUND" });
  await assert.rejects(assemble({}, { userId: "another" }), { code: "PROJECT_NOT_FOUND" });
  await assert.rejects(save([clip, clip]), { code: "TIMELINE_CLIP_ID_DUPLICATED" });
  await assert.rejects(save([{ ...clip, assetId: projectId }]), { code: "TIMELINE_ASSET_INVALID" });
  await assert.rejects(assemble({ timeline: [{ ...clip, endSeconds: 4 }] }), { code: "TIMELINE_RANGE_EXCEEDS_ASSET" });
  await assert.rejects(assemble({ timeline: [{ ...clip, enabled: false }] }), { code: "TIMELINE_HAS_NO_ENABLED_CLIPS" });
  await assert.rejects(assemble({ timeline: [] }), { code: "TIMELINE_HAS_NO_ENABLED_CLIPS" });
  await assert.rejects(assemble({ timeline: [{ ...clip, captionText: "长句".repeat(1000) }] }), { code: "TIMELINE_CAPTION_TOO_DENSE" });
  source.stableUri = "object://tencent_cos/other";
  await assert.rejects(assemble({ timeline }), { code: "FINAL_ASSEMBLY_SOURCE_NOT_DURABLE" });
  source.stableUri = "object://tencent_cos/videos%2Fscoped%2Fshort-drama%2F2026%2F12%2F30%2Fsource.mp4";
  assert.equal(saves + reads + uploads + jobs.length, 0);
  project.sourcePayload.productionTimeline = [clip, { wrong: true }];
  assert.equal((await get()).timelineInvalid, true);
  await assert.rejects(assemble(), { code: "TIMELINE_INVALID" });
  await save([]);
  assert.equal((await get()).timelineSaved, true);
  await assert.rejects(assemble(), { code: "TIMELINE_HAS_NO_ENABLED_CLIPS" });
  const saved = await save(timeline);
  assert.equal(saved.body.projectRevision, 3);
  assert.equal(project.sourcePayload.episodes[0].title, "保留原剧本");
  const loaded = await get();
  assert.equal(JSON.stringify(loaded.timeline), JSON.stringify(contracts.ProductionTimelineSchema.parse(timeline)));
  await assert.rejects(save([clip], 2), { code: "PROJECT_REVISION_CONFLICT" });
  await assert.rejects(assemble({ expectedProjectRevision: 2 }), { code: "PROJECT_REVISION_CONFLICT" });
  await assert.rejects(assemble({ captionDigest: "f".repeat(64) }), { code: "TIMELINE_CAPTION_CHANGED" });
  assert.equal(jobs.length, 0);
  const projected = inspectFilmTimeline(loaded.timeline, loaded.shots, loaded.assets);
  const sent = { expectedProjectRevision: 3, captionDigest: digest(projected.track.srt), timeline };
  const parallel = await Promise.all([assemble(sent), assemble(sent)]);
  assert.deepEqual(parallel.map((item) => item.status).sort(), [201, 202]);
  assert.equal(reads, 1);
  assert.equal(readLimits[0], video.length);
  assert.equal(claims, 1);
  assert.equal(uploads, 2);
  assert.equal(settlements, 1);
  assert.equal(jobs[0].state, "succeeded");
  assert.equal(jobs[0].billingSnapshot.modelInvoked, false);
  const exported = assets.find((item) => item.assetRole === "export");
  const paired = assets.find((item) => item.assetRole === "subtitle");
  assert.equal(exported.metadata.subtitleAssetId, paired.id);
  assert.equal(exported.metadata.frameCount, 66);
  assert.equal(exported.metadata.subtitlesBurned, true);
  assert.equal(exported.metadata.totalDurationSeconds, 2.2);
  assert.equal(paired.metadata.totalDurationSeconds, 2.2);
  assert.equal(exported.metadata.captionDigest, sent.captionDigest);
  const subtitle = await downloads.readOwnedFilmDownload(auth, projectId, paired.id, "subtitle");
  assert.equal(subtitle.bytes.toString("utf8"), projected.track.srt);
  assert.doesNotMatch(subtitle.bytes.toString("utf8"), /内部标题|跳过我/);
  assert.equal(subtitle.bytes.toString("utf8"), captions.compileCaptionTrack([
    { narration: "第一次出场", durationSeconds: 0.8 }, { narration: "", durationSeconds: 0.8 },
    { narration: "测试原旁白", durationSeconds: 0.6 },
  ], "9:16").srt);
  const master = await downloads.readOwnedFilmDownload(auth, projectId, exported.id, "export");
  assert.equal(digest(master.bytes), exported.checksumSha256);
  const oldReads = reads;
  await assert.rejects(downloads.readOwnedFilmDownload({ userId: "other" }, projectId, paired.id), { code: "PROJECT_NOT_FOUND" });
  assert.equal((await assemble(sent)).body.replayed, true);
  assert.equal(reads, oldReads);
  assert.equal(settlements, 1);
  source.byteSize = null;
  const noBurn = await assemble({ clientRequestId: "final-assembly-0002", burnSubtitles: false });
  assert.equal(noBurn.status, 201);
  assert.equal(readLimits.at(-1), 128 * MB);
  source.byteSize = video.length;
  assert.ok(assets.filter((item) => item.jobId === jobs[1].id).some((item) => item.assetRole === "subtitle" && !item.metadata.burnedIntoVideo));
  await assemble({ clientRequestId: "final-assembly-0003", timeline: [timeline[1]] });
  const silent = assets.filter((item) => item.jobId === jobs[2].id);
  assert.equal(silent.length, 1);
  assert.equal(silent[0].metadata.subtitleAssetId, null);
  assert.equal(silent[0].metadata.subtitlesBurned, false);
  corrupt = true;
  await assert.rejects(assemble({ clientRequestId: "final-assembly-0004" }), { code: "FINAL_ASSEMBLY_SOURCE_CHANGED" });
  assert.equal(jobs.at(-1).state, "failed");
  corrupt = false;
  for (const [mode, code] of [
    ["missing", "FINAL_ASSEMBLY_SOURCE_MISSING"], ["timeout", "FINAL_ASSEMBLY_SOURCE_TIMEOUT"],
    ["unknown", "FINAL_ASSEMBLY_SOURCE_UNAVAILABLE"], ["too-large", "FINAL_ASSEMBLY_SOURCE_CHANGED"],
  ]) {
    readFault = mode;
    await assert.rejects(assemble({ clientRequestId: "final-assembly-" + mode }), { code });
    assert.equal(jobs.at(-1).errorCode, code);
    assert.doesNotMatch(jobs.at(-1).errorMessage, /private|storage|fixture|source\.mp4/iu);
  }
  readFault = "";
  source.byteSize = null;
  source.checksumSha256 = null;
  objects.set(source.objectKey, Buffer.from("broken media fixture"));
  await assert.rejects(assemble({ clientRequestId: "final-assembly-invalid" }), { code: "FINAL_ASSEMBLY_NO_VIDEO" });
  assert.equal(jobs.at(-1).errorCode, "FINAL_ASSEMBLY_NO_VIDEO");
  assert.equal(settlements, 3);
  assert.equal(uploads, 5);
  objects.set(source.objectKey, video);
  for (const [extension, code] of [[".srt", "FILM_SUBTITLE_STORAGE_UNVERIFIED"], [".mp4", "FILM_EXPORT_STORAGE_UNVERIFIED"]]) {
    uploadFault = extension;
    await assert.rejects(assemble({ clientRequestId: "final-assembly-bad-upload-" + extension.slice(1) }), { code });
    assert.equal(jobs.at(-1).errorCode, code);
    assert.equal(jobs.at(-1).state, "failed");
    assert.equal(settlements, 3);
    const failedAssets = assets.filter((item) => item.jobId === jobs.at(-1).id);
    assert.ok(failedAssets.every((item) => item.assetRole === "subtitle"));
    for (const asset of failedAssets) await assert.rejects(downloads.readOwnedFilmDownload(auth, projectId, asset.id), { code: "FILM_EXPORT_NOT_FOUND" });
  }
  if (process.argv.includes("--browser")) {
    jobs.length = 0;
    assets.splice(1);
    objects.clear();
    objects.set(source.objectKey, video);
    source.byteSize = video.length;
    source.checksumSha256 = digest(video);
    uploadFault = "";
    await verifyBrowserDelivery();
  }
  console.log(JSON.stringify({ passed: true, saves, reads, uploads, claims, settlements, fixture: "memory-only", realFfmpeg: true, realBoundedRead: true, providerRequests: 0, businessWrites: 0 }));
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
