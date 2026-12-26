// Admin UI check. The optional preparation path is restricted to an unpublished
// clothing sample on local-acceptance. There is no generation or publish path.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import path from 'node:path';

const origin=process.env.LOCAL_NAV_ORIGIN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
const token=process.env.LOCAL_NAV_ADMIN_TOKEN,step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
assert.equal(origin,'http://127.0.0.1:5000');
assert.ok(token&&step&&user?.id);
const dir=path.resolve(process.env.COMMERCE_CASE_REPORT||'.codex-evidence/commerce-draft-trial');
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const ctx=await browser.newContext({viewport:{width:1480,height:990},serviceWorkers:'block'});
const p=await ctx.newPage();
p.setDefaultTimeout(10000);
const key='store-fitting-pair';
const prepare=process.argv.includes('--prepare');
const stage=process.argv.includes('--stage');
const pageErrors=[];
p.on('pageerror',e=>pageErrors.push(e.message.slice(0,140)));
const api='/api/admin/commerce';
const button=(name,root=p)=>(root===p&&['字段与素材','卡片验收','卡片中心','发布与回滚','模型可用性'].includes(name)?p.getByLabel('带货管理分区'):root).getByRole('button',{name,exact:true});
const snap=async name=>p.screenshot({path:path.join(dir,name+'.png')});
let permit=null;
const waitFor=(suffix,method)=>p.waitForResponse(r=>new URL(r.url()).pathname===api+suffix&&r.request().method()===method);
async function overview(){
 const read=waitFor('','GET');
 await p.goto(origin+'/admin?tab=workspace-models&project=commerce',{waitUntil:'domcontentloaded'});
 const resp=await read;assert.ok(resp.ok());const data=await resp.json();
 assert.ok(['local-acceptance','local'].includes(data.storage.configuration)&&data.storage.businessData==='local');
 await button('字段与素材').waitFor();
 return data;
}
async function localChange(suffix,verify,control){
 const response=waitFor(suffix,'POST');
 permit={suffix,verify};
 await control.click();
 const res=await response;permit=null;
 const result=await res.json();if(!res.ok())throw Error(String(result.error||res.status()).slice(0,180));
 return result;
}
const getCard=data=>data.cards.find(c=>c.stable_key===key);
const getVersion=data=>data.cardVersions.filter(c=>c.card_id===getCard(data)?.id).sort((a,b)=>b.version-a.version)[0];
const getRoute=data=>data.routes.find(r=>r.operation_id==='director.'+key);
function candidates(data,v,rt,role){
 return data.releases.filter(r=>!r.is_current&&['draft','validated'].includes(r.status)&&
 r.manifest.cardVersionIds.includes(v.id)&&r.manifest.promptVersionIds.includes(v.prompt_version_id)&&
 r.manifest.promptVersionIds.includes(role.id)&&r.manifest.operationRouteIds.includes(rt.id));
}
try{
 await ctx.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'},{name:'zimeiti_admin_step_up',value:step,url:origin,httpOnly:true,sameSite:'Strict'}]);
 await ctx.addInitScript(({token,user})=>{localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');},{token,user});
 await ctx.route('**/*',r=>{
  const req=r.request(),url=new URL(req.url());
  if(url.origin!==origin)return r.abort();
  if(['GET','HEAD'].includes(req.method()))return r.continue();
  if(req.method()==='POST'&&permit&&url.pathname===api+permit.suffix&&permit.verify(req.postDataJSON())){
   permit=null;return r.continue();
  }
  return r.abort();
 });
 let data=await overview();
 const release=data.current.releaseId;
 const model=data.directorBindings.find(b=>b.operationId==='director.short-drama-reversal')?.primaryModelId;
 const m=data.models.find(m=>m.id===model&&m.kind==='agent');
 const v=getVersion(data);
 console.log(JSON.stringify({release:data.current.releaseVersion,model:m?.displayName,official:!!m?.verifiedAt,storage:data.storage.configuration,version:v?.version}));
 await button('卡片验收').click();
 const panel=p.getByRole('region',{name:'卡片试用'});
 await panel.getByText('第一次试用').waitFor();
 assert.equal(await panel.locator('textarea').count(),0);
 await snap('trial-intro');
 if(prepare||stage){
  assert.equal(data.storage.configuration,'local-acceptance');
  assert.ok(m?.available&&m.displayName==='GPT-6.1 Sol');
  assert.equal(data.current.releaseVersion,114);
  assert.ok(v&&v.version===3&&v.model_policy.operationId==='director.'+key&&v.display.visibility==='admins');
  assert.ok(!data.current.manifest.cardVersionIds.includes(v.id));
  await button('字段与素材').click();
  await p.locator('button').filter({has:p.locator('strong',{hasText:'双款试穿对比'})}).first().click();
  await p.getByText('输入检查',{exact:true}).first().waitFor();
  if(!v.validation_result?.contractTestsPassed&&prepare){
   assert.equal(v.test_cases.length,0);
   const result=await localChange('/cards',b=>b.action==='contract-test'&&b.versionId===v.id&&b.fillEmpty===true,button('添加并运行推荐检查'));
   assert.ok(result.result.ok,JSON.stringify(result.result.issues).slice(0,250));
   await p.getByText(/已通过 5 项输入检查/).waitFor();
  }
  await snap('field-tests');
  data=await overview();
  const tested=getVersion(data);
  assert.equal(tested.id,v.id);assert.equal(tested.validation_result.contractTestsPassed,true);
  assert.equal(tested.test_cases.filter(t=>t.status==='passed').length,5);
  console.log('checks=5');
  await button('卡片中心').click();
  await p.getByPlaceholder('搜索卡片名称 / 分组 / 标识').fill(key);
  await p.locator('button').filter({hasText:'双款试穿对比'}).first().click();
  const wrap=p.locator('p').filter({hasText:'director.'+key}).last().locator('..');
  const select=wrap.locator('select').first();
  if(!getRoute(data)&&prepare){
   await select.selectOption(model);
   await localChange('/routes',b=>b.operationId==='director.'+key&&b.modelKind==='agent'&&b.primaryModelId===model&&b.fallbackModelIds.length===0&&!b.userSelectable,button('保存对话模型路由',wrap));
  }
  data=await overview();
  const rt=getRoute(data);
  assert.ok(rt&&rt.primary_model_id===model&&!data.current.manifest.operationRouteIds.includes(rt.id));
  const role=data.prompts.find(r=>String(r.name).includes('双款试穿')&&r.prompt_key.startsWith('role.'));
  const base=data.prompts.find(r=>r.id===v.prompt_version_id);
  assert.ok(role&&base);
  console.log(JSON.stringify({route:rt.version,role:role.name,base:base.name,routeLabel:rt.label,candidates:candidates(data,v,rt,role).length}));
  if(stage&&!candidates(data,v,rt,role).length){
   await button('发布与回滚').click();
   for(const [section,names] of [['卡片',[v.display.name]],['角色与提示词',[role.name,base.name]],['模型路由',[rt.label]]]){
    const summary=p.locator('summary').filter({hasText:new RegExp('^'+section+' · ')});
    const area=summary.locator('..');
    if(!await area.evaluate(el=>el.open))await summary.click();
    for(const name of names){
     const item=area.locator('label').filter({hasText:name});
     assert.equal(await item.count(),1,name);
     await item.locator('input').check();
    }
   }
   const ids=[v.id,base.id,role.id,rt.id].sort();
   await localChange('/releases',b=>b.action==='scoped-draft'&&b.baseReleaseId===release&&
    JSON.stringify(Object.values(b.versions).flat().sort())===JSON.stringify(ids)&&!Object.keys(b.defaultModels).length,
    button('为已选 4 项创建候选'));
   data=await overview();
  }
  const releaseDraft=candidates(data,v,rt,role)[0];
  if(stage)assert.ok(releaseDraft);
  if(releaseDraft){
   await button('卡片验收').click();
   await panel.locator('select').nth(0).selectOption(releaseDraft.id);
   await panel.locator('select').nth(1).selectOption(v.id);
   await panel.getByText(role.name,{exact:false}).first().waitFor();
   assert.equal(await panel.locator('input[type=file]').count(),v.material_slots.length);
   assert.ok(await button('查看本次报价',panel).isDisabled());
   await panel.locator('textarea').first().fill('我做女装。借用先误会后揭晓的节奏，展示两件外套的上身区别。');
   assert.ok(await button('查看本次报价',panel).isDisabled());
   await panel.scrollIntoViewIfNeeded();
   await snap('trial-sample');
   console.log(JSON.stringify({trial:releaseDraft.release_version,missingReferenceBlocked:true,slots:v.material_slots.length,notice:(await panel.locator('[role="alert"]').allTextContents()).join(',')}));
  }
  assert.equal(data.current.releaseId,release);
 }
 assert.deepEqual(pageErrors,[]);
 console.log('check=passed');
} catch(error){await snap('trial-diagnostic').catch(()=>{});throw error;}finally{await browser.close();}
