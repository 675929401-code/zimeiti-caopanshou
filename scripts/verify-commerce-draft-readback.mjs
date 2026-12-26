// Reads the local admin draft inventory only. Never stores tokens or prompt bodies.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const origin=process.env.LOCAL_NAV_ORIGIN;
assert.equal(origin,'http://127.0.0.1:5000');
const token=process.env.LOCAL_NAV_ADMIN_TOKEN,step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
const user=JSON.parse(process.env.LOCAL_NAV_READONLY_IDENTITY||'{}').user;
assert.ok(token&&step&&user?.id);
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:'block'});
const p=await context.newPage();
try{
 await context.addCookies([{name:'auth_token',value:token,url:origin,httpOnly:true,sameSite:'Lax'},{name:'zimeiti_admin_step_up',value:step,url:origin,httpOnly:true,sameSite:'Strict'}]);
 await context.addInitScript(({token,user})=>{localStorage.setItem('auth_token',token);localStorage.setItem('auth_user',JSON.stringify(user));sessionStorage.setItem('entered_app','1');},{token,user});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort());
 const ready=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/commerce');
 await p.goto(origin+'/admin?tab=workspace-models&project=commerce',{waitUntil:'domcontentloaded'});
 const res=await ready;assert.ok(res.ok());const data=await res.json();
 assert.ok(['local','local-acceptance'].includes(data.storage.configuration)&&data.storage.businessData==='local');
 const m=data.current.manifest;
 const rows=data.cards.filter(c=>['store-fitting-pair','ecommerce-function-demo','short-drama-reversal','default-director'].includes(c.stable_key)).map(c=>{
   const v=data.cardVersions.filter(r=>r.card_id===c.id).sort((a,b)=>b.version-a.version)[0];
   const rt=data.routes.filter(r=>r.operation_id==='director.'+c.stable_key).sort((a,b)=>b.version-a.version).slice(0,2);
   return {key:c.stable_key,version:v.version,status:v.status,current:m.cardVersionIds.includes(v.id),visible:v.display.visibility,operation:v.model_policy.operationId,tests:v.test_cases.map(t=>t.kind),prompt:!!v.prompt_version_id,knowledge:v.knowledge_document_ids.length,slots:v.material_slots.map(s=>[s.id,s.minCount,s.maxCount]),fields:v.input_fields.map(f=>[f.id,f.required,f.type]),routes:rt.map(r=>({live:m.operationRouteIds.includes(r.id),status:r.status,route:r.primary_model_id,model:data.models.find(k=>k.id===r.primary_model_id)?.displayName,version:r.version}))};
 });
 const binding=data.directorBindings.find(r=>r.operationId==='director.short-drama-reversal'||r.key==='short-drama-reversal'||r.stableKey==='short-drama-reversal');
 const inventory=data.models.filter(m=>m.kind==='agent'&&(m.verifiedAt||m.settledRunAt||m.id===binding?.primaryModelId||/6.1.*sol/i.test(m.displayName))).map(m=>[m.id,m.displayName,!!m.verifiedAt,!!m.settledRunAt,m.publicPrice]);
 console.log(JSON.stringify({live:data.current.releaseVersion,rows,active:binding?.primaryModelId,inventory}));
 assert.ok(rows.every(row=>row.key==='store-fitting-pair'?row.operation==='director.store-fitting-pair'&&!row.current:true));
}finally{await browser.close();}
