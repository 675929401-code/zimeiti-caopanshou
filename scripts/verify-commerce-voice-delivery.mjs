// Only reads a completed synthetic test order from the logged-in account.
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
const key=process.env.COMMERCE_REFERENCE_CHECK||'';
assert.match(key,/^[a-z0-9-]{8,48}$/u);
const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.ok(token&&user?.id);
const dir=join('.codex-evidence','commerce-replication-'+key,'trial');
const scenario=process.env.COMMERCE_VOICE_CHECK||'sound';
assert.ok(['sound','split','dub'].includes(scenario));
const {attempt}=JSON.parse(await readFile(join(dir,scenario+'.json'),'utf8'));
assert.equal(attempt.task,scenario==='split'?'audio-separation':scenario==='dub'?'video-translation':'video-voiceover');
assert.match(attempt.request,/^[A-Za-z0-9._:-]{8,128}$/u);
const browser=await chromium.launch({headless:true});
try {
 const ctx=await browser.newContext({viewport:{width:1440,height:980},serviceWorkers:'block'});
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 const get=async path=>ctx.request.get(origin+path,{headers:{Authorization:'Bearer '+token},maxRedirects:0});
 const access=await get('/api/admin/access-control/self');
 const auth=await access.json();
 console.log('admin',access.status(),auth.stepUp?.status||auth.data?.stepUp?.status);
 const query=new URLSearchParams({clientRequestId:attempt.request,phase:'seed-audio',scope:'workspace'});
 const result=await get('/api/voice/generation-status?'+query);
 assert.ok(result.ok());
 const {data}=await result.json();
 assert.equal(data.clientRequestId,attempt.request);
 const receipt={state:data.state,reserved:data.quotedCredits,charged:data.chargedCredits,refunded:data.refundedCredits};
 console.log('receipt',receipt);
 assert.equal(data.state,'completed');
 const info=data.response.data;
 assert.equal(info.mediaTask,attempt.task);
 const types=[];let index=0;
 const shouldStore=process.argv.includes('--store');
 let toImport,imported;
 const receiptPath=join(dir,scenario+'-stored.json');
 if(shouldStore)assert.equal(await readFile(receiptPath,'utf8').catch(()=>null),null,'Already imported this fixture');
 for(const entry of info.artifacts){
   assert.ok(['audio','video','subtitle','source-subtitle'].includes(entry.kind));
   assert.match(entry.id,/^[a-zA-Z0-9_-]{1,160}$/u);
   const r=await get('/api/storage/files/'+entry.id+'/content');
   assert.ok(r.ok());const bytes=await r.body();
   if(entry.kind.endsWith('subtitle')){
     const content=bytes.toString('utf8');assert.ok(content.includes('-->'));
     await writeFile(join(dir,scenario+'-'+entry.kind+'.srt'),bytes);
     console.log(entry.kind,'cues',content.split('-->').length-1);
     continue;
   }
   const video=entry.kind==='video',ext=video?'mp4':bytes.toString('ascii',0,4)==='RIFF'?'wav':'mp3';
   const file=join(dir,scenario+'-'+entry.kind+(scenario==='split'?'-'+(++index):'')+'.'+ext);
   await writeFile(file,bytes);
   if(video||scenario==='split'&&entry.track==='speaker')toImport=bytes;
   const pcm=execFileSync(ffmpeg,['-v','error','-xerror','-i',file,'-map','0:a:0','-ar','16000','-ac','1','-f','s16le','pipe:1'],{windowsHide:true});
   const seconds=pcm.length/32000;
   let peak=0;for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)));
   console.log(entry.kind,r.headers()['content-type'],bytes.length,seconds,peak);
   assert.ok(seconds>=(scenario==='dub'?4.3:5.8)&&seconds<(scenario==='dub'?9:6.4)&&(scenario==='split'||peak>50));
   if(video)execFileSync(ffmpeg,['-v','error','-xerror','-i',file,'-map','0:v:0','-f','null','-'],{windowsHide:true});
   types.push(entry.kind);
 }
 if(scenario==='split')assert.ok(types.length>=1&&types.every(t=>t==='audio'));
 else assert.ok(types.includes('audio')&&types.includes('video'));
 await writeFile(join(dir,scenario+'-receipt.json'),JSON.stringify(receipt));
 // Restore only this identity's existing pending order in an empty browser and exercise the site's recovery UI.
 await ctx.addInitScript(({user,token,attempt})=>{
   if(location.origin!=='http://127.0.0.1:5000')return;
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
   if(!sessionStorage.getItem('reopened')){
    sessionStorage.setItem('reopened','1');
    localStorage.setItem('voice-media-pending:user:'+encodeURIComponent(user.id),JSON.stringify({id:attempt.request,task:attempt.task}));
   }
 },{user,token,attempt});
 const writes=[];
 await ctx.route('**/*',r=>{
   const q=r.request();
   if(new URL(q.url()).origin!==origin)return r.abort();
   if(!['GET','HEAD','OPTIONS'].includes(q.method())){
     if(shouldStore&&toImport&&!imported&&q.method()==='POST'&&new URL(q.url()).pathname==='/api/commerce/assets'&&q.postDataBuffer()?.includes(toImport)){
       imported=true;
       return r.continue();
     }
     writes.push(new URL(q.url()).pathname);return r.abort();
   }
   return r.continue();
 });
 const page=await ctx.newPage();
 page.setDefaultTimeout(14000);
 await page.goto(origin+'/commerce/agent-chat?skill='+(scenario==='dub'?'video-dub':attempt.task),{waitUntil:'domcontentloaded'});
 const box=page.locator('.cs-agent-sound'),video=box.locator('video');
 if(scenario==='split'){
   await box.locator('[aria-label="生成产物"] strong').first().waitFor();
   assert.equal(await box.locator('[aria-label="生成产物"] strong').count(),types.length);
 }else{
 await video.waitFor();
 await video.evaluate(v=>{v.muted=true;v.play().catch(()=>{});});
 await page.waitForFunction(()=>document.querySelector('.cs-agent-sound video')?.currentTime>0.1);
 await video.evaluate(v=>v.pause());
  }
 await box.getByRole('button',{name:/将成片存入|将人声存入/}).first().scrollIntoViewIfNeeded();
 await box.screenshot({path:join(dir,scenario+'-restored.jpg'),quality:80});
 if(process.argv.includes('--reopen')){
    await page.reload({waitUntil:'domcontentloaded'});
    await box.getByRole('button',{name:'查看上次成品'}).click();
    await box.locator('[aria-label="生成产物"] strong').first().waitFor();
 }
 if(shouldStore){
   const name=scenario==='split'?'人声':'成片';
   assert.ok(toImport);
   const result=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/commerce/assets');
   await box.getByRole('button',{name:'将'+name+'存入素材库'}).click();
   const response=await result,body=await response.json();
   if(!response.ok())throw Error(String(body.error||response.status()).slice(0,90));
   const id=body.asset.id;
   await writeFile(receiptPath,JSON.stringify({id,name}));
   await box.getByRole('button',{name:name+'已存入素材库'}).waitFor();
   const asset=await get('/api/commerce/assets/'+encodeURIComponent(id));
   assert.ok(asset.ok()&&(await asset.body()).equals(toImport));
   console.log('asset library bytes match',name,toImport.length);
 }
 assert.deepEqual(writes,[]);
 console.log('voice restored and playable');
}finally{await browser.close();}
