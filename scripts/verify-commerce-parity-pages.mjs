// Local only. Read actual selectors and API catalogs. The empty editor fixture
// prevents creating a product draft. No quotations, jobs or uploads are allowed.
import assert from 'node:assert/strict';
import {writeFile, mkdir} from 'node:fs/promises';
import { chromium } from 'playwright';

const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY || '{}').user;
assert.ok(token && user);
const folder='.codex-evidence/commerce-parity-pages-'+Date.now();
await mkdir(folder,{recursive:true});
const report={folder,errors:[],pages:[],blocked:[],emptySessionFixtures:0,modelFixtures:0};
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
try {
  await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('auth_token',token);
    localStorage.setItem('auth_user',JSON.stringify(user));
    sessionStorage.setItem('entered_app','1');
  },{token,user});
  const auth=await ctx.request.get(origin+'/api/commerce/session',{headers:{Authorization:'Bearer '+token}});
  assert.ok(auth.ok());
  const session={id:'00000000-0000-4000-8000-000000000091',contextId:'00000000-0000-4000-8000-000000000092',
    revision:1,createdAt:Date.now(),updatedAt:Date.now(),sourceAssetId:null,sourceSha256:null,references:[],
    config:{modelId:'',duration:null,aspectRatio:'9:16',resolution:'720p',generateAudio:true,extraInstruction:'',mentions:{text:'',mentions:[]}},
    history:[],favoriteJobIds:[],assets:[],sourceAsset:null,jobs:[],nextCursor:null,historyTotal:0};
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/commerce/depth-video-clones' &&
      (req.method()==='POST' && req.postDataJSON().action==='open' || req.method()==='GET'&&url.searchParams.get('id')===session.id)){
      report.emptySessionFixtures++;
      return route.fulfill({json:{session}});
    }
    if(['GET','HEAD','OPTIONS'].includes(req.method()))return route.continue();
    report.blocked.push(url.pathname);
    return route.abort();
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>report.errors.push(error.name));
  page.on('response',res=>{
    const url=new URL(res.url());
    if(url.origin===origin&&url.pathname.startsWith('/api/commerce/')&&res.status()===429){
      report.errors.push('读取受限 '+url.pathname);
    }
  });

  for(const path of ['/commerce','/commerce/toolbox/video-generation','/commerce/toolbox/video-generation?mode=direct','/commerce/toolbox/image-generation','/commerce/help','/commerce/canvas','/commerce/agent-chat','/commerce/toolbox/hot-video-remix?mode=batch',
    '/commerce/agent-cloud','/commerce/toolbox/hot-video-remix','/commerce/toolbox/depth-video-clone',
    '/commerce/toolbox/video-generation?scene=turn-product&mode=director','/commerce/toolbox/ecommerce-image-set',
    '/commerce/skills','/commerce/characters','/commerce/assets','/commerce/toolbox/video-quality-enhance',
    '/commerce/toolbox/video-watermark-remove','/commerce/toolbox/video-subtitle-erase','/commerce/toolbox/video-editor',
    '/commerce/toolbox/voice-synthesis','/commerce/toolbox/digital-human']){
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!document.body.innerText.includes('正在读取工作室')&&
    Array.from(document.querySelectorAll('button,textarea,summary')).filter(el=>el.getClientRects().length).length>=2,
    undefined,{timeout:20000});
  await page.waitForTimeout(900);
  const d=await page.evaluate(()=>({width:document.documentElement.scrollWidth,buttons:Array.from(document.querySelectorAll('button,textarea,summary')).filter(b=>b.getClientRects().length).map(b=>b.getAttribute('aria-label')||b.title||b.placeholder||b.innerText.trim().split('\n')[0].slice(0,18)).filter(Boolean),scenes:Array.from(document.querySelectorAll('.cs-scenes-nav b')).map(x=>x.innerText),headings:[...document.querySelectorAll('h1,h2,h3')].map(x=>x.innerText).slice(0,12)}))
  console.log(path,d.width,d.buttons.length,d.scenes.length,d.headings.slice(0,4))
  await page.screenshot({path:folder+'/'+report.pages.length+'.jpg'})
  report.pages.push({path,actualPath:new URL(page.url()).pathname,...d});}
} finally {
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
  await writeFile(folder+'/report.json',JSON.stringify(report,null,2));
  console.log(folder,'errors',report.errors,'blocked',Array.from(new Set(report.blocked)));
}
assert.ok(report.pages.length>=20&&report.pages.every(p=>p.buttons.length>0),'每个创作页面都必须显示可操作控件');
assert.deepEqual(report.errors,[]);
