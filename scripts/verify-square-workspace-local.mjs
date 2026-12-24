// Run through with-local-admin-session.mjs and with-local-customer-session.mjs.
// Local acceptance only. Do not send browser writes, export account content or call providers.
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import { chromium } from "playwright";

export async function main() {
  const origin = "http://127.0.0.1:5000";
  const token = process.env.LOCAL_NAV_ADMIN_TOKEN || process.env.R267_CUSTOMER_TOKEN;
  assert.ok(token && process.env.LOCAL_NAV_ORIGIN === origin, "Use a project local session launcher");
  const admin = !!process.env.LOCAL_NAV_ADMIN_TOKEN;
  const runtime = await (await fetch(origin + "/api/version")).json();
  const dir = path.join(process.env.SQUARE_EVIDENCE || ".codex-evidence/square", runtime.sourceVersion, admin ? "admin" : "member");
  await fs.mkdir(dir, { recursive: true });
  const browser = await chromium.launch({headless:true, channel:process.platform === "win32" ? "msedge" : undefined});
  const report = { version:runtime.sourceVersion, build:runtime.buildId, admin, checks:[], sizes:[], errors:[], requests:{}, blockedWrites:[] };
  const context = await browser.newContext({serviceWorkers:"block", viewport:{width:1440,height:900}});
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  let offline = false;
  const snap = async id => p.screenshot({path:path.join(dir,id+".png"),animations:"disabled"});
  const record = name => { report.checks.push(name); console.log("PASS", name); };
  try {
    await context.addCookies([{name:"auth_token",value:token,url:origin,httpOnly:true}]);
    await context.addInitScript(value => {
      sessionStorage.setItem("entered_app","1");
      sessionStorage.setItem("trial_dialog_dismissed","1");
      localStorage.setItem("auth_token",value);
      localStorage.setItem("active_view","marketplace");
    },token);
    await context.route("**/*",route => {
      const req=route.request(), url=new URL(req.url());
      if (url.origin !== origin && /^https?:$/.test(url.protocol)) return route.abort();
      if (offline && url.pathname==="/api/auth/me") return route.fulfill({status:503,json:{}});
      if (!["GET","HEAD","OPTIONS"].includes(req.method())) {
        report.blockedWrites.push(url.pathname.split("/").slice(0,3).join("/"));
        return route.fulfill({status:200,json:{success:true}});
      }
      return route.continue();
    });
    p.on("pageerror",e=>report.errors.push(e.name));
    p.on("response",r=>{
      const path=new URL(r.url()).pathname;
      if (!offline && ["/api/member-permissions","/api/auth/me","/api/marketplace-navigation","/api/shortcuts","/api/agents","/api/agent-favorites","/api/conversations","/api/credits"].includes(path)) report.requests[path]=r.status();
    });
    await p.goto(origin,{waitUntil:"domcontentloaded"});
    const get = s => p.locator(s).first();
    const click = async s => get(s).click();
    const close = async () => { await p.keyboard.press("Escape"); await p.locator('[role="dialog"],[role="menu"]').first().waitFor({state:"hidden"}); };
    const role = p.getByTestId("sidebar-user-menu-trigger");
    await role.waitFor({timeout:20000});
    await p.waitForFunction(()=>!!document.querySelector(".sq-app-row,.sq-retry,[data-testid=marketplace-access-denied]"));
    const announcement = p.getByRole("button",{name:"关闭系统公告",exact:true}).last();
    if (await announcement.isVisible()) await announcement.click();
    await p.evaluate(()=>document.fonts.ready);
    await p.waitForTimeout(600);
    const canBrowse = await get(".sq-heading").isVisible();
    if (canBrowse) assert.ok((await get(".sq-heading").boundingBox()).y < 500,"Catalog must start within the first viewport");
    const cards = p.locator("[data-agent-card-id]");
    const has = async selector => !!(await p.locator(selector).count());
    const adminEntry = p.getByTestId("sidebar-admin-entry");
    if (admin) await get(".sq-account [data-admin]").waitFor();
    assert.equal(await adminEntry.count(),0);
    assert.equal(await has('.sq-account [data-admin]'),admin);
    await p.waitForFunction(()=>/^¥-?\d+\.\d{2}$/.test(document.querySelector(".sq-balance")?.innerText.trim()||""));
    assert.ok(await get(".sq-balance").isVisible());
    assert.equal(await get(".sq-account strong").isVisible(),false);
    assert.equal(await get(".sq-account [data-slot=avatar]").isVisible(),true);
    const edge=get(".sq-edge");
    const dock=get(".sq-history-dock");
    const collapse=get('[aria-label="收起对话历史"]');
    const gallery=get('.sq-apps [data-nav-key="marketplace"]');
    assert.ok(await edge.isVisible() && !await dock.isVisible(),"First visit starts collapsed");
    await snap("gallery");
    await edge.hover();
    await get(".sq-history-dock[data-open]").waitFor();
    await p.waitForTimeout(350);
    const edgeBox=await edge.boundingBox();
    // Click where the pointer stopped, without moving it to a second control.
    await p.mouse.click(edgeBox.x+edgeBox.width/2,edgeBox.y+edgeBox.height/2);
    await collapse.waitFor();
    await p.mouse.move(800,45);
    await p.waitForTimeout(350);
    assert.ok(await dock.isVisible() && !await edge.count());
    record("first visit collapsed, click after hover pins history at the same position");
    await role.click();
    await p.getByTestId("sidebar-account-menu").waitFor();
    if (admin) { await p.waitForTimeout(350); await adminEntry.waitFor(); }
    assert.equal(await adminEntry.count(),admin?1:0);
    assert.equal(await has('.sq-user-info [data-admin]'), admin);
    assert.equal(await has('.sq-top [href*="admin"],[data-nav-key="admin"]'),false);
    await p.waitForTimeout(260);
    const menuBox=await p.getByTestId("sidebar-account-menu").boundingBox(), triggerBox=await role.boundingBox();
    assert.ok(menuBox.x>triggerBox.x+triggerBox.width && menuBox.y>=0 && menuBox.y+menuBox.height<=900);
    await snap("account");
    await close();
    record("account scope");
    const controls = await p.locator(".sq-services").evaluate(el=>Array.from(el.querySelectorAll("button,a")).map(i=>i.textContent.trim()));
    assert.deepEqual(controls.slice(-2),["联系客服","邀请有礼"]);
    await click('.sq-services [data-theme-switcher-trigger]');
    assert.equal(await p.locator("[data-theme-option]").count(),2);
    await close();
    await click(".sq-contact");
    await get('[role="dialog"]').waitFor();
    await close();
    record("contact, invitation and theme");
    const styles = async (width,expanded) => {
      await p.setViewportSize({width,height:900});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const data = await p.evaluate(()=>{
        const rect = s=>document.querySelector(s)?.getBoundingClientRect();
        const style = s=>{const el=document.querySelector(s);return el&&getComputedStyle(el)};
        const account=rect(".sq-account"),history=rect(".sidebar-shell"),first=rect(".sq-heading"),last=rect(".sq-invite");
        const nav=rect(".sq-apps"), heading=rect(".sq-history-heading strong"), start=rect(".new-chat-btn"), poster=rect("[data-poster]");
        const balance=document.querySelector(".sq-account .sq-balance");
        const name=document.querySelector(".sq-account strong");
        return { balanceClipped:!!balance && balance.scrollWidth>balance.clientWidth+1,
          shortNameClipped:!!name && name.textContent.trim().length<=3 && name.scrollWidth>name.clientWidth+1,
          accountRight:account.right,navRight:nav.right,navEnd:nav.bottom,accountTop:account.top,historyEnd:rect(".sidebar-scroll").bottom,
          continuous:style(".sidebar-shell").backgroundColor===style(".marketplace-scroll")?.backgroundColor,
          noHeaderWash:getComputedStyle(document.querySelector(".sidebar-shell"),"::before").content==="none",
          baseline:start&&poster ? Math.abs(start.bottom-poster.bottom):null, headingBeforeButton:!start||heading.bottom<start.top, topOffset:poster?Math.abs(heading.top-poster.top):0,
          columns:style(".marketplace-agent-grid")?.gridTemplateColumns.split(" ").length,
          historyTop:rect(".sq-history-heading")?.top, bottom:account.bottom, accountLeft:account.left, historyRight:history.right,
          leftGap:first && first.left-history.right,rightGap:first && innerWidth-first.right, right:last.right,
          titleSize:style(".marketplace-agent-title")?.fontSize, description:style(".marketplace-agent-description")?.color,
          pageOverflow:document.documentElement.scrollWidth>innerWidth, navOverflow:document.querySelector(".sq-top").scrollWidth>innerWidth };
      });
      report.sizes.push({width,expanded,...data});
      assert.equal(data.pageOverflow||data.navOverflow,false);
      if(expanded) assert.ok(!data.balanceClipped && !data.shortNameClipped,"Expanded account text clipped at "+width);
      assert.ok(Math.abs(data.bottom-900)<2 && Math.abs(data.accountLeft)<2);
      assert.ok(Math.abs(data.accountRight-data.navRight)<1 && Math.abs(data.navEnd-data.accountTop)<1);
      assert.ok(Math.abs(data.historyEnd-900)<2,"Conversation history should reach viewport bottom");
      assert.ok(data.headingBeforeButton && data.topOffset<9 && data.noHeaderWash);
      if (data.baseline!=null) assert.ok(data.baseline<=3,"intro area must align with poster bottom " + data.baseline);
      if(data.leftGap) assert.ok(data.continuous);
      if (data.leftGap) assert.ok(Math.abs(data.leftGap-data.rightGap)<20);
      if (width===1440 && data.columns) assert.equal(data.columns,expanded?3:4);
      if (data.columns) assert.ok(data.columns<=4);
      if (width===1920 && data.columns) assert.equal(data.columns,4);
    };
    for (const w of [1440,1920,1024,1366]) await styles(w,false);
    await click(".sq-mode");
    for (const w of [1440,1920,1024,1366,1440]) {
      await styles(w,true);
      if ([1024,1440].includes(w)) await snap("expanded-"+w);
    }
    assert.equal(report.sizes[0].historyTop,report.sizes[4].historyTop);
    await click(".sq-mode");
    await click('[aria-label="收起对话历史"]');
    await get('[aria-label="展开对话历史"]').waitFor();
    assert.ok(await role.isVisible());
    await p.mouse.move(870,44);
    await dock.waitFor({state:"hidden"});
    assert.ok((await edge.boundingBox()).width>=35);
    const anchor=get(".sq-heading");
    const originBox=canBrowse?await anchor.boundingBox():null;
    const point=await edge.boundingBox();
    const middle=point.y+point.height/2;
    await p.mouse.move(point.x+point.width/2,middle);
    await p.waitForFunction(()=>document.querySelector(".sq-history-dock")?.dataset.open==="true");
    await p.waitForTimeout(350);
    assert.ok(await dock.isVisible());
    if(originBox)assert.deepEqual(await anchor.boundingBox(),originBox);
    await p.mouse.move(point.x+158,middle);
    await snap("preview");
    await p.mouse.move(790,440);
    await p.waitForTimeout(90);
    assert.ok(await dock.isVisible());
    await dock.waitFor({state:"hidden"});
    if(originBox)assert.deepEqual(await anchor.boundingBox(),originBox);
    await p.mouse.move(point.x+point.width/2,middle);
    await get('[aria-label="固定对话历史"]').waitFor();
    await p.waitForTimeout(320);
    await click('[aria-label="固定对话历史"]');
    await p.mouse.move(830,420);
    await p.waitForTimeout(520);
    assert.ok(await dock.isVisible());
    assert.equal(await edge.count(),0);
    assert.equal(await p.locator(".sq-top .sq-mode").count(),0);
    await p.emulateMedia({ reducedMotion:"reduce" });
    await click('[aria-label="收起对话历史"]');
    await edge.waitFor();
    assert.equal(await dock.evaluate(el=>getComputedStyle(el).transitionDuration),"0s");
    await edge.focus();
    await edge.press("Enter");
    await get('[aria-label="收起对话历史"]').waitFor();
    await p.emulateMedia({ reducedMotion:"no-preference" });
    record("automatic history, delayed close, pin, reduced motion and stable content");
    for (const width of [900,768,1024]) {
      await p.setViewportSize({width,height:820});
      await p.waitForTimeout(300);
      assert.equal(await get(".sq-top").isVisible(),true);
      assert.equal(await get(".sq-edge").isVisible(),width<960);
      assert.ok(await get(".sq-top").evaluate(el=>el.scrollWidth<=innerWidth));
      if (canBrowse) assert.ok(await get(".marketplace-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (width===768) await snap("narrow-square");
    }
    record("narrow window restores desktop history preference");
    await p.setViewportSize({width:1366,height:768});
    await snap("short-screen");
    await p.setViewportSize({width:1440,height:900});
    record("independent side panes and breakpoints");
    if (await has('.sq-apps [data-nav-key="toolbox"]')) {
      await get('[data-nav-key="toolbox"]').hover();
      await get(".sq-fly").waitFor();
      assert.equal(await p.locator(".sq-fly .sq-sub button").count(),4);
      await p.mouse.move(800,40);
      record("tool group");
    }
    if (canBrowse) {
      const scroller=get(".marketplace-scroll");
      if(await scroller.evaluate(el=>el.scrollHeight-el.clientHeight>500)) {
        await scroller.evaluate(el=>el.scrollTop=420);
        await p.waitForTimeout(230);
        const top1=(await get(".sq-toolbar").boundingBox()).y;
        await scroller.evaluate(el=>el.scrollTop=740);
        await p.waitForTimeout(220);
        const top2=(await get(".sq-toolbar").boundingBox()).y;
        assert.ok(Math.abs(top1-top2)<1 && Math.abs(top2-68)<2,"Toolbar should stick below the global header");
        assert.ok(await p.locator('.sq-toolbar [aria-label="搜索智能体"]').isVisible());
        await snap("sticky");
        const otherFilter=get(".sq-categories button:nth-child(3)");
        if(await otherFilter.isVisible()){
          await otherFilter.click();
          await p.waitForTimeout(240);
          assert.ok(Math.abs((await get(".sq-toolbar").boundingBox()).y-top1)<2);
          await click(".sq-categories button:first-child");
          await p.waitForTimeout(200);
          record("filter from scrolled position");
        }
        await scroller.evaluate(el=>el.scrollTop=0);
        await p.waitForTimeout(160);
        record("sticky catalog heading, search and filters");
      }
      for (const width of [1920,1366,1440]) {
        await p.setViewportSize({width,height:900});
        await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const cardsLayout=await p.locator(".marketplace-agent-grid [data-agent-card-id]").evaluateAll(els=>els.map(el=>{
          const q=s=>el.querySelector(s), rect=s=>q(s).getBoundingClientRect();
          const brief=q(".sq-card-brief"), detail=q(".sq-card-detail"), desc=q(".marketplace-agent-description");
          const size=el.getBoundingClientRect(), avatar=rect(".marketplace-agent-avatar"), copy=rect(".marketplace-agent-copy");
          const line=parseFloat(getComputedStyle(desc).lineHeight);
          return {width:size.width,height:size.height,portrait:avatar.width,rows:Math.round(desc.clientHeight/line),
            clip:desc.scrollHeight>desc.clientHeight+2, separated:avatar.right+8<=copy.left,
            standard:!!detail, detailed:!!detail?.getClientRects().length, brief:!!brief?.getClientRects().length};
        }));
        assert.ok(cardsLayout.length);
        for(const item of cardsLayout) {
          assert.ok(item.height>=121 && item.portrait>=55 && item.separated && item.rows<=2,JSON.stringify(item));
          if(item.standard) {
            assert.equal(item.detailed,!item.brief);
            assert.ok(!item.clip,JSON.stringify(item));
          }
        }
        (report.cardSizes??=[]).push({width, count:cardsLayout.length, first:cardsLayout[0]});
        if(width===1920) await snap("wide-cards");
      }
      record("responsive card portraits, detail and two-line summaries");
      await p.keyboard.press("Control+k");
      await get(".sq-query input").fill("管理后台");
      assert.equal(await p.locator(".sq-results button").count(),0);
      await close();
      record("global search excludes admin");
      const posters = p.locator("[data-poster]");
      const keys = async () => posters.evaluateAll(els=>els.map(el=>el.dataset.poster));
      const before = await keys();
      assert.ok(before.length<=3);
      assert.deepEqual(before, ["storyboard_workbench","clone","voice"].filter(key=>before.includes(key)));
      assert.equal(await p.locator('[aria-label$="快捷区"]').count(),0);
      assert.equal(await p.getByText("自定义快捷区",{exact:true}).count(),0);
      record("authorized fixed posters without user layout controls");
      if (await cards.count()) {
        const label = (await get(".marketplace-agent-title").textContent()).trim();
        await get('[aria-label="搜索智能体"]').fill(label);
        await p.getByText(label,{exact:true}).first().waitFor({state:"attached"});
        assert.ok(await cards.count());
        await get('[aria-label="搜索智能体"]').fill("");
        record("catalog search");
      }
      const history = get('[aria-label^="打开对话："]');
      if (await history.isVisible()) {
        const text = await history.getAttribute("aria-label");
        assert.ok(!text.includes("模式：普通模式 **段落"));
        await click('[aria-label="搜索对话历史"]');
        const historySearch=p.getByRole("searchbox",{name:"搜索对话历史"});
        await historySearch.fill(text.slice(5,9));
        assert.ok(await history.isVisible());
        await historySearch.press("Escape");
        await history.click();
        await get(".chat-stage-header").waitFor();
        assert.equal(await get(".sq-apps").isVisible(),true);
        assert.equal(await has(".sq-chat-actions"),false);
        assert.equal(await get('[title="返回应用广场"]').isVisible(),false);
        const aligned=await p.evaluate(()=>{
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          return Math.abs(rect(".sq-apps").right-rect(".sidebar-shell").left)<1 &&
            Math.abs(rect(".sidebar-shell").right-rect(".chat-stage").left)<2 &&
            Math.abs(rect(".chat-stage").top-rect(".sq-top").bottom)<2;
        });
        assert.ok(aligned, "three pane chat");
        await get(".chat-stage textarea,[contenteditable=true]").waitFor({state:"attached",timeout:12000});
        assert.ok(await role.isVisible());
        await snap("chat");
        await click('[aria-label="收起对话历史"]');
        await edge.waitFor();
        assert.ok(await get(".sq-apps").isVisible());
        await edge.click();
        await get('[aria-label="收起对话历史"]').waitFor();
        await p.keyboard.press("Control+k");
        await get(".sq-switch-list").waitFor();
        await close();
        await click('.sq-apps [data-nav-key="marketplace"]');
        await get(".sq-heading").waitFor();
        await get(".marketplace-agent-grid").waitFor();
        record("resume conversation and return");
      }
      const chatCards=p.locator('[data-agent-card-id] .agent-card-hover[aria-label^="打开智能体："]:not([aria-disabled=true])');
      const count=await chatCards.count();
      if (count) {
        await collapse.click();
        await edge.waitFor();
        await dock.waitFor({state:"hidden"});
        const stage=get('.app-shell[data-square=chat] .chat-stage-header');
        const intake=p.getByTestId("business-ip-intake");
        const skip=p.getByTestId("agent-preset-intake").getByRole("button",{name:"跳过",exact:true});
        let index=0;
        const enterChat=async()=>{
          // Guided cards stay in the gallery until submitted. Dismiss their forms
          // and use a regular card without submitting a prompt or starting a job.
          for (;index<count;index++) {
            await chatCards.nth(index).click();
            await stage.or(intake).or(skip).first().waitFor();
            if (!await intake.isVisible()) break;
            assert.ok(await edge.isVisible() && !await dock.isVisible());
            await close();
          }
          if (index===count) return false;
          if (await skip.isVisible()) await skip.click();
          await stage.waitFor();
          await collapse.waitFor();
          assert.equal(await edge.count(),0);
          return true;
        };
        if (await enterChat()) {
          await snap("chat-auto-open");
          await collapse.click();
          await edge.waitFor();
          await gallery.click();
          await get(".sq-heading").waitFor();
          await edge.waitFor();
          assert.ok(await enterChat());
          await gallery.click();
          await get(".sq-heading").waitFor();
          await edge.waitFor();
          await dock.waitFor({state:"hidden"});
          record("chat opens on each entry and preserves the collapsed gallery");
        }
      }
    }
    await p.evaluate(()=>{document.documentElement.dataset.theme="lattice"; document.documentElement.dataset.mode="dark";});
    await p.waitForTimeout(350);
    await snap("dark");
    if (admin) {
      offline=true;
      await role.click();
      await p.getByTestId("sidebar-account-menu").waitFor();
      await p.waitForTimeout(350);
      assert.equal(await adminEntry.count(),0);
      assert.equal(await has('.sq-account [data-admin]'),false);
      await close();
      offline=false;
      record("unconfirmed session hides admin");
    }
    if (await has('[data-poster="clone"]')) {
      await click('[data-poster="clone"]');
      await p.waitForURL("**/commerce/toolbox/depth-video-clone?choose=1");
      await p.getByText(/深度复刻|分镜复刻|选择复刻方式/).first().waitFor({state:"attached",timeout:20000});
      await snap("video-clone");
      record("campaign poster target");
    }
    for (const [route,selector] of [["/tools?tab=text","[data-page=tools]"],["/help","main"]]) {
      await p.goto(origin+route,{waitUntil:"domcontentloaded"});
      await get(selector).waitFor();
      await snap(route.slice(1).split("?")[0]);
      record(route);
    }
    if (admin) {
      await p.goto(origin+"/video",{waitUntil:"domcontentloaded"});
      await get('[data-video-model-list] button[data-video-model-id]').waitFor({timeout:25000});
      const model=get('[data-video-model-list] [aria-pressed=true][data-video-model-id]');
      await model.waitFor();
      const modelId=await model.getAttribute("data-video-model-id");
      report.video=[];
      for (const width of [1440,1280,1279,1080,1024,1000,999,900,768,1080]) {
        await p.setViewportSize({width,height:900});
        await p.waitForTimeout(260);
        const metrics=await p.evaluate(()=>{
          const q=s=>document.querySelector(s), rect=s=>q(s).getBoundingClientRect();
          const header=q(".sub-page-actions"), list=rect("[data-video-model-list]"), pane=rect("[data-video-task-pane]");
          const tasks=Array.from(document.querySelectorAll('[data-video-task-pane] [data-task-state]'));
          const first=tasks[0]?.getBoundingClientRect();
          const clips=[header,q("[data-video-toolbar]"),q("[data-video-task-pane]"),...tasks].filter(el=>el && el.scrollWidth>el.clientWidth+2).length;
          const controls=[...header.querySelectorAll("button")].map(el=>el.getBoundingClientRect());
          return {width:innerWidth,clips,right:Math.round(controls.at(-1).right),headerScroll:header.scrollWidth-header.clientWidth,
            columns:tasks.filter(t=>Math.abs(t.getBoundingClientRect().top-first.top)<2).length,
            cardWidth:Math.round(first?.width||0),top:Math.round(first?.top||0),listHeight:Math.round(list.height),
            editorWidth:Math.round(pane.width), sideBySide:list.right<=pane.left+1, pageOverflow:document.documentElement.scrollWidth>innerWidth};
        });
        report.video.push(metrics);
        if([1440,1080,900,768].includes(width)) await snap("video-"+width);
        assert.ok(metrics.right<=width && !metrics.pageOverflow && metrics.headerScroll<=2 && !metrics.clips,JSON.stringify(metrics));
        assert.equal(metrics.sideBySide,width>=1000);
        assert.ok(metrics.top>0 && metrics.top<500 && metrics.cardWidth>=320,JSON.stringify(metrics));
        if(width<1000) assert.ok(metrics.listHeight<90);
        if(width===900){
          await click("[data-video-model-trigger]");
          await model.waitFor();
          await snap("video-chooser");
          await p.keyboard.press("Escape");
          await model.waitFor({state:"hidden"});
          assert.ok(await get("[data-video-model-trigger]").evaluate(el=>el===document.activeElement));
        }
        assert.equal(await model.getAttribute("data-video-model-id"),modelId);
      }
      await p.getByRole("button",{name:"整理卡片"}).click();
      await get('[aria-label="整理卡片"]').waitFor();
      await snap("video-organize");
      await p.getByRole("button",{name:"清空卡片内容",exact:true}).click();
      await get('[role="alertdialog"]').waitFor();
      await p.keyboard.press("Escape");
      await get('[role="alertdialog"]').waitFor({state:"hidden"});
      await click('.sq-apps [data-nav-key="marketplace"]');
      await get(".sq-heading").waitFor({timeout:20000});
      record("video workbench adaptive panes, menu, confirmation and gallery return");
    }
    assert.deepEqual(report.errors,[]);
  } catch (error) {
    await snap("failure").catch(()=>{});
    throw error;
  } finally {
    await fs.writeFile(path.join(dir,"report.json"),JSON.stringify(report,null,2));
    await browser.close();
  }
}
