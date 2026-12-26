// Run with scripts/with-local-{admin,customer}-session.mjs. No provider calls or application writes.
import path from "node:path";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
export async function main() {
 const origin="http://127.0.0.1:5000",token=process.env.LOCAL_NAV_ADMIN_TOKEN || process.env.R267_CUSTOMER_TOKEN;
 assert.ok(token && process.env.LOCAL_NAV_ORIGIN===origin);
 const pre = process.env.TRACE_MODE === "before";
 const dir = path.join(process.env.SQUARE_EVIDENCE || ".codex-evidence/workspace-transitions", (pre?"before-":"after-")+(process.env.LOCAL_NAV_ADMIN_TOKEN?"admin":"customer"));
 await fs.mkdir(dir,{recursive:true});
 const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
 const runtime = await (await fetch(origin + "/api/version")).json();
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"block"});
 const p=await ctx.newPage(),report={version:runtime.sourceVersion,build:runtime.buildId,runs:[],errors:[],requests:[]};
 const get=s=>p.locator(s).first(), key=k=>get('.sq-apps [data-nav-key="'+k+'"]');
 const photo=async name=>p.screenshot({path:path.join(dir,name+".png")});
 p.setDefaultTimeout(12000);
 try {
 await ctx.addCookies([{name:"auth_token",value:token,url:origin,httpOnly:true}]);
 await ctx.addInitScript(t=>{localStorage.setItem("auth_token",t); localStorage.setItem("active_view","marketplace"); sessionStorage.setItem("entered_app","1");sessionStorage.setItem("trial_dialog_dismissed","1")},token);
 let slow=false, rechargePrefetches=0;
 await ctx.route("**/*",async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==origin && /^https?:$/.test(u.protocol))return r.abort();
   if(!["GET","HEAD","OPTIONS"].includes(req.method())) return r.fulfill({json:{success:true}});
   if(u.pathname==="/recharge" && u.searchParams.has("_rsc")) rechargePrefetches++;
   if(u.pathname==="/api/marketplace-navigation"){report.requests.push(u.pathname+u.search); if(slow)await new Promise(resolve=>setTimeout(resolve,600));}
   if(slow && u.pathname==="/tools" && u.searchParams.has("_rsc"))await new Promise(resolve=>setTimeout(resolve,260));
   return r.continue();
 });
 p.on("pageerror",e=>report.errors.push(e.name));
 await p.goto(origin+"/?home=library",{waitUntil:"domcontentloaded"});
 await get("[data-nav-key]").waitFor({timeout:24000});
 await p.waitForTimeout(750);
 const notice=p.getByRole("button",{name:"关闭系统公告",exact:true}).last();
 if(await notice.isVisible())await notice.click();
 await photo("home");
 const keys=await p.locator(".sq-apps [data-nav-key]").evaluateAll(items=>items.map(n=>n.dataset.navKey));
 report.keys=keys;
 if (!keys.includes("marketplace") || !keys.includes("toolbox")) {
   console.log("Missing permission for the gallery/tools pair. Skipping route sampling.");return;
 }
 const mode=async expected=>assert.equal(await get(".sq-apps").getAttribute("data-rail-mode"),expected);
 await mode("full");
 if (!pre) {
   const speculative = [];
   const observe = request => {
     const url = new URL(request.url());
     if (url.origin === origin && ["/tools","/video","/cover"].includes(url.pathname) && url.searchParams.has("_rsc")) speculative.push(url.pathname);
   };
   p.on("request",observe);
   try {
     for (const name of ["create","cover","toolbox"]) {
       if (!keys.includes(name)) continue;
       await key(name).hover();
       await p.waitForTimeout(240);
     }
   } finally { p.off("request",observe); }
   assert.deepEqual(speculative,[],"A menu hover should not preload a placeholder-only route");
   await p.mouse.move(640,40);
   await p.waitForTimeout(300);
 }
 async function track(name,action,visible,wait=850){
  await p.evaluate(route=>{
   const target = ["storyboard_workbench","reduced-editor"].includes(route) ? "[data-storyboard-editor-page]:has(> .sbw-editor)"
    : ["tools","expanded","segment","reduced"].includes(route) ? "[data-tool-tab]" : null;
   const start=performance.now();window.framesLog=[];
   if(route==="return"){
     window.legacyMounted=false;
     window.galleryObserver=new MutationObserver(changes=>{
       for(const change of changes)for(const node of change.addedNodes){
         if(node instanceof Element && (node.matches(".catalog-category-track") || node.querySelector(".catalog-category-track")))window.legacyMounted=true;
       }
     });
     window.galleryObserver.observe(document.body,{subtree:true,childList:true});
   }
   const sample=()=>{
    const app=document.querySelector('.sq-apps [data-nav-key="marketplace"]');
    const b=app?.getBoundingClientRect(), t=Math.round(performance.now()-start);
    const stage=document.querySelector(".wb-stage");
    const page=target && stage?.querySelector(":scope > "+target);
    const slide=page ? Math.round(page.getBoundingClientRect().left-stage.getBoundingClientRect().left) : undefined;
    const overflow=document.documentElement.scrollWidth-innerWidth;
    const canvas=route==="reduced-editor" && page?.querySelector("[data-storyboard-canvas]");
    const zoomMismatch=canvas?.dataset?.scale ? Math.abs(parseFloat(getComputedStyle(canvas).zoom)-Number(canvas.dataset.scale))>.001 : undefined;
    const snap={slide,overflow,zoomMismatch,path:location.pathname+location.search,x:b?.x,y:b?.y,w:b?.width,n:document.querySelectorAll(".sq-apps [data-nav-key]").length,active:document.querySelector(".sq-apps [data-nav-key][aria-current=page]")?.dataset.navKey,loading:!!document.querySelector(".wb-stage [aria-busy=true],.sq-apps [aria-busy=true]"),motion:document.getAnimations().map(a=>a.animationName).filter(v=>v?.startsWith("wb-"))};
    const data=JSON.stringify(snap);if(window.framesLog.at(-1)?.data!==data)window.framesLog.push({t,data});
    window.loop=requestAnimationFrame(sample);
   };sample();
  },name);
  await action();
  await get(visible).waitFor({timeout:18000});
  await p.waitForTimeout(name==="storyboard_workbench" ? 600 : wait);
  const frames=await p.evaluate(()=>{cancelAnimationFrame(window.loop);return window.framesLog.map(f=>({t:f.t,...JSON.parse(f.data)}))});
  report.runs.push({name,frames});console.log(name,JSON.stringify(frames).slice(0,1100));await photo(name);
 }
 slow=true;
 await track("tools",()=>key("toolbox").click(),'[data-page="tools"]');
 if (!pre) assert.equal(await p.locator(".sq-fly:visible").count(),0,"A stationary pointer reopened the tools menu");
 await track("segment",()=>get("#tool-tab-segment").click(),'[data-tool-tab="segment"]',320);
 await key("toolbox").hover();
 await p.waitForTimeout(200);
 report.selected=await p.locator(".sq-fly [aria-current=page]").allTextContents();
 if (!pre) {
   assert.deepEqual(report.selected,["智能分段"]);
   await get('.sq-fly button[title="文字排版"]').click();
   await get('[data-tool-tab="format"]').waitFor();
   await p.goBack();
   await get('[data-tool-tab="segment"]').waitFor();
   await p.goForward();
   await get('[data-tool-tab="format"]').waitFor();
   await key("toolbox").focus();
   await p.keyboard.press("ArrowRight");
   await get(".sq-fly button:focus").waitFor();
   await p.keyboard.press("Escape");
   assert.equal(await key("toolbox").evaluate(el=>el===document.activeElement),true);
 }
 await p.mouse.move(640,400);
 await track("return",()=>key("marketplace").click(),".sq-heading");
 const legacyMounted=await p.evaluate(()=>{window.galleryObserver.disconnect();return window.legacyMounted;});
 if(!pre) assert.equal(legacyMounted,false,"Returning to the square mounted the legacy category layout");
 await mode("full");
 await p.waitForTimeout(430);
 await track("expanded",()=>key("toolbox").click(),'[data-page="tools"]');
 if(!pre) {
   for(const {name,frames} of report.runs) {
     if (["tools","return","expanded"].includes(name)) {
       const home=report.runs[0].frames[0], compact=report.runs[0].frames.at(-1);
       const [from,to]=name==="return"?[compact,home]:[home,compact];
       assert.ok(home.w>compact.w && compact.n>0 && home.n>0);
       assert.equal(frames[0].w,from.w);
       assert.equal(frames.at(-1).w,to.w);
       let reached=false;
       for(const f of frames){
         if(f.w===to.w) reached=true;
         const expected=reached?to:from;
         assert.ok(f.n===expected.n && f.y===expected.y && f.x===expected.x && f.w===expected.w,name+" menu disappeared or bounced");
       }
       continue;
     }
     assert.ok(frames.length>0 && frames.every(f=>f.n===frames[0].n && f.n>0 && f.y===frames[0].y && f.x===frames[0].x && f.w===frames[0].w),name+" empty or shifted menu");
   }
   assert.equal(report.requests.filter(x=>x.includes("surface=rail")).length,0);
   await mode("compact");
   slow=false;
   for (const [app,selector] of [["create","[data-video-task-pane]"],["storyboard_workbench",".sbw-project-heading"],["voice",".vs-studio-nav"],["cover","[data-cover-workbench]"],["publish_center","[data-testid=publishing-studio]"],["marketplace",".sq-heading"]]){
     if (!keys.includes(app)) continue;
     const previousRechargeRequests = rechargePrefetches;
     await track(app,()=>key(app).click(),selector,350);
     if (app === "publish_center") {
       const recharge = p.getByTestId("studio-cash-footer").locator("a");
       assert.equal(await recharge.getAttribute("href"),"/recharge");
       assert.equal(await recharge.textContent(),"充值");
       assert.equal(rechargePrefetches,previousRechargeRequests,"publishing must not prefetch the payment page");
     }
     assert.equal(await p.locator(".sq-apps [data-nav-key][aria-current=page]").first().getAttribute("data-nav-key"),app);
     assert.equal(ctx.pages().length,1);
     assert.ok(report.runs.at(-1).frames.every(f=>f.n===keys.length && f.y===report.runs[0].frames[0].y),app+" navigation gap");
   }
   await mode("full");
   await p.setViewportSize({width:960,height:740});
   await p.emulateMedia({reducedMotion:"reduce"});
   await p.waitForTimeout(350);
   await track("reduced",()=>key("toolbox").click(),'[data-tool-tab]',400);
   const reduced=report.runs.at(-1).frames;
   assert.ok(reduced.every(f=>f.motion.length===0 && f.n===keys.length && f.y===reduced[0].y));
   if (keys.includes("storyboard_workbench")) {
     await p.setViewportSize({width:1060,height:780});
     await p.waitForTimeout(260);
     await track("reduced-editor",()=>key("storyboard_workbench").click(),".sbw-project-heading",520);
     const editor=report.runs.at(-1).frames;
     assert.ok(editor.some(f=>f.zoomMismatch===false) && editor.every(f=>!f.zoomMismatch && !f.motion.length),
       "Reduced motion must apply the editor's measured zoom on the first frame");
   }
   // Check movement on the live editor. An animation on a loading placeholder
   // or the menu itself cannot satisfy this test.
   for (const {name,frames} of report.runs) {
     if (!["tools","expanded","storyboard_workbench","segment","reduced","reduced-editor"].includes(name)) continue;
     const travel=frames.map(f=>f.slide).filter(Number.isFinite);
     assert.ok(travel.length && travel.at(-1)===0,name+" did not settle");
     assert.ok(frames.every(f=>f.overflow<=1),name+" caused horizontal scrolling");
     if (name==="segment" || name.startsWith("reduced")) assert.ok(travel.every(x=>x===0),name+" should remain still");
     else {
       assert.ok(Math.max(...travel)>0 && Math.max(...travel)<=20,name+" expected a subtle slide from the right");
       assert.ok(frames.every(f=>f.motion.filter(m=>m==="wb-enter").length<=1),name+" double entry");
     }
   }
   assert.deepEqual(report.errors,[]);
   report.passed=true;
   console.log("PASS horizontal entry, menu geometry, tab selection, history, keyboard, in-tab routes, reduced motion");
 }
 }finally{
 await fs.writeFile(path.join(dir,"trace.json"),JSON.stringify(report,null,2));
 await browser.close();
 }
}
