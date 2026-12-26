// Check real local catalog choices, without sending assets or creating a job.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {writeFile,mkdir} from 'node:fs/promises';
export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN;
 assert.equal(origin,'http://127.0.0.1:5000');
 const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
 assert.ok(token&&user);
 const headers={Authorization:'Bearer '+token};
 const report={models:[],tests:[],errors:[],images:[],clone:[]};
 const modelRes=await fetch(origin+'/api/video/models?surface=digital-human',{headers});
 const data=await modelRes.json();
 report.models=(data.models||[]).map(row=>row.name||row.displayName||row.model_name);
 console.log('digital models',modelRes.status,report.models.length,JSON.stringify(report.models.slice(0,5)));
 if(args.includes('--models-only'))return;
 const folder='.codex-evidence/commerce-creation-actions-'+Date.now();await mkdir(folder,{recursive:true});
 const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');},{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers});assert.ok(auth.ok(),'local session '+auth.status());
  await ctx.grantPermissions(['microphone'],{origin});
  const page=await ctx.newPage();page.setDefaultTimeout(11000);
  page.on('pageerror',e=>report.errors.push(e.name));
  const go=async path=>{await page.goto(origin+'/commerce'+path,{waitUntil:'domcontentloaded'});await page.waitForTimeout(1300);};
  await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
   return route.abort();
  });
  async function checkLayout(selector,name){
   const el=page.locator(selector);
   await el.waitFor();
   for(const width of [1440,1024,390]){
    await page.setViewportSize({width,height:900});
    await page.waitForTimeout(200);
    const metrics=await el.evaluate(e=>({width:Math.round(e.getBoundingClientRect().width),overflow:e.scrollWidth-e.clientWidth,documentOverflow:document.documentElement.scrollWidth-innerWidth}));
    report[name+'-'+width]=metrics;
    if(width===1440)await page.screenshot({path:folder+'/'+name+'.jpg',quality:85});
    assert.ok(metrics.documentOverflow<=1,name+' document overflow at '+width);
    if(width===1440)assert.equal(metrics.width,464,name+' desktop panel');
   }
   await page.setViewportSize({width:1440,height:900});
  }
  async function test(name,fn){
   try{await fn();report.tests.push({name,pass:true});console.log('ok',name);}
   catch(e){report.tests.push({name,pass:false,error:e.message.split('\n')[0].slice(0,150)});console.log('fail',name,report.tests.at(-1).error,e.message.match(/waiting for .{1,110}/)?.[0]||'');await page.screenshot({path:folder+'/'+name+'.jpg'}).catch(()=>{});}
  }
  await test('image-tools',async()=>{
   await go('/toolbox/image-generation');
   const buttons=page.locator('.cs-scenes-nav section button');await buttons.first().waitFor();
   assert.equal(await buttons.count(),11);
   for(let i=0;i<11;i++){
    const button=buttons.nth(i),name=await button.locator('b').innerText();
    await button.click();await page.waitForURL(url=>url.searchParams.has('tool'));
    await page.waitForTimeout(150);const key=new URL(page.url()).searchParams.get('tool');
    assert.ok(key);report.images.push({name,key});
    await page.locator('.cs-scenes-nav section button[aria-current=page]').getByText(name,{exact:true}).waitFor();
   }
   assert.equal(new Set(report.images.map(r=>r.key)).size,11);
  });
  await test('canvas-selection',async()=>{
   await go('');
   await page.getByRole('tab',{name:'画布',exact:true}).click();
   await page.locator('[data-discovery-id="e5cd2a24-4b85-432f-a420-678162d31fcf"] .cd-card-open').click();
   await page.getByRole('button',{name:'选服装图并使用'}).click();
   const dialog=page.getByRole('dialog',{name:'选择或上传素材'});
   await dialog.waitFor();await dialog.locator('input[type=file]').first().waitFor({state:'attached'});
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   await page.getByRole('button',{name:'选服装图并使用'}).waitFor();
  });
  await test('canvas-copy-recovery',async()=>{
   await go('');
   await page.getByRole('tab',{name:'画布',exact:true}).click();
   const id='6b98667c-0052-4741-9961-3fd343ba5036',ids=[];
   await page.locator('[data-discovery-id="'+id+'"] .cd-card-open').click();
   await page.route('**/api/commerce/v1/discover/items/'+id+'/copy',route=>{
    ids.push(route.request().postDataJSON().operationId);
    return route.fulfill({status:503,json:{error:'本次未能保存，请再次尝试'}});
   });
   for(let n=0;n<2;n++){
    await page.getByRole('button',{name:'复制到我的画布'}).click();
    await page.getByText('本次未能保存，请再次尝试',{exact:false}).first().waitFor();
   }
   assert.ok(ids[0]);assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);
  });
  await test('digital-human-recording',async()=>{
   await go('');
   await page.locator('.cs-shortcuts').getByRole('button',{name:'数字人',exact:true}).click();
   await page.waitForURL('**/commerce/toolbox/digital-human');
   assert.ok(report.models.length);
   for(const [mode,label] of [['视频改口型','上传人物视频'],['照片说话','上传人物照片']]){
    await page.getByText(mode,{exact:true}).first().click();
    await page.locator('input[aria-label="'+label+'"]').waitFor({state:'attached'});
   }
   await page.getByRole('tab',{name:'上传或录音'}).click();
   if(args.includes('--layout')){
    await checkLayout('section[aria-label="数字人创作"]','human-editor');
    await page.getByRole('button',{name:'历史',exact:true}).click();
    await page.getByRole('button',{name:'预览',exact:true}).click();
    assert.match(await page.locator('select[aria-label="数字人模型"] option:checked').innerText(),/¥[0-9.]+\/(次|秒)/);
   }
   await page.getByRole('button',{name:'直接录音'}).click();
   const modal=page.getByRole('dialog',{name:'录制口播'});
   const stop=modal.getByRole('button',{name:'停止录音'});
   await stop.waitFor();await page.waitForTimeout(1800);await stop.click();
   await modal.getByRole('button',{name:'使用录音'}).waitFor();
   await page.waitForFunction(()=>document.querySelector('audio[aria-label="试听录音"]')?.duration>0);
   report.testRecordingSeconds=await modal.locator('audio').evaluate(async audio=>{await audio.play();audio.pause();return audio.duration;});
   await modal.getByRole('button',{name:'取消'}).click();await modal.waitFor({state:'hidden'});
   await page.locator('audio[aria-label="试听录音"]').waitFor({state:'detached'});
   assert.equal(await page.locator('audio[aria-label="试听录音"]').count(),0);
   await page.getByRole('button',{name:'直接录音'}).click();await stop.waitFor();
   await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
   await page.getByRole('button',{name:'新建',exact:true}).click();
   assert.equal(await page.locator('audio[aria-label="试听录音"]').count(),0);
  });
  await test('remix-cut-editor',async()=>{
   await go('/toolbox/hot-video-remix?mode=batch');
   const root=page.locator('.ca-hot-remix');
   const library='**/api/commerce/asset-library?*';
   const source={id:'10000000-0000-4000-8000-000000000010',type:'video/mp4',name:'片段测试.mp4',size:50000,url:'/api/commerce/assets/10000000-0000-4000-8000-000000000010',createdAt:Date.now(),source:'upload'};
   await page.route(library,route=>route.fulfill({json:{assets:[source],folders:[],total:1,nextOffset:null}}));
   await page.route('**'+source.url,route=>route.fulfill({status:204}));
   let captured;
   await page.route('**/api/commerce/hot-video-remix',route=>{
    if(route.request().method()==='GET')return route.continue();
    captured=route.request().postDataJSON();
    return route.fulfill({status:422,json:{error:'未提交，仅校验片段参数'}});
   });
   await root.getByRole('button',{name:'选择视频',exact:true}).click();
   await page.getByRole('button',{name:'选择素材 片段测试.mp4'}).click();
   await page.locator('.ca-library-confirm').click();
   await root.locator('.ca-hot-remix-sources video[preload=metadata]').first().evaluate(video=>{
    Object.defineProperty(video,'duration',{value:9,configurable:true});
    video.dispatchEvent(new Event('loadedmetadata'));
   });
   await root.locator('.ca-hot-remix-source-main small').filter({hasText:'9.00 秒'}).waitFor();
   if(args.includes('--layout'))await checkLayout('.ca-hot-remix-compose','remix-editor');
   await root.getByRole('button',{name:'自动拆分'}).click();
   const clips=root.locator('.ca-cut-list li');
   assert.equal(await clips.count(),3);
   await root.getByRole('button',{name:'添加片段'}).click();
   assert.equal(await clips.count(),4);
   await root.getByRole('button',{name:'移除第 4 段'}).click();
   await root.getByRole('button',{name:'上移第 2 段'}).click();
   await root.getByRole('button',{name:'查看剪辑方案'}).click();
   await root.getByText('未提交，仅校验片段参数').waitFor();
   assert.equal(captured.action,'quote');assert.equal(captured.targetDuration,9);
   assert.deepEqual(captured.clips.map(c=>c.start),[3,0,6]);
   assert.deepEqual(captured.clips.map(c=>c.assetId),Array(3).fill(source.id));
   await root.getByRole('button',{name:'新建',exact:true}).click();
   assert.equal(await clips.count(),0);
   await page.unroute(library);await page.unroute('**/api/commerce/hot-video-remix');
  });
 }finally{
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();await writeFile(folder+'/results.json',JSON.stringify(report,null,2));
  console.log(folder);
  if(report.tests.some(r=>!r.pass)||report.errors.length)process.exitCode=1;
 }
}
