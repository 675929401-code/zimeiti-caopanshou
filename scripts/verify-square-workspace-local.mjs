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
  let walletReadback;
  let walletOffline=false;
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
      if (walletOffline && url.pathname==="/api/credits") return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    p.on("pageerror",e=>report.errors.push(e.name));
    p.on("response",r=>{
      const path=new URL(r.url()).pathname;
      if (!offline && path==="/api/credits" && r.ok() && new URL(r.url()).searchParams.get("include_transactions")==="0") {
        walletReadback=r.json().then(({cashBalance,credits})=>({cashBalance,credits})).catch(()=>null);
      }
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
    await p.waitForFunction(()=>document.querySelector(".sq-balance b")?.textContent.startsWith("¥"));
    const wallet=await walletReadback;
    assert.ok(wallet && Number.isFinite(wallet.credits) && Number.isFinite(wallet.cashBalance),"Authenticated wallet unavailable");
    const cash="¥"+wallet.cashBalance.toFixed(2);
    const checkWallet=async full=>{
      const area=role.locator(".sq-wallet");
      assert.ok(await area.isVisible());
      assert.ok((await area.locator(full ? ".sq-balance b" : ".sq-balance").textContent())===cash,"Cash must match wallet");
      assert.equal(await area.locator(".sq-points").count(),full ? 1 : 0);
      if (full) {
        assert.ok(await area.locator(".sq-points").isVisible());
        assert.ok((await area.locator(".sq-points b").textContent())===wallet.credits.toLocaleString("zh-CN"),"Points must match wallet");
      }
    };
    assert.equal(await get(".sq-account strong").isVisible(),true);
    assert.equal(await get(".sq-account [data-slot=avatar]").isVisible(),true);
    const edge=get(".sq-edge");
    const dock=get(".sq-history-dock");
    const assertMode=async mode=>{
      assert.equal(await get(".sq-apps").getAttribute("data-rail-mode"), mode);
      assert.equal(await p.locator(".sq-rail-heading").count(),mode==="full" ? 1 : 0);
      await checkWallet(mode==="full");
      assert.equal(await p.locator(".sq-mode,.sq-history-heading button").count(),0);
    };
    await assertMode("full");
    const railGeometry = await get(".sq-apps").evaluate(rail => {
      const middle = el => {const r=el.getBoundingClientRect();return r.left+r.width/2};
      const errors=[];
      const home=rail.querySelector('[data-nav-key="marketplace"]');
      const heading=rail.querySelector(".sq-rail-heading");
      if (heading?.textContent!=="工作台" || heading.closest("button,a") || Math.abs(middle(heading)-middle(rail))>1) errors.push("section heading");
      if (!home?.matches('button[aria-current="page"]') || getComputedStyle(home).cursor!=="pointer" || !home.querySelector("svg")?.getBoundingClientRect().width) errors.push("gallery button");
      if (home) {
        const row=home.closest(".sq-app-row");
        const marker=row.querySelector(".sq-highlight")?.getBoundingClientRect();
        if (!marker || marker.width<2 || marker.width>4 || marker.height<12) errors.push("current page marker");
        if (home.getBoundingClientRect().width<row.getBoundingClientRect().width-1) errors.push("gallery hit area");
        for (const el of [row,home]) {
          const style=getComputedStyle(el);
          if (style.backgroundColor!=="rgba(0, 0, 0, 0)" || style.backgroundImage!=="none") errors.push("gallery fill");
        }
      }
      for (const row of rail.querySelectorAll(".sq-app-row")) {
        const label=row.querySelector("[data-nav-key] span");
        if (document.documentElement.dataset.mode==="light" && getComputedStyle(label).color!=="rgb(25, 25, 25)") errors.push("title");
        if (home && Math.abs(label.getBoundingClientRect().left-home.querySelector("span").getBoundingClientRect().left)>1) errors.push("menu text alignment");
        const group=row.nextElementSibling;
        if (!group?.matches(".sq-group:not([inert])")) continue;
        const box=group.querySelector(".sq-sub"),cells=box.querySelectorAll("button:not(.sq-all)");
        const icons=row.querySelectorAll("svg");
        if (icons.length===2 && Math.abs(middle(icons[0])+middle(icons[1])-2*middle(row))>1) errors.push("icons");
        if (Math.abs(box.getBoundingClientRect().width-row.getBoundingClientRect().width)>1) errors.push("group");
        if (cells.length>=2 && Math.abs(middle(cells[0])+middle(cells[1])-2*middle(row))>1) errors.push("columns");
        if (document.documentElement.dataset.mode==="light" && [...cells].some(el=>getComputedStyle(el).color!=="rgb(25, 25, 25)")) errors.push("links");
      }
      return errors;
    });
    assert.deepEqual(railGeometry, []);
    record("workspace heading, actionable gallery row, wallet readback and symmetric menu groups");
    const verifyChat=async()=>{
      await assertMode("compact");
      await role.click();
      await p.getByTestId("sidebar-account-menu").waitFor();
      await p.waitForTimeout(260);
      const box=await p.getByTestId("sidebar-account-menu").boundingBox(), trigger=await role.boundingBox();
      assert.ok(box.x>=trigger.x+trigger.width);
      await close();
      for (const width of [1280,1920,2560,960,1440]) {
        await p.setViewportSize({width,height:900});
        await p.waitForTimeout(280);
        await assertMode("compact");
        if (width<1100) {
          await edge.focus();
          await edge.press("Enter");
          await dock.waitFor();
          await p.keyboard.press("Escape");
          await dock.waitFor({state:"hidden"});
          assert.equal(await edge.evaluate(el=>el===document.activeElement),true);
        } else {
          await dock.waitFor();
          assert.equal(await edge.count(),0);
        }
        const gaps=await p.evaluate(()=>{
          // Start at the painted edge, not the wider hover target or a potentially offset stage.
          const rect=selector=>document.querySelector(selector).getBoundingClientRect();
          const left=(document.querySelector(".sq-edge-shape") || document.querySelector(".sq-history-dock")).getBoundingClientRect().right;
          const right=document.documentElement.clientWidth;
          const avatar=rect('[data-testid="chat-agent-avatar"]'), credits=rect(".chat-stage-header > div:last-child");
          return [".chat-content-rail",".chat-composer-rail"].map(selector=>{
            const r=rect(selector);
            return {selector, left:r.left-left, right:right-r.right, width:r.width,
              headerOffset:Math.max(Math.abs(avatar.left-r.left),Math.abs(credits.right-r.right))};
          });
        });
        const flow=await p.evaluate(()=>{
          const find=selector=>document.querySelector(selector);
          const textLeft=el=>el.getBoundingClientRect().left+parseFloat(getComputedStyle(el).paddingLeft);
          const rail=find(".chat-content-rail"), canvas=find(".chat-canvas"), box=find(".chat-composer-rainbow");
          const overlap=canvas.getBoundingClientRect().bottom-box.getBoundingClientRect().top;
          const inset=textLeft(box.querySelector("textarea"))-rail.getBoundingClientRect().left;
          const cards=Array.from(rail.querySelectorAll(".chat-message-bubble-assistant .render-layer > .code-block-plaintext"))
            .filter(card=>card.clientWidth && card.querySelector(".code-block-pre > code"))
            .map(card=>Math.abs(textLeft(card.querySelector(".code-block-header"))-textLeft(card.querySelector(".code-block-pre > code"))));
          const composer=box.getBoundingClientRect();
          const edgeDeltas=[rail,...rail.querySelectorAll(".chat-message-bubble-assistant .render-layer > .code-block-wrapper")]
            .filter(el=>el.clientWidth).map(el=>{
              const bounds=el.getBoundingClientRect();
              return [bounds.left-composer.left, bounds.right-composer.right];
            });
          return {overlap, inset, cards, edgeDeltas, endGap:parseFloat(getComputedStyle(rail).paddingBottom)-overlap,
            notice:!!find(".chat-composer-rail > :not([role=dialog]) ~ .chat-composer-rainbow"),
            blur:getComputedStyle(box).backdropFilter, mask:getComputedStyle(canvas).maskImage};
        });
        assert.ok(flow.notice || (flow.overlap>=35 && flow.overlap<=57 && Math.abs(flow.endGap-12)<=1 &&
          flow.blur.includes("blur(") && flow.mask!=="none"), JSON.stringify({width,flow}));
        assert.ok(Math.abs(flow.inset-16)<=1 && flow.cards.every(delta=>delta<=1), JSON.stringify({width,flow}));
        const proseEdges=await p.evaluate(()=>Array.from(document.querySelectorAll(
          ".chat-message-bubble-assistant .markdown-body .render-layer > :is(p,h1,h2,h3,h4,h5,h6)"
        )).filter(el=>el.clientWidth && el.parentElement.querySelector(":scope > .code-block-wrapper"))
          .map(el=>{
            const prose=el.getBoundingClientRect(), frame=el.parentElement.querySelector(":scope > .code-block-wrapper").getBoundingClientRect();
            return [prose.left-frame.left,frame.right-prose.right];
          }));
        for (const [start,end] of proseEdges) {
          assert.ok(start>=11.9 && start<=16.1 && Math.abs(start-end)<1, JSON.stringify({width,start,end}));
        }
        const [output,input]=gaps;
        assert.ok(output.headerOffset <= 1 && ["left","right","width"].every(key=>Math.abs(output[key]-input[key])<=0.5)
          && flow.edgeDeltas.length && flow.edgeDeltas.flat().every(delta=>Math.abs(delta)<=0.5),
          JSON.stringify({width,output,input,edges:flow.edgeDeltas}));
        (report.chatEdges??=[]).push({width,output:output.width,input:input.width,edges:flow.edgeDeltas});
        for (const g of gaps) {
          const shift = (g.right - g.left) / 2;
          const aligned = width === 2560 ? Math.abs(shift - 64) <= 1 :
            width === 1920 ? shift > 18 && shift < 35 : Math.abs(shift) <= 1;
          assert.ok(g.width > 0 && g.left >= 18 && aligned, JSON.stringify({width,g}));
        }
      }
      // A transient collapse while measuring an expanded draft can look like a
      // manual scroll up and leave the newest actions underneath the composer.
      const draft=get(".chat-composer-rainbow textarea");
      const original=await draft.inputValue();
      const transcript=get(".chat-canvas");
      if (await draft.isEditable() && !await get(".chat-latest-jump").isVisible()) {
        try {
          await draft.fill("多行草稿检查，不发送。\n".repeat(18));
          const expand=get('.chat-composer-rainbow [aria-label="展开输入框"]');
          await expand.waitFor();
          await p.waitForTimeout(320);
          const normalHeight=await draft.evaluate(el=>el.clientHeight);
          await expand.click();
          await p.waitForTimeout(420);
          assert.ok(await draft.evaluate(el=>el.clientHeight)>normalHeight, "draft expands");
          assert.ok(await transcript.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<=2),
            "expanding a draft must not detach the reader from the latest reply");
          await click('.chat-composer-rainbow [aria-label="收起输入框"]');
        } finally {
          await draft.fill(original);
          await draft.blur();
        }
      }
      record("compact account, responsive history, aligned messages and floating composer clearance");
    };
    const gallery=get('.sq-apps [data-nav-key="marketplace"]');
    assert.ok(await edge.isVisible() && !await dock.isVisible(),"First visit starts collapsed");
    assert.equal(await dock.locator(".sidebar-conv-item").count(),0,"An untouched gallery must not build the hidden history list");
    await snap("gallery");
    await edge.hover();
    await get(".sq-history-dock[data-open]").waitFor();
    await p.waitForTimeout(350);
    const edgeBox=await edge.boundingBox();
    // Click where the pointer stopped, without moving it to a second control.
    await p.mouse.click(edgeBox.x+edgeBox.width/2,edgeBox.y+edgeBox.height/2);
    assert.ok(await dock.isVisible());
    assert.equal(await dock.locator(".sq-history-heading button").count(),0);
    await p.mouse.move(800,45);
    await dock.waitFor({state:"hidden"});
    assert.equal(await edge.textContent(),"对话历史");
    assert.ok(edgeBox.height>=160 && edgeBox.y<225);
    record("expanded rail by default and temporary gallery history");
    await role.click();
    await p.getByTestId("sidebar-account-menu").waitFor();
    if (admin) { await p.waitForTimeout(350); await adminEntry.waitFor(); }
    assert.equal(await adminEntry.count(),admin?1:0);
    assert.equal(await has('.sq-user-info [data-admin]'), admin);
    assert.equal(await has('.sq-top [href*="admin"],[data-nav-key="admin"]'),false);
    await p.waitForTimeout(260);
    const menuBox=await p.getByTestId("sidebar-account-menu").boundingBox(), triggerBox=await role.boundingBox();
    assert.ok(menuBox.y>=0 && menuBox.y+menuBox.height<=triggerBox.y);
    assert.ok(Math.abs(menuBox.x+menuBox.width/2-triggerBox.x-triggerBox.width/2)<2);
    await snap("account");
    await close();
    record("expanded account scope and placement");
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
        const nav=rect(".sq-apps"), tab=rect(".sq-edge");
        const amounts=document.querySelectorAll(".sq-wallet > span");
        const name=document.querySelector(".sq-account strong");
        return { balanceClipped:[...amounts].some(el=>{
            const box=el.getBoundingClientRect();
            return el.scrollWidth>el.clientWidth+1 || box.right>account.right || box.bottom>account.bottom || box.top<account.top;
          }),
          shortNameClipped:!!name && name.textContent.trim().length<=3 && name.scrollWidth>name.clientWidth+1,
          accountRight:account.right,navRight:nav.right,navEnd:nav.bottom,accountTop:account.top,historyWidth:history.width,tabLeft:tab.left,
          continuous:style(".sidebar-shell").backgroundColor===style(".marketplace-scroll")?.backgroundColor,
          noHeaderWash:getComputedStyle(document.querySelector(".sidebar-shell"),"::before").content==="none",
          tabHeight:tab.height,
          columns:style(".marketplace-agent-grid")?.gridTemplateColumns.split(" ").length,
          historyTop:tab.top, bottom:account.bottom, accountLeft:account.left, historyRight:history.right,
          leftGap:first && first.left-history.right,rightGap:first && innerWidth-first.right, right:last.right,
          titleSize:style(".marketplace-agent-title")?.fontSize, description:style(".marketplace-agent-description")?.color,
          pageOverflow:document.documentElement.scrollWidth>innerWidth, navOverflow:document.querySelector(".sq-top").scrollWidth>innerWidth };
      });
      report.sizes.push({width,expanded,...data});
      assert.equal(data.pageOverflow||data.navOverflow,false);
      if(expanded) assert.ok(!data.balanceClipped && !data.shortNameClipped,"Expanded account text clipped at "+width);
      assert.ok(Math.abs(data.bottom-900)<2 && Math.abs(data.accountLeft)<2);
      assert.ok(Math.abs(data.accountRight-data.navRight)<1 && Math.abs(data.navEnd-data.accountTop)<1);
      assert.equal(data.historyWidth,0);
      assert.ok(Math.abs(data.tabLeft-data.navRight)<1 && data.tabHeight>=160 && data.noHeaderWash);
      if(data.leftGap) assert.ok(data.continuous);
      if (data.leftGap) assert.ok(Math.abs(data.leftGap-data.rightGap)<20);
      if (width===1440 && data.columns) assert.equal(data.columns,4);
      if (data.columns) assert.ok(data.columns<=4);
      if (width===1920 && data.columns) assert.equal(data.columns,4);
    };
    for (const w of [1440,1920,1024,1366,1440]) {
      await styles(w,true);
      if ([1024,1440].includes(w)) await snap("expanded-"+w);
    }
    assert.equal(report.sizes[0].historyTop,report.sizes[4].historyTop);
    await assertMode("full");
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
    const historyScroller=dock.locator(".sidebar-scroll");
    const offset=await historyScroller.evaluate(el=>{ el.scrollTop=180; return el.scrollTop; });
    await p.mouse.move(790,440);
    await p.waitForTimeout(90);
    assert.ok(await dock.isVisible());
    await dock.waitFor({state:"hidden"});
    if(originBox)assert.deepEqual(await anchor.boundingBox(),originBox);
    await p.mouse.move(point.x+point.width/2,middle);
    await get(".sq-history-dock[data-open]").waitFor();
    assert.equal(await dock.locator(".sq-history-heading button").count(),0);
    assert.equal(await historyScroller.evaluate(el=>el.scrollTop),offset,"Preview lost its scroll position");
    await historyScroller.evaluate(el=>el.scrollTop=0);
    assert.equal(await p.locator('[aria-label="固定对话历史"]').count(),0);
    await p.keyboard.press("Escape");
    await dock.waitFor({state:"hidden"});
    assert.equal(await p.locator(".sq-top .sq-mode").count(),0);
    await p.emulateMedia({ reducedMotion:"reduce" });
    assert.equal(await dock.evaluate(el=>getComputedStyle(el).transitionDuration),"0s");
    await edge.press("Enter");
    await p.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="搜索对话历史");
    await p.keyboard.press("Escape");
    await dock.waitFor({state:"hidden"});
    assert.ok(await edge.evaluate(el=>document.activeElement===el));
    await p.emulateMedia({ reducedMotion:"no-preference" });
    record("temporary preview, keyboard, reduced motion and stable content");
    for (const width of [900,768,1024]) {
      await p.setViewportSize({width,height:820});
      await p.waitForTimeout(300);
      assert.equal(await get(".sq-top").isVisible(),true);
      assert.equal(await get(".sq-edge").isVisible(),true);
      assert.ok(await get(".sq-top").evaluate(el=>el.scrollWidth<=innerWidth));
      if (canBrowse) assert.ok(await get(".marketplace-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (width===768) await snap("narrow-square");
    }
    record("temporary history across window sizes");
    await p.setViewportSize({width:1366,height:768});
    await snap("short-screen");
    await p.setViewportSize({width:1440,height:900});
    record("independent side panes and breakpoints");
    if (await has('.sq-apps [data-nav-key="toolbox"]')) {
      const tools=p.locator('.sq-app:has([data-nav-key="toolbox"]) .sq-group .sq-sub button:visible');
      assert.equal(await tools.count(),4);
      record("expanded tool group");
      await p.mouse.move(800,40);
      await dock.waitFor({state:"hidden"});
    }
    if (canBrowse) {
      const scroller=get(".marketplace-scroll");
      const tile=cards.filter({has:p.locator('.agent-card-hover:not([aria-disabled=true])')}).first();
      await p.mouse.move(8,8);
      await tile.scrollIntoViewIfNeeded();
      await p.waitForFunction(()=>!document.querySelector(".marketplace-scroll[data-browsing]"));
      const tileState=()=>tile.evaluate(el=>{
        const box=el.getBoundingClientRect(),style=getComputedStyle(el);
        return {top:box.top,width:box.width,scale:style.scale,shadow:style.boxShadow,transition:style.transitionProperty,
          edge:getComputedStyle(el.querySelector(".agent-card-hover")).borderTopColor,
          row:el.nextElementSibling?.offsetTop,scroll:el.closest(".marketplace-scroll").scrollTop};
      });
      await p.waitForTimeout(250);
      const rest=await tileState();
      await tile.hover();
      await p.waitForTimeout(260);
      const raised=await tileState();
      assert.ok(raised.top<rest.top-1 && raised.width>rest.width && raised.shadow!==rest.shadow &&
        raised.edge===rest.edge && raised.transition.includes("scale") && raised.row===rest.row &&
        raised.scroll===rest.scroll,JSON.stringify({rest,raised}));
      await snap("card-hover");
      await p.mouse.move(8,8);
      await p.waitForTimeout(260);
      const back=await tileState();
      assert.ok(Math.abs(back.top-rest.top)<.5 && Math.abs(back.width-rest.width)<.5 && back.shadow===rest.shadow);
      await p.emulateMedia({reducedMotion:"reduce"});
      await tile.hover();
      await p.waitForTimeout(260);
      const reduced=await tileState();
      assert.ok(Math.abs(reduced.top-rest.top)<.5 && Math.abs(reduced.width-rest.width)<.5,"Reduced motion must keep the card still");
      report.cardMotion={rest,raised,back,reduced};
      await p.mouse.move(8,8);
      await p.emulateMedia({reducedMotion:"no-preference"});
      record("gallery card lift, return, stable border and reduced motion");
      if(await scroller.evaluate(el=>el.scrollHeight-el.clientHeight>500)) {
        const fullHeight=await scroller.evaluate(el=>el.scrollHeight);
        await scroller.evaluate(el=>el.scrollTop=el.scrollHeight);
        await p.waitForTimeout(250);
        assert.ok(Math.abs((await scroller.evaluate(el=>el.scrollHeight))-fullHeight)<=1,"Offscreen rows changed the scroll range");
        const tail=cards.last().locator(".agent-card-hover");
        assert.ok(await tail.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return r.height>=121 && r.bottom<=innerHeight && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }),"Last card must render and accept input at the end of the list");
        record("stable scroll range and interactive last card");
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
        if(width===1920) {
          await snap("wide-cards");
          const range=await scroller.evaluate(el=>el.scrollHeight-el.clientHeight);
          if(range>500) {
            // Offscreen rows becoming visible must not drag a wheel scroll back from the end.
            await p.mouse.move(width*.68,610);
            await p.mouse.wheel(0,range+500);
            await p.waitForFunction(()=>{
              const el=document.querySelector(".marketplace-scroll");
              return el.scrollTop>=el.scrollHeight-el.clientHeight-8;
            });
            await p.waitForTimeout(360);
            assert.ok(await scroller.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<=1),
              "The grid moved away from the bottom after revealing the last rows");
            await scroller.evaluate(el=>el.scrollTop=0);
            await p.waitForTimeout(150);
            record("wide gallery wheel scroll stays at the bottom");
          }
        }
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
        await gallery.press("Enter");
        await p.waitForFunction(()=>document.querySelector('[aria-label="搜索智能体"]')?.value==="");
        await get('[aria-label="搜索智能体"]').fill(label);
        await gallery.click();
        await p.waitForFunction(()=>document.querySelector('[aria-label="搜索智能体"]')?.value==="");
        record("catalog search and gallery reset by keyboard and click");
      }
      await edge.hover();
      await dock.waitFor();
      await dock.hover();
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
        await verifyChat();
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
        await p.mouse.move(800,45);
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
          await dock.waitFor();
          await assertMode("compact");
          assert.equal(await edge.count(),0);
          return true;
        };
        if (await enterChat()) {
          await snap("chat-auto-open");
          await verifyChat();
          await gallery.click();
          await get(".sq-heading").waitFor();
          await edge.waitFor();
          assert.ok(await enterChat());
          await gallery.click();
          await get(".sq-heading").waitFor();
          await edge.waitFor();
          await dock.waitFor({state:"hidden"});
          await assertMode("full");
          record("chat opens on each entry and gallery returns to full mode");
        }
      }
    }
    await p.evaluate(()=>{document.documentElement.dataset.theme="lattice"; document.documentElement.dataset.mode="dark";});
    await p.waitForTimeout(350);
    await snap("dark");
    await assertMode("full");
    walletOffline=true;
    await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await p.waitForFunction(()=>[".sq-balance b",".sq-points b"].every(s=>document.querySelector(s)?.textContent==="—"));
    walletOffline=false;
    await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await p.waitForFunction(()=>document.querySelector(".sq-balance b")?.textContent.startsWith("¥"));
    await checkWallet(true);
    record("failed wallet hides both amounts, refocus restores signed-in balances");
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
      if (route.startsWith("/tools")) {
        await p.waitForFunction(()=>document.querySelector(".sq-account[data-rail] .sq-balance")?.textContent.startsWith("¥"));
        await checkWallet(false);
      }
      await snap(route.slice(1).split("?")[0]);
      record(route);
    }
    if (admin) {
      await p.goto(origin+"/video",{waitUntil:"domcontentloaded"});
      await get('[data-video-model-list] button[data-video-model-id]').waitFor({timeout:25000});
      const model=get('[data-video-model-list] [aria-pressed=true][data-video-model-id]');
      await model.waitFor();
      const modelId=await model.getAttribute("data-video-model-id");
      // Editing the prompt must not remount, scroll, or reselect the model catalog.
      const prompt = get("[data-video-task-pane] textarea:visible");
      const before = await prompt.inputValue();
      const originalTextNode = await prompt.evaluate(input => {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        return input.textContent;
      });
      const listItem = await model.elementHandle();
      const rate = await model.locator(".tabular-nums").innerText();
      const top = await model.evaluate(el => el.parentElement.parentElement.scrollTop);
      await prompt.pressSequentially("测试连续输入", {delay: 28});
      assert.ok((await prompt.inputValue()) === before + "测试连续输入");
      assert.ok((await prompt.evaluate(input => input.textContent)) === originalTextNode,
        "Typing must not rewrite the textarea text node and invalidate ancestor styles");
      assert.ok(await listItem.evaluate(el => el.isConnected && el.getAttribute("aria-pressed") === "true"));
      assert.equal(await model.getAttribute("data-video-model-id"), modelId);
      assert.equal(await model.locator(".tabular-nums").innerText(), rate);
      assert.equal(await model.evaluate(el => el.parentElement.parentElement.scrollTop), top);
      await prompt.fill(before);
      await listItem.dispose();
      record("prompt editing keeps the model, rate and list position");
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
