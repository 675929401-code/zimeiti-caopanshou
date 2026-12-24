// Manual opt-in. Synthetic data only. Use the site's real member controls and honor its quote.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import {chromium} from 'playwright';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.equal(origin,'http://127.0.0.1:5000');assert.ok(token&&user);
const key=process.env.COMMERCE_REFERENCE_CHECK||'';
assert.match(key,/^[a-z0-9-]{8,48}$/u);
const dir=join('.codex-evidence','commerce-replication-'+key,'trial');
const mode=process.env.COMMERCE_ART_TRIAL||'logo-price';
assert.ok(['logo-price','logo-paid','logo-check','sound','sound-paid','sound-check','split-price','split-paid','dub-price','dub-paid'].includes(mode));
const isLogo=mode.startsWith('logo'),paid=mode.endsWith('-paid');
const scenario=mode.split('-')[0];
const mixed=scenario==='split'||scenario==='dub';
const targetTask=scenario==='split'?'audio-separation':scenario==='dub'?'video-translation':'video-voiceover';
const cap=scenario==='split'?0.25:scenario==='dub'?0.50:1.50;
const saved=join(dir,isLogo?'logo.json':scenario+'.json');
const state=existsSync(saved)?JSON.parse(await readFile(saved,'utf8')):{};
const save=()=>writeFile(saved,JSON.stringify(state,null,2));
const checkedAmount=state.quotes?.[targetTask];
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:980},reducedMotion:'reduce',serviceWorkers:'block'});
const page=await ctx.newPage();
const btn=(name)=>page.getByRole('button',{name,exact:true});
const quoteBefore=state.quote;
const wait=async(fn,seconds=35)=>{
 const end=Date.now()+seconds*1000;
 while(Date.now()<end){if(await fn())return;await page.waitForTimeout(450);}
 throw Error('结果未返回，检查任务原单');
};
const source=join(dir,'sample.mp4');
const data=await readFile(source);
assert.equal(data.length,20730);
const logo='用一个连续的天蓝色线条将帆船与向右的风合成一个图形，负空间明确，简洁柔和，图标居中。';
const note='无台词。伴随橙色小球从左到右的位置变化，让轻柔的木琴依次响三下。保留一点室内环境声。';
const soundFile=join(dir,'test-tones.mp4');
if(!existsSync(soundFile))execFileSync(ffmpeg,['-v','error','-i',source,'-f','lavfi','-i','sine=f=392:d=6','-c:v','copy','-c:a','aac',soundFile],{windowsHide:true});
const tones=await readFile(mixed?join(dir,'speech-test.mp4'):soundFile);
if(mixed){
 const expected=process.env.COMMERCE_SYNTHETIC_SHA256;
 assert.match(expected||'',/^[0-9a-f]{64}$/u);
 assert.equal(createHash('sha256').update(tones).digest('hex'),expected);
}
let quote,allowed,upload,mediaRef,price,task,assetId,voiceSent;

try{
 page.setDefaultTimeout(14500);
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({user,token})=>{
  if(location.origin!=='http://127.0.0.1:5000')return;
  localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
 },{user,token});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==origin)return r.abort();
  if(['GET','HEAD','OPTIONS'].includes(req.method()))return r.continue();
  const reject=()=>{console.log('blocked',p);return r.abort();};
  if(req.method()!=='POST')return reject();
  if(isLogo&&p==='/api/commerce/quotes'){
   const input=req.postDataJSON();
   if(input.kind!=='image')return reject();
   if(url.searchParams.get('estimate')==='1')return r.continue();
   if(!input.prompt?.includes(logo)||input.references?.length||!input.prompt.includes('仅绘制图形标记')||input.aspectRatio!=='1:1'||input.format!=='PNG')return reject();
   const res=await r.fetch({maxRedirects:0}),result=await res.json();
   quote=result.quote;
   if(quote){state.quote={title:quote.model.displayName,price:quote.payableTotal};await save();}
   console.log('image quote',state.quote,result.error?.slice(0,128));
   return r.fulfill({response:res});
  }
  if(isLogo&&p==='/api/commerce/jobs'){
   const input=req.postDataJSON();
   if(!paid||state.attempt||!allowed||!input.clientRequestId||quote?.id!==input.quoteId||input.inputFingerprint!==quote.inputFingerprint||quote.expiresAt<=Date.now())return reject();
   allowed=false;state.attempt={quoteId:quote.id,price:quote.payableTotal};await save();
   const res=await r.fetch({maxRedirects:0,timeout:80000}),result=await res.json();
   state.attempt.id=result.job?.id;await save();console.log('image order',res.status(),result.job?.status);
   return r.fulfill({response:res});
  }

  if(!isLogo&&p==='/api/commerce/studio/separate-audio'&&url.searchParams.get('track')==='voice'&&req.postDataBuffer()?.includes(tones)){
   const res=await r.fetch({maxRedirects:0});if(res.ok())upload=await res.body();
   return r.fulfill({response:res});
  }
  if(!isLogo&&p==='/api/voice/media-reference'&&upload&&url.searchParams.get('task')===task&&req.postDataBuffer()?.includes(upload)){
   const res=await r.fetch({maxRedirects:0,timeout:60000});
   const d=await res.json();
   mediaRef=d.data?.assetId;console.log('upload',task,res.status(),d.data?.duration,d.message?.slice(0,90));
   return r.fulfill({response:res});
  }
  if(!isLogo&&p==='/api/voice/tts'){
   const body=req.postDataJSON();
   if(body.sourceAssetId!==mediaRef||!mediaRef||body.model!=='seed-audio-1.5'||body.mediaTask!==task||body.references?.length)return reject();
   const check=body.operation==='quote';
   if(!check){
    const matches=task==='audio-separation'?body.textPrompt==='人声、配乐、音效各输出一轨':
      task==='video-translation'?body.targetLanguage==='ja'&&!body.textPrompt&&!body.dubbingSubtitleAssetId:body.textPrompt===note;
    if(!paid||task!==targetTask||!matches||!price||state.attempt||!body.client_request_id||
      !Number.isFinite(checkedAmount)||checkedAmount!==price.credits/price.creditsPerYuan||
      JSON.stringify(body.confirmed_voice_quote)!==JSON.stringify(price)||price.credits<=0||price.credits/price.creditsPerYuan>cap)return reject();
    state.attempt={task,price:price.credits/price.creditsPerYuan,request:body.client_request_id,creditsPerYuan:price.creditsPerYuan};await save();voiceSent=true;
   }
   const res=await r.fetch({maxRedirects:0,timeout:120000});
   const d=await res.json();
   if(check&&d.data?.quoteOnly===true){
    price=d.data.confirmation;
    (state.quotes??={})[task]=price.credits/price.creditsPerYuan;await save();
   }
   console.log(check?'quote':'order',task,res.status(),check?state.quotes?.[task]:'',d.message?.slice(0,100));
   return r.fulfill({response:res});
  }
  return reject();
 });
 page.on('dialog',async d=>{
   if(isLogo&&paid&&!state.attempt&&quote?.id&&!quote.submissionHold&&quote.billingUnit!=='token'&&quote.payableTotal>0&&quote.payableTotal<=.50&&
     d.message().includes('生成图片\n模型：'+quote.model.displayName+'\n本次应付 ¥'+quote.payableTotal.toFixed(4))&&quoteBefore?.price===quote.payableTotal&&quoteBefore.title===quote.model.displayName){
    allowed=true;return d.accept();
   }
   return d.dismiss();
 });
 page.on('response',async r=>{
   if(!isLogo||!state.attempt?.id||new URL(r.url()).pathname!=='/api/commerce/jobs'||r.request().method()!=='GET')return;
   const j=(await r.json().catch(()=>({}))).jobs?.find(j=>j.id===state.attempt.id);
   if(j&&j.status!==state.attempt.status){
    console.log('image status',j.status);state.attempt.status=j.status;assetId=j.assetIds?.[0];await save();
   }else if(j?.status==='succeeded')assetId=j.assetIds?.[0];
 });
 const goto=skill=>page.goto(origin+'/commerce/agent-chat?skill='+skill,{waitUntil:'domcontentloaded'});
 if(isLogo){
   if(mode==='logo-check')await goto('brand-logo');
   else{
    assert.ok(!state.attempt);
    await goto('brand-logo');
    await page.getByLabel('品牌名称',{exact:true}).fill('风帆计划');
    await page.getByLabel('品牌行业',{exact:true}).fill('户外运动');
    await page.getByLabel('品牌配色',{exact:true}).fill('天蓝色');
    await page.getByLabel('Agent创作要求',{exact:true}).fill(logo);
    await btn('进入图片设计').click();
    const editor=page.getByLabel('图片创作要求',{exact:true});await editor.waitFor();
    const brief=await editor.inputValue();assert.ok(brief.includes('仅绘制图形标记')&&brief.includes(logo));
    await page.getByRole('button',{name:/^立即生成图片/}).click();
    await wait(()=>paid?state.attempt?.id:quote);
   }
   if(state.attempt){
    await wait(()=>assetId||['failed','save_failed','unknown'].includes(state.attempt.status),320);
    assert.ok(assetId);
    const url='/api/commerce/assets/'+encodeURIComponent(assetId);
    const pic=await page.goto(origin+url,{waitUntil:'commit'});
    assert.equal(pic.status(),200);
    const bytes=await pic.body();
    const meta=await sharp(bytes).metadata();
    console.log('image',meta.format,meta.width,meta.height);assert.ok(meta.width===meta.height&&meta.width>=512);
    await writeFile(join(dir,'logo.'+meta.format),bytes);
    await sharp(bytes).resize(390).jpeg().toFile(join(dir,'logo-thumb.jpg'));
    state.result={width:meta.width,height:meta.height,format:meta.format};await save();
   }
 }else{
   const tasks=mode==='sound'?['audio-separation','video-translation','video-voiceover']:[targetTask];
   for(task of tasks){
     price=undefined;mediaRef=undefined;
     await goto(task==='video-translation'?'video-dub':task);
     const box=page.locator('.cs-agent-sound');
     await box.waitFor();
     if(mode!=='sound-check'){
       assert.ok(!state.attempt);
       upload=task==='video-voiceover'?data:tones;
       await page.getByLabel('本地声音素材').setInputFiles({name:'验收-彩球.mp4',mimeType:'video/mp4',buffer:upload});
       await btn('读取素材').click();
       await wait(async()=>await box.getByText(/6\.\d 秒/).count()||await box.getByRole('alert').count(),65);
       if(await box.getByRole('alert').count())throw Error((await box.getByRole('alert').first().innerText()).slice(0,130));
       if(task==='video-translation'){
         const lang=page.getByLabel('目标配音语言');assert.equal(await lang.locator('option').count(),30);await lang.selectOption('ja');
       }else if(task==='audio-separation')await btn('人声、配乐、音效各输出一轨').click();
       else await page.getByLabel('台词与声音要求').fill(note);
       await box.getByRole('button',{name:/^查看.*费用/}).click();
       const confirm=box.getByRole('button',{name:/^确认并开始/});
       await confirm.waitFor();
       assert.ok(price);
       await box.screenshot({path:join(dir,task+'.jpg'),quality:78});
       if(paid){
        assert.ok(state.quotes[task]<=cap&&state.quotes[task]>0&&state.quotes[task]===checkedAmount);
        await confirm.click();await wait(()=>voiceSent,18);
       }else{
        if(task==='video-translation')await page.getByLabel('目标配音语言').selectOption('ko');
        else await btn('取消').click();
        await confirm.waitFor({state:'hidden'});continue;
       }
     }
     await wait(async()=>await box.locator('[aria-label="生成产物"]').isVisible()||await box.getByRole('alert').count(),400);
     const parts=box.locator('[aria-label="生成产物"] > div');
     if(!await parts.count())throw Error((await box.getByRole('alert').first().innerText()).slice(0,130));
     state.artifacts=await parts.count();await save();
     console.log('artifacts',state.artifacts);
     await box.screenshot({path:join(dir,scenario+'-results.jpg'),quality:80});
   }
 }
 console.log('PASS',mode);
}catch(e){
 console.log(e.name,e.message.slice(0,190),e.stack?.split('\n').find(l=>l.includes('image-journey'))?.slice(-88));
 const panel=page.locator('.cs-agent-sound,.ca-prompt-box,.cs-agent-skill-selection').first();
 if(await panel.isVisible())await panel.screenshot({path:join(dir,'err-'+mode+'.jpg'),quality:80,timeout:3000}).catch(()=>{});
 process.exitCode=1;
}finally{await browser.close();}
