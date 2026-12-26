// Use with-local-admin-session.mjs or with-local-customer-session.mjs.
// Real navigation reads, isolated browser storage. Block all nonlocal traffic and writes.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

export async function main() {
  const root = "http://127.0.0.1:5000";
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN || process.env.R267_CUSTOMER_TOKEN;
  const admin = !!process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token && process.env.LOCAL_NAV_ORIGIN === root);
  const version = await (await fetch(root+"/api/version")).json();
  const dir = path.join(process.env.SQUARE_EVIDENCE || ".codex-evidence/square",version.sourceVersion,admin?"admin":"member","rail");
  await fs.mkdir(dir,{recursive:true});
  const api = url => fetch(root+url,{headers:{Authorization:"Bearer "+token}});
  const projection = await (await api("/api/marketplace-navigation?surface=rail")).json();
  const membership = (await (await api("/api/member-permissions")).json()).permission;
  const published = await (await api("/api/marketplace-navigation")).json();
  const settings = await api("/api/admin/workspace-models/navigation");
  assert.equal(settings.status,admin ? 200 : 403);
  assert.ok(membership.integrityValid && projection.userId === membership.userId);
  assert.deepEqual(projection.entries,published.entries.filter(e=>membership.featureNavigationKeys.includes(e.featureKey)));
  const expected = projection.entries.map(e=>e.key);
  const result = {version:version.sourceVersion,build:version.buildId,admin,expected,revision:projection.revision,
    settings:settings.status,checked:[],screen:[],errors:[],failed:[]};
  const browser = await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
  const ctx = await browser.newContext({serviceWorkers:"block",viewport:{width:1440,height:900}});
  let delay = false;
  await ctx.route("**/*",async route=>{
    const request=route.request(), url=new URL(request.url());
    if (url.origin!==root && /^https?:/.test(url.protocol)) return route.abort();
    if (!["GET","OPTIONS","HEAD"].includes(request.method())) return route.fulfill({status:200,json:{}});
    if(delay && url.pathname==="/api/auth/me") await new Promise(resolve=>setTimeout(resolve,500));
    return route.continue();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(12500);
  p.on("pageerror",e=>result.errors.push(e.name));
  const shot = id => p.screenshot({path:path.join(dir,id+".png"),animations:"disabled"});
  const open = async url => {
    await p.goto(root+url,{waitUntil:"domcontentloaded",timeout:30000});
    await p.waitForTimeout(620);
    const close=p.getByRole("button",{name:"关闭系统公告",exact:true}).last();
    if(await close.isVisible()) await close.click();
  };
  const test = async (label,fn) => {
    try { await fn(); result.checked.push(label); console.log("PASS",label); }
    catch(error) {
      await shot("failed-"+label).catch(()=>{});
      const reason = String(error.message).split("\n")[0].slice(0,165);
      result.failed.push({label,reason}); console.log("FAIL",label,reason);
    }
  };
  const first=s=>p.locator(s).first();
  const order=async()=>{
    await first("[data-nav-key]").waitFor();
    const displayed = await p.locator(".sq-apps [data-nav-key]").evaluateAll(nodes=>nodes.map(el=>el.dataset.navKey).filter(k=>!k.startsWith("shortcut-")&&k!=="more"));
    assert.deepEqual(displayed,expected);
    assert.equal(await p.locator(".sq-apps:visible").count(),1);
  };
  try {
    if(admin) await test("login",async()=>{
      await open("/?login=1");
      for(const width of [1440,900,390]) {
        await p.setViewportSize({width,height:850}); await p.waitForTimeout(450);
        await shot("login-"+width);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      await p.setViewportSize({width:1440,height:900});
    });
    await ctx.addCookies([{name:"auth_token",value:token,url:root,httpOnly:true}]);
    await ctx.addInitScript(({token,user})=>{
      localStorage.setItem("auth_token",token);
      localStorage.setItem("active_view","marketplace");
      sessionStorage.setItem("entered_app","1");
      sessionStorage.setItem("trial_dialog_dismissed","1");
      const key = "square.v1."+user;
      if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({pinned:true,expanded:false,hidden:true,posters:["cover"]}));
    },{token,user:membership.userId});
    await test("gallery",async()=>{
      await open("/?home=library"); await order();
      await first(".sq-account .user-menu-btn").waitFor();
      if (expected.includes("marketplace")) {
        await first(".sq-categories button").waitFor();
        assert.ok(await first(".sq-categories button").evaluate(b=>parseFloat(getComputedStyle(b).fontSize)>=15));
        const posters=["storyboard_workbench","commerce_agent","voice"].filter(k=>expected.includes(k)).map(k=>k==="commerce_agent"?"clone":k);
        assert.deepEqual(await p.locator("[data-poster]").evaluateAll(nodes=>nodes.map(x=>x.dataset.poster)),posters);
        assert.equal(await p.getByText("自定义快捷区").count(),0);
      }
      assert.equal(await first(".sq-apps").getAttribute("data-rail-mode"),"full","old stored preferences must not hide labels");
      assert.equal(await p.locator(".sq-mode").count(),0);
      const gift=first(".sq-invite");
      assert.ok(await gift.evaluate(a=>getComputedStyle(a,"::after").clipPath!=="none"&&getComputedStyle(a,"::before").animationName!=="none"));
      await p.emulateMedia({reducedMotion:"reduce"});
      assert.ok(await gift.evaluate(a=>getComputedStyle(a,"::before").animationName==="none"));
      await p.emulateMedia({reducedMotion:"no-preference"});
      await shot("gallery");
      delay=true;
      await first(".sq-account button").click();
      const menu=p.getByTestId("sidebar-account-menu");
      await menu.waitFor();
      const frames=await menu.evaluate(async el=>{
        const samples=[];
        for(let i=0;i<18;i++) {
          await new Promise(resolve=>setTimeout(resolve,50));
          samples.push([el.offsetWidth,el.offsetHeight,el.querySelectorAll("[data-testid=sidebar-admin-entry]").length]);
        }
        return samples;
      });
      result.account=frames[0];
      assert.ok(frames.every(([w,h,count])=>w<=220 && h===frames[0][1] && count===Number(admin)),JSON.stringify(frames.slice(0,5)));
      await shot("account"); await p.keyboard.press("Escape");
      delay=false;
    });
    delay=false;
    const routes=[
      ["toolbox","/tools?tab=text","[data-page=tools] #tool-tab-text"],
      ["create","/video","[data-video-task-pane]"],
      ["storyboard_workbench","/storyboard-workbench",".sbw-project-heading"],
      ["voice","/voice-studio/workspace",".vs-studio-nav"],
      ["cover","/cover","[data-cover-workbench]"],
      ["publish_center","/publish-center","[data-testid=publishing-studio]"],
    ];
    for(const [key,url,ready] of routes) if(expected.includes(key)) await test(key,async()=>{
      await p.setViewportSize({width:1440,height:900});
      await open(url); await order(); await first(ready).waitFor({timeout:22000});
      assert.equal(await first(".sq-apps").getAttribute("data-rail-mode"),"compact");
      assert.equal(await first(".sq-app-row [aria-current=page]").getAttribute("data-nav-key"),key);
      assert.equal(await p.locator(".sub-page-back:visible,.sub-page-open:visible,.vs-studio-home:visible,.sub-page-actions .fb-secondary:visible,.sub-page-actions .theme-switcher-trigger:visible,[data-testid=studio-return-main]:visible").count(),0);
      const home=first('[data-nav-key="marketplace"]');
      if(await home.isVisible()) {
        await home.hover();
        await p.waitForTimeout(240);
        assert.equal(await p.locator(".sq-app-row[data-selected]").count(),1);
        const backgrounds=await p.locator(".sq-app-row[data-selected],.sq-app-row:has([data-nav-key=marketplace])")
          .evaluateAll(rows=>rows.map(el=>getComputedStyle(el).backgroundColor));
        assert.equal(new Set(backgrounds).size,2,"hover must remain distinct from the current page");
      }
      await p.mouse.move(610, 5);
      await shot(key);
      for(const width of [1440,1080,1024,900,768,1280]) {
        await p.setViewportSize({width,height:850}); await p.waitForTimeout(275);
        const m=await p.evaluate(()=>{
          const nav=document.querySelector(".sq-apps").getBoundingClientRect();
          const stage=document.querySelector(".wb-stage").getBoundingClientRect();
          const rects=Array.from(document.querySelectorAll(".sub-page-header-inner,.vs-studio-header-inner,.wb-project-actions,.sub-page-actions,.vs-studio-nav,[data-testid=publishing-studio]>aside")).filter(x=>x.offsetWidth>0);
          const h=rects[0]?.getBoundingClientRect();
          const tabs=document.querySelector(".vs-studio-nav")?.getBoundingClientRect();
          const header=document.querySelector(".vs-studio-header")?.getBoundingClientRect();
          const label=document.querySelector(".wb-profile span");
          if(tabs && header && (tabs.bottom>header.bottom+1 || tabs.top<header.top-1))
            throw Error("Voice studio navigation overlaps workspace at "+innerWidth);
          if(label && (label.offsetHeight>25 || label.getBoundingClientRect().right>nav.right))
            throw Error("Profile text wraps or clips at "+innerWidth);
          return {width:innerWidth,extra:document.documentElement.scrollWidth-innerWidth,left:h?.left,right:h?.right,
            nav:nav.right,stage:stage.left,clip:rects.filter(b=>b.scrollWidth>b.clientWidth+3).map(b=>b.classList[0])};
        });
        result.screen.push({key,...m});
        if(width===768 || width===1080) await shot(key+width);
      }
      const bad=result.screen.filter(m=>m.key===key&&(m.extra>1 || m.stage<m.nav-1 || m.left<m.nav-1 || m.right>m.width+1 || m.clip.length));
      if(bad.length) throw Error(JSON.stringify(bad[0]));
      if(key==="storyboard_workbench") {
        assert.equal(await p.locator(".wb-project-actions button:visible").count(),2);
        await first(".wb-project-actions .sbw-history-action button").click();
        await p.waitForTimeout(500); await shot("storyboard-history");
      }
      if(key==="toolbox") {
        await first("#tool-tab-format").click();
        const input=first('[role=tabpanel]:visible textarea:visible');
        await input.fill("导航切换测试");
        await first('[data-nav-key="toolbox"]').hover();
        await first(".sq-fly").waitFor(); await order(); await shot("tools-compact");
        await p.keyboard.press("Escape");
        assert.equal(await input.inputValue(),"导航切换测试");
        await first('[data-nav-key="marketplace"]').click();
        await first(".sq-heading").waitFor();
      }
    });
    if(admin) {
      await test("settings",async()=>{
        await p.setViewportSize({width:1440,height:960});
        await open("/admin?tab=workspace-models&project=marketplace-navigation");
        await p.getByTestId("marketplace-navigation-admin").waitFor();
        await first("[data-navigation-key]").waitFor();
        await shot("settings");
        result.editable=await p.locator('select[aria-label$="的菜单位置"]').count();
        assert.equal(await p.locator(".workbench-nav").count(),0);
      });
      for(const route of ["commerce","youcai"]) await test(route,async()=>{
        await open("/"+route); await p.waitForTimeout(800);
        assert.equal(await p.locator(".workbench-nav,.sq-apps").count(),0);
        assert.ok(new URL(p.url()).pathname.startsWith("/"+route));
        await shot(route);
      });
    }
    assert.deepEqual(result.errors,[]);
    assert.deepEqual(result.failed,[]);
  } finally {
    await fs.writeFile(path.join(dir,"result.json"),JSON.stringify(result,null,2));
    await browser.close();
  }
}
