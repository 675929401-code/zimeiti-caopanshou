// Run with scripts/with-local-admin-session.mjs. Default mode never creates a job.
// Paid mode only accepts a named synthetic case. Never submit a video quote.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';

const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.ok(token&&user);
const tests={
  spoken:{target:'ecommerce-spoken-selling',requests:[
    '给桌面小物容易散乱的上班族，介绍图中的蓝色收纳盒。先看桌上散落的两支笔，再把笔放入盒中，最后展示整理好的桌面。用中文短句口播。不加品牌、价格、尺寸、字幕或性能承诺。分三镜。',
    '只改最后一镜，最后的画面停在蓝盒旁摊开的笔记本上，保持同一配音，其他镜头、时间和商品都不变。']},
  demo:{target:'ecommerce-function-demo',requests:['蓝色收纳盒放在浅色桌面上，手把两支笔放进盒内，松手后俯拍盒子里的笔。全程静音，不露脸，无字幕，不添加价格、品牌和功效。']},
  photo:{target:'brand-product-showcase',requests:['']},
  offer:{target:'local-store-group-buy-conversion',requests:['窗边收纳体验店的团购课，请先核对当前还缺的套餐条件，缺少价格和有效期时只提问，不要编造。']},
};
const mode=process.env.COMMERCE_DIRECTOR_TRIAL||'';
assert.ok(!mode||Object.hasOwn(tests,mode));
const trial=tests[mode];
const folder='.codex-evidence/commerce-journey-'+Date.now();
await mkdir(folder,{recursive:true});
const info={mode:mode||'free',cases:[],errors:[],blocked:[],submitted:0,reserved:0,cancelledVideos:0};
const save=()=>writeFile(folder+'/report.json',JSON.stringify(info,null,2));
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
const director='/api/commerce/director-conversations';
const filename='编导验收-无标签蓝色收纳盒.png';
const file=await sharp({create:{width:800,height:800,channels:3,background:'#f5f6f8'}}).composite([{input:Buffer.from(
  '<svg width="800" height="800"><path fill="#286abe" d="M120 325 330 196 692 275 505 418Z"/><path fill="#174789" d="M146 321 332 211 666 283 499 392Z"/><path fill="#3263ac" d="M330 212 666 283 514 391 330 346Z"/><path fill="#5095dd" d="M120 325 505 418 489 617 142 519Z"/><path fill="#235798" d="M505 418 692 275 667 460 489 617Z"/></svg>')}]).png().toBuffer();
let asset,opened,active,permitted,expected,video,uploadCount=0,allowVideo=false;
const key=s=>s?.sceneTask||s?.skillKey;
const wait=async (pred,ms=16000)=>{
  const end=Date.now()+ms;
  while(Date.now()<end){if(await pred())return;await new Promise(r=>setTimeout(r,135));}
  throw Error('等待页面状态超时');
};
try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
  },{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}});
  assert.ok(auth.ok());
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
    const reject=()=>{info.blocked.push(url.pathname);return route.abort()};
    if(req.method()!=='POST')return reject();
    if(url.pathname==='/api/commerce/assets'&&!uploadCount&&req.postDataBuffer()?.includes(file)){
      uploadCount++;
      const up=await route.fetch({maxRedirects:0});asset=(await up.json()).asset?.id;
      return route.fulfill({response:up});
    }
    if(![director,'/api/commerce/quotes','/api/commerce/jobs'].includes(url.pathname))return reject();
    const body=req.postDataJSON();
    const oneReference=asset&&body.references?.length===1&&body.references[0].id===asset;
    if(url.pathname===director){
      if(!['open','prepare','quote','apply'].includes(body.action))return reject();
      if(body.action!=='open'&&(!oneReference||!active||key(body.settings)!==active.key))return reject();
      if(body.action==='quote'&&body.message!==expected)return reject();
      const up=await route.fetch({maxRedirects:0,timeout:45000});
      const data=await up.json().catch(()=>({}));const q=data.quote;
      if(body.action==='open')opened={key:key(body.settings),status:up.status(),id:body.id,scene:body.settings.sceneTask};
      else{
        if(!up.ok())active.error=String(data.error||'').slice(0,160);
        if(body.action==='prepare')active.prep={status:up.status(),steps:data.preparation?.stages,role:data.preparation?.references?.[0]?.role,audio:body.settings.generateAudio};
        if(body.action==='apply')active.applied={status:up.status(),length:data.application?.script?.length,audio:data.application?.videoSettings?.generateAudio};
        if(body.action==='quote'){
          active.quote={status:up.status(),price:q?.payableTotal,audio:body.settings.generateAudio,duration:body.settings.durationSeconds,held:!!q?.submissionHold};
          if(trial&&active.key===trial.target&&body.id===opened.id&&body.message===trial.requests[info.submitted]&&
             up.status()===201&&q?.id&&q.inputFingerprint&&!q.submissionHold&&Number.isFinite(q.payableTotal)&&
             q.payableTotal>=0&&q.payableTotal<=0.30&&info.reserved+q.payableTotal<=0.60&&q.expiresAt>Date.now()){
            permitted={...q,op:body.operationId,confirmed:false};
          }
        }
      }
      return route.fulfill({response:up});
    }
    if(url.pathname==='/api/commerce/jobs'){
      const q=permitted;
      if(!trial||!q?.confirmed||!q.op||q.expiresAt<=Date.now()||info.submitted>=trial.requests.length||
        body.quoteId!==q.id||body.clientRequestId!==q.op||body.inputFingerprint!==q.inputFingerprint)return reject();
      permitted=null;info.submitted++;info.reserved+=q.payableTotal;
      const up=await route.fetch({maxRedirects:0,timeout:65000});active.submission=up.status();
      return route.fulfill({response:up});
    }
    if(body.kind!=='video')return reject();
    if(url.searchParams.get('estimate')==='1')return route.continue();
    if(!allowVideo||!body.directorApplicationId||!oneReference)return reject();
    const up=await route.fetch({maxRedirects:0});const data=await up.json();
    video={status:up.status(),price:data.quote?.payableTotal,audio:body.generateAudio,duration:body.duration,
      length:body.prompt.length,hasScript:true,held:!!data.quote?.submissionHold,error:data.error?.slice(0,150)};
    active.video=video;
    return route.fulfill({response:up});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(14500);
  page.on('pageerror',e=>info.errors.push(e.name));
  page.on('dialog',async d=>{
    const msg=d.message();
    if(allowVideo&&d.type()==='prompt'&&msg.includes('最高扣款金额'))return d.accept('1');
    if(trial&&permitted&&!permitted.confirmed&&d.type()==='confirm'&&msg.includes('本轮编导')&&msg.includes('¥'+permitted.payableTotal.toFixed(4))){
      permitted.confirmed=true;return d.accept();
    }
    if(msg.includes('生成视频'))info.cancelledVideos++;
    return d.dismiss();
  });
  const panel=page.locator('.ca-director-conversation'),text=page.getByLabel('编导聊天输入',{exact:true});
  const send=page.getByRole('button',{name:'发送编导消息',exact:true});
  await page.goto(origin+'/commerce/toolbox/video-generation?mode=direct',{waitUntil:'domcontentloaded'});
  await page.locator('.ca-slot-upload').first().click();
  await page.locator('.ca-library-dialog input[type=file]').first().setInputFiles({name:filename,mimeType:'image/png',buffer:file});
  await page.locator('.ca-library-confirm').click();await wait(()=>asset);
  const buttons=page.locator('.cs-scenes-nav section button');
  const names=await buttons.locator('b').allTextContents();
  assert.ok(names.length>=48);
  let nextOpen=0;
  for(let i=0;i<names.length;i++){
    // Each free journey makes three writes to the same endpoint. Respect its
    // rolling request budget, including the initial open and manual checks.
    if(!trial){
      await page.waitForTimeout(Math.max(0,nextOpen-Date.now()));
      nextOpen=Date.now()+3500;
    }
    const previous=opened?.id;
    await buttons.nth(i).click();
    await wait(async()=>opened?.id&&opened.id!==previous&&await panel.getAttribute('data-conversation-id')===opened.id);
    assert.equal(opened.status,200);
    if(trial&&opened.key!==trial.target)continue;
    await text.waitFor();
    const prompts=trial?.requests||[i%2?'':'按参考图拍摄一条蓝色收纳盒短片，展示可见外观。'];
    let prior=[];
    for(const [index,prompt] of prompts.entries()){
      expected=prompt;permitted=null;
      active={name:names[i],key:opened.key,index,photoOnly:!prompt,slots:await panel.locator('.ca-director-add').allTextContents()};
      info.cases.push(active);
      if(!trial&&opened.key==='ecommerce-function-demo'){
        await text.fill('全程静音，展示收纳盒');
        const toggle=page.getByRole('button',{name:'配置脚本语言和视频时长'});
        await toggle.click();
        const sound=page.locator('.cs-script-audio input');
        assert.ok(await sound.isDisabled()&&!await sound.isChecked());
        await page.keyboard.press('Escape');
        await text.fill('正常拍摄');await toggle.click();
        assert.ok(await sound.isEnabled()&&await sound.isChecked());
        await sound.uncheck();await sound.check();
        for(const seconds of [4,30,60,90]){
          await page.locator('.cs-script-stops').getByRole('button',{name:seconds+'s',exact:true}).click();
          assert.equal(await page.locator('.cs-script-track input').inputValue(),String(seconds));
        }
        await page.screenshot({path:folder+'/controls.jpg'});
        await page.keyboard.press('Escape');
      }
      await text.fill(prompt);
      await panel.locator('.cs-director-prepare button').click();
      await wait(()=>active.prep);
      if(active.prep.status!==200)throw Error(active.error||'核对失败');
      await panel.locator('.cs-director-prepare [role=status]').waitFor();
      if(!trial&&opened.key==='ecommerce-function-demo')await page.screenshot({path:folder+'/demo.jpg'});
      await send.click();await wait(()=>active.quote,45000);
      if(active.quote.status!==201||active.quote.held)throw Error(active.error||'报价失败');
      if(!trial){
        await panel.locator('.ca-director-service-error').waitFor();
        if(active.key==='ecommerce-function-demo')assert.equal(active.quote.duration,90);
        if(i%8===0)console.log('checked',i+1,names[i]);
        continue;
      }
      await wait(()=>info.submitted>index||!permitted,12000);
      assert.ok(info.submitted>index,'报价未在测试限额内');
      const completed=panel.locator('article[data-business-state=ready],article[data-business-state=needs_input],article[data-status=failed]');
      await wait(async()=>await completed.count()>index,185000);
      const last=completed.last();
      active.state=await last.getAttribute('data-business-state');
      if(active.state!=='ready'){
        active.reason=(await last.innerText()).slice(0,210);
        assert.equal(active.state,'needs_input');break;
      }
      const response=await page.request.get(origin+director+'?id='+opened.id);
      const messages=(await response.json()).conversation.messages;
      const reply=messages.at(-1).business.reply;
      const shots=reply.script.shots;
      active.audio=reply.generateAudio;active.duration=reply.durationSeconds;
      active.shots=shots.map(({start,end,visual,speech,referenceNumbers})=>({start,end,visual,speech,referenceNumbers}));
      active.continuous=shots.every((s,j)=>s.start===(shots[j-1]?.end||0)&&s.end>s.start)&&shots.at(-1).end===reply.durationSeconds;
      active.referencesUsed=shots.some(s=>s.referenceNumbers.includes(1));
      if(index)active.preserved=prior.length===shots.length&&JSON.stringify(prior.slice(0,-1))===JSON.stringify(shots.slice(0,-1))&&prior.at(-1).visual!==shots.at(-1).visual;
      prior=shots;
      await save();
      if(index===prompts.length-1){
        await page.getByText('应用脚本，进入视频制作',{exact:true}).click();
        await page.getByLabel('视频创作要求',{exact:true}).waitFor();
        const generate=page.locator('.ca-generate-row .ca-primary');
        await page.waitForTimeout(1400);
        await wait(()=>generate.isEnabled());
        allowVideo=true;await generate.click();await wait(()=>video&&info.cancelledVideos,32000);allowVideo=false;
        assert.equal(video.status,201);
        assert.equal(video.audio,reply.generateAudio);
        assert.equal(video.length,active.applied.length);
        assert.equal(video.duration,reply.durationSeconds);
      }
      assert.ok(active.continuous&&active.referencesUsed);
      if(index)assert.ok(active.preserved);
    }
    await save();
    if(trial)break;
  }
  if(trial)assert.ok(info.cases.length&&info.submitted===info.cases.length);
  if(!trial){
    assert.equal(info.submitted,0);assert.equal(new Set(info.cases.map(c=>c.key)).size,names.length);
    assert.ok(info.cases.every(c=>c.prep.steps.length>=3&&c.prep.role==='图片'));
    for(const path of ['/commerce','/commerce/toolbox/image-generation']){
      await page.goto(origin+path,{waitUntil:'domcontentloaded'});await page.waitForTimeout(1400);
      assert.ok(await page.locator('button:visible').count()>4);
    }
  }
  assert.deepEqual(info.errors,[]);assert.deepEqual(info.blocked,[]);
  console.log(folder,mode||'free',info.cases.length,info.submitted);
}catch(error){
  info.errors.push(error.message.slice(0,230));
  console.error(folder,active?.name,info.errors);
  process.exitCode=1;
}finally{
  await save();
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
}
