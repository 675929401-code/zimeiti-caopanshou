// Local browser: read-only apart from opening an empty director conversation.
// Do not send media, create quotes or submit jobs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';

export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.LOCAL_NAV_ADMIN_TOKEN;
 const {user}=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}');
 assert.equal(origin,'http://127.0.0.1:5000');assert.ok(token&&user);
 const folder=path.resolve(args.find(a=>a.startsWith('--folder='))?.slice(9)||'');
 assert.ok(folder.startsWith(path.resolve('.codex-evidence')+path.sep));
 const browser=await chromium.launch({headless:true});
 const report={menus:[],roles:[],errors:[],blocked:[]};
 try {
  const ctx=await browser.newContext({viewport:{width:1440,height:920},serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
  },{token,user});
  await ctx.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url());
   if(url.origin!==origin)return r.abort();
   if(req.method()==='GET'||req.method()==='HEAD')return r.continue();
   if(req.method()==='POST'&&url.pathname==='/api/commerce/director-conversations'&&req.postDataJSON().action==='open')return r.continue();
   report.blocked.push(url.pathname);return r.abort();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(12500);
  page.on('pageerror',error=>report.errors.push(error.name));
  const go=async route=>{await page.goto(origin+'/commerce/toolbox/'+route,{waitUntil:'domcontentloaded'});};
  const save=async()=>fs.writeFile(path.join(folder,'menus.json'),JSON.stringify(report,null,2));
  const inspectRail=async count=>{
   const rail=page.locator('.cs-scenes-nav:visible').first(),cards=rail.locator('section button');
   await cards.nth(count-1).waitFor({state:'attached'});
   const data=await cards.evaluateAll(async els=>Promise.all(els.map(async el=>{
    const img=el.querySelector('img'),text=el.querySelector('b');if(img)await img.decode().catch(()=>{});
    return {name:text?.textContent,valid:Boolean(img?.naturalWidth&&img?.naturalHeight),image:img?.getAttribute('src'),x:text?.getBoundingClientRect().x};
   })));
   assert.ok(data.every(x=>x.valid&&!x.image.endsWith('director-custom.png')),JSON.stringify(data.filter(x=>!x.valid||x.image?.endsWith('director-custom.png')).map(x=>x.name)));
   assert.equal(new Set(data.map(x=>x.name)).size,data.length);
   assert.ok(Math.max(...data.map(c=>c.x))-Math.min(...data.map(c=>c.x))<1);
   return data;
  };
  await go('image-generation?tool=face-blend');
  report.images=await inspectRail(11);
  report.inputRequirements={};
  const tools=['face-turnaround','character-sheet','change-face','face-fusion','change-cloth','product-use','white-background','clothing-redesign','background-change','portrait-realism','image-refine'];
  for(const id of tools){
   const res=await ctx.request.get(origin+'/api/commerce/models?kind=image&operationId=image.'+id+'&referenceImages=0&resolution=2k',{headers:{Authorization:'Bearer '+token}});
   assert.ok(res.ok(),id);
   const {models}=await res.json();
   const min=['change-face','face-fusion','product-use','background-change'].includes(id)?2:1;
   assert.ok(models.length&&models.every(({capabilities:c})=>(c.supportsReferenceInput||c.supportsImageInput)&&Number(c.maxReferenceImages??1)>=min),id);
   report.inputRequirements[id]={min,available:models.length};
  }
  const menu=page.locator('.ca-image-model-popover:visible');
  const trigger=page.getByTestId('commerce-image-model-trigger');
  const checkMenu=async(width,tool)=>{
   await page.setViewportSize({width,height:900});await page.waitForTimeout(700);
   await trigger.click();await menu.locator('button[data-model-id]').first().waitFor();
   await menu.locator('button[data-model-id] img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
   const rows=await menu.locator('button[data-model-id]').evaluateAll(items=>items.map(el=>{
    const name=el.querySelector('b'),small=el.querySelector('small'),img=el.querySelector('img');
    return {title:name.textContent,price:small.textContent,x:name.getBoundingClientRect().left,priceX:small.getBoundingClientRect().left,
     icon:img.naturalWidth>0,clip:el.scrollWidth>el.clientWidth+1};
   }));
   const box=await menu.boundingBox();
   report.menus.push({tool,width,rows,box});await save();
   if(tool==='face-blend')await menu.screenshot({path:path.join(folder,'model-menu-'+width+'.jpg'),quality:94});
   assert.ok(box&&box.x>=-1&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=901);
   assert.equal(new Set(rows.map(r=>r.title)).size,rows.length);
   for(const row of rows){
    assert.doesNotMatch(row.title,/豆包|渠道|[()（）]/u);
    const max=Number(row.price.match(/最多 (\d+) 张参考图/u)?.[1]||0);
    assert.ok(max>=(tool==='face-blend'?2:1),JSON.stringify(row));
    assert.ok(row.icon&&!row.clip&&Math.abs(row.x-rows[0].x)<1&&Math.abs(row.x-row.priceX)<1,JSON.stringify(row));
   }
   const enabled=menu.locator('button[data-model-id]:enabled').last();
   const label=await enabled.locator('b').innerText();await enabled.click();
   await menu.waitFor({state:'hidden'});await page.waitForTimeout(300);
   assert.ok((await trigger.innerText()).includes(label));
   assert.doesNotMatch(await trigger.innerText(),/豆包|渠道|[()（）]/u);
  };
  for(const width of [1440,1280,1920])await checkMenu(width,'face-blend');
  await go('image-generation?tool=white-background');await checkMenu(1440,'white-background');
  await go('video-generation?mode=direct');
  report.scenes=await inspectRail(54);await save();
  const originals=report.scenes.filter(c=>c.image.startsWith('/commerce/scene-previews/directors/'));
  assert.equal(originals.length,27);
  assert.equal(new Set(originals.map(c=>c.image)).size,27);
  const rail=page.locator('.cs-scenes-nav:visible').first();
  await rail.screenshot({path:path.join(folder,'director-rail.jpg'),quality:94});
  await rail.getByText('奢品艺术',{exact:true}).evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.waitForTimeout(300);
  await rail.screenshot({path:path.join(folder,'art-rail.jpg'),quality:94});
  await rail.getByText('悬疑反转烧脑剧',{exact:true}).evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.waitForTimeout(300);
  await rail.screenshot({path:path.join(folder,'drama-rail.jpg'),quality:94});
  const art=originals.find(c=>c.name==='奢品艺术');
  await rail.getByText(art.name,{exact:true}).click();
  const currentIcon=page.locator('.ca-editor-heading .ca-tool-avatar img:visible').first();
  await page.locator('.ca-editor-heading .ca-tool-avatar img[src="'+art.image+'"]:visible').first().waitFor();
  report.currentArt=await currentIcon.getAttribute('src');assert.equal(report.currentArt,art.image);
  await rail.getByText('功能演示',{exact:true}).click();
  await page.locator('.ca-director-add[aria-label="添加角色"]').click();
  const roles=page.getByLabel('角色筛选',{exact:true});await roles.waitFor();
  const groups=await roles.locator('button').allTextContents();assert.equal(groups.length,10);
  for(const group of groups.slice(2)){
   const [r]=await Promise.all([page.waitForResponse(res=>{const u=new URL(res.url());return u.pathname==='/api/commerce/asset-library'&&u.searchParams.get('roleGroup')===group;}),roles.getByText(group,{exact:true}).click()]);
   assert.equal(r.status(),200);report.roles.push(group);
  }
  await page.locator('.ca-library-role-card').click();
  await page.getByText('选择图片创建',{exact:true}).first().click();
  const select=page.getByRole('combobox',{name:'角色分类',exact:true});
  await select.selectOption('新锐白领');assert.equal(await select.inputValue(),'新锐白领');
  assert.deepEqual(report.errors,[]);
  console.log('menus',report.menus.length,'scenes',report.scenes.length,'images',report.images.length,'groups',report.roles.length);
 }catch(e){report.failure=e.message.slice(0,340);throw e;}
 finally{await fs.writeFile(path.join(folder,'menus.json'),JSON.stringify(report,null,2));await browser.close();}
}
