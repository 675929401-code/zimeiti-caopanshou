// Local administrator only. Use synthetic assets. Never submit a video job.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import sharp from 'sharp';
import ffmpeg from 'ffmpeg-static';

const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.LOCAL_NAV_ADMIN_TOKEN;
assert.equal(origin,'http://127.0.0.1:5000');
assert.ok(token);
const trial=process.env.COMMERCE_REFERENCE_TRIAL||'preview';
assert.ok(['preview','inspect','analysis','shots','original','revision','apply','restore'].includes(trial));
const key=process.env.COMMERCE_REFERENCE_CHECK||randomUUID();
assert.match(key,/^[a-z0-9-]{8,48}$/u);
const dir=join('.codex-evidence','commerce-replication-'+key,'trial');
await mkdir(dir,{recursive:true});
const checkpoint=join(dir,'progress.json');
const state=await readFile(checkpoint,'utf8').then(JSON.parse,e=>{
  if(e.code!=='ENOENT'||trial!=='preview')throw e;
  return {key,calls:[]};
});
const save=()=>writeFile(checkpoint,JSON.stringify(state,null,2));
const pause=()=>new Promise(r=>setTimeout(r,2100));
const hash=s=>createHash('sha256').update(s).digest('hex');

const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.ok(user);
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
const page=await ctx.newPage();
const btn=name=>page.getByRole('button',{name,exact:true});
page.setDefaultTimeout(18000);
let session,expected,permitted,quoted,application,videoRequest;
const uploads=new Map();
const allowedFiles=new Map();
const check=s=>s?.referenceVideo?.fileName==='验收-'+key+'-source.mp4'&&s.assets?.length===1
  &&s.assets[0].name==='验收-'+key+'-product.png'&&s.config.extraInstruction===note&&(!state.id||state.id===s.id);
const info=s=>({frames:s.preparation?.evidence?.frames.length,cuts:s.breakdown?.shots.map(v=>[v.start,v.end]),product:s.analysis?.product,
  versions:s.versions.map(v=>({original:!!v.originalApproach,reason:v.reason,sha:hash(v.script).slice(0,12),valid:v.validated}))});
async function until(condition){
  for(let i=0;i<95;i++){
    if(condition())return;
    if(session?.error||session?.preparation?.status==='failed')throw Error(String(session.error||session.preparation.error).slice(0,170));
    await pause();
  }
  throw Error('任务结果尚未返回，不重复提交');
}
const note='只展示无字蓝色收纳盒的外形、开口和位置变化。使用浅色桌面，不加品牌、数值、价格和文字，不沿用原片商品。全程静音。';
try{
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
 },{token,user});
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin!==origin)return route.abort();
   const post=req.method()==='POST';
   if(!post&&!['GET','HEAD','OPTIONS'].includes(req.method()))return route.abort();
   if(!post&&p!=='/api/commerce/prompt-assist')return route.continue();
   const reject=()=>{console.log('blocked',p,p.endsWith('/prompt-assist')?req.postDataJSON().action:'');return route.abort()};
   if(p==='/api/commerce/assets'&&post){
     const file=[...allowedFiles].find(([name,buf])=>!uploads.has(name)&&req.postDataBuffer()?.includes(buf));
     if(!file)return reject();
     const res=await route.fetch({maxRedirects:0});
     uploads.set(file[0],(await res.json()).asset?.id);
     return route.fulfill({response:res});
   }
   if(!['/api/commerce/prompt-assist','/api/commerce/jobs','/api/commerce/quotes'].includes(p))return reject();
   const body=post?req.postDataJSON():{};
   if(p.endsWith('/jobs')){
     const q=permitted;
     if(!q||q.id!==body.quoteId||body.inputFingerprint!==q.inputFingerprint||!body.clientRequestId||q.expiresAt<=Date.now())return reject();
     permitted=null;
     const entry={tag:q.tag,price:q.payableTotal,op:q.operationId,quoteId:q.id};
     state.calls.push(entry);await save();
     const res=await route.fetch({maxRedirects:0,timeout:80000});
     entry.jobId=(await res.json()).job?.id;
     await save();
     return route.fulfill({response:res});
   }
   if(p.endsWith('/quotes')){
     if(body.kind!=='video')return reject();
     if(url.searchParams.get('estimate')==='1')return route.continue();
     if(!application||body.assistApplicationId!==application.id){
        console.log('unbound script',body.references?.length,application?.references?.length,body.duration,body.generateAudio);
        return reject();
      }
     const res=await route.fetch({maxRedirects:0});
     const data=await res.json();
     videoRequest={duration:body.duration,model:data.quote?.model.displayName,price:data.quote?.payableTotal,audio:body.generateAudio,
       matched:body.prompt===application.script&&body.parentJobId===application.scriptJobId&&JSON.stringify(body.references)===JSON.stringify(application.references),
       error:data.error?.slice(0,124)};
     return route.fulfill({response:res});
   }
   if(post){
     if(body.action==='open-reference'){
       if(!state.id&&body.newRequestId&&(!body.initialMedia?.videoAssetId||body.initialMedia.videoAssetId!==uploads.get('source')||
          body.initialMedia.productAssetIds[0]!==uploads.get('product')||body.initialInstruction!==note))return reject();
       if(state.id&&body.projectId!==state.id)return reject();
     }else if(!check(session)||body.id!==state.id||!['prepare-reference','quote','apply','edit'].includes(body.action)||
       body.action==='quote'&&body.stage!==expected)return reject();
   }
   const res=await route.fetch({maxRedirects:0,timeout:48000});
   const data=await res.json();
   if(!res.ok())console.log('error',body.action,res.status(),String(data.error).slice(0,125));
   if(check(data.session)&&(!session||session.revision<=data.session.revision)){
     session=data.session;
     if(!state.id){
       state.id=session.id;
       state.path='/toolbox/hot-video-remix?mode=shots&projectId='+session.id;
       await save();
     }
   }
   if(data.quote&&expected)quoted=data.quote;
   if(data.application)application=data.application;
   return route.fulfill({response:res});
 });
 page.on('dialog',async d=>{
   if(application&&d.type()==='prompt'&&d.message().includes('最高扣款金额'))return d.accept('1');
   if(application&&d.message().includes('生成视频'))state.videoCancelled=true;
   await d.dismiss();
 });
 const go=path=>page.goto(origin+'/commerce'+path,{waitUntil:'domcontentloaded'});
 if(!state.id&&process.env.COMMERCE_REFERENCE_RESUME==='1'){
   assert.equal(trial,'preview');
   await go('/toolbox/hot-video-remix?mode=shots');
   await btn('读取视频').waitFor();
   assert.ok(check(session));
 }else if(!state.id){
  assert.equal(trial,'preview');
  // Three distinct cuts with a different product from the replacement photo.
  const product=Buffer.from('<path fill="#286abe" d="M70 182 193 102 408 142 300 235Z"/><path fill="#123f7c" d="M92 179 193 116 386 148 299 221Z"/><path fill="#397dd3" d="M70 182 300 235 288 358 85 295Z"/><path fill="#205496" d="M300 235 408 142 386 264 288 358Z"/>');
  const photo=await sharp(Buffer.from('<svg width="480" height="480"><rect width="480" height="480" fill="#f6f6f6"/>'+product+'</svg>')).png().toBuffer();
  const src=join(dir,'sample.mp4');
  for(const [index,scene] of [
    '<rect width="480" height="640" fill="#39415d"/><circle cx="123" cy="290" r="77" fill="#ffac2d"/><ellipse cx="123" cy="375" rx="85" ry="8" fill="#313445"/>',
    '<rect width="480" height="640" fill="#f7f3ef"/><circle cx="244" cy="310" r="201" fill="#e78915"/><circle cx="239" cy="302" r="178" fill="#ffc966"/><circle cx="206" cy="210" r="40" fill="#ffe7ac"/>',
    '<rect width="480" height="640" fill="#bfdbdd"/><rect y="370" width="480" height="270" fill="#93725b"/><ellipse cx="345" cy="396" rx="84" ry="10" fill="#805d4e"/><circle cx="329" cy="315" r="81" fill="#ffac2d"/>',
  ].entries())await sharp(Buffer.from('<svg width="480" height="640">'+scene+'</svg>')).png().toFile(join(dir,'scene'+index+'.png'));
  execFileSync(ffmpeg,['-y','-loglevel','error','-framerate','1/2','-i',join(dir,'scene%d.png'),'-r','24','-t','6','-c:v','libx264','-pix_fmt','yuv420p','-movflags','faststart',src],{windowsHide:true,timeout:20000});
  const home=page.getByLabel('首页创作要求',{exact:true});
  await go('');
  await home.waitFor();
  await page.locator('.cs-composer[aria-busy=false]').waitFor();
  await home.fill(note);
  for(const [k,buf,mimeType,ext] of [['product',photo,'image/png','png'],['source',await readFile(src),'video/mp4','mp4']]){
    const name='验收-'+key+'-'+k+'.'+ext;
    allowedFiles.set(k,buf);
    await page.locator('input[hidden][type=file]').first().setInputFiles({name,mimeType,buffer:buf});
    await page.locator('[title="移除 '+name+'"]').first().waitFor();
  }
  await page.locator('button.cs-lead').click();
  await btn('读取视频').waitFor();
  assert.ok(check(session));
  state.id=session.id;
  state.path=page.url().slice((origin+'/commerce').length);
  await save();
 }else{
   assert.ok(state.path.startsWith('/toolbox/hot-video-remix?')&&state.path.includes(state.id));
   await go(state.path);
   await until(()=>check(session));
 }
 if(!session.preparation)await btn('读取视频').click();
 await until(()=>session.preparation?.status==='succeeded'&&!session.activeJobId);
 async function confirm(stage,button){
   expected=stage;quoted=null;
   await btn(button).click();
   const dialog=page.getByRole('alertdialog',{name:'帮我写费用确认'});
   await dialog.waitFor();
   const op={analyze:'prompt-assist.analyze',breakdown:'prompt-assist.breakdown',script:'prompt-assist.remix-script'}[stage];
   assert.ok(op&&quoted.operationId===op&&quoted.stage===stage&&quoted.id&&quoted.inputFingerprint);
   console.log('quote',op,quoted.model.displayName,quoted.payableTotal,!!quoted.submissionHold);
   assert.ok((await dialog.innerText()).includes('¥'+quoted.payableTotal.toFixed(4)));
   if(trial==='preview'){await dialog.getByText('取消',{exact:true}).click();return}
   const tag=stage==='script'?trial:stage;
   assert.ok(!state.calls.some(c=>c.tag===tag)&&!quoted.submissionHold&&quoted.expiresAt>Date.now());
   assert.ok(Number.isFinite(quoted.payableTotal)&&quoted.payableTotal>=0&&quoted.payableTotal<=0.30);
   assert.ok(state.calls.reduce((a,c)=>a+c.price,0)+quoted.payableTotal<=1.50);
   const before=session.revision;
   permitted={...quoted,tag};
   await dialog.getByText('确认并继续',{exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await until(()=>session.revision>before&&!session.activeJobId);
   if(session.error)throw Error(session.error.slice(0,140));
   const item=state.calls.at(-1);
   assert.ok(item.jobId&&item.jobId===({analyze:session.analysisJobId,breakdown:session.breakdownJobId,script:session.scriptJobId})[stage]);
   item.completed=true;
   expected=undefined;
   state.summary=info(session);
   await save();
 }
 if (trial==='preview'||trial==='analysis'){
   if(!session.breakdown)await confirm('breakdown','查看参考视频拆解费用');
   if(trial==='analysis'&&!session.analysis){
     if(await btn('继续核对商品').isVisible())await btn('继续核对商品').click();
     await confirm('analyze','开始分析素材');
   }
 }
 const app=page.locator('.cs-reference-workbench');
 const waitForSave=async (op,predicate)=>{
   const revision=session.revision;
   await op();
   await until(()=>session.revision>revision&&predicate(session));
 };
 if(['shots','original'].includes(trial)){
   assert.ok(session.analysis&&session.breakdown);
   const original=trial==='original';
   if(session.script)await btn('上一步').click();
   if(!await btn('超越复刻').isVisible())await app.locator('.rc-settings summary').click();
   await btn('超越复刻').waitFor();
   if(!!session.originalApproach!==original)
     await waitForSave(()=>btn(original?'超越复刻':'分镜复刻').click(),s=>!!s.originalApproach===original);
   if(session.videoSettings.duration!==8)
     await waitForSave(()=>app.getByLabel('成片时长').selectOption('8'),s=>s.videoSettings.duration===8);
   if(session.videoSettings.generateAudio)
     await waitForSave(()=>app.getByLabel('成片声音').selectOption('off'),s=>!s.videoSettings.generateAudio);
   assert.equal(session.breakdownJobId,state.calls.find(c=>c.tag==='breakdown').jobId);
   assert.equal(session.analysisJobId,state.calls.find(c=>c.tag==='analyze').jobId);
   if(!session.script)await confirm('script','生成脚本');
 }
 if(trial==='revision'){
   const before=session.script;
   const parts=s=>s.split(/(?=^## [\d.]+–[\d.]+ 秒)/mu);
   assert.ok(before&&parts(before).length>=3&&session.originalApproach);
   await app.getByRole('button',{name:'修改第 2 镜'}).click();
   await app.getByLabel('选择要修改的镜头').selectOption('1');
   await app.getByLabel('给创作助手发消息').fill('让光线从左侧照在蓝色收纳盒的开口边缘，镜头保持静止。');
   await confirm('script','发送修改意见');
   assert.notEqual(parts(session.script)[2],parts(before)[2]);
   assert.deepEqual(parts(session.script).toSpliced(2,1),parts(before).toSpliced(2,1));
   assert.equal(session.versions.at(-1).revisedShot,1);
   state.otherShotsUnchanged=true;
 }
 if(trial==='restore'){
   for(const version of [session.versions[0],session.versions.at(-1)]){
     await app.getByLabel('脚本历史版本',{exact:true}).selectOption(version.id);
     await waitForSave(()=>btn('恢复此版本').click(),s=>s.currentVersionId===version.id);
     assert.equal(session.script,version.script);
     assert.equal(session.originalApproach,version.originalApproach);
     assert.deepEqual(session.videoSettings,version.videoSettings);
   }
   state.restored=true;
 }
 if(session.script&&!['preview','analysis','inspect'].includes(trial)){
   await btn('应用脚本').waitFor();
   await writeFile(join(dir,trial+'.txt'),session.script);
   await page.screenshot({path:join(dir,trial+'.jpg'),type:'jpeg',quality:82});
   await btn('应用脚本').click();
   const generate=page.getByRole('button',{name:/^立即生成视频/});
   await generate.waitFor();
   await page.waitForTimeout(1600);
   assert.equal(await page.getByText(/已解除原脚本版本绑定/).count(),0,'应用后意外丢失脚本来源');
   assert.ok(application?.script===session.script&&application.versionId===session.currentVersionId);
   assert.deepEqual(application.references,session.references);
   await page.screenshot({path:join(dir,trial+'-video.jpg'),type:'jpeg',quality:82});
   state.videoCancelled=false;
   await generate.click({timeout:12000});
   await page.getByText('已取消，未提交生成任务。',{exact:false}).first().waitFor();
   console.log('video checkout',videoRequest);
   assert.ok(state.videoCancelled&&videoRequest?.matched&&videoRequest.price>=0);
   assert.equal(videoRequest.duration,8);
   assert.equal(videoRequest.audio,false);
   (state.videoChecks??={})[trial]=videoRequest;
 }
 state.summary=info(session);
 await save();
 console.log(JSON.stringify(state.summary));
}catch(e){
 if(check(session))await page.screenshot({path:join(dir,'error-'+trial+'.jpg'),type:'jpeg',quality:76}).catch(()=>{});
 throw e;
}finally{
 await browser.close();
}
