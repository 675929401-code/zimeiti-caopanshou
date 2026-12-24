// Launch with scripts/with-local-admin-session.mjs or scripts/with-local-customer-session.mjs. Exercise the real application
// with synthetic history and an in-memory response stream, never a provider.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

export async function main() {
  const root = "http://127.0.0.1:5000";
  const member = Boolean(process.env.R267_CUSTOMER_TOKEN);
  const token = member ? process.env.R267_CUSTOMER_TOKEN : process.env.LOCAL_NAV_ADMIN_TOKEN;
  assert.ok(token && process.env.LOCAL_NAV_ORIGIN === root);
  const version = await (await fetch(root + "/api/version")).json();
  const dir = path.join(process.env.CHAT_DOCK_EVIDENCE || ".codex-evidence/chat-dock", version.sourceVersion);
  await fs.mkdir(dir, {recursive:true});
  const agentId = "agent-1786843330392-emdjv2";
  const prior = { id:"fixture-dock-recovery", agent_id:agentId, title:"海边小店分镜", last_message:"海边小店分镜", updated_at:new Date().toISOString() };
  const report = {member,version:version.sourceVersion, build:version.buildId, checks:[], measurements:[], errors:[], realWrites:0, providerCalls:0};
  const browser = await chromium.launch({headless:true, channel:"msedge"});
  const context = await browser.newContext({viewport:member?{width:1366,height:768}:{width:1440,height:900},serviceWorkers:"block",locale:"zh-CN"});
  let status = "running", polls = 0;
  const page = await context.newPage();
  page.setDefaultTimeout(14000);
  page.on("pageerror", e=>report.errors.push(e.name));
  const sample = Array.from({length:26},(_,i)=>"**镜头 "+(i+1)+"**　阳光透过树梢，远处的木船慢慢靠岸。").join("\n\n");
  const shot = n=>page.screenshot({path:path.join(dir,n+".png")});
  const check = name=>{report.checks.push(name);console.log("PASS",name)};
  try {
    await page.addInitScript(value=>{
      localStorage.setItem("auth_token",value);
      localStorage.setItem("active_view","marketplace");
      sessionStorage.setItem("entered_app","1");
      sessionStorage.setItem("trial_dialog_dismissed","1");
      const original=window.fetch.bind(window), encoder=new TextEncoder();
      window.dockFixture={count:0};
      window.fetch=async(input,init)=>{
        const url=new URL(input instanceof Request?input.url:String(input),location.href);
        if(url.origin!==location.origin||url.pathname!=="/api/llm"||init?.method!=="POST") return original(input,init);
        if(++window.dockFixture.count!==1) throw Error("unexpected second request");
        const stream=new ReadableStream({start(controller){
          const send=value=>controller.enqueue(encoder.encode("data: "+(typeof value==="string"?value:JSON.stringify(value))+"\n\n"));
          window.dockFixture.append=content=>send({choices:[{delta:{content},finish_reason:null}]});
          window.dockFixture.finish=()=>{send({billing_complete:true});send("[DONE]");controller.close()};
          send({type:"stream_delivery",stream_delivery:"live"});
        }});
        return new Response(stream,{headers:{"content-type":"text/event-stream","cache-control":"no-store"}});
      };
    },token);
    await context.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==root||/^\/api\/(llm|chat|generate|payment)(\/|$)/.test(url.pathname))return route.abort();
      if(!["GET","HEAD"].includes(req.method()))return route.fulfill({json:{success:true,fixtureOnly:true}});
      if(url.pathname==="/api/conversations/history"){
        if(!url.searchParams.has("id"))return route.fulfill({json:{conversations:[prior]}});
        if(url.searchParams.get("id")!==prior.id)return route.fulfill({json:{conversation:{messages:[],replyStatus:null}}});
        polls++;
        const user={id:"fixture-user",role:"user",content:"为海边小店设计一个温暖的开场。"};
        const partial={id:"fixture-partial",role:"assistant",content:sample,agent_id:agentId,error:"[已停止接收。原任务仍在后台处理，未收到完整回复。]"};
        const complete={id:"fixture-final",role:"assistant",content:sample+"\n\n远处的灯塔亮起来了。",agent_id:agentId};
        return route.fulfill({json:{conversation:{...prior,replyStatus:status,messages:[user,status===null?complete:partial]}}});
      }
      return route.continue();
    });
    await page.goto(root+"/?home=library",{waitUntil:"domcontentloaded"});
    const card=page.locator('[data-agent-card-id="'+agentId+'"]');
    await card.waitFor({state:"attached"});
    const close=page.getByRole("button",{name:"关闭系统公告",exact:true}).last();
    if(await close.isVisible())await close.click();
    await card.getByRole("button",{name:/^打开智能体/}).click();
    const skip=page.getByRole("button",{name:"跳过",exact:true});
    await skip.or(page.getByTestId("chat-agent-name")).first().waitFor();
    if(await skip.isVisible())await skip.click();
    const input=page.locator(".chat-input-dock textarea").first();
    const canvas=page.locator(".chat-canvas.chat-scroll");
    const button=page.getByTestId("chat-scroll-to-latest");
    const dots=page.getByTestId("chat-streaming-latest-indicator");
    const bottom=()=>page.waitForFunction(()=>{
      const el=document.querySelector(".chat-canvas");
      return el && el.scrollHeight-el.clientHeight-el.scrollTop<=2;
    });
    const append=async(content,tail)=>{
      await page.evaluate(text=>window.dockFixture.append(text),content);
      await page.waitForFunction(end=>document.querySelector(".render-layer-streaming")?.textContent.includes(end),tail);
      await page.waitForTimeout(180);
    };
    const measure=async(label,away)=>{
      await dots.waitFor({state:"visible",timeout:3500});
      await page.waitForTimeout(200);
      const m=await dots.evaluate(d=>{
        const c=document.querySelector(".chat-composer-rainbow").getBoundingClientRect();
        const jump=document.querySelector(".chat-latest-jump")?.getBoundingClientRect(),r=d.getBoundingClientRect();
        const mid=el=>el.x+el.width/2;
        return {viewport:innerWidth,center:Math.abs(mid(r)-mid(c)),arrow:jump?Math.abs(mid(jump)-mid(c)):null,
          gap:jump?r.top-jump.bottom:null,composerGap:c.top-r.bottom,
          height:r.height,opacity:getComputedStyle(d).opacity,count:d.children.length,
          dockOffset:r.bottom-document.querySelector(".chat-input-dock").getBoundingClientRect().top,
          animated:getComputedStyle(d.firstElementChild).animationName!=="none",
          hit:jump?!!document.elementFromPoint(mid(jump),jump.y+22)?.closest(".chat-latest-jump"):null};
      });
      report.measurements.push({label,...m});
      assert.equal(m.opacity,"1");assert.equal(m.count,3);assert.ok(m.center<=1 && m.composerGap>=5 && m.height>0);
      if(away)assert.ok(m.arrow!==null && m.arrow<=1 && m.gap>=4 && m.hit);
      else assert.equal(m.arrow,null);
      return m;
    };
    const notification=page.locator(".push-notification-reminder");
    const bell=page.getByRole("button",{name:"消息中心",exact:true});
    await input.fill("请给这段海边故事设计镜头。");
    await notification.waitFor({state:"hidden"});
    await bell.waitFor({state:"visible"});
    await shot("composer");
    await page.getByRole("button",{name:"发送消息",exact:true}).click();
    await page.waitForFunction(()=>window.dockFixture.count===1);
    const first=await measure("waiting",false);assert.ok(first.animated);
    await append("清晨的小店刚刚开门。","刚刚开门。");
    await measure("first",false);await shot("first");check("waiting and first words");
    await append("\n\n"+sample+"\n\n海面升起一阵薄雾。","升起一阵薄雾。");
    await bottom();await measure("following",false);await shot("following");check("long answer follows output");
    const rect=await canvas.boundingBox();
    await page.mouse.move(rect.x+rect.width*.66,rect.y+rect.height*.45);
    await page.mouse.wheel(0,-370);
    await button.waitFor();
    const above=await measure("reading",true);
    const y=await canvas.evaluate(el=>el.scrollTop);
    await append("\n\n"+sample.slice(0,250)+"\n\n船上的第一盏灯亮了。","第一盏灯亮了。");
    assert.ok(Math.abs(y-await canvas.evaluate(el=>el.scrollTop))<=2);
    const next=await measure("reading-more",true);
    assert.ok(Math.abs(next.dockOffset-first.dockOffset)<1.5 && next.dockOffset===above.dockOffset);
    await shot("reading");check("manual reading and anchored arrow");
    await button.click();await bottom();await measure("resumed",false);
    await append("\n\n新的旅程开始了。\n\n","新的旅程开始了。");await bottom();
    check("one click resumes following");
    const lines=Array.from({length:50},(_,index)=>"片段 "+(index+1)+"  海水缓缓没过岸边的石阶。").join("\n");
    await append("\n\n\x60\x60\x60text\n"+lines+"\n","片段 50");
    const block=page.locator(".render-layer-streaming [data-streaming-code] .code-block-pre").last();
    await block.waitFor();await bottom();
    const atCodeEnd=()=>block.evaluate(el=>el.scrollHeight>el.clientHeight && el.scrollHeight-el.clientHeight-el.scrollTop<=2);
    assert.ok(await atCodeEnd());
    await block.evaluate(el=>el.scrollTop=30);await button.waitFor();
    await append("片段 51  渔船刚好经过。\n","片段 51");
    assert.ok(Math.abs(await block.evaluate(el=>el.scrollTop)-30)<=2);
    await measure("code-reading",true);await button.click();await button.waitFor({state:"hidden"});
    await bottom();await page.waitForTimeout(100);assert.ok(await atCodeEnd());
    await append("\x60\x60\x60\n\n天光渐亮。","天光渐亮。");await bottom();
    check("capped code view follows and respects manual reading");
    await page.setViewportSize({width:980,height:670});
    await input.fill("下一段\n换一个视角\n请保留灯塔\n和船只\n试试远景\n最后是特写");
    await page.emulateMedia({reducedMotion:"reduce"});
    await bottom();const narrow=await measure("narrow",false);assert.ok(!narrow.animated);
    await shot("narrow");check("multiline draft, resize and reduced motion");
    await canvas.evaluate(el=>el.scrollTop=30);
    await button.waitFor();await measure("narrow-reading",true);
    await page.evaluate(()=>window.dockFixture.finish());
    await page.getByTestId("chat-output-status").filter({hasText:"已完成"}).last().waitFor();
    await dots.waitFor({state:"hidden"});await button.waitFor();await shot("finished");
    await button.focus();await page.keyboard.press("Enter");await bottom();await button.waitFor({state:"hidden"});
    assert.ok((await input.inputValue()).includes("最后是特写"));check("completion, keyboard return, draft preserved");
    await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:"no-preference"});
    await page.locator('[data-nav-key="marketplace"]').click();
    const historical=page.getByRole("button",{name:new RegExp("^打开对话："+prior.title)});
    await historical.waitFor();await page.waitForTimeout(350);
    report.galleryReminder=await notification.isVisible();
    await historical.click();
    await page.locator(".chat-reply-progress").filter({hasText:"后台生成"}).waitFor();
    await bottom();await measure("background",false);
    assert.equal(await page.getByTestId("chat-message-status").count(),0);
    assert.ok((await page.locator(".chat-reply-progress").innerText()).includes("已停止实时接收"));
    await notification.waitFor({state:"hidden"});await bell.waitFor({state:"visible"});
    await shot("background");check("unobstructed composer and notification center");
    await canvas.evaluate(el=>el.scrollTop=80);await button.waitFor();await measure("background-reading",true);
    await button.click();await bottom();
    status="unavailable";await page.locator(".chat-reply-progress").filter({hasText:"重新查询"}).waitFor();
    await dots.waitFor({state:"hidden"});check("server running vs unavailable");
    status=null;await page.getByText("远处的灯塔亮起来了。",{exact:false}).last().waitFor();
    await page.locator(".chat-reply-progress").waitFor({state:"hidden"});
    await dots.waitFor({state:"hidden"});await bottom();assert.ok(polls>=3);
    assert.equal(await page.evaluate(()=>window.dockFixture.count),1);
    assert.deepEqual(report.errors,[]);check("completed history refresh without resubmission");
    report.passed=true;
  }catch(error){
    await shot("failed").catch(()=>{});
    report.failure=error.message.split("\n")[0].slice(0,200);throw error;
  }finally{
    await fs.writeFile(path.join(dir,"dock.json"),JSON.stringify(report,null,2));
    await browser.close();
  }
}
