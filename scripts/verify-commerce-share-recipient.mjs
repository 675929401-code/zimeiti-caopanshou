// Browser acceptance with anonymous and member contexts, a fresh SQLite store and synthetic art.
// Pass the ordinary local customer wrapper and --conditions=react-server. Never send a link or write to a member account.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve,sep,join} from 'node:path';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {require as tsRequire} from 'tsx/cjs/api';
import {chromium} from 'playwright';
import sharp from 'sharp';

export async function main(args){
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.R267_CUSTOMER_TOKEN;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER||'{}');
 assert.equal(origin,'http://127.0.0.1:5000');assert.equal(user.role,'student');assert.ok(token);
 const root=resolve(args.find(s=>s.startsWith('--folder='))?.slice(9)||'');
 assert.ok(root.startsWith(resolve('.codex-evidence')+sep));assert.equal(globalThis.commerceDatabase,undefined);
 const dir=await mkdtemp(join(root,'recipient-'));
 process.env.COMMERCE_DATA_DIR=dir;process.env.COMMERCE_PUBLIC_ORIGIN=origin;process.env.SHARED_CONFIGURATION_ENABLED='0';
 const load=name=>tsRequire('../src/commerce/server/'+name+'.ts',import.meta.url);
 const store=load('store');assert.equal(store.runtimeDir(),dir);
 const {storeAsset,assetBytes,publicAsset}=load('assets');
 const service=load('canvas-sharing'),{saveCanvas}=load('canvas-storage');
 const sender=randomUUID(),recipient=randomUUID();
 const bytes=await sharp({create:{width:200,height:180,channels:3,background:'#42b4e0'}}).png().toBuffer();
 const image=await storeAsset(sender,bytes,'image/png','blue.png');
 const original=saveCanvas(sender,{id:randomUUID(),ownerId:sender,title:'验收用商品画布',expectedRevision:0,edges:[],groups:[],nodes:[
   {id:randomUUID(),type:'commerce',position:{x:5,y:5},data:{label:'商品照片',kind:'image',prompt:'',mode:'input',assetIds:[image.id]}},
   {id:randomUUID(),type:'commerce',position:{x:306,y:5},data:{label:'广告文案',kind:'text',prompt:'保持商品外形',mode:'input'}}
 ]});
 const {share}=await service.publishCanvasShare(sender,original.id,original.revision);
 const link=new URL(share.url);assert.equal(link.origin,origin);const code=link.pathname.split('/').at(-1);
 const prefix='/api/commerce/v1/canvas-shares/'+code;
 const report={isolated:true,blocked:0,errors:[],passed:[]};
 const browser=await chromium.launch({headless:true});
 const passed=name=>{report.passed.push(name);console.log(name);};
 let session;
 async function visitor(member){
  const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:900}});
  if(member){
   session=ctx;
   await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
   await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');
   },{token,user});
   const login=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token,Origin:origin},maxRedirects:0});
   assert.equal(login.status(),200);assert.equal((await login.json()).user.role,'user');
  }
  await ctx.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname;
   if(url.origin!==origin)return route.abort();
   const ok=(json,status=200)=>route.fulfill({json,status});
   try{
    if(p.startsWith(prefix)){
     if(p===prefix+'/acceptance')return member?ok(service.readCanvasShareAcceptance(recipient,code)):ok({},401);
     if(p===prefix+'/accept'&&member&&request.method()==='POST')return ok(await service.acceptCanvasShare(recipient,code));
     if(p===prefix)return ok(service.readPublicCanvasShare(code));
     if(p.startsWith(prefix+'/assets/')){
      const media=await service.readCanvasShareMedia(code,p.split('/').at(-1));
      assert.deepEqual(media.bytes,bytes);return route.fulfill({body:media.bytes,contentType:'image/png'});
     }
     return route.abort();
    }
    if(member&&p==='/api/commerce/canvases'&&request.method()==='POST'){
     const body=request.postDataJSON();
     assert.equal(body.id,store.list('canvases',recipient)[0].id);
     return ok({canvas:saveCanvas(recipient,body)});
    }
    if(!['GET','HEAD','OPTIONS'].includes(request.method())){report.blocked++;return route.abort();}
    if(p==='/api/commerce/canvases'){
     const id=url.searchParams.get('id');
     return ok(id?{ownerId:recipient,canvas:store.get('canvases',id,recipient)||null}:{ownerId:recipient,canvases:store.list('canvases',recipient)});
    }
    if(p==='/api/commerce/assets')return ok({assets:store.list('assets',recipient).map(publicAsset)});
    if(p.startsWith('/api/commerce/assets/')){
     const own=store.get('assets',p.split('/').at(-1),recipient);
     assert.ok(own&&own.id!==image.id);return route.fulfill({body:await assetBytes(own),contentType:own.type});
    }
    if(p==='/api/commerce/jobs')return ok({jobs:[]});
    if(p==='/api/commerce/conversations')return ok({conversations:[]});
    return route.continue();
   }catch(e){
    if(p.startsWith(prefix)&&report.revoked)return ok({error:'分享已撤销'},410);
    report.errors.push(e.name);return route.abort().catch(()=>{});
   }
  });
  const page=await ctx.newPage();page.setDefaultTimeout(11000);
  page.on('pageerror',e=>report.errors.push(e.name));
  await page.goto(link.href,{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:original.title}).waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('.ca-share-flow img')].some(i=>i.naturalWidth===200));
  return page;
 }
 try{
  const guest=await visitor(false);
  const login=guest.getByRole('link',{name:'登录后复制'});
  const redirect=new URL(await login.getAttribute('href'),origin).searchParams.get('redirect');
  assert.equal(redirect,link.pathname);assert.equal(await guest.locator('.ca-share-page button.ca-share-primary').count(),0);
  passed('未登录可看只读快照，登录返回地址保留原链接');
  const page=await visitor(true);
  await page.getByRole('button',{name:'复制到我的画布'}).click();
  const copy=page.getByRole('link',{name:'打开我的副本'});await copy.waitFor();
  const target=await copy.getAttribute('href'),c=store.list('canvases',recipient);
  assert.equal(c.length,1);assert.equal(target,'/commerce/canvas?open='+c[0].id);
  assert.notEqual(c[0].nodes.find(n=>n.data.kind==='image').data.assetIds[0],image.id);
  await page.reload();await copy.waitFor();assert.equal(store.list('canvases',recipient).length,1);
  passed('带货普通会员独立复制，刷新只读回一份副本');
  service.revokeCanvasShare(sender,original.id);report.revoked=true;
  await guest.getByRole('heading',{name:'分享暂不可用'}).waitFor();
  await page.getByRole('heading',{name:'分享暂不可用'}).waitFor();
  await copy.click();await page.waitForURL(origin+target);
  await page.waitForFunction(()=>document.querySelectorAll('.react-flow__node').length===2);
  assert.deepEqual(await assetBytes(store.list('assets',recipient)[0]),bytes);
  passed('撤销后两个窗口均停止展示快照，收件人仍能打开已接收的独立画布和图片');
  const tool=title=>page.locator('.cc-tools button[title="'+title+'"]');
  const dock=name=>page.locator('.cc-dock button[aria-label="'+name+'"]');
  for(const mode of ['抓手工具','鼠标工具']){
   await tool(mode).click();assert.equal(await tool(mode).getAttribute('aria-pressed'),'true');
  }
  const map=tool('小地图'),originalMap=await map.getAttribute('aria-pressed');
  for(const state of [originalMap==='false',originalMap==='true']){
   await map.click();await page.locator('.react-flow__minimap').waitFor({state:state?'visible':'hidden'});
   assert.equal(await map.getAttribute('aria-pressed'),String(state));
  }
  for(const [step,direction] of [['重置',0],['缩小',-1],['重置',0],['放大',1],['重置',0]]){
   await tool(step).click();
   await page.waitForFunction(d=>Math.sign(parseInt(document.querySelector('.cc-view output').textContent)-100)===d,direction);
  }
  passed('画布副本切换抓手和选择工具、小地图、缩放与重置');
  await tool('添加节点').click();await page.locator('.cc-add').waitFor();await tool('添加节点').click();
  await dock('模版').click();await page.locator('.cc-templates').waitFor();await dock('模版').click();
  await dock('历史').click();await page.locator('.cc-asset-history').waitFor();
  await page.getByRole('button',{name:'视频历史',exact:true}).click();
  await page.getByRole('button',{name:'图片历史',exact:true}).click();
  await page.locator('button[title="关闭历史资产"]').click();
  await dock('帮助').click();assert.equal(await page.locator('.cc-help a').getAttribute('href'),'/commerce/help');await dock('帮助').click();
  const chat=page.locator('button[aria-label="打开画布对话"]');
  if(await chat.getAttribute('aria-expanded')!=='true')await chat.click();
  await page.locator('.cc-chat textarea').waitFor();await page.locator('button[title="收起对话"]').click();
  passed('添加节点、模版、图像和视频历史、教程及对话面板');
  const before=c[0].nodes.map(n=>n.position);
  const saved=page.waitForResponse(r=>r.url()===origin+'/api/commerce/canvases'&&r.request().method()==='POST');
  await tool('自动整理卡片').click();assert.ok((await saved).ok());
  const arranged=store.get('canvases',c[0].id,recipient);
  assert.notDeepEqual(arranged.nodes.map(n=>n.position),before);
  assert.equal(store.get('canvases',original.id,sender).revision,original.revision);
  await dock('剪辑').click();await page.waitForURL(origin+'/commerce/toolbox/video-editor');
  passed('自动整理后仅副本保存坐标，可继续打开剪辑台');
  assert.equal(report.blocked,0);assert.deepEqual(report.errors,[]);
 }finally{
  if(session)await session.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();await writeFile(join(dir,'recipient.json'),JSON.stringify(report,null,2));console.log(dir,report.errors);
 }
}
