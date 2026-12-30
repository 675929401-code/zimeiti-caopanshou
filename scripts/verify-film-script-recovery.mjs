// Full script and final-stage React surfaces, with in-memory project endpoints.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("tsx"))("esbuild");
const output = process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-script-recovery";
await mkdir(output, { recursive: true });
const substitutions = new Map([
  ["@/components/app-scoped-link", "export const AppScopedLink = 'a';"],
  ["@/components/video-style-picker", "export const VideoStylePicker = () => null;"],
  ["@/contexts/app-context", `import {useSyncExternalStore} from "react";
   let account={token:"test",user:{id:"owner"}};
   const listeners=new Set();const subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn)};
   window.changeAccount=(id,token)=>{account={token,user:{id}};listeners.forEach(fn=>fn())};
   export const useApp=()=>({state:{auth:useSyncExternalStore(subscribe,()=>account)}})`],
  ["@/features/youcai-film-studio/use-short-drama-paid-readiness", 'export const useShortDramaPaidReadiness = () => ({status:"ready"});'],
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
      build.onLoad({ filter: /.*/, namespace: "stub" }, (input) => ({ contents: substitutions.get(input.path), loader: "js", resolveDir: process.cwd() }));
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

const source = {
  schemaVersion:"general-script-result.v1", profileId:"general-script",operation:"generate",
  summary:{title:"原稿",protagonist:"小舟",oneSentence:"寄出一封信。",synopsis:"等待回信。",genre:"故事",creationMode:"original",
    targetAudience:"all_ages",tone:"warm",background:"码头",setting:"灯塔",animationStyle:"手绘",videoSize:"9:16",performanceMode:"dialogue",totalEpisodes:5,isFinale:false},
  episodes:[{episodeNumber:1,title:"出发",content:"我把信折成小船。",logline:"出海",endingHook:"谁收到了信？",estimatedDurationSeconds:10,characterNames:[],sceneNames:[],propNames:[],status:"draft"}],
  characters:[],scenes:[],props:[],privateNote:"不导出内部字段",productionTimelineUpdatedAt:"2026-12-01T01:00:00Z",
};
const fresh=()=>({id:"sample",title:"回信",revision:1,sourcePayload:structuredClone(source),status:"active",settings:{aspectRatio:"9:16"}});
let project=fresh();
const generated=()=>({...source,operation:"continue",episodes:[...source.episodes,{...source.episodes[0],episodeNumber:2,title:"回音",content:"海面传来了回声。"}]});
const actions = [], issues = [], checks = [];
const browser = await chromium.launch({headless:true});
const ctx = await browser.newContext({ viewport:{width:1440,height:900}, reducedMotion:"reduce" });
const page = await ctx.newPage();
page.setDefaultTimeout(6000);
page.on("pageerror", (error) => issues.push(error.message));
const routeBase = "/api/short-drama/projects/sample";

let generationMode="",readMode="",writeMode="",waitForRead,waitForWrite,waitForGeneration,generatedCount=0;
const dialogs=[],reads=[],generatedIds=[];
let approve=false;
page.on("dialog",async d=>{dialogs.push(d.message());if(approve)await d.accept();else await d.dismiss()});
const barrier=()=>{let start,finish;const seen=new Promise(r=>{start=r}),wait=new Promise(r=>{finish=r});return {seen,finish,hold:async()=>{start();await wait}}};
await ctx.route("**/*", async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.origin!=="https://film-project.test"){issues.push("external request");return route.abort()}
 const p=url.pathname;
 if(p==="/app.js")return route.fulfill({contentType:"text/javascript",body:js});
 if(p==="/app.css")return route.fulfill({contentType:"text/css",body:css});
 if(p==="/")return route.fulfill({contentType:"text/html",body:pageHTML});
 if(p===routeBase+"/production"&&req.method()==="GET"){
  const clips=project.sourcePayload.productionTimeline;
  return route.fulfill({json:{projectRevision:project.revision,shots,assets,jobs:[],timeline:clips||[],timelineSaved:Boolean(clips)}})
 }
 if(p===routeBase&&req.method()==="GET"){
  reads.push(project.revision);
  if(waitForRead)await waitForRead.hold();
  if(readMode==="bad")return route.fulfill({status:503,json:{error:"读取暂不可用"}});
  if(readMode==="denied")return route.fulfill({status:401,json:{error:"会话失效"}});
  const next=readMode==="wrong"?{...project,id:"other"}:project;
  return route.fulfill({json:{project:next,storageMode:"native"}})
 }
 if(p==="/api/short-drama/script"&&req.method()==="POST"){
  generatedCount++;generatedIds.push(req.headers()["idempotency-key"]);
  if(waitForGeneration)await waitForGeneration.hold();
  if(generationMode==="unknown")return route.fulfill({status:409,json:{ok:false,code:"GENERAL_SCRIPT_RECONCILIATION_REQUIRED",error:"原单结果未知"}});
  if(generationMode==="failed")return route.fulfill({status:409,json:{ok:false,code:"GENERAL_SCRIPT_NEW_REQUEST_ID_REQUIRED",error:"已明确失败"}});
  if(generationMode==="malformed")return route.fulfill({json:{ok:true,result:{...generated(),episodes:source.episodes}}});
  return route.fulfill({json:{ok:true,result:generated()}})
 }
 if(p===routeBase&&req.method()==="PATCH"){
  const body=req.postDataJSON();actions.push(body);
  if(waitForWrite)await waitForWrite.hold();
  if(writeMode==="reject")return route.fulfill({status:503,json:{error:"写回暂不可用"}});
  if(body.expectedRevision!==project.revision)return route.fulfill({status:409,json:{error:"项目版本冲突",code:"PROJECT_REVISION_CONFLICT"}});
  const next={...project,updatedAt:new Date().toISOString(),revision:project.revision+1,sourcePayload:body.sourcePayload};
  if(writeMode==="wrong")return route.fulfill({json:{project:{...next,id:"other"}}});
  if(writeMode==="stale")return route.fulfill({json:{project}});
  if(writeMode==="different")return route.fulfill({json:{project:{...next,sourcePayload:source}}});
  project=next;
  if(writeMode==="reordered")return route.fulfill({json:{project:{...next,sourcePayload:Object.fromEntries(Object.entries(body.sourcePayload).reverse())}}});
  if(writeMode==="lost")return route.abort("connectionreset");
  return route.fulfill({json:{project,storageMode:"native"}})
 }
 issues.push("unexpected "+p);return route.abort();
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

const start=async()=>{
 project=fresh();writeMode="";readMode="";generationMode="";approve=false;
 waitForRead=waitForWrite=waitForGeneration=undefined;
 approve=true;await page.goto("https://film-project.test/");await title.waitFor();approve=false;dialogs.length=0;
};
const leaving=()=>page.evaluate(()=>{const a=document.querySelector('a[href*="film-studio"]');let protectedLink=true;a.addEventListener("click",e=>{protectedLink=e.defaultPrevented;e.preventDefault()},{once:true});a.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));return protectedLink});
const save=()=>button("保存").first().click();

const review = page.getByRole("dialog", {name:"核对剧本版本"});
const compare = () => button("核对版本").click();
const waitIdle = () => page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="刷新"&&!b.disabled));
const alert = () => page.getByRole("alert").first().waitFor();
const download = async name=>{
  const [file]=await Promise.all([page.waitForEvent("download"),button(name).click()]);
  const contents=await readFile(await file.path(),"utf8");
  assert.ok(file.suggestedFilename().endsWith(".txt"));
  assert.doesNotMatch(contents,/不导出内部字段|productionTimeline|object:\/\/|fixture-owner/);
  await file.delete();return contents;
};
const changed = (next={})=>{project={...project,revision:project.revision+1,sourcePayload:{...project.sourcePayload,...next}}};
const editTitle = value=>title.fill(value);
const visible = text=>page.getByText(text).first().waitFor();
const acceptRead = async()=>{approve=true;await button("刷新").click();approve=false};
try {
  await start();
  await editTitle("不丢稿");
  assert.ok(await leaving());
  assert.match(dialogs.at(-1),/剧本/);
  await button("放弃修改").click();
  assert.equal(await title.inputValue(),"不丢稿");
  assert.ok(await page.evaluate(()=>!window.dispatchEvent(new Event("beforeunload",{cancelable:true}))));
  assert.match(await download("下载剧本草稿"),/不丢稿[\s\S]*把信折成小船/);
  await openFinal();await caption.fill("尚未写入。");
  assert.ok(await leaving());assert.match(dialogs.at(-1),/剧本、时间线和字幕/);
  await button("刷新").click();assert.equal(await caption.inputValue(),"尚未写入。");
  checks.push("单独的剧本和双稿离开保护、取消放弃、仅下载可见文稿");
  for(const mode of ["bad","denied","wrong"]){
    readMode=mode;await acceptRead();await waitIdle();await alert();
    assert.equal(await caption.inputValue(),"尚未写入。");
    await go(/剧本/);assert.equal(await title.inputValue(),"不丢稿");await openFinal();
  }
  await go(/剧本/);readMode="";waitForRead=barrier();await acceptRead();await waitForRead.seen;
  assert.ok(await title.isDisabled());assert.ok(await button("保存剧本").isDisabled());
  assert.ok(await button("确认续写").isDisabled());
  await openFinal();assert.ok(await saveTimeline.isDisabled());assert.ok(await caption.isDisabled());
  waitForRead.finish();await waitIdle();await openFinal();assert.equal(await caption.inputValue(),"一封信。");
  await go(/剧本/);assert.equal(await title.inputValue(),"原稿");
  checks.push("读取失败、会话失效、错项目保留两份稿件，延迟期间禁止互相覆盖，读取成功再重置");
  for(const mode of ["wrong","different","stale"]){
    await start();await editTitle("标题仍在");writeMode=mode;await save();await alert();
    assert.equal(await title.inputValue(),"标题仍在");assert.equal(await page.getByText(/项目已保存/).count(),0);
  }
  await start();await editTitle("键顺序不影响核对");writeMode="reordered";
  waitForWrite=barrier();
  const before=actions.length;
  await page.evaluate(()=>{const e=[...document.querySelectorAll("button")].find(b=>b.textContent==="保存");e.click();e.click()});
  await waitForWrite.seen;assert.ok(await leaving());assert.ok(await title.isDisabled());waitForWrite.finish();
  await visible(/项目已保存 · 版本 2/);assert.equal(actions.length,before+1);
  checks.push("拒绝错项目、错内容和旧版本回执，接受键顺序变化，双击只写一次");
  await start();writeMode="lost";await editTitle("回执在途中丢失");await save();await alert();
  const afterLost=actions.length;
  await compare();await visible(/已核对项目版本 2/);
  assert.equal(actions.length,afterLost);assert.equal(await title.inputValue(),"回执在途中丢失");
  assert.ok(await button("保存").isDisabled());
  checks.push("提交已落库但回执丢失，再读核对无需第二次提交");
  await start();await editTitle("仅修改本地标题");
  changed({summary:{...source.summary,genre:"另一人改了题材"},privateNote:"远端的非编辑字段"});
  await save();await alert();await compare();await review.waitFor();
  assert.equal(await review.getByRole("radio").count(),0);
  const beforeApply=actions.length;
  await button("应用到本页").click();
  assert.equal(await title.inputValue(),"仅修改本地标题");
  assert.equal(await page.getByLabel("题材",{exact:true}).inputValue(),"另一人改了题材");
  assert.equal(actions.length,beforeApply);
  await save();await visible(/项目已保存 · 版本 3/);
  assert.equal(project.sourcePayload.privateNote,"远端的非编辑字段");
  assert.equal(project.sourcePayload.summary.title,"仅修改本地标题");
  assert.equal(project.sourcePayload.summary.genre,"另一人改了题材");
  checks.push("不同字段可并入本页，保留最新非编辑字段，只在主动保存时写入");
  await start();await editTitle("灯塔寄来的回信");
  await page.getByRole("textbox",{name:"故事梗概",exact:true}).fill("深夜，小舟发现了一封写给明天的信。");
  changed({summary:{...source.summary,title:"向海面寄一封信",genre:"海边寓言",synopsis:"日出前，海边没有人知道信是谁写的。"}});
  await save();await alert();await compare();await review.waitFor();
  assert.ok(await button("应用到本页").isDisabled());
  await page.keyboard.press("Escape");await review.waitFor({state:"hidden"});
  assert.equal(await title.inputValue(),"灯塔寄来的回信");
  await compare();await review.waitFor();
  const pick=(field,side)=>review.getByRole("region",{name:field}).getByRole("radio",{name:side}).check();
  await pick("内容标题","本页草稿");
  assert.ok(await button("应用到本页").isDisabled());
  for(const width of [1920,1440,1280,1024]){
    await page.setViewportSize({width,height:width===1024?620:880});
    const metrics=await review.evaluate(e=>({outer:document.documentElement.scrollWidth-innerWidth,dialog:e.scrollWidth-e.clientWidth,
       top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom-innerHeight}));
    assert.ok(metrics.outer<=1&&metrics.dialog<=1&&metrics.top>=-1&&metrics.bottom<=1,JSON.stringify(metrics));
    if(width===1440||width===1024)await page.screenshot({path:path.join(output,"剧本版本核对-"+width+".png")});
  }
  await page.setViewportSize({width:1440,height:900});
  assert.match(await download("下载草稿"),/灯塔寄来的回信/);
  await pick("故事梗概","项目新版");await button("应用到本页").click();
  assert.equal(await title.inputValue(),"灯塔寄来的回信");
  assert.equal(await page.getByRole("textbox",{name:"故事梗概",exact:true}).inputValue(),project.sourcePayload.summary.synopsis);
  changed({privateNote:"再次更新"});await save();await alert();
  assert.equal(await title.inputValue(),"灯塔寄来的回信");assert.equal(project.sourcePayload.summary.title,"向海面寄一封信");
  checks.push("同字段逐项选择、按 Escape 取消、四档桌面尺寸、下载副本、二次冲突再拦截");
  await start();await page.getByPlaceholder("本集场景、旁白、动作与对白…").fill("留在本页的分集正文");
  changed({episodes:[{...source.episodes[0],status:"confirmed",confirmedAt:new Date().toISOString()}]});
  await compare();await review.waitFor();assert.ok(await button("应用到本页").isDisabled());
  assert.match(await download("下载草稿"),/留在本页的分集正文/);await button("取消").click();
  checks.push("另一窗口已经定稿时拒绝旧正文覆盖并允许导出");
  await start();await editTitle("跨步骤保留");await openFinal();await caption.fill("这句字幕不要丢。");
  await go(/剧本/);changed({summary:{...source.summary,genre:"编辑过的题材"}});
  await compare();await review.waitFor();await button("应用到本页").click();
  await openFinal();assert.equal(await caption.inputValue(),"这句字幕不要丢。");
  await saveTimeline.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(x=>x.textContent==="保存时间线"&&!x.disabled));
  checks.push("剧本核对后还原未提交的字幕和选中片段，时间线未改变时允许继续编辑");

  await start();
  const bodyInput=page.getByPlaceholder("本集场景、旁白、动作与对白…");
  const beginning="灯塔下的海风吹过码头。\n".repeat(1250);
  const end="\n天快亮了，又有一艘小船出港。\n".repeat(300);
  await bodyInput.fill(beginning+"我看到了🌅日出。"+end);
  changed({episodes:[{...source.episodes[0],title:"新的集名",content:beginning+"我看到了🌄晨光。"+end,notes:"新版独立备注"}]});
  await compare();await review.waitFor();
  await button("定位差异").click();
  const marks=await review.locator("mark").evaluateAll(nodes=>nodes.map(m=>{
    const p=m.parentElement;
    const a=p.getBoundingClientRect(),b=m.getBoundingClientRect();
    return {text:m.textContent,inside:b.top>=a.top&&b.bottom<=a.bottom,scrolled:p.scrollTop>0};
  }));
  assert.equal(marks.length,2);assert.ok(marks.every(x=>x.inside&&x.scrolled),JSON.stringify(marks));
  assert.deepEqual(marks.map(x=>x.text),["🌅日出","🌄晨光"]);
  await pick("第 1 集 · 正文","本页草稿");
  await page.screenshot({path:path.join(output,"长分集定位差异.png")});
  await button("应用到本页").click();await save();await visible(/项目已保存 · 版本 3/);
  assert.equal(project.sourcePayload.episodes[0].content,beginning+"我看到了🌅日出。"+end);
  assert.equal(project.sourcePayload.episodes[0].title,"新的集名");
  assert.equal(project.sourcePayload.episodes[0].notes,"新版独立备注");
  checks.push("长分集双栏定位差异，同一集正文与集名可分别保留，表情字符完整，保留新版扩展信息");
  await start();await button("新增分集").click();await save();await visible(/项目已保存 · 版本 2/);
  assert.equal(project.sourcePayload.episodeCount,2);
  await bodyInput.fill("新分集正文。");
  changed({episodes:project.sourcePayload.episodes.slice(0,1),episodeCount:1});
  await compare();await review.waitFor();assert.ok(await button("应用到本页").isDisabled());
  await button("取消").click();assert.equal(await bodyInput.inputValue(),"新分集正文。");
  checks.push("新增分集同步集数，远端删除分集时禁止猜测合并");
  await start();
  const other=await ctx.newPage();
  await other.goto("https://film-project.test/");
  await other.getByLabel("内容标题").fill("窗口二改的标题");
  await other.getByRole("button",{name:"保存",exact:true}).click();
  await other.getByText(/项目已保存 · 版本 2/).waitFor();
  await editTitle("窗口一的标题");await save();await alert();
  await compare();await review.waitFor();await pick("内容标题","项目新版");
  await button("应用到本页").click();assert.equal(await title.inputValue(),"窗口二改的标题");
  assert.ok(await button("保存").isDisabled());assert.equal(project.revision,2);
  await other.close();
  checks.push("两个真实页签编辑同一模拟项目，采用新版不产生额外写入");
  await start();waitForGeneration=barrier();approve=true;writeMode="reject";
  const aiBefore=generatedCount;
  await button("确认续写").click();await waitForGeneration.seen;
  assert.ok(await title.isDisabled());assert.ok(await button("刷新").isDisabled());assert.ok(await leaving());
  await openFinal();assert.ok(await saveTimeline.isDisabled());await go(/剧本/);
  waitForGeneration.finish();await visible("写回暂不可用");
  assert.match(await download("下载生成稿"),/海面传来了回声/);
  assert.ok(await title.isDisabled());assert.ok(await button("刷新").isDisabled());assert.ok(await button("确认续写").isDisabled());
  approve=false;await button("放弃生成稿").click();assert.ok(await button("下载生成稿").isVisible());
  changed({productionTimeline:[],productionTimelineUpdatedAt:"2026-12-29T23:09:00Z"});
  await compare();await visible(/还没有本次生成稿/);
  writeMode="";await button("重试保存已生成结果").click();await visible(/已续写并保存/);
  assert.equal(project.sourcePayload.episodes[1].content,"海面传来了回声。");
  assert.deepEqual(project.sourcePayload.productionTimeline,[]);
  assert.equal(project.sourcePayload.productionTimelineUpdatedAt,"2026-12-29T23:09:00Z");
  assert.equal(generatedCount,aiBefore+1);assert.ok(await title.isEnabled());
  checks.push("续写全程锁定冲突写入，写回失败可下载、核对、单独重试保存，不重复生成");
  await start();approve=true;writeMode="lost";
  await button("确认续写").click();await button("下载生成稿").waitFor();
  changed({productionTimeline:[],productionTimelineUpdatedAt:"2026-12-29T23:12:00Z"});
  const alreadySaved=actions.length;
  await compare();await visible(/已核对，生成稿已写入项目/);
  assert.equal(actions.length,alreadySaved);assert.equal(await button("下载生成稿").count(),0);
  checks.push("生成稿已保存但回执丢失时可通过只读核对确认");
  await start();approve=true;writeMode="reject";
  await button("确认续写").click();await visible("写回暂不可用");
  changed({summary:{...source.summary,title:"另一个窗口保存的剧本"}});
  await compare();await visible(/项目已发生变化/);
  assert.match(await download("下载生成稿"),/海面传来了回声/);
  assert.equal(project.sourcePayload.summary.title,"另一个窗口保存的剧本");
  await button("放弃生成稿").click();await waitIdle();
  assert.equal(await button("下载生成稿").count(),0);
  checks.push("时间线单独变更时可保留新版继续写回，剧本同时变化时阻止覆盖并允许带走生成稿");
  await start();approve=true;generationMode="unknown";
  const attempts=generatedCount;
  await button("确认续写").click();await visible("原单结果未知");
  assert.equal(generatedCount,attempts+1);
  generationMode="failed";await button("确认续写").click();await visible(/原请求已确认失败且未扣费/);
  assert.equal(generatedCount,attempts+2);assert.equal(generatedIds.at(-1),generatedIds.at(-2));
  generationMode="malformed";const oldRequests=actions.length;
  await button("确认续写").click();await visible(/生成结果与本次剧本范围不符/);
  assert.ok(generatedIds.at(-1)&&generatedIds.at(-2));assert.notEqual(generatedIds.at(-1),generatedIds.at(-2));
  assert.equal(generatedCount,attempts+3);assert.equal(actions.length,oldRequests);
  checks.push("原单状态未知时保留编号，明确失败且未扣费后再次确认才取新编号，缺集结果不写回");
  await start();await editTitle("当前账号的草稿");
  const oldReads=reads.length;
  await page.evaluate(()=>window.changeAccount("owner","renewed"));
  await title.press("Tab");assert.equal(await title.inputValue(),"当前账号的草稿");assert.equal(reads.length,oldReads);
  project.sourcePayload.summary.title="第二个账号的项目";
  await page.evaluate(()=>window.changeAccount("other","new"));
  await page.waitForFunction(()=>document.querySelector('input')?.value==="第二个账号的项目");
  assert.equal(await title.inputValue(),"第二个账号的项目");
  assert.equal(await button("下载剧本草稿").count(),0);
  checks.push("同账号续期不重载，切换账号清空上个账号的工作台状态");
  assert.deepEqual(issues,[]);
  const report={passed:true,checks,scriptReads:reads.length,mockWrites:actions.length,simulatedGenerations:generatedCount,paidCalls:0,externalRequests:0,businessWrites:0};
  await writeFile(path.join(output,"剧本保护浏览器验收.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} catch(error) {
  console.error({completed:checks.length,issues,dialogs:dialogs.slice(-1),alerts:await page.getByRole("alert").allTextContents()});
  throw error;
} finally {await browser.close()}
