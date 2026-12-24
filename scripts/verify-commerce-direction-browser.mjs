// Run through the project's local session launcher on an existing synthetic
// reference trial. Default mode only previews/cancels the script quote.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {join} from 'node:path';

const hash=value=>createHash('sha256').update(value).digest('hex');
const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const key=process.env.COMMERCE_REFERENCE_CHECK;
assert.match(key||'',/^[a-z0-9-]{8,40}$/i);
const folder=join('.codex-evidence','commerce-replication-'+key,'trial');
const source=JSON.parse(fs.readFileSync(join(folder,'progress.json'),'utf8'));
const target=join('.codex-evidence','commerce-directions-'+key);
fs.mkdirSync(target,{recursive:true});
const receipt=join(target,'submission.json');
const stage=process.env.COMMERCE_DIRECTION_CHECK||'preview';
assert.ok(['preview','submit','recover'].includes(stage));
assert.match(source.id,/^[a-f0-9]{64}$/i);
assert.equal(source.path,'/toolbox/hot-video-remix?mode=shots&projectId='+source.id);
const before=source.summary.versions;
if(stage==='recover')assert.ok(fs.existsSync(receipt));
const sessionUser=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY).user;
const account=process.env.LOCAL_NAV_ADMIN_TOKEN;
assert.ok(account&&sessionUser);
const browser=await chromium.launch({channel:'chrome',headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',locale:'zh-CN'});
const report={stage,errors:[],blocked:[],attempts:0};
const save=(name,data)=>fs.writeFileSync(join(target,name+'.json'),JSON.stringify(data,null,2));
const snap=name=>page.screenshot({path:join(target,name+'.jpg'),type:'jpeg',quality:88});
const page=await ctx.newPage();
page.setDefaultTimeout(17000);
const button=name=>page.getByRole('button',{name,exact:true});
const app=page.locator('.cs-reference-workbench');
const panel=page.getByRole('region',{name:'同组脚本对比'});
const url=origin+'/commerce'+source.path;
const directions=['problem','demonstration','scene'];
let session,quote,permitted=false,application,jobId;
const verify=s=>s?.id===source.id&&s.referenceVideo?.fileName==='验收-'+key+'-source.mp4'&&
 s.assets?.length===1&&s.assets[0].name==='验收-'+key+'-product.png'&&s.breakdownJobId===source.calls.find(c=>c.tag==='breakdown').jobId&&
 s.analysisJobId===source.calls.find(c=>c.tag==='analyze').jobId&&s.config.extraInstruction.includes('全程静音')&&s.videoSettings.generateAudio===false;
const inGroup=()=>session?.versions.filter(v=>jobId&&v.scriptJobId===jobId&&v.reason==='generated')||[];
const go=async()=>{session=null;await page.goto(url,{waitUntil:'domcontentloaded'});await app.waitFor();await app.getByRole('region',{name:'预览脚本'}).waitFor();await button('应用脚本').waitFor();assert.ok(verify(session))};
try{
 await ctx.addCookies([{name:'auth_token',value:account,url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({account,sessionUser})=>{
  localStorage.setItem('auth_token',account);localStorage.setItem('auth_user',JSON.stringify(sessionUser));sessionStorage.setItem('entered_app','1');
 },{account,sessionUser});
 page.on('pageerror',err=>report.errors.push(err.name));
 page.on('dialog',d=>d.dismiss());
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),op=u.pathname,post=req.method()==='POST';
  const block=()=>{report.blocked.push(op);return route.abort()};
  if(u.origin!==origin)return route.abort();
  if(!post&&!['GET','HEAD','OPTIONS'].includes(req.method()))return block();
  if(!post&&op!=='/api/commerce/prompt-assist')return route.continue();
  if(!['/api/commerce/prompt-assist','/api/commerce/jobs'].includes(op))return block();
  const body=post?req.postDataJSON():{};
  if(op==='/api/commerce/jobs'){
   if(!post||!permitted||!verify(session)||!quote||body.quoteId!==quote.id||body.inputFingerprint!==quote.inputFingerprint||
      !body.clientRequestId||quote.expiresAt<=Date.now()||stage!=='submit'||fs.existsSync(receipt))return block();
   permitted=false;
   const entry={total:quote.payableTotal,operation:quote.operationId,quoteId:quote.id,submittedAt:new Date().toISOString()};
   fs.writeFileSync(receipt,JSON.stringify(entry),{flag:'wx'});
   report.attempts++;
   const response=await route.fetch({timeout:90000,maxRedirects:0,maxRetries:0});
   const data=await response.json();
   jobId=data.job?.id;
   save('submission',{...entry,status:response.status(),jobId});
   return route.fulfill({response});
  }
  if(post){
   if(body.action==='open-reference'){
    if(body.projectId!==source.id||body.newRequestId||body.initialMedia)return block();
   }else{
    if(!verify(session)||body.id!==source.id)return block();
    if(body.action==='edit'){
     if(stage!=='recover'||Object.keys(body.changes).length!==1||!inGroup().some(v=>v.id===body.changes.restoreVersionId))return block();
    }else if(body.action==='apply'){
     if(stage!=='recover'||!inGroup().some(v=>v.id===session.currentVersionId))return block();
    }else if(body.action!=='quote'||body.stage!=='script'||stage==='recover'||body.shotRevision||
      JSON.stringify(body.candidateAngles)!==JSON.stringify(directions))return block();
   }
  }
  const response=await route.fetch({timeout:50000,maxRedirects:0});
  const data=await response.json();
  if(!response.ok())report.errors.push([body.action,response.status(),String(data.error||'').slice(0,120)]);
  if(verify(data.session)&&(!session||session.revision<=data.session.revision))session=data.session;
  if(data.quote)quote=data.quote;
  if(data.application)application=data.application;
  return route.fulfill({response});
 });
 report.build=JSON.parse(fs.readFileSync('public/version.json','utf8')).sourceVersion;
 await go();
 const initial=session.versions.map(v=>hash(v.script).slice(0,12));
 assert.deepEqual(initial.slice(0,before.length),before.map(v=>v.sha));
 report.before=initial.length;
 if(stage!=='recover'){
  assert.equal(session.versions.length,before.length);
  assert.ok(!session.activeJobId&&!fs.existsSync(receipt));
  await button('上一步').click();await button('多版对比').click();
  await button('查看 3 版报价').click();
  const dialog=page.getByRole('alertdialog');await dialog.waitFor();
  assert.equal(quote.operationId,'prompt-assist.remix-script');
  assert.deepEqual(quote.candidateAngles,directions);
  assert.ok(quote.id&&quote.inputFingerprint&&!quote.submissionHold&&quote.expiresAt>Date.now());
  assert.ok(Number.isFinite(quote.payableTotal)&&quote.payableTotal>=0&&quote.payableTotal<=0.30);
  assert.ok((await dialog.innerText()).includes('¥'+quote.payableTotal.toFixed(4)));
  report.payable=quote.payableTotal;
  report.quantity=quote.quantity;
  await snap('quote');
  if(stage==='preview'){
   await dialog.getByRole('button',{name:'取消'}).click();
  }else{
   const preview=JSON.parse(fs.readFileSync(join(target,'preview.json'),'utf8'));
   assert.ok(preview.ok&&preview.payable===quote.payableTotal&&preview.build===report.build);
   permitted=true;
   await dialog.getByRole('button',{name:'确认并继续'}).click({timeout:60000});
   await dialog.waitFor({state:'hidden',timeout:90000});
   assert.equal(report.attempts,1);
   assert.ok(jobId);
  }
 }else{
  jobId=JSON.parse(fs.readFileSync(receipt,'utf8')).jobId;
  assert.ok(jobId);
 }
 if(jobId){
  for(let i=0;i<90&&inGroup().length<3;i++){
   if(session?.error)throw Error(session.error.slice(0,150));
   await page.waitForTimeout(1800);
  }
  const versions=inGroup();assert.equal(versions.length,3);
  assert.equal(session.versions.length,before.length+3);
  assert.equal(session.activeJobId,undefined);
  assert.deepEqual(versions.map(v=>v.rewriteAngle),directions);
  assert.ok(versions.every(v=>v.validated&&v.sourceAnalysisJobId===session.analysisJobId&&v.sourceBreakdownJobId===session.breakdownJobId));
  report.versions=versions.map(v=>({angle:v.rewriteAngle,sha:hash(v.script),seconds:v.videoSettings.duration}));
  for(const v of versions)fs.writeFileSync(join(target,v.rewriteAngle+'.md'),v.script);
  await button('逐镜对比').waitFor();await page.waitForTimeout(350);await snap('conversation');await button('逐镜对比').click();await panel.waitFor();await page.waitForTimeout(420);await snap(stage==='recover'?'recovered':'versions');
  if(stage==='recover'){
   const download=page.waitForEvent('download');
   await button('下载整组脚本').click();
   const downloaded=await download;
   const txt=join(target,'三版完整脚本.txt');
   await downloaded.saveAs(txt);
   const body=fs.readFileSync(txt,'utf8').replace(/\r\n/g,'\n');
   assert.ok(versions.every(v=>body.includes(v.script.replace(/\r\n/g,'\n'))));
   report.downloadMatched=true;
   const choose=async title=>{
    const card=panel.locator('article').filter({hasText:title});
    if(!(await card.locator('[disabled]').count()))await card.getByRole('button',{name:'选用此版'}).click();
    await card.getByRole('button',{name:'当前使用'}).waitFor();
   };
   await choose('场景种草');
   assert.equal(session.currentVersionId,versions[2].id);
   await go();await button('逐镜对比').click();await panel.waitFor();
   assert.equal(session.currentVersionId,versions[2].id);
   assert.equal(session.script,versions[2].script);
   report.recovered=true;
   await page.getByLabel('对比镜头').selectOption('1');await snap('second-shot');
   await choose('商品演示');await button('应用脚本').click();
   await page.getByRole('button',{name:/^立即生成视频/}).waitFor();
   assert.equal(application.versionId,versions[1].id);
   assert.equal(application.script,versions[1].script);
   assert.deepEqual(application.references,session.references);
   report.applicationMatched=true;await page.waitForTimeout(650);await snap('selected-video');
  }
 }
 assert.equal(report.errors.length,0);
 report.ok=true;
}catch(error){
 report.reason=String(error.message).split('\n')[0].slice(0,175);
 report.hasProject=!!session;
 report.terminalError=session?.error?.slice(0,160);
 if(session)await snap('inspect-'+stage).catch(()=>{});
 process.exitCode=1;
}finally{
 await browser.close();save(stage,report);
 console.log(JSON.stringify(report));
}
