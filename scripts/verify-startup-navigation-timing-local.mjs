import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
const root=process.cwd();
const { chromium }=createRequire(path.join(root,"package.json"))("playwright");
const {installStoryboardBrowserFixture}=await import(pathToFileURL(path.join(root,"scripts/storyboard-browser-fixture.mjs")).href);
const directory=path.join(process.env.TEMP,"codex-zimeiti-home-loading-01a24945");
const origin="http://127.0.0.1:5000";
const label=process.argv[2] || "after";
assert.ok(label === "before" || label === "after");
const browser=await chromium.launch({channel:"chrome",headless:true});
const result={label,version:await fetch(origin+"/api/version").then(r=>r.json()),login:[],storyboard:null};
const owns=(request)=>{
  const u=new URL(request.url());
  return u.origin===origin && ["GET","HEAD","OPTIONS"].includes(request.method())
    && !/^\/api\/(?:video\/(?:status|poll|stream)|image\/status|voice\/preview)(?:\/|$)/.test(u.pathname);
};
const view={viewport:{width:1440,height:900},locale:"zh-CN",serviceWorkers:"block",reducedMotion:"reduce"};
const target=(page)=>page.locator('input[type="password"]:visible').first();
const login=(page)=>page.getByRole("button",{name:"登录平台",exact:true}).first();
async function loginProbe(){
  const c=await browser.newContext(view);
  const p=await c.newPage();
  const scripts=[];
  p.on("request",q=>{if(q.resourceType()==="script" && owns(q))scripts.push(new URL(q.url()).pathname);});
  await c.route("**/*",r=>owns(r.request())?r.continue():r.abort());
  await p.addInitScript(()=>document.addEventListener("click",()=>window.__timedClick=performance.now(),true));
  await p.goto(origin,{waitUntil:"load",timeout:40000});
  await p.locator("[data-home-startup][open]").waitFor({state:"hidden"});
  const startup=await p.evaluate(()=>performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd);
  await p.waitForTimeout(1200);
  const pre=scripts.length;
  await login(p).click();
  await target(p).waitFor();
  const form=await p.evaluate(()=>Math.round(performance.now()-window.__timedClick));
  await p.waitForTimeout(120);
  const output={startup:Math.round(startup),form,scriptCountBeforeClick:pre,scriptCountAfterClick:scripts.length-pre,loginScripts:scripts.slice(pre)};
  if(result.login.length===0)await p.screenshot({path:path.join(directory,label+"-login.png"),animations:"disabled"});
  await c.close();
  return output;
}
async function storyProbe(){
  const c=await browser.newContext(view);
  const p=await c.newPage();
  await c.route("**/*",r=>owns(r.request())?r.continue():r.abort());
  const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
  const {user}=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || "{}");
  assert.ok(token && user?.id,"Local admin session is required for the storyboard route");
  await c.addCookies([{name:"auth_token",value:token,url:origin,httpOnly:true}]);
  await installStoryboardBrowserFixture(p,{origin,token,user});
  await p.addInitScript(()=>document.addEventListener("click",()=>window.__timedClick=performance.now(),true));
  const nav=[];
  p.on("request",q=>{
    const u=new URL(q.url());
    if(u.pathname==="/storyboard-workbench" && u.searchParams.has("_rsc"))nav.push({at:Date.now(),prefetch:q.headers()["next-router-prefetch"]??null});
  });
  await p.goto(origin,{waitUntil:"load",timeout:40000});
  const card=p.getByRole("button",{name:"分镜编排",exact:true}).first();
  const visible=await card.waitFor({timeout:13000}).then(()=>true,()=>false);
  if(!visible) {
    const top=await p.locator("body").innerText();
    return {error:"分镜导航未显示",heading:top.trim().slice(0,180),prefetchRequests:nav};
  }
  await p.waitForTimeout(1200);
  const toStory=async()=>{
    const before=await p.evaluate(()=>performance.timeOrigin);
    const start=Date.now();
    // Use keyboard activation to exercise the real accessible entry.
    await card.focus();
    await card.press("Enter");
    await p.waitForURL(url=>url.pathname==="/storyboard-workbench",{timeout:23000});
    const field=p.getByRole("textbox",{name:"分段1生图提示词",exact:true});
    await field.waitFor({timeout:16000});
    const now=await p.evaluate(()=>({doc:performance.timeOrigin,elapsed:performance.now()-(window.__timedClick||0)}));
    return {elapsed:Math.round(now.elapsed),sameDocument:before===now.doc,rscBeforeClick:nav.filter(q=>q.at<start).length};
  };
  const first=await toStory();
  await p.screenshot({path:path.join(directory,label+"-storyboard.png"),animations:"disabled"});
  await p.goBack({waitUntil:"domcontentloaded"});
  await p.waitForURL(url=>url.pathname==="/");
  await card.waitFor();
  const warm=await toStory();
  await c.close();
  return {first,warm,rscRequests:nav.length};
}
try {
  for(let i=0;i<3;i++) result.login.push(await loginProbe());
  try {result.storyboard=await storyProbe();} catch(e) {result.storyboard={error:e.message.split("\n")[0]};}
  await writeFile(path.join(directory,label+"-metrics.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
} finally {await browser.close();}
