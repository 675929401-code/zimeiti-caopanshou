// The default path creates local quotes and an isolated non-personal test asset only.
// A single text-only director request requires an explicit environment switch,
// an exact match to the approved input, and a server quote within the cap.
import sharp from 'sharp';
import assert from 'node:assert/strict';
import {writeFile, mkdir} from 'node:fs/promises';
import { chromium } from 'playwright';

const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || '{}').user;
assert.ok(token && user);
const folder='.codex-evidence/commerce-member-paths-'+Date.now();
await mkdir(folder,{recursive:true});
const report={folder,errors:[],pages:[],blocked:[],cases:[],quotes:[],director:[],submitted:0,confirmations:[],sceneRoutes:[],simulatedOpens:0};
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
try {
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('auth_token',token);
    localStorage.setItem('auth_user',JSON.stringify(user));
    sessionStorage.setItem('entered_app','1');
  },{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}});
  assert.ok(auth.ok());
  const directorOnly=process.env.COMMERCE_TEST_DIRECTOR_ONLY==='yes';
  const paid=process.env.COMMERCE_TEST_ONE_TEXT==='yes';
  const textCap=Math.min(1,Number(process.env.COMMERCE_TEST_TEXT_CAP??1));
  const brief='白瓷马克杯，窗边晨光里，先展示杯身，再转动杯柄，最后放回木桌。全程无人物、无字幕，不添加品牌、价格和功效。';
  const video='/commerce/toolbox/video-generation',director='/api/commerce/director-conversations';
  let quotedDraft,quotedAudio,productText;
  let quote,productProbe=false,allowQuote=false,allowUpload=false,simulateOpens=false,delayQuote=false,uploadCount=0;
  const patient=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
    if(req.method()==='POST'){
      if(url.pathname==='/api/commerce/assets'&&allowUpload&&++uploadCount===1)return route.continue();
      if(url.pathname===director){
        const body=req.postDataJSON();
        if(simulateOpens&&body.action==='open'){
          report.simulatedOpens++;
          report.sceneRoutes.push({skill:body.settings.skillKey,scene:body.settings.sceneTask});
          return route.fulfill({json:{conversation:{id:body.id,settings:body.settings,messages:[],createdAt:Date.now(),updatedAt:Date.now(),activeJobId:null,latestScriptMessageId:null,hasMore:false,nextCursor:null}}});
        }
        if(['open','prepare','apply','quote'].includes(body.action)&&!simulateOpens){
          if(body.action==='quote'&&(body.message!==brief||body.references.length||body.settings.sceneTask!=='turn-product'))return route.abort();
          const upstream=await route.fetch({maxRedirects:0,timeout:45000});
          const data=await upstream.json().catch(()=>({}));
          report.director.push({action:body.action,scene:body.settings.sceneTask,skill:body.settings.skillKey,status:upstream.status(),stages:data.preparation?.stages?.length,refs:body.references?.length,price:data.quote?.payableTotal,error:data.error?.slice(0,100)});
          if(body.action==='quote'&&upstream.ok()&&!data.quote?.submissionHold&&data.quote?.id&&Number.isFinite(data.quote?.payableTotal)&&data.quote.payableTotal>=0&&data.quote.payableTotal<=textCap)quote={...data.quote,operation:body.operationId};
          return route.fulfill({response:upstream});
        }
      }
      if(url.pathname==='/api/commerce/quotes'){
        const body=req.postDataJSON(),estimate=url.searchParams.get('estimate')==='1';
        if(body.kind==='video'&&body.references?.length===1&&body.prompt?.startsWith('按参考图展示商品'))productText=body.prompt;
        if(body.kind==='video'&&!estimate){quotedDraft=body.prompt;quotedAudio=body.generateAudio;}
        if(body.kind==='video'&&productProbe&&!estimate&&body.references?.length===1&&body.prompt?.startsWith('按参考图展示商品')){
          // Token-priced models do not auto-estimate. Probe the exact same payload
          // through the real no-persist endpoint, before any public asset transfer.
          const check=await route.fetch({url:origin+'/api/commerce/quotes?estimate=1',maxRedirects:0});
          const data=await check.json();
          report.quotes.push({status:check.status(),estimate:true,product:true,refs:body.references.map(r=>r.slot),model:data.quote?.model?.displayName,price:data.quote?.payableTotal,code:data.error?.slice(0,120)});
          return route.fulfill({status:409,json:{error:'本机只验证报价，未提交生成。'}});
        }
        if(body.kind==='video'&&(estimate||allowQuote)&&(!body.references?.length||estimate)){
          if(delayQuote&&!estimate)await patient(1250);
          const upstream=await route.fetch({maxRedirects:0,timeout:45000});
          const data=await upstream.json().catch(()=>({}));
          report.quotes.push({status:upstream.status(),estimate,code:data.error?.slice(0,140),length:body.prompt?.length,product:body.prompt?.startsWith('按参考图展示商品'),refs:body.references?.map(r=>r.slot),hasScript:!!body.directorApplicationId,model:data.quote?.model?.displayName,price:data.quote?.payableTotal,hold:!!data.quote?.submissionHold});
          return route.fulfill({response:upstream});
        }
      }
      if(url.pathname==='/api/commerce/jobs'&&paid&&quote&&report.submitted===0){
        const body=req.postDataJSON();
        if(body.quoteId===quote.id&&body.inputFingerprint===quote.inputFingerprint&&body.clientRequestId===quote.operation&&quote.expiresAt>Date.now()){
          report.submitted++;
          return route.continue();
        }
      }
    }
    report.blocked.push(url.pathname);return route.abort();
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(12500);
  page.on('pageerror',e=>report.errors.push(e.name));
  let permitFixtureRemoval=false;
  page.on('dialog',async dialog=>{
    const text=dialog.message();
    if(permitFixtureRemoval&&text.startsWith('从二创列表移除选中的 2 条记录'))return dialog.accept();
    if(dialog.type()==='prompt'&&text.includes('最高扣款金额'))return dialog.accept('1');
    const approved=paid&&dialog.type()==='confirm'&&text.includes('本轮编导')&&quote&&report.submitted===0&&text.includes('¥'+quote.payableTotal.toFixed(4));
    report.confirmations.push({director:text.includes('本轮编导'),video:text.includes('生成视频'),accepted:Boolean(approved)});
    if(approved)await dialog.accept();else await dialog.dismiss();
  });
  const input=page.getByLabel('视频创作要求',{exact:true}),generate=page.locator('.ca-generate-row .ca-primary'),helper=page.getByLabel('编导聊天输入',{exact:true});
  async function check(label,action){
    try {await action();report.cases.push({label,passed:true});console.log('ok',label);}
    catch(e){const info=await page.locator('.cs-model-issue,.ca-director-service-error,.ca-director-message-error,.ca-library-error,.ca-toast,[role="alert"]').allInnerTexts().catch(()=>[]);
      const detail={label,passed:false,reason:e.message.split('\n')[0].slice(0,145),info:info.filter(Boolean).map(s=>s.slice(0,115)).slice(-3),generate:await generate.first().getAttribute('title',{timeout:600}).catch(()=>null)};
      report.cases.push(detail);console.log(JSON.stringify(detail));await page.screenshot({path:folder+'/'+label+'.jpg'}).catch(()=>{});}
    finally{await writeFile(folder+'/results.json',JSON.stringify(report,null,2));}
  }
  const waitUntil=async(predicate,timeout=16500)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await predicate())return;await patient(180);}throw Error('等待界面或接口结果超时');};
  async function go(path){await page.goto(origin+path,{waitUntil:'domcontentloaded'});await page.waitForTimeout(1600);}
  async function readyVideo(){
    await input.waitFor();await page.waitForTimeout(1300);
    await waitUntil(()=>generate.isEnabled(),5000).catch(()=>{});
    if(await generate.isDisabled()&&await page.getByTestId('commerce-video-model-picker').getByRole('button').count()){
      await page.getByTestId('commerce-video-model-picker').getByRole('button').first().click();
      const pick=page.getByRole('button',{name:/选择模型 /}).filter({visible:true}).first();
      await pick.click();
    }
    await waitUntil(()=>generate.isEnabled());
  }
  async function confirmVideo(stale=false){
    await readyVideo();
    const last=report.confirmations.length,seen=report.quotes.filter(r=>!r.estimate).length;
    allowQuote=true;delayQuote=stale;
    try{
      const post=page.waitForRequest(r=>r.method()==='POST'&&r.url()===origin+'/api/commerce/quotes');
      await generate.click();await post;
      if(stale)await input.fill(brief+' 保持主体居中。');
      await waitUntil(()=>report.quotes.filter(r=>!r.estimate).length>seen);
      await page.waitForTimeout(550);
      const q=report.quotes.filter(r=>!r.estimate).at(-1);
      assert.equal(q.status,201);assert.equal(q.hold,false);
      const modal=page.locator('dialog.ca-media-confirm[open]');
      if(stale){assert.equal(await modal.count(),0);assert.equal(report.confirmations.length,last);}
      else{
        await modal.waitFor();
        assert.match(await modal.innerText(),/生成视频|视频生成/);
        await modal.getByRole('button',{name:'取消',exact:true}).click();
        await modal.waitFor({state:'hidden'});
        report.confirmations.push({director:false,video:true,accepted:false});
      }
    }finally{allowQuote=false;delayQuote=false;}
  }
  if(!paid&&!directorOnly){
    await check('text',async()=>{
      await go(video);await input.fill(brief);
      await confirmVideo();
    });
    await check('stale',async()=>{await input.fill(brief);await confirmVideo(true);});
    await check('original-script',async()=>{
      const script=brief+'\n0–5秒  展示杯柄。\n5–15秒  保留自然光。';
      await input.fill(script);
      assert.equal(await page.getByTestId('video-shot-plan').count(),0);
      await confirmVideo();
      assert.equal(quotedDraft,script);
    });
    await check('original-product-briefs',async()=>{
      const distinct=new Set();
      const samples=['米白色马克杯','可折叠雨伞','帆布托特包','双头眉笔','桌面手机支架'];
      for(const name of samples){
        const raw=name+'，拍一条让人想下单的短视频';
        await input.fill(raw);
        assert.equal(await input.inputValue(),raw);
        distinct.add(await input.inputValue());
      }
      await confirmVideo();
      assert.equal(quotedDraft,await input.inputValue());
      assert.equal(distinct.size,samples.length);
      report.productPlans={distinct:distinct.size,quoteMatches:true};
      const silent='不露脸，静音，演示桌面手机支架';
      await input.fill(silent);
      await confirmVideo();
      assert.equal(quotedDraft,silent);assert.equal(quotedAudio,false);
      report.productPlans.silent=true;
    });
    await check('product',async()=>{
      await go(video+'?mode=direct');await input.fill('');
      await page.locator('.ca-slot-upload').first().click();allowUpload=true;
      const file=await sharp({create:{width:800,height:800,channels:3,background:'#eff3fa'}}).composite([{input:Buffer.from('<svg width="800" height="800"><path fill="#337FC0" d="M260 170h280v460H260z"/><path fill="#72BAEB" d="M260 170l60-40h280l-60 40z"/><path fill="#17558E" d="M540 170l60-40v460l-60 40z"/></svg>')}]).png().toBuffer();
      await page.locator('.ca-library-dialog input[type=file]').first().setInputFiles({name:'蓝色纸盒-无品牌-本机验收.png',mimeType:'image/png',buffer:file});
      await page.locator('.ca-library-confirm').click();allowUpload=false;
      assert.equal(await page.getByTestId('video-shot-plan').count(),0);
      await readyVideo();
      if(!report.quotes.some(r=>r.estimate&&r.product)){
        productProbe=true;await generate.click();
        try{await waitUntil(()=>report.quotes.some(r=>r.estimate&&r.product));}finally{productProbe=false;}
      }
      assert.match(productText,/按参考图展示商品/);
      assert.match(productText,/上下两端不裁切/);
      assert.ok(report.quotes.some(r=>r.estimate&&r.product&&r.refs?.length===1&&r.status===200));
      await page.getByRole('button',{name:'超级编导',exact:true}).first().click();
      await helper.waitFor();await page.locator('.cs-director-prepare button').click();
      await waitUntil(()=>report.director.some(r=>r.action==='prepare'&&r.refs===1&&r.status===200));
    });
  }
  await check(paid?'paid-director':'director',async()=>{
    await go(video+'?scene=turn-product&mode=director');
    if(!paid&&!directorOnly){
      await helper.waitFor();
      await page.locator('.cs-director-prepare button').click();
      await waitUntil(()=>report.director.some(r=>r.scene==='turn-product'&&r.action==='prepare'&&r.refs===1&&r.status===200));
      return;
    }
    await helper.fill(brief);
    await page.locator('.cs-director-prepare button').click();
    await page.locator('.cs-director-prepare [role=status]').filter({hasText:'商品证据'}).waitFor();
    const send=page.getByRole('button',{name:'发送编导消息',exact:true});
    await send.click();
    await waitUntil(()=>report.confirmations.some(r=>r.director),45000);
    if(!paid)return;
    assert.ok(quote,'编导报价未在本次限额内');
    await waitUntil(async()=>await page.getByText('应用脚本，进入视频制作',{exact:true}).isVisible()||await page.locator('.ca-director-message-error,.ca-director-service-error').first().isVisible(),165000);
    await page.getByText('应用脚本，进入视频制作',{exact:true}).click({timeout:3000});
    await input.waitFor();
    const script=await input.inputValue();
    assert.ok(script.length>40&&script.includes('杯'));
    report.script={length:script.length,hasSubject:script.includes('杯')};
    await confirmVideo();
    assert.ok(report.quotes.some(r=>r.hasScript&&!r.estimate&&r.status===201));
  });
  if(!paid&&!directorOnly){
    await check('result-share',async()=>{
      await go(video+'?mode=direct');
      const history=page.locator('.ca-task-queue button').filter({hasText:'已完成'});
      await history.first().waitFor();
      const share=page.locator('.ca-result-media .ca-share-result').first();
      for(let i=0;i<await history.count();i++){
        await history.nth(i).click();
        if(await share.isVisible())break;
      }
      await share.click();
      const panel=page.locator('dialog[open].ca-file-delivery');
      assert.match(await panel.locator('a[download]').getAttribute('href'),/^\/api\/commerce\/assets\/[^/]+\?download=1$/);
      await panel.getByText('关闭',{exact:true}).click();
      await panel.waitFor({state:'hidden'});
    });
    await check('remix-actions-fixture',async()=>{
      const {unzipSync}=await import('fflate');
      const assetPath='**/api/commerce/assets/fixture-remix-*';
      const path='**/api/commerce/hot-video-remix*';
      const jobs=[1,2].map(i=>({id:'fixture-job-'+i,createdAt:Date.now(),progress:100,status:'succeeded',
        sourceSnapshots:[{name:'测试片段'+i}],resultAsset:{id:'fixture-remix-'+i,name:'本地样本'+i+'.mp4',size:4},
        settings:{aspectRatio:'9:16',targetDuration:6}}));
      let removed=[],asked=false;
      await page.route(assetPath,route=>route.fulfill({contentType:'video/mp4',body:Buffer.from([0,1,2,3])}));
      await page.route(path,route=>{
        if(route.request().method()==='GET')return route.fulfill({json:{jobs:jobs.filter(job=>!removed.includes(job.id))}});
        const input=route.request().postDataJSON();
        if(input.action!=='remove')return route.abort();
        asked=true;removed=input.ids;return route.fulfill({json:{removed}});
      });
      try{
        await go('/commerce/toolbox/hot-video-remix');
        const toolbar=page.locator('.ca-hot-remix-tools');
        await toolbar.getByRole('checkbox').check();
        const [download]=await Promise.all([page.waitForEvent('download'),toolbar.getByText('下载成片 (2)',{exact:true}).click()]);
        const zip=unzipSync(await (await import('node:fs/promises')).readFile(await download.path()));
        assert.equal(Object.keys(zip).length,2);assert.ok(Object.values(zip).every(data=>data.length===4));
        // Only confirm a local history operation when the two displayed rows are intercepted fixtures.
        assert.equal(await page.locator('.ca-hot-remix-row').filter({hasText:'测试片段'}).count(),2);
        permitFixtureRemoval=true;
        await toolbar.getByText('移除 (2)',{exact:true}).click();
        await waitUntil(()=>asked);assert.deepEqual(removed,jobs.map(job=>job.id));
        await toolbar.waitFor({state:'hidden'});assert.equal(await page.locator('.ca-hot-remix-row').count(),0);
      }finally{permitFixtureRemoval=false;await page.unroute(path);await page.unroute(assetPath);}
    });
    await check('scene-buttons',async()=>{
      simulateOpens=true;
      await go(video+'?mode=direct');
      const cards=page.locator('.cs-scenes-nav section button');
      await waitUntil(async()=>await cards.count()>=48);
      const titles=await cards.locator('b').allTextContents();
      for(const title of ["反转带货3.0","反转到店3.0","反转打脸3.0","泰式扎心温情带货","泰式荒诞爆笑带货","泰式视觉脑洞反转","审美艺术","审美艺术【运镜版】","奢品艺术","奢品艺术【运镜版】","口播带货","促销转化","场景种草","痛点解决","功能演示","门店发现","到店实录","招牌体验","同城团购","商品展示","卖点广告","创意广告","创意概念","反转打脸","对话短剧","悬念短剧","情绪短片","个人故事","日常记录","经验分享","观点表达","女性复仇成长剧","豪门逆袭爽剧","仙侠重生复仇剧","职场商战逆袭剧","校园青春热血剧","年代乡村逆袭剧","古装权谋宅斗剧","家庭伦理情感剧","悬疑反转烧脑剧","婚恋虐恋爽剧","都市强者归来剧","神医异能奇幻剧","萌宝团宠轻喜剧","银发温情逆袭剧","系统脑洞穿越剧","都市甜宠轻喜剧","外星人科普与教学带货"])assert.ok(titles.includes(title),title);
      for(let i=0;i<titles.length;i++){
        const n=report.sceneRoutes.length;
        await cards.nth(i).click();await waitUntil(()=>report.sceneRoutes.length>n,4000);
        const recorded=report.sceneRoutes.at(-1);recorded.name=titles[i];
        assert.ok(recorded.skill&&(recorded.skill!=='default-director'||recorded.scene),titles[i]);
      }
      simulateOpens=false;
    });
  }
  assert.ok(report.submitted<=(paid?1:0));
} finally {
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
  await writeFile(folder+'/results.json',JSON.stringify(report,null,2));
  console.log(folder,report.cases.length,'tests',report.submitted,'director request(s)','blocked',Array.from(new Set(report.blocked)));
  if(report.cases.some(r=>!r.passed)||report.errors.length)process.exitCode=1;
}
