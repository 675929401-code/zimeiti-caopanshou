// Local verification harness. Use the session launcher, not an exported user token.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN, token=process.env.LOCAL_NAV_ADMIN_TOKEN;
 const {user}=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}');
 assert.equal(origin,'http://127.0.0.1:5000');assert.ok(token&&user);
 const folder=path.resolve(args.find(v=>v.startsWith('--folder='))?.slice(9)||'');
 assert.ok(folder.startsWith(path.resolve('.codex-evidence')+path.sep));
 const meta=JSON.parse(await fs.readFile(folder+'/gallery-copies.json','utf8'));
 assert.ok(meta.isolated&&meta.paidCalls===0);
 const fx=JSON.parse(await fs.readFile(folder+'/gallery-fixtures.json','utf8'));
 const ids=Array.from(new Set(fx.flatMap(i=>i.draft.reference_elements_json).filter(r=>r.type==='image/png').map(r=>r.assetId))).slice(0,5);
 assert.equal(ids.length,5);
 const assets=ids.map((id,index)=>({id,type:'image/png',name:'Role'+index+'.png',source:'upload',url:'/commerce/home-tools/digital-human.svg',createdAt:Date.now(),size:125}));
 const items=[
  ['virtual-try-on','change-cloth',['model','cloth','pants']],
  ['product-in-use','product-use',['model','product']],
  ['person-in-scene','background-change',['model','background']],
  ['garment-variation','clothing-redesign',['cloth','material','print']],
  ['model-face-replace','change-face',['model','face']],
  ['face-blend','face-fusion',['face1','face2']],
  ['face-views','face-turnaround',['face']],
  ['character-views','character-sheet',['model']],
  ['white-background','white-background',['product']],
  ['photoreal-person','portrait-realism',['model']],
  ['retouch','image-refine',['product']],
 ];
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 const report={tests:[],restored:[],jobs:0,errors:[]},inputs=[];
 try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');},{token,user});
  assert.ok((await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}})).ok());
  const requests=[];
  await ctx.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==origin)return route.abort();
   if(req.method()==='GET'){
    if(p==='/api/commerce/asset-library')return route.fulfill({json:{assets,folders:[],total:assets.length,nextOffset:null}});
    if(p==='/api/commerce/assets')return route.fulfill({json:{assets}});
    if(p==='/api/commerce/jobs')return route.fulfill({json:{jobs:[]}});
    return route.continue();
   }
   if(p==='/api/commerce/quotes'){
    requests.push({estimate:u.searchParams.has('estimate'),input:req.postDataJSON()});
    if(u.searchParams.has('estimate'))return route.fulfill({status:200,json:{quote:{payableTotal:0.2}}});
   }
   if(p==='/api/commerce/jobs')report.jobs++;
   return route.fulfill({status:409,json:{error:'本地测试停止在报价前。'}});
  });
  for(const [key,skillId,slots] of items){
   const page=await ctx.newPage();
   page.on('pageerror',e=>report.errors.push([key,e.message.slice(0,108)]));
   page.setDefaultTimeout(6500);
   const row={key,skillId,slots,pass:false};report.tests.push(row);
   try{
    await page.goto(origin+'/commerce/toolbox/image-generation?tool='+key,{waitUntil:'domcontentloaded'});
    await page.locator('.ca-skill-chip').waitFor();
    assert.deepEqual(await page.locator('.ca-slot').evaluateAll(nodes=>nodes.map(a=>a.dataset.slot)),slots);
    const generate=page.locator('.ca-generate-row .ca-primary');
    assert.ok(await generate.isDisabled(),'empty input must be blocked');
    const text=page.getByLabel('图片创作要求',{exact:true});
    assert.equal(await text.inputValue(),'','unexpected draft from another tool');
    await text.fill('按角色保留主图细节 '+skillId);
    const before=requests.length;
    // Select in reverse order to expose binding by upload sequence instead of role.
    for(let i=slots.length-1;i>=0;i--){
     await page.locator('.ca-slot[data-slot="'+slots[i]+'"] .ca-slot-upload').click();
     await page.getByRole('button',{name:'选择素材 '+assets[i].name,exact:true}).click();
     await page.locator('.ca-library-confirm').click();
     await page.locator('.ca-library-dialog').waitFor({state:'hidden'});
    }
    await page.waitForTimeout(700);
    await generate.click();
    await page.waitForTimeout(320);
    const sent=requests.slice(before);
    const submitted=sent.find(r=>!r.estimate)?.input;
    const estimate=sent.filter(r=>r.estimate&&r.input.references?.length===slots.length).at(-1)?.input;
    row.events=sent.map(r=>[r.estimate,r.input.references.length]);
    assert.ok(submitted,'missing checkout request');
    assert.equal(submitted.skillId,skillId);
    assert.equal(submitted.kind,'image');assert.equal(submitted.prompt,'按角色保留主图细节 '+skillId);
    assert.equal(submitted.references.length,slots.length);
    const bySlot=s=>s.references.map(r=>[r.slot,ids.indexOf(r.id)]);
    row.order=bySlot(submitted);
    assert.deepEqual([...row.order].sort(),slots.map((slot,i)=>[slot,i]).sort());
    if(estimate){row.estimateOrder=bySlot(estimate);assert.deepEqual(bySlot(estimate),row.order);}
    inputs.push({itemId:key,input:submitted});row.pass=true;
   }catch(e){row.error=e.message.split('\n').slice(0,4).join(' ').slice(0,205);console.log('fail',key,row.error); if(!report.tests.filter(x=>x.error).slice(1).length)await page.screenshot({path:folder+'/role-error.jpg'});}
   finally{await page.close();}
   console.log(key,row.pass,JSON.stringify(row.order));
   await fs.writeFile(folder+'/role-browser.json',JSON.stringify(report,null,2));
   if(report.tests.length===2&&!report.tests.some(r=>r.pass))break;
  }
  await fs.writeFile(folder+'/role-inputs.json',JSON.stringify(inputs,null,2));
  assert.equal(inputs.length,items.length);
  // Re-enter via a fresh page, change tools in-place, then use browser history.
  const page=await ctx.newPage();
  page.setDefaultTimeout(9000);
  const checkRestored=async ([key,skillId,slots])=>{
    await page.waitForURL(url=>url.searchParams.get('tool')===key);
    await page.waitForFunction(({skillId,slots})=>{
      const input=document.querySelector('[aria-label="图片创作要求"]');
      if(input?.value!=='按角色保留主图细节 '+skillId||document.querySelectorAll('.ca-slots .ca-material').length!==slots.length)return false;
      return slots.every((slot,i)=>document.querySelector('.ca-slot[data-slot="'+slot+'"] .ca-material img')?.alt==='Role'+i+'.png');
    },{skillId,slots});
    report.restored.push(key);
    await fs.writeFile(folder+'/role-browser.json',JSON.stringify(report,null,2));
  };
  await page.goto(origin+'/commerce/toolbox/image-generation?tool=virtual-try-on',{waitUntil:'domcontentloaded'});
  await checkRestored(items[0]);
  await page.locator('.cs-scenes-nav section button').filter({hasText:'商品使用'}).first().click();
  await checkRestored(items[1]);
  await page.goBack();await checkRestored(items[0]);
  await page.reload({waitUntil:'domcontentloaded'});await checkRestored(items[0]);
  const homeText='独立的蓝色咖啡杯主图';
  // Keep the hidden try-on draft's asset lookup in flight while starting a
  // new request. A late response must not replace the new editor's fields.
  const resume=Promise.withResolvers();
  let held=false;
  await page.route(url=>url.pathname==='/api/commerce/asset-library'&&url.searchParams.has('ids'),async route=>{
    held=true;
    await resume.promise;
    await route.fallback();
  });
  try{
    const started=page.waitForRequest(req=>{
      const url=new URL(req.url());
      return url.pathname==='/api/commerce/asset-library'&&url.searchParams.has('ids');
    });
    await page.goto(origin+'/commerce',{waitUntil:'domcontentloaded'});
    await started;
    await page.getByLabel('首页创作要求').fill(homeText);
    await page.locator('.cs-scene-grid button').filter({has:page.getByText('图片创作',{exact:true})}).click();
    await page.waitForURL(url=>url.pathname.endsWith('/toolbox/image-generation'));
    assert.equal(held,true);
  }finally{resume.resolve();}
  const picker=page.locator('.ca-editor .ca-inline-clear');
  const editor=page.getByLabel('图片创作要求',{exact:true});
  await picker.or(editor).first().waitFor({state:'visible'});
  if(await picker.isVisible())await picker.click();
  await editor.waitFor({state:'visible'});
  assert.equal(await editor.inputValue(),homeText);
  assert.equal(await page.locator('.ca-slots .ca-material').count(),0);
  assert.deepEqual(await page.locator('.ca-slot').evaluateAll(nodes=>nodes.map(a=>a.dataset.slot)),['reference']);
  report.homeFresh=true;
  await page.goto(origin+'/commerce/toolbox/image-generation?tool=virtual-try-on',{waitUntil:'domcontentloaded'});
  await checkRestored(items[0]);
  await fs.writeFile(folder+'/role-browser.json',JSON.stringify(report,null,2));
  console.log('restored',JSON.stringify(report.restored));
  assert.equal(report.jobs,0);assert.deepEqual(report.errors,[]);
 }finally{await browser.close();}
}
