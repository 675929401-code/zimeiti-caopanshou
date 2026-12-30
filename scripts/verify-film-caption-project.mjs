// Full script and final-stage React surfaces, with in-memory project endpoints.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("tsx"))("esbuild");
const output = process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-caption-project";
await mkdir(output, { recursive: true });
const substitutions = new Map([
  ["@/components/app-scoped-link", "export const AppScopedLink = 'a';"],
  ["@/components/video-style-picker", "export const VideoStylePicker = () => null;"],
  ["@/contexts/app-context", 'export const useApp = () => ({ state: { auth: {token:"test", user:{id:"owner"} } } });'],
  ["@/features/youcai-film-studio/use-short-drama-paid-readiness", 'export const useShortDramaPaidReadiness = () => ({status:"blocked"});'],
  ["./film-studio-entity-panel", "export const FilmStudioEntityPanel = () => null;"],
  ["./film-studio-shot-panel", "export const FilmStudioShotPanel = () => null;"],
]);
const { outputFiles } = await esbuild.build({
  stdin: { contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {FilmStudioProjectWorkbench} from "./src/features/film-studio-project/film-studio-project-workbench";
    createRoot(document.getElementById("root")).render(<FilmStudioProjectWorkbench projectId="sample" initialStep="script"/>);
  `, resolveDir: process.cwd(), sourcefile: "film-caption-parent.tsx", loader: "tsx" },
  bundle: true, write: false, outdir: "out", jsx: "automatic", plugins: [{
    name: "in-memory-shell",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (input) => substitutions.has(input.path) ? { path: input.path, namespace: "stub" } : null);
      build.onLoad({ filter: /.*/, namespace: "stub" }, (input) => ({ contents: substitutions.get(input.path), loader: "js" }));
    },
  }],
  platform: "browser", format: "iife", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
});
const js = outputFiles.find((file) => file.path.endsWith(".js")).text;
const css = outputFiles.find((file) => file.path.endsWith(".css")).text;
const pageHTML = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>*{box-sizing:border-box}body{font:14px "Microsoft YaHei",sans-serif;margin:12px}</style><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>';
const shots = [{ id:"d10f0000-0000-4000-8000-000000000001", title:"纸船", sequence:1, narration:"一封信。", aspectRatio:"9:16",
  durationSeconds:4, metadata:{}, revision:1 }];
const assets = [{id:"d10f0000-0000-4000-8000-000000000002", shotId:shots[0].id, assetRole:"video",
  stableUri:"object://tencent_cos/fixture", previewUrl:"", byteSize:100, metadata:{} }];
let project = { id:"sample", title:"回信", revision:1, sourcePayload:{ summary:{title:"原稿"}, episodes:[] }, status:"active" };
const actions = [], issues = [], checks = [];
const browser = await chromium.launch({headless:true});
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, reducedMotion:"reduce" });
const page = await ctx.newPage();
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => issues.push(error.message));
const routeBase = "/api/short-drama/projects/sample";
let hold, signalRequest;
let failNextRead = false;
await ctx.route("**/*", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin !== "https://film-project.test") { issues.push("external request"); return route.abort(); }
  if (url.pathname === "/app.js") return route.fulfill({contentType:"text/javascript",body:js});
  if (url.pathname === "/app.css") return route.fulfill({contentType:"text/css",body:css});
  if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:pageHTML});
  if (url.pathname === routeBase && req.method() === "GET") return route.fulfill({json:{project,storageMode:"native"}});
  const isTimeline = url.pathname === routeBase + "/production";
  if (isTimeline && req.method() === "GET") {
    if (failNextRead) { failNextRead = false; return route.abort("connectionreset"); }
    const clips = project.sourcePayload.productionTimeline;
    return route.fulfill({json:{projectRevision:project.revision,shots,assets,jobs:[],timeline:clips||[],timelineSaved:Boolean(clips)}});
  }
  if (isTimeline || (url.pathname === routeBase && req.method() === "PATCH")) {
    const body = req.postDataJSON();
    const expected = isTimeline ? body.expectedProjectRevision : body.expectedRevision;
    const action = isTimeline ? body.action : "save_script";
    if (isTimeline && action !== "save_timeline") { issues.push(action); return route.abort(); }
    actions.push([action, expected, project.revision]);
    if (hold) { signalRequest(); await hold; }
    if (expected !== project.revision) return route.fulfill({status:409,json:{code:"PROJECT_REVISION_CONFLICT", error:"版本冲突"}});
    const now = new Date().toISOString();
    project = { ...project, revision:expected+1, updatedAt:now, sourcePayload:isTimeline
      ? {...project.sourcePayload,productionTimeline:body.clips,productionTimelineUpdatedAt:now} : body.sourcePayload };
    return route.fulfill({json:isTimeline ? {timeline:body.clips,projectRevision:project.revision,timelineUpdatedAt:now,updatedAt:now}
      : {project,storageMode:"native"}});
  }
  issues.push("unexpected "+url.pathname);
  return route.abort();
});
const button=(name)=>page.getByRole("button",{name,exact:typeof name==="string"});
const go=async (name)=>page.getByRole("navigation").getByRole("button",{name}).click();
const title=page.getByLabel("内容标题");
const caption=page.getByLabel("当前片段字幕");
const saveTimeline=button("保存时间线");
async function openFinal() {
  await go(/成片/);
  await saveTimeline.waitFor();
  if (!await caption.isVisible()) await button(/字幕校对/).click();
  await caption.waitFor();
}
try {
  await page.goto("https://film-project.test/");
  await title.fill("没寄出的信");
  await openFinal();
  assert.ok(await page.getByRole("navigation").getByText(/1 条视频记录/).isVisible());
  assert.equal(await page.getByRole("navigation").getByText(/可预览/).count(), 0);
  await caption.fill("纸船向东。");
  await saveTimeline.click();
  await page.getByText(/时间线和字幕已保存到项目版本 2/).waitFor();
  assert.equal(project.sourcePayload.summary.title,"原稿");
  assert.equal(project.sourcePayload.productionTimeline[0].captionText,"纸船向东。");
  await button("保存剧本").click();
  await page.getByText(/项目已保存 · 版本 3/).waitFor();
  assert.equal(project.sourcePayload.summary.title,"没寄出的信");
  assert.equal(project.sourcePayload.productionTimeline[0].captionText,"纸船向东。");
  checks.push("先保存时间线，再保存剧本，双方修改完整");
  await caption.fill("灯光照亮了信封。");
  await saveTimeline.click();
  await page.getByText(/时间线和字幕已保存到项目版本 4/).waitFor();
  await go(/剧本/);
  assert.equal(await title.inputValue(),"没寄出的信");
  await title.fill("等待回信");
  await openFinal();
  await caption.fill("新的字幕草稿。");
  await button("保存剧本").click();
  await page.getByText(/项目已保存 · 版本 5/).waitFor();
  assert.equal(await caption.inputValue(),"新的字幕草稿。");
  await saveTimeline.click();
  await page.getByText(/时间线和字幕已保存到项目版本 6/).waitFor();
  assert.equal(project.sourcePayload.summary.title,"等待回信");
  assert.equal(project.sourcePayload.productionTimeline[0].captionText,"新的字幕草稿。");
  checks.push("成片页保存剧本后继续改字幕，现有时间线草稿持续可编辑");
  await go(/剧本/);
  await title.fill("保存过程中");
  await openFinal();
  await caption.fill("禁止交错覆盖。");
  let release;
  hold = new Promise((resolve)=>{ release=resolve; });
  const seen = new Promise((resolve)=>{ signalRequest=resolve; });
  await saveTimeline.click();
  await seen;
  const disabled = await button("保存剧本").isDisabled();
  release();hold=null;
  assert.ok(disabled,"正在保存时间线时，剧本不能并发更新相同的项目版本");
  await page.getByText(/时间线和字幕已保存到项目版本 7/).waitFor();
  await button("保存剧本").click();
  await page.getByText(/项目已保存 · 版本 8/).waitFor();
  assert.equal(project.sourcePayload.productionTimeline[0].captionText,"禁止交错覆盖。");
  checks.push("延迟回执期间锁定并发保存，完成后自动解锁");
  await go(/剧本/);
  await title.fill("保留两份草稿");
  await openFinal();
  await caption.fill("本机仍有这一句。");
  hold=new Promise((resolve)=>{ release=resolve; });
  const seenScript=new Promise((resolve)=>{ signalRequest=resolve; });
  await button("保存剧本").click();
  await seenScript;
  const blocked=await saveTimeline.isDisabled();
  failNextRead=true;
  release();hold=null;
  assert.ok(blocked, "保存剧本期间不能写入时间线");
  await page.getByText(/尚未同步到最新项目版本/).waitFor();
  assert.equal(await saveTimeline.isEnabled(),false);
  assert.equal(await caption.inputValue(),"本机仍有这一句。");
  await button("刷新素材").click();
  await saveTimeline.click();
  await page.getByText(/时间线和字幕已保存到项目版本 10/).waitFor();
  assert.equal(project.sourcePayload.summary.title,"保留两份草稿");
  assert.equal(project.sourcePayload.productionTimeline[0].captionText,"本机仍有这一句。");
  checks.push("保存剧本时锁定时间线，版本刷新失败时保稿，重新读回后可继续保存");
  // Optional single-session endurance. The account, persistence and HTTP endpoints remain synthetic.
  const end = process.env.FILM_PROJECT_UNTIL ? Date.parse(process.env.FILM_PROJECT_UNTIL) : null;
  const began = Date.now();
  const delay = Number(process.env.FILM_PROJECT_DELAY || 90000);
  assert.ok(!process.env.FILM_PROJECT_UNTIL || (Number.isFinite(end) && end > began && end < began + 12 * 3600000));
  assert.ok(Number.isSafeInteger(delay) && delay >= 1000);
  let rounds = 0;
  while (end && Date.now() < end) {
    const previous = project.revision;
    const line = "港口第 " + (rounds + 1) + " 盏灯亮了。";
    const name = "第 " + (rounds + 1) + " 封回信";
    await go(/剧本/);
    await title.fill(name);
    await openFinal();
    await caption.fill(line);
    const scriptFirst = rounds % 2 === 0;
    const saveScript = async (version) => {
      await button("保存剧本").click();
      await page.getByText(new RegExp("项目已保存 · 版本 " + version + "$")).waitFor();
    };
    const saveEdit = async (version) => {
      await saveTimeline.click();
      await page.getByText("时间线和字幕已保存到项目版本 " + version + "。").waitFor();
    };
    if (scriptFirst) { await saveScript(previous + 1); await saveEdit(previous + 2); }
    else { await saveEdit(previous + 1); await saveScript(previous + 2); }
    assert.equal(project.revision, previous + 2);
    assert.equal(project.sourcePayload.summary.title, name);
    assert.equal(project.sourcePayload.productionTimeline[0].captionText, line);
    assert.equal(await caption.inputValue(), line);
    assert.deepEqual(issues, []);
    rounds++;
    const remaining = end - Date.now();
    await writeFile(path.join(output,"交替保存耐久.json"), JSON.stringify({
      status:"running", rounds, began:new Date(began), checked:new Date(), end:new Date(end),
      revision:project.revision, actions:actions.length, scriptFirst, isolated:true, businessWrites:0
    },null,2));
    if (remaining < 5000) break;
    await pause(Math.min(delay,remaining-3000));
  }
  await caption.fill("另一份草稿。");
  project.revision++;
  project.sourcePayload.productionTimeline[0].captionText="另一端保存。";
  await button("刷新素材").click();
  await page.getByText(/本页修改还在/).waitFor();
  assert.equal(await caption.inputValue(),"另一份草稿。");
  assert.ok(await saveTimeline.isDisabled());
  assert.ok(await button("生成统一成片").isDisabled());
  page.once("dialog",dialog=>dialog.dismiss());
  await page.getByRole("link",{name:"返回项目库"}).click();
  assert.equal(await caption.inputValue(),"另一份草稿。");
  assert.equal(actions.length,9 + 2 * rounds);
  assert.ok(actions.every(([,supplied,actual])=>supplied===actual));
  checks.push("另一端更新后阻止旧稿覆盖，取消离开项目仍保留未保存文字");
  assert.deepEqual(issues,[]);
  const result={passed:true,checks,actions,externalRequests:0,businessWrites:0};
  if (end) {
    const summary = { status:"passed", rounds, began:new Date(began), checked:new Date(), end:new Date(end),
      revision:project.revision, actions:actions.length, isolated:true, businessWrites:0, checks };
    await writeFile(path.join(output,"交替保存耐久.json"),JSON.stringify(summary,null,2));
    console.log(JSON.stringify(summary));
  } else {
    await writeFile(path.join(output,"项目剧本与时间线联测.json"),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
  }
} catch(error) {
  console.error({actions,issues,alerts:await page.getByRole("alert").allTextContents()});
  throw error;
} finally {await browser.close()}
