// Use real isolated copy results and the live local model catalog. No model or media requests leave the machine.
import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN;
 assert.equal(origin,'http://127.0.0.1:5000');
 const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
 const {user}=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}');
 assert.ok(token&&user);
 const root=path.resolve(args.find(arg=>arg.startsWith('--folder='))?.slice(9)||'');
 assert.ok(root.startsWith(path.resolve('.codex-evidence')+path.sep));
 const catalog=JSON.parse(await readFile(path.join(root,'gallery-fixtures.json'),'utf8'));
 const inventory=JSON.parse(await readFile(path.join(root,'gallery-copies.json'),'utf8'));
 assert.equal(catalog.length,inventory.total);
 assert.ok(catalog.length>0&&inventory.isolated);
 const dir=path.join(root,'rail-'+Date.now());await mkdir(dir);
 const output={dir,tests:[],jobs:0,errors:[],matches:[],requests:[]};
 let activeCase='';
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
  },{token,user});
  assert.ok((await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}})).ok());
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  page.on('response',async response=>{
   const u=new URL(response.url());
   if(u.origin!==origin||!u.pathname.startsWith('/api/commerce/'))return;
   if(!response.ok()&&response.status()===409&&['/api/commerce/canvases','/api/commerce/quotes'].includes(u.pathname))return;
   if(!response.ok()){output.requests.push({id:activeCase,api:u.pathname,status:response.status()});return;}
   if(u.pathname!=='/api/commerce/models')return;
   const row={id:activeCase,query:u.search,status:response.status()};output.requests.push(row);
   const data=await response.json().catch(()=>null);
   if(data){row.count=data.models?.length;row.ready=data.generationReadyCount;row.available=data.settingsOptions?.resolutionOptions;}
  });
  page.on('pageerror',e=>output.errors.push(e.message.slice(0,140)));
  page.on('dialog',d=>d.type()==='prompt'?d.accept('10'):d.dismiss());
  const conversation=randomUUID(),job=randomUUID(),text='深蓝保温杯在落地窗前，逆光展示杯盖密封结构。';
  const product={id:randomUUID(),type:'image/png',name:'验收蓝杯.png',url:'/commerce/home-tools/digital-human.svg',createdAt:Date.now(),size:125,source:'upload'};
  const assets=[product,...catalog.flatMap(({draft})=>draft.reference_elements_json.map(r=>({...product,id:r.assetId,type:r.type,name:r.name})))];
  const turns=[{id:randomUUID(),role:'user',content:'写一条短视频提示词',assetIds:[product.id],jobId:job},{id:randomUUID(),role:'assistant',content:text,jobId:job},{id:randomUUID(),role:'user',content:'新的一轮',jobId:randomUUID()}];
  const quotes=[],graphs=[],copies=[],inputs=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   if(p==='/api/commerce/jobs'&&req.method()==='POST')output.jobs++;
   if(req.method()==='GET'){
    if(p==='/api/commerce/assets')return route.fulfill({json:{assets:[product]}});
    if(p==='/api/commerce/jobs')return route.fulfill({json:{jobs:[]}});
    if(p==='/api/commerce/conversations')return route.fulfill({json:{conversations:[{id:conversation,title:'保温杯',createdAt:Date.now(),updatedAt:Date.now(),messages:turns}]}});
    if(p==='/api/commerce/asset-library'&&u.searchParams.has('ids')){
     const ids=u.searchParams.get('ids').split(',');
     return route.fulfill({json:{assets:assets.filter(a=>ids.includes(a.id))}});
    }
    if(p==='/api/commerce/canvases')return route.fulfill({json:{ownerId:user.id,canvases:[]}});
    if(p.startsWith('/commerce/discovery/media/')||p.startsWith('/api/commerce/assets/'))return route.fulfill({status:204});
    return route.continue();
   }
   if(p.startsWith('/api/commerce/v1/discover/items/')&&p.endsWith('/copy')){
    const id=p.split('/').at(-2),r=catalog.find(row=>row.itemId===id);
    if(r){copies.push(id);return route.fulfill({json:{...r,operationId:req.postDataJSON().operationId}});}
   }
   if(p==='/api/commerce/quotes'){
    if(!u.searchParams.has('estimate'))quotes.push(req.postDataJSON());
    return route.fulfill({status:409,json:{error:'本机预检已拦截，无生成任务。'}});
   }
   if(p==='/api/commerce/canvases'){graphs.push(req.postDataJSON());}
   return route.fulfill({status:409,json:{error:'本机隔离验证。'}});
  });
  async function check(label,fn){
   try{await fn();output.tests.push({label,pass:true});console.log('ok',label);}
   catch(e){
    const info={label,pass:false,error:e.message.slice(0,290),path:new URL(page.url()).pathname,notice:(await page.locator('[role="alert"],.ca-notice,.ca-toast').allTextContents().catch(()=>[])).join(' ').slice(0,130)};
    output.tests.push(info);console.log('FAIL',JSON.stringify(info));
    await page.screenshot({path:path.join(dir,'failure-'+output.tests.length+'.jpg')}).catch(()=>{});
   }
   await writeFile(path.join(dir,'checks.json'),JSON.stringify(output,null,2));
  }
  const tab=key=>page.locator('[data-testid=commerce-workspace][data-tab="'+key+'"]');
  const rail=page.locator('.ca-rail>nav');
  const go=async path=>{await page.goto(origin+'/commerce'+path,{waitUntil:'domcontentloaded'});await rail.waitFor();};
  const button=(root,name)=>root.getByRole('button',{name,exact:true}).first();
  const waitUntil=async(fn,ms=7000)=>{const start=Date.now();while(Date.now()-start<ms){if(await fn())return;await page.waitForTimeout(100);}throw Error('condition timed out');};
  const readInput=async(kind,expected,quickBrief=false)=>{
   await tab(kind).waitFor();
   const b=page.locator('.ca-generate-row .ca-primary');
   await b.waitFor();
   if(quickBrief&&kind==='video'){
     const raw=page.getByLabel('视频创作要求',{exact:true});
     assert.equal(await raw.inputValue(),expected,'对话和资产移交必须保留原始描述');
     assert.equal(await page.getByTestId('video-shot-plan').count(),0,'完整文案直接进报价');
   }
   await waitUntil(()=>b.isEnabled()).catch(()=>{});
   assert.ok(await b.isEnabled(),'不可提交 '+(await b.getAttribute('title')||await b.innerText()));
   const old=quotes.length;
   await b.click();await waitUntil(()=>quotes.length>old,3000);
   const q=quotes.at(-1);
   assert.equal(q.kind,kind);
   assert.ok(q.prompt.trim()===expected.trim(),'应用后的提示词与案例不一致');
   return q;
  };
  if(!args.includes('--gallery-only')){
   for(const [label,kind] of [['Agent','agent'],['AI 视频','video'],['AI图片','image'],['画布','canvas'],['资产','assets']]){
    await check('导航 '+label,async()=>{
     await go('');
     await button(rail,label).click();await tab(kind).waitFor();
    });
   }
   for(const [label,kind] of [['用于图片','image'],['用于视频','video'],['放入画布','canvas']]){
    await check('对话 '+label,async()=>{
     await go('/agent-chat?conversation='+conversation);
     await button(page.locator('.ca-message-actions'),label).click();
     if(kind==='canvas'){
      await tab(kind).waitFor();
      await page.getByText('对话指令',{exact:true}).first().waitFor();
      await page.getByText('商品参考',{exact:true}).first().waitFor();
      await waitUntil(()=>graphs.length>0,4500);
      const graph=JSON.stringify(graphs.at(-1));assert.ok(graph.includes(product.id)&&graph.includes(text)&&graph.includes('instruction')&&graph.includes('reference'));return;
     }
     const q=await readInput(kind,text,true);assert.deepEqual(q.references.map(r=>r.id),[product.id]);
    });
   }
   for(const kind of ['video','image']){
    await check('资产 '+kind,async()=>{
     await go('/assets');await button(page,'预览：'+product.name).click();
     await button(page.getByRole('dialog'),kind==='image'?'用于图片':'用于视频').click();
     await tab(kind).waitFor();
     const input=page.getByLabel(kind==='image'?'图片创作要求':'视频创作要求',{exact:true});await input.waitFor();
     await input.fill(text);
     const q=await readInput(kind,text,true);assert.deepEqual(q.references.map(r=>r.id),[product.id]);
    });
   }
  }
  const include=args.includes('--all')?catalog:[catalog[0],catalog[2],catalog[6],catalog.find(x=>x.kind==='image'),catalog.find(x=>x.kind==='image'&&!x.draft.reference_elements_json.length)];
  const filter=args.find(x=>x.startsWith('--only='))?.slice(7).split(',');
  if(!filter&&args.includes('--all')){
   await check('发现精选、分类与搜索',async()=>{
    await go('');
    const gallery=page.locator('.ca-discovery-gallery');
    await gallery.locator('[data-discovery-id]').first().waitFor();
    const featured=await gallery.locator('[data-kind=video]').evaluateAll(nodes=>nodes.map(node=>node.dataset.discoveryId));
    assert.equal(featured.length,inventory.featured);
    const search=gallery.getByRole('searchbox');
    const videos=catalog.filter(r=>r.kind==='video');
    const last=videos.find(r=>!featured.includes(r.itemId))||videos.at(-1);
    await search.fill(last.draft.title);
    await gallery.locator('[data-discovery-id="'+last.itemId+'"]').waitFor();
    await search.clear();await gallery.getByRole('tab',{name:'视频',exact:true}).click();
    assert.equal(await gallery.locator('[data-kind=video]').count(),catalog.filter(r=>r.kind==='video').length);
   });
  }
  for(const r of include){
   activeCase=r.itemId.slice(0,5);
   if(filter&&!filter.includes(activeCase))continue;
   const {draft,kind,itemId}=r,meta=draft.metadata_json;
   await check('同款 '+draft.title+' '+itemId.slice(0,5),async()=>{
    if(await rail.isVisible())await button(rail,'首页').click();else await go('');
    await tab('home').waitFor();await page.getByRole('tab',{name:kind==='image'?'图片':'视频',exact:true}).click();
    await page.locator('[data-discovery-id="'+itemId+'"] .cd-card-open').click();
    await button(page.getByRole('dialog'),'一键同款').click();
    await tab(kind).waitFor();assert.equal(copies.at(-1),itemId);
    const q=await readInput(kind,draft.prompt_text);
    inputs.push({itemId,input:q});
    await writeFile(path.join(dir,'draft-inputs.json'),JSON.stringify(inputs));
    assert.deepEqual(q.references.map(r=>[r.id,r.slot]),draft.reference_elements_json.map(r=>[r.assetId,r.slot]));
    assert.equal(q.aspectRatio,meta.aspect_ratio);
    assert.equal(q.resolution.toLowerCase(),meta.resolution.toLowerCase());
    if(kind==='video'){assert.equal(q.duration,meta.duration); if(typeof meta.generate_audio==='boolean')assert.equal(q.generateAudio??true,meta.generate_audio);}
    else {
     assert.equal(q.format.toUpperCase(),meta.format.toUpperCase());
     assert.equal(q.duration,undefined,'图片不能带入视频时长');
     assert.equal(q.generateAudio,undefined);
    }
    output.matches.push({itemId,kind,refs:q.references.length,duration:q.duration,ratio:q.aspectRatio,resolution:q.resolution});
   });
  }
  // Optional real estimate for the editor payload. Reuse only our own synthetic,
  // unbranded sample from verify-commerce-member-paths. No paid confirmation.
  if(args.includes('--check-image-rates')){
   await check('本机图片估价',async()=>{
    const sample='蓝色纸盒-无品牌-本机验收.png';
    const search=await ctx.request.get(origin+'/api/commerce/asset-library?collection=assets&kinds=image&q='+encodeURIComponent(sample));
    assert.equal(search.status(),200);
    const uploaded=(await search.json()).assets.find(a=>a.name===sample&&a.type==='image/png');
    assert.ok(uploaded,'先运行 verify-commerce-member-paths 的本机测试商品图检查');
    output.estimates=[];
    for(const {input,itemId} of inputs.filter(r=>r.input.kind==='image')){
     assert.ok(input.references.length<=1&&!input.imageReferenceDocument?.mentions?.length);
     const data={...input,references:input.references.map(ref=>({...ref,id:uploaded.id}))};
     const response=await ctx.request.post(origin+'/api/commerce/quotes?estimate=1',{data,headers:{Origin:origin},maxRedirects:0});
     const result=await response.json();
     assert.equal(response.status(),200,String(result.error||'无法预估').slice(0,90));
     assert.ok(result.quote.payableTotal>0);
     output.estimates.push({itemId,price:result.quote.payableTotal,resolution:input.resolution,model:result.quote.model.displayName});
    }
    assert.equal(output.estimates.length,catalog.filter(r=>r.kind==='image').length);
   });
  }
  await writeFile(path.join(dir,'checks.json'),JSON.stringify(output,null,2));
  assert.ok(output.tests.length);
  assert.equal(output.jobs,0);assert.deepEqual(output.errors,[]);
  assert.ok(output.tests.every(v=>v.pass),'部分入口需要修复');
 }finally{
  await writeFile(path.join(dir,'checks.json'),JSON.stringify(output,null,2));console.log(dir);await browser.close();
 }
}
