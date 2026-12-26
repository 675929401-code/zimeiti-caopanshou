// Verify only this local trial's synthetic source via the actual editor controls.
import {chromium} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import ffmpeg from 'ffmpeg-static';

const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.equal(origin,'http://127.0.0.1:5000');
assert.ok(token&&user);
const key=process.env.COMMERCE_REFERENCE_CHECK||'';
assert.match(key,/^[a-z0-9-]{8,48}$/u);
const stage=process.env.COMMERCE_CLIP_TRIAL||'inspect';
assert.ok(['inspect','quote','paid','resume','local'].includes(stage));
const dir=join('.codex-evidence','commerce-replication-'+key,'trial');
const progress=JSON.parse(await readFile(join(dir,'progress.json'),'utf8'));
assert.equal(key,progress.key);
assert.ok(progress.calls.find(c=>c.tag==='breakdown'&&c.completed));
const path=join(dir,'clip.json');
const state=await readFile(path,'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e;return {};});
const save=()=>writeFile(path,JSON.stringify(state,null,2));
const file='验收-'+key+'-source.mp4';
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1540,height:956},serviceWorkers:'block',reducedMotion:'reduce'});
const page=await ctx.newPage();
const btn=name=>page.getByRole('button',{name,exact:true});
const area=page.locator('.ca-picture-patch');
const preview=page.getByLabel('替换画面预览');
const note='把橙色圆球后方的背景改成薄荷绿色，圆球缓缓向右滚动后停稳，保持极简平面插画质感';
let ref,quote,armed,source,replacement,choice,original,upload,dialog,done;
const wait=async (pred,seconds)=>{
 const until=Date.now()+seconds*1000;
 while(Date.now()<until){if(await pred())return;await page.waitForTimeout(500);}
 throw Error('未收到预期结果，请先检查已保存进度，不要重复付费');
};
const screenshot=async tag=>page.screenshot({path:join(dir,'clip-'+tag+'.jpg'),quality:74,maskColor:'#f1f4f6',mask:[page.locator('.cs-clip-library>div'),page.locator('.cs-rail')]});
const verify=async()=>{
 const target=join(dir,stage==='local'?'local-cut.mp4':'clip-cut.mp4');
 const a=page.locator('.ca-edit-result a');
 await a.waitFor({timeout:95000});
 const pending=page.waitForEvent('download');
 await a.click();
 const asset=await pending;
 await asset.saveAs(target);
 const sample=p=>execFileSync(ffmpeg,['-v','error','-i',p,'-vf','fps=24,scale=48:64','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{windowsHide:true,maxBuffer:4000000});
 const x=sample(join(dir,'sample.mp4')),y=sample(target);
 const bytes=48*64*3;
 const error=(s,e)=>{
   let acc=0;
   for(let i=s*bytes;i<e*bytes;i++)acc+=Math.abs(y[i]-x[i]);
   return +(acc/((e-s)*bytes)).toFixed(2);
 };
 const metrics={size:(await readFile(target)).length,frames:y.length/bytes,pre:error(0,24),modified:error(24,120),post:error(120,144)};
 console.log('download',metrics);
 assert.ok(Math.abs(metrics.frames-144)<=1&&metrics.pre<7&&metrics.post<7&&metrics.modified>10);
 state[stage==='local'?'localMetrics':'metrics']=metrics;await save();
};
try{
 page.setDefaultTimeout(16500);
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({token,user})=>{
  if(location.origin!=='http://127.0.0.1:5000')return;
  localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
 },{token,user});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==origin)return r.abort();
  if(['GET','HEAD','OPTIONS'].includes(req.method()))return r.continue();
  const block=()=>{console.log('blocked',p);return r.abort()};
  if(req.method()!=='POST')return block();
  if(p==='/api/commerce/assets'){
    const bytes=req.postDataBuffer();
    if(!source||ref||!['paid','local','quote'].includes(stage)||!(stage==='local'?upload&&bytes?.includes(upload):bytes?.includes(Buffer.from('片段参考-1秒.jpg'))))return block();
    const res=await r.fetch({maxRedirects:0});
    ref=(await res.json()).asset?.id;
    if(stage==='local')replacement=ref;
    return r.fulfill({response:res});
  }
  if(!['/api/commerce/quotes','/api/commerce/jobs','/api/commerce/media-tools'].includes(p))return block();
  const input=req.postDataJSON();
  if(p.endsWith('/quotes')){
   if(quote||!ref||!choice||!['paid','quote'].includes(stage)||input.kind!=='video'||input.modelId!==choice||input.duration!==4||input.resolution!=='720p'||input.aspectRatio!=='9:16'||input.generateAudio!==false||
     !input.prompt.includes(note)||input.references?.length!==1||input.references[0].id!==ref||input.references[0].slot!=='reference')return block();
   const res=await r.fetch({maxRedirects:0});
   const data=await res.json();
   quote=data.quote;
   console.log('quote',res.status(),quote?.model.displayName,quote?.payableTotal,data.error?.slice(0,120));
   if(quote) {state.last={model:choice,price:quote.payableTotal,title:quote.model.displayName};await save();}
   return r.fulfill({response:res});
  }
  if(p.endsWith('/jobs')){
   if(stage==='resume'&&input.action==='retry-save'&&state.attempt?.id&&input.id===state.attempt.id&&Object.keys(input).length===2){
    const res=await r.fetch({maxRedirects:0,timeout:134000});
    const data=await res.json();
    console.log('retrieve original',res.status(),data.job?.status,data.job?.error?.slice(0,96),data.error?.slice(0,96));
    if(data.job?.id===state.attempt.id){
      state.attempt.status=data.job.status;state.attempt.asset=data.job.assetIds?.[0];await save();
    }
    return r.fulfill({response:res});
   }
   if(!armed||!quote||state.attempt||stage!=='paid'||quote.id!==input.quoteId||quote.inputFingerprint!==input.inputFingerprint||!input.clientRequestId||quote.expiresAt<=Date.now())return block();
   armed=false;
   state.attempt={quoteId:quote.id,price:quote.payableTotal,model:quote.model.displayName,source};await save();
   const res=await r.fetch({maxRedirects:0,timeout:85000});
   const d=await res.json();
   state.attempt.id=d.job?.id;state.attempt.status=d.job?.status;await save();
   console.log('submitted',res.status(),d.job?.status,d.error?.slice(0,110));
   return r.fulfill({response:res});
  }
  if(!source||!replacement||done||input.tool!=='trim'||input.assetId!==source||input.replacementId!==replacement||input.start!==1||input.end!==5||!input.requestId)return block();
  done=true;
  const res=await r.fetch({maxRedirects:0,timeout:85000});
  const d=await res.json();
  console.log('stitch',res.status(),d.job?.status,d.error?.slice(0,105));
  return r.fulfill({response:res});
 });
 page.on('response',async res=>{
   const path=new URL(res.url()).pathname;
   if(!res.ok()||res.request().method()!=='GET')return;
   if(path==='/api/commerce/assets'){
    const data=await res.json().catch(()=>({}));
    const matches=data.assets?.filter(a=>a.name===file);
    if(matches?.length===1)source=matches[0].id;
   }
   if(state.attempt?.id&&path==='/api/commerce/jobs'){
    const job=(await res.json().catch(()=>({}))).jobs?.find(j=>j.id===state.attempt.id);
    if(job&&(job.status!==state.attempt.status||!state.attempt.asset&&job.status==='succeeded')){
     state.attempt.status=job.status;
     if(job.status==='succeeded')state.attempt.asset=job.assetIds[0];
     console.log('job',job.status,job.status==='failed'?job.error?.slice(0,90):'');await save();
    }
   }
 });
 page.on('dialog',async d=>{
  dialog=d.message();
  if(!state.attempt&&stage==='paid'&&d.type()==='confirm'&&quote?.id&&quote.inputFingerprint&&!quote.submissionHold&&quote.billingUnit!=='token'&&quote.payableTotal>0&&quote.payableTotal<=2&&original&&original.model===choice&&
    quote.payableTotal===original.price&&original.title===quote.model.displayName&&dialog.includes('生成视频\n模型：'+original.title+'\n本次应付 ¥'+quote.payableTotal.toFixed(4))){
    armed=true;return d.accept();
  }
  return d.dismiss();
 });

 await page.goto(origin+'/commerce/toolbox/video-editor?mode=replace',{waitUntil:'domcontentloaded'});
 const item=page.locator('.cs-clip-library button[title="'+file+'"]');
 await item.click();
 await wait(()=>source,6);
 const begin=page.getByLabel('开始时间（秒）'),end=page.getByLabel('结束时间（秒）');
 await end.fill('5');await begin.fill('1');
 await area.getByText(/替换 1–5 秒/).waitFor();
 if(stage==='local'){
   const src=join(dir,'test-patch.mp4');
   execFileSync(ffmpeg,['-y','-v','error','-f','lavfi','-i','color=c=0x5fa7d4:s=480x640:r=24:d=4','-c:v','libx264',src],{windowsHide:true});
   upload=await readFile(src);
   await page.getByLabel('上传替换片段').setInputFiles({name:'验收-'+key+'-替换.mp4',mimeType:'video/mp4',buffer:upload});
 }else if(stage==='resume'){
   assert.ok(state.attempt?.id&&state.attempt.source===source);
   await wait(()=>['save_failed','succeeded'].includes(state.attempt.status),10);
   if(state.attempt.status==='save_failed'){
     await area.locator('summary').filter({hasText:'待保存的重拍结果'}).click();
     const row=area.locator('details>div').filter({hasText:note});
     assert.equal(await row.count(),1);
     const response=page.waitForResponse(r=>r.url().endsWith('/api/commerce/jobs')&&r.request().method()==='POST',{timeout:139000});
     await row.getByRole('button',{name:'重试保存原结果'}).click();
     await response;
     assert.equal(state.attempt.status,'succeeded');
   }
   assert.ok(state.attempt.asset);
   replacement=state.attempt.asset;
   await page.getByLabel('替换视频',{exact:false}).selectOption(replacement);
 }else{
   await btn('按要求重拍').click();
   await page.getByLabel('修改要求').fill(note);
   const models=page.getByLabel('重拍模型');
   await models.waitFor();
   const options=await models.locator('option').allTextContents();
   console.log('available',options.length,options.slice(0,12));
   await screenshot('editor');
   if(stage!=='inspect'){
     const index=Number(process.env.COMMERCE_CLIP_INDEX);
     assert.ok(Number.isInteger(index)&&index>=0&&index<options.length&&!state.attempt);
     await models.selectOption({index});
     choice=await models.inputValue();
     original=state.last;
     if(stage==='paid')assert.ok(original?.model===choice&&original.price>0&&original.price<=2);
     await btn('查看重拍报价').click();
     await wait(()=>dialog||area.getByRole('alert').isVisible(),45);
     assert.ok(dialog?.includes('生成视频')&&quote&&!quote.submissionHold);
     if(stage==='paid'){
       await wait(()=>state.attempt?.id,90);
       await wait(async()=>await preview.isVisible()||await area.getByRole('alert').isVisible(),580);
       assert.ok(await preview.isVisible());
       replacement=(await preview.getAttribute('src')).split('/').pop();
       assert.ok(replacement&&(!state.attempt.asset||state.attempt.asset===replacement));
       state.attempt.status='succeeded';state.attempt.asset=replacement;await save();
     }
   }
 }
 if(['local','paid','resume'].includes(stage)){
   await preview.waitFor();
   await wait(()=>preview.evaluate(v=>v.readyState>=1&&v.duration>=3.95),18);
   console.log('replacement seconds',await preview.evaluate(v=>v.duration));
   assert.ok(replacement);
   await btn('合成并另存 · 不另收费').click();
   await wait(()=>done,5);
   await verify();
   await screenshot('finished');
 }
 console.log('PASS',stage);
}catch(e){
 console.log('editor',await area.innerText({timeout:800}).then(t=>t.slice(0,460)).catch(()=>''),await page.locator('.ca-edit-result strong').first().textContent({timeout:500}).catch(()=>''));
 await screenshot('error').catch(()=>{});
 console.log(e.name,e.message.slice(0,230),e.stack?.split('\n').find(l=>l.includes('clip-journey'))?.slice(-80));process.exitCode=1;
}finally{await browser.close();}
