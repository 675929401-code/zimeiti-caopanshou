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
const folder='.codex-evidence/workspace-pickers-'+Date.now();
await mkdir(folder,{recursive:true});
const report={folder,errors:[],pages:[],blocked:[],emptySessionFixtures:0,modelFixtures:0};
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:970},serviceWorkers:'block'});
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
  for(const kind of ['image','video']){
    const result=page.waitForResponse(r=>r.url().includes('/api/commerce/models?') && new URL(r.url()).searchParams.get('kind')===kind && r.ok());
    await page.goto(origin+'/commerce/toolbox/'+kind+'-generation'+(kind==='video'?'?mode=direct':''),{waitUntil:'domcontentloaded'});
    const data=await (await result).json();
    const trigger=page.getByTestId('commerce-'+kind+'-model-picker');
    await trigger.waitFor();
    const layout=()=>trigger.evaluate(anchor=>{
      const elements=[anchor.querySelector('button'),anchor.nextElementSibling.querySelector(':scope > button'),anchor.closest('.ca-studio').querySelector('.ca-generate-row button')];
      return elements.map(e=>{const {x,y,width,height}=e.getBoundingClientRect();return {x,y,width,height};});
    });
    const original=await layout();
    await trigger.locator('button').first().click();
    const picker=page.getByTestId('commerce-'+kind+'-model-list');
    await picker.waitFor();
    const open=await layout();
    const [model,settings,action]=open;
    const aligned=Math.abs(model.y-settings.y)<=1&&model.x+model.width<=settings.x+1
      &&Math.max(settings.y+settings.height,model.y+model.height)<=action.y+1;
    const shift=Math.max(...open.flatMap((r,i)=>[Math.abs(r.x-original[i].x),Math.abs(r.y-original[i].y)]));
    console.log(kind,'layout',JSON.stringify({aligned,shift,open}));
    assert.ok(aligned);assert.ok(shift<=1);
    const content=await picker.innerText();
    assert.ok(data.models.length && data.generationReadyCount>0 && content.trim().length>0);
    assert.doesNotMatch(content,/暂无可用模型|目录读取失败|undefined|null/);
    const visible=await trigger.innerText();
    report.pages.push({kind,models:data.models.length,ready:data.generationReadyCount,selected:visible.slice(0,65),optionText:content.slice(0,90)});
    await page.screenshot({path:folder+'/'+kind+'.jpg'});
    await page.keyboard.press('Escape');
    await picker.waitFor({state:'hidden'});
    const closed=await layout();
    for(let i=0;i<closed.length;i++)assert.ok(Math.abs(closed[i].x-original[i].x)<=1&&Math.abs(closed[i].y-original[i].y)<=1);
  }
  const response=page.waitForResponse(r=>r.url().includes('/api/commerce/models?') &&
    new URL(r.url()).searchParams.get('operationId')==='depth-video-clone.generate' && r.ok());
  await page.goto(origin+'/commerce/toolbox/depth-video-clone',{waitUntil:'domcontentloaded'});
  const depth=await (await response).json();
  const chooser=page.locator('[aria-label="深度复刻模型"]');
  await chooser.waitFor();
  await page.locator('.ca-depth-capability-details > summary').click();
  const details=page.locator('.ca-depth-capability-details');
  const selected=depth.models.find(m=>m.id===depth.defaultCompatibleModelId);
  assert.ok(selected && await chooser.inputValue()===selected.id);
  const notice=await page.locator('.ca-depth-model-error').allTextContents();
  const panel=await details.innerText();
  const generate=page.getByRole('button',{name:'立即生成视频',exact:true});
  report.pages.push({kind:'depth',selected:selected.displayName,ready:depth.generationReadyCount,notice,details:panel.slice(0,200),disabled:await generate.isDisabled()});
  await page.screenshot({path:folder+'/depth.jpg'});
  assert.doesNotMatch(panel,/高瑞|渠道[ A-Z]|豆包|Secure Skill|lconai/i);
  if(!selected.generationReady)assert.ok(await generate.isDisabled());
  if(selected.acceptancePending)assert.match(notice.join(' '),/待验收/);
  for(const profile of depth.depthCloneProfiles) {
    if(!profile.boundModelId)assert.equal(panel.includes(profile.label),false,'unbound model '+profile.label);
    if(profile.boundModelId===selected.id)assert.ok(panel.includes(profile.label));
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.screenshot({path:folder+'/depth-mobile.jpg'});
  // Interrupt the model list only. The retry must use the real catalog and
  // preserve the current input. No synthetic model or paid request is allowed.
  await page.setViewportSize({width:1440,height:970});
  report.recovery=[];
  for(const kind of ['image','video']){
    const status=kind==='image'?503:429;
    const query=kind==='image'?'?tool=product-in-use':'?mode=direct';
    let unavailable=true;
    const seen=[];
    const match=url=>url.pathname==='/api/commerce/models';
    const read=route=>{
      const requested=new URL(route.request().url()).searchParams.get('kind');
      seen.push(requested);
      if(unavailable&&requested===kind)return route.fulfill({status,json:{error:'模拟短时不可读'}});
      return route.fallback();
    };
    await page.route(match,read);
    await page.goto(origin+'/commerce/toolbox/'+kind+'-generation'+query,{waitUntil:'domcontentloaded'});
    const trigger=page.getByTestId('commerce-'+kind+'-model-trigger');
    await trigger.getByText('重新读取',{exact:true}).waitFor();
    const editor=page.getByLabel(kind==='image'?'图片创作要求':'视频创作要求',{exact:true});
    await editor.fill('保留这条创作要求');
    assert.ok(await page.locator('.ca-generate-row .ca-primary').isDisabled());
    unavailable=false;
    const result=page.waitForResponse(r=>match(new URL(r.url()))&&r.ok());
    await trigger.click();
    const data=await (await result).json();
    await page.waitForFunction(({kind,names})=>names.includes(document.querySelector(
      '[data-testid="commerce-'+kind+'-model-trigger"] strong')?.textContent),{kind,names:data.models.map(m=>m.displayName)});
    assert.equal(await editor.inputValue(),'保留这条创作要求');
    assert.deepEqual([...new Set(seen)],[kind]);
    report.recovery.push({kind,status,restored:true,reads:seen.length});
    await page.unroute(match,read);
  }
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.blocked.filter(path=>/quote|confirm|generate|jobs|batches/.test(path)),[]);
  report.passed=true;
} finally {
  await ctx.request.post(origin+'/api/commerce/session',{headers:{Origin:origin},data:{action:'logout'}}).catch(()=>{});
  await browser.close();
  await writeFile(folder+'/report.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
