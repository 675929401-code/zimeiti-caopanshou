import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

export async function main(args) {
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.LOCAL_NAV_ADMIN_TOKEN;
 assert.equal(origin,'http://127.0.0.1:5000');assert.ok(token);
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:900}});
 try{
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}});
  assert.ok(auth.ok(),'读取带货会话 '+auth.status());
  const catalog={};
  for(const [key,query] of Object.entries({
   text:'kind=video&operationId=video.generate&referenceImages=0',
   standard:'kind=video&operationId=video.generate&referenceImages=0&duration=10&resolution=720p&aspectRatio=9:16',
   product:'kind=video&operationId=video.generate&referenceImages=1',
   multiple:'kind=video&operationId=video.generate&referenceImages=3&duration=5&resolution=720p&aspectRatio=9:16',
   frames:'kind=video&operationId=video.generate&firstFrame=1&lastFrame=1&referenceImages=2',
   audio:'kind=video&operationId=video.generate&referenceImages=1&referenceAudios=1',
   reference:'kind=video&operationId=video.generate&referenceImages=1&sourceVideos=1',
   depth:'kind=video&operationId=depth-video-clone.generate&sourceVideos=1&referenceImages=1&referenceAudios=1',
   image:'kind=image&operationId=image.default',detail:'kind=image&operationId=detail-set.generate&referenceImages=1',
   agent:'kind=agent&operationId=agent.chat',
  })){
   const res=await ctx.request.get(origin+'/api/commerce/models?'+query);
   assert.ok(res.ok(),key+' '+res.status());
   const data=await res.json();
   const models=data.models.map(({id,displayName,memberBilling,publicPrice,memberChannelIds,memberResolutionOptions,tierLabel,memberPrice,modeCompatible,selectionCompatible,generationReady,readinessMessage,capabilities})=>({
    id,displayName,memberBilling,publicPrice,variants:memberChannelIds?.length,memberResolutionOptions,tierLabel,memberPrice,modeCompatible,selectionCompatible,generationReady,readinessMessage,
    capabilities:Object.fromEntries(Object.entries(capabilities||{}).filter(([key])=>/^(?:available|resolutionOptions|durationSeconds|durationOptions|minDuration|maxDuration|supportedModes|supports.+|maxReference.+)$/.test(key))),
   }));
   catalog[key]={models,preferred:data.defaultCompatibleModelId};
   console.log(key,models.length,models.filter(m=>m.generationReady&&m.modeCompatible!==false).length);
  }
  const path=args.find(v=>/^--output=\.codex-evidence\/[a-z0-9-]+\/[a-z0-9-]+\.json$/.test(v));
  if(path)await writeFile(path.slice(9),JSON.stringify(catalog,null,2));
  if(args.includes('--verify')){
   if(args.includes('--ui')){
    const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
    assert.ok(user);
    await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
    await ctx.addInitScript(({token,user})=>{
     localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
    },{token,user});
    const page=await ctx.newPage();
    page.setDefaultTimeout(16000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message.slice(0,120)));
    await page.route('**/*',r=>{
     const u=new URL(r.request().url());
     if(u.origin!==origin||!['GET','HEAD','OPTIONS'].includes(r.request().method()))return r.abort();
     return r.continue();
    });
    for(const kind of ['video','image']){
     await page.goto(origin+'/commerce/toolbox/'+kind+'-generation'+(kind==='video'?'?mode=direct':''),{waitUntil:'domcontentloaded'});
     const trigger=page.getByTestId('commerce-'+kind+'-model-trigger');
     await trigger.filter({hasText:'¥'}).waitFor();
     await trigger.click();
     const popup=page.getByRole('dialog',{name:kind==='video'?'选择生成模型':'选择生图模型'});
     const rows=page.getByRole('button',{name:/^选择模型 /});
     await rows.first().waitFor();
     const labels=await rows.allTextContents();
     assert.equal(new Set(await rows.evaluateAll(rs=>rs.map(r=>r.getAttribute('aria-label')))).size,labels.length);
     for(const text of labels){assert.match(text,/¥[0-9.]+\/(?:张|次|秒|百万 Token)/);assert.doesNotMatch(text,/渠道|高瑞|ToAPIs|Secure Skill|· G\d+/i);}
     await page.waitForFunction(()=>[...document.querySelectorAll('button[data-model-id] img')].every(i=>i.complete&&i.naturalWidth>0));
     const dimensions=await rows.first().boundingBox();
     console.log(kind+' menu',labels.length,dimensions?.height,'popup',(await popup.count())? (await popup.boundingBox())?.width:'');
     if(path)await page.screenshot({path:path.slice(9).replace(/\.json$/,'-'+kind+'.jpg'),quality:83});
     const target=rows.nth(Math.min(1,labels.length-1));
     const name=(await target.getAttribute('aria-label')).slice('选择模型 '.length);
     await target.click();await trigger.filter({hasText:name}).waitFor();
     assert.ok((await trigger.innerText()).includes('¥'));
    }
    assert.deepEqual(errors,[]);
   }
   const retry=await ctx.request.get(origin+'/api/commerce/models?kind=video&operationId=video.generate&duration=10&referenceImages=0&resolution=9999p&aspectRatio=9:16');
   assert.equal(retry.status(),200);
   const empty=await retry.json();
   assert.equal(empty.models.length,0);
   assert.ok(empty.settingsOptions.resolutionOptions.some(s=>s.toLowerCase()==='720p'));
   for(const tier of ['中端','中高端','高端'])assert.ok(catalog.product.models.some(m=>m.displayName.startsWith('Seedance')&&m.tierLabel===tier),tier);
   for(const [group,{models,preferred}] of Object.entries(catalog)){
    assert.equal(new Set(models.map(m=>m.displayName)).size,models.length,group+' duplicate');
    for(const item of models)assert.doesNotMatch(item.displayName,/渠道|高瑞|ToAPIs|Secure Skill|(?:^|[ ·])G\d+/i);
    if(!['agent','image','detail','depth'].includes(group)){
      assert.ok(models.length,group+' missing video capabilities');
      for(const model of models){
        assert.ok(model.generationReady&&model.selectionCompatible&&model.modeCompatible,group+' unavailable model');
        assert.match(model.memberPrice,/^¥[0-9.]+\/(?:秒|次|百万 Token)$/);
        assert.equal(model.memberPrice.split('/')[1],({token:'百万 Token',per_use:'次',output_second:'秒'})[model.memberBilling.unit]);
      }
    }
    if(group!=='depth'){
     assert.ok(models.some(m=>m.generationReady),group+' no active model');
     if(preferred)assert.ok(models.some(m=>m.id===preferred),group+' missing default');
    }
   }
  }
 }finally{
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
 }
}
