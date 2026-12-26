// Original local member role only. No membership changes, provider calls or user content in reports.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {chromium} from 'playwright';

export async function main(args) {
 const origin=process.env.LOCAL_NAV_ORIGIN,token=process.env.R267_CUSTOMER_TOKEN;
 const user=JSON.parse(process.env.LOCAL_NAV_READONLY_CUSTOMER||'{}');
 assert.equal(user.role,'student');
 assert.equal(origin,'http://127.0.0.1:5000');
 assert.ok(token);
 const arg=(key)=>args.find(s=>s.startsWith('--'+key+'='))?.split('=')[1];
 const folder=resolve(arg('folder')||'');
 assert.ok(folder.startsWith(resolve('.codex-evidence')+sep));
 const tag=arg('tag')||'check';
 assert.match(tag,/^[a-z0-9-]+$/i);
 await mkdir(folder,{recursive:true});
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 const report={role:user.role,pages:[],blocked:[],errors:[],catalog:[]};
 const save=()=>writeFile(folder+'/member-'+tag+'.json',JSON.stringify(report,null,2));
 try{
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
   localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));
   sessionStorage.setItem('entered_app','1');
  },{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token,Origin:origin},maxRedirects:0});
  const payload=await auth.json().catch(()=>({}));
  report.session={status:auth.status(),role:payload.user?.role};
  console.log('session',auth.status(),payload.user?.role);
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
   report.blocked.push(url.pathname.replace(/[a-f0-9-]{15,}/g,':id'));return route.abort();
  });
  const page=await ctx.newPage();
  page.on('pageerror',error=>report.errors.push(error.name));
  for(const path of ['/commerce','/commerce/skills?view=market','/commerce/agent-chat','/commerce/toolbox/video-generation?mode=direct','/commerce/toolbox/image-generation?tool=white-background','/commerce/toolbox/hot-video-remix','/commerce/toolbox/ecommerce-image-set','/commerce/assets','/commerce/canvas','/commerce/help','/commerce/characters','/commerce/toolbox/video-editor','/commerce/agent-cloud',
    '/commerce/toolbox/video-watermark-remove','/commerce/toolbox/video-subtitle-erase','/commerce/toolbox/video-quality-enhance',
    '/commerce/toolbox/video-face-mosaic','/commerce/toolbox/depth-video-clone','/commerce/toolbox/voice-synthesis',
    '/commerce/skills?view=connectors']){
   const response=await page.goto(origin+path,{waitUntil:'domcontentloaded'});
   await page.waitForTimeout(1450);
   const summary=await page.evaluate(()=>{
    const text=document.body.innerText;
    return {location:location.pathname,buttons:document.querySelectorAll('button').length,
     visible:[...new Set(text.match(/(带货创作|商详套图|抖音|视频混剪|输入文字|创建技能|新建|模型|AI 视频|AI 图片|临时工作区|素材库|资产库|上传|剪辑台|角色|画布|教程|商品详情|爆款裂变|开发中|未开放|正在加载|重新登录|暂无权限|暂未开通|没有权限|无法访问|无权访问|登录后|权限不足|联系管理员|稍后再试|请先登录|网络错误|加载失败|申请开通|需要开通|立即开通|未获得|功能建设中|应用广场)/g)||[])],
     errorAlert:[...document.querySelectorAll('[role=alert]')].some(e=>/网络错误|加载失败|应用出现错误|服务异常/.test(e.innerText)),
     hasEditor:!!document.querySelector('textarea,[contenteditable=true],input[type=file]'),
     hasGate:!!document.querySelector('[class*="permission-mask"],[class*="locked-overlay"],[class*="access-denied"]')};
   });
   report.pages.push({path,status:response?.status(),...summary});await save();
   console.log(path,summary.buttons,summary.visible.slice(0,5).join(','));
   if(!auth.ok()&&report.pages.length>=2)break;
  }
  if(auth.ok()){
   assert.equal(report.session.role,'user');
   for(const query of ['kind=agent&operationId=agent.chat','kind=image&operationId=image.white-background','kind=video&operationId=video.generate&referenceImages=1','kind=video&operationId=video.generate&referenceImages=0']){
    const res=await ctx.request.get(origin+'/api/commerce/models?'+query,{maxRedirects:0});
    const {models=[]}=await res.json().catch(()=>({}));
    report.catalog.push({query,status:res.status(),count:models.length,ready:models.filter(m=>m.generationReady&&m.modeCompatible!==false).length});
   }
  }
  if(auth.ok()){
   for(const row of report.pages){
    assert.equal(row.status,200,row.path);
    assert.ok(!row.hasGate&&!row.errorAlert&&row.buttons>4,row.path);
    assert.equal(row.location,row.path==='/commerce/agent-cloud'?'/commerce/agent-chat':row.path.split('?')[0],row.path);
   }
   assert.ok(report.catalog.every(row=>row.status===200&&row.ready>0));
  }else{
   assert.equal(auth.status(),403);
   assert.ok(report.pages.every(row=>!row.hasEditor&&row.visible.includes('联系管理员')));
  }
  assert.deepEqual(report.errors,[]);
 }finally{
  await save();
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
 }
}
