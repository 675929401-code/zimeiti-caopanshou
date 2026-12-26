// Local admin acceptance only. Uses the same UI draft helper and normal permission checks.
// One synthetic script via the local administrator's official trial. Never publish, recharge or generate video.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
require('tsx/cjs');
const {createCardFromTemplate,directorInstructionText,checkAvatar,defaultDirectorTextModel}=require('../src/commerce/shared/card-creation.ts');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

async function run(){
  const [mode,folder]=process.argv.slice(2);
  assert.ok(['inspect','save-draft','readback','new-default','current-readback','trial-quote','trial-once','trial-read'].includes(mode));
  const dir=resolve(folder);
  assert.ok(dir.startsWith(resolve('.codex-evidence')+sep)&&!dir.includes('..'));
  const origin=process.env.LOCAL_NAV_ORIGIN,auth=process.env.LOCAL_NAV_ADMIN_TOKEN,step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
  assert.equal(origin,'http://127.0.0.1:5000');
  assert.ok(auth&&step);
  const base=origin+'/api/admin/commerce';
  async function call(path='',body){
    assert.ok(['','/cards','/prompts','/routes','/media','/releases','/cards/canary'].includes(path)||/^\/cards\/canary\?quoteId=[a-f0-9-]{36}$/.test(path));
    const form=body instanceof FormData;
    const response=await fetch(base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{authorization:'Bearer '+auth,cookie:'auth_token='+auth+'; zimeiti_admin_step_up='+step,origin,referer:origin+'/admin',
        ...(!form&&body?{'Content-Type':'application/json'}:{})},body:form?body:body?JSON.stringify(body):undefined});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw Error(path+' HTTP '+response.status+' '+String(data.error||'').slice(0,160));
    return data;
  }
  const overview=async()=>{
    const data=await call();
    assert.ok(['local','local-acceptance'].includes(data.storage.configuration)&&data.storage.businessData==='local');
    return data;
  };
  const d=await overview(),active=d.current.manifest;
  const models=d.models.filter(m=>m.kind==='agent'&&m.available&&m.verifiedAt&&m.costPrice!==null&&m.costPrice>=0&&m.publicPrice>=m.costPrice&&(m.costPrice>0||m.explicitlyFree))
    .sort((a,b)=>a.costPrice-b.costPrice||a.publicPrice-b.publicPrice);
  const source=d.cards.find(c=>c.stable_key==='default-director');
  const template=d.cardVersions.find(v=>v.card_id===source.id&&active.cardVersionIds.includes(v.id));
  assert.ok(template?.executor_type==='director');
  const info={release:d.current.releaseVersion,manifest:d.current.manifestSha256,eligible:models.length,models:models.slice(0,6).map(({displayName,costPrice,publicPrice,billingUnit})=>({displayName,costPrice,publicPrice,billingUnit})),templateVersion:template.version};
  if(mode==='inspect'){console.log(JSON.stringify({...info,defaultModel:defaultDirectorTextModel(d.models)?.displayName,choices:d.models.filter(m=>m.kind==='agent'&&/claude|opus/i.test(m.displayName)).map(m=>[m.displayName,m.available,!!m.verifiedAt,m.billingUnit,m.publicPrice,m.costPrice])}));return;}
  const read=file=>readFileSync(resolve(dir,file));
  const config=JSON.parse(read('draft.json')),key=config.stableKey,op='director.'+key;
  assert.ok(/^[a-z][a-z0-9-]{3,38}$/.test(key)&&key!=='default-director');
  assert.equal(info.manifest,config.baseSha256);
  const prompt=read('instructions.md').toString().trim(),bytes=read('avatar.jpg');
  assert.equal(digest(bytes),config.avatarSha256);assert.equal(digest(prompt),config.promptSha256);
  const changeModel=mode==='new-default',checkCurrent=changeModel||mode==='current-readback';
  const model=checkCurrent?defaultDirectorTextModel(d.models):models.find(m=>m.displayName===config.textModel);
  assert.ok(model&&d.models.filter(m=>m.kind==='agent'&&m.available&&m.displayName===model.displayName).length===1,'Missing or ambiguous text model');
  if(changeModel){
    assert.equal(process.env.COMMERCE_LOCAL_MODEL_DRAFT,key);
    const saved=JSON.parse(read('current-card.json'));
    const original=d.routes.filter(r=>r.operation_id===op).sort((a,b)=>b.version-a.version)[0];
    const version=d.cardVersions.filter(v=>v.card_id===saved.cardId).sort((a,b)=>b.version-a.version)[0];
    assert.ok(saved.key===key&&version.id===saved.cardVersionId&&version.prompt_version_id===saved.promptVersionId);
    assert.ok(original.id===saved.routeId&&original.status==='draft'&&!active.operationRouteIds.includes(original.id));
    assert.equal(original.model_kind,'agent');assert.ok(original.primary_model_id!==model.id);
    writeFileSync(resolve(dir,'flagship-change-start.json'),JSON.stringify({key,model:model.displayName,from:original.id}),{flag:'wx'});
    await call('/routes',{operationId:op,label:config.name,modelKind:'agent',primaryModelId:model.id,fallbackModelIds:[],
      capabilityRequirements:original.capability_requirements||{},userSelectable:false,changeNote:'管理员指定新编导使用 Claude Opus 5.5，单独保存路由草稿，按正式计价及验收流程启用'});
  }
  if(mode==='save-draft'){
    assert.equal(process.env.COMMERCE_LOCAL_NEW_DRAFT,key);
    const version=await fetch(origin+'/api/version',{redirect:'error'}).then(r=>r.json());
    assert.equal(version.buildId,readFileSync('.next/BUILD_ID','utf8').trim());
    assert.ok(!d.cards.some(c=>c.stable_key===key)&&!d.cardVersions.some(v=>v.display?.name===config.name),'Existing card, use readback');
    assert.ok(!d.prompts.some(p=>p.prompt_key===op)&&!d.routes.some(r=>r.operation_id===op),'Existing prompt or route');
    const receipt=resolve(dir,'draft-start.json');
    assert.ok(!existsSync(receipt),'Previous request, read back before proceeding');
    writeFileSync(receipt,JSON.stringify({key,started:new Date().toISOString(),buildId:version.buildId}),{flag:'wx'});
    const form=new FormData();const file=new File([bytes],'director-avatar.jpg',{type:'image/jpeg'});
    checkAvatar(file);form.append('file',file);form.append('purpose','card-avatar');
    const {media}=await call('/media',form);
    assert.ok(media.type==='image/jpeg'&&media.url==='/api/commerce/shared-media/'+media.id);
    const result=await createCardFromTemplate(template,{...config,prompt,modelId:model.id,icon:media.url},
      (path,body)=>call('/'+path,body));
    if(result.issue)throw Error(result.issue);
    const test=await call('/cards',{action:'contract-test',versionId:result.version.id,fillEmpty:true});
    assert.ok(test.result.ok,'Contract checks did not pass');
  }
  const fresh=mode==='readback'?d:await overview();
  assert.equal(fresh.current.manifestSha256,info.manifest);
  const card=fresh.cards.find(c=>c.stable_key===key);
  if(!card)throw Error('未找到目标卡片草稿');
  const v=fresh.cardVersions.filter(v=>v.card_id===card.id).sort((a,b)=>b.version-a.version)[0];
  const p=fresh.prompts.find(p=>p.id===v.prompt_version_id),route=fresh.routes.filter(r=>r.operation_id===op).sort((a,b)=>b.version-a.version)[0];
  const status={version:v?.version,promptBound:!!p,routeBound:!!route,checks:v?.validation_result?.contractTestsPassed};
  console.log(JSON.stringify(status));
  assert.equal(v.status,'pending_validation');assert.equal(v.model_policy.operationId,op);assert.equal(v.display.visibility,'admins');
  for(const k of ['name','category','description','chatGuide','openingSuggestions','sortOrder'])assert.deepEqual(v.display[k],config[k]);
  assert.ok(p?.prompt_key===op&&digest(directorInstructionText(p.content))===config.promptSha256&&p.content.includes('director-script/v2')&&p.content.includes(key));
  assert.ok(route?.model_kind==='agent'&&route.primary_model_id===model.id);
  assert.ok(!active.cardVersionIds.includes(v.id)&&!active.promptVersionIds.includes(p.id)&&!active.operationRouteIds.includes(route.id));
  assert.ok(v.validation_result.contractTestsPassed&&v.test_cases.length>=3);
  assert.ok(v.material_slots.some(s=>s.label==='角色'&&s.minCount===0));
  assert.match(v.display.icon,/^\/api\/commerce\/shared-media\/[a-f0-9-]+$/);
  const image=await fetch(origin+v.display.icon,{headers:{Authorization:'Bearer '+auth,cookie:'auth_token='+auth},redirect:'error'});
  assert.ok(image.ok&&image.headers.get('content-type')?.startsWith('image/jpeg'));
  assert.equal(digest(Buffer.from(await image.arrayBuffer())),config.avatarSha256);
  if(mode.startsWith('trial-')){
    const save=(name,data,once=false)=>writeFileSync(resolve(dir,name+'.json'),JSON.stringify(data,null,2)+'\n',once?{flag:'wx'}:{});
    const userRequest=read('same-input.txt').toString().trim();
    assert.equal(digest(userRequest),config.inputSha256);
    assert.equal(model.id,models[0].id);
    const versions={cardVersionIds:[v.id],promptVersionIds:[p.id],operationRouteIds:[route.id]};
    function isExact(r) {
      if (!r||r.is_current||r.id===fresh.current.releaseId||!['draft','validated','pending_validation'].includes(r.status))return false;
      try{
        const a=r.manifest;
        assert.deepEqual(a.defaultModels,active.defaultModels);
        for(const k of [...Object.keys(versions),'knowledgeDocumentIds'])assert.deepEqual([...a[k]].sort(),[...active[k],...(versions[k]||[])].sort());
        return true;
      }catch{return false;}
    }
    let candidate=fresh.releases.find(isExact);
    const seen=existsSync(resolve(dir,'trial-start.json'));
    if(mode==='trial-quote'){
      assert.ok(!seen);
      if(!candidate){
        save('candidate-start',{versions,base:fresh.current.releaseId},true);
        ({release:candidate}=await call('/releases',{action:'scoped-draft',baseReleaseId:fresh.current.releaseId,versions}));
        save('candidate-result',{id:candidate.id,status:candidate.status,current:candidate.is_current,version:candidate.release_version});
      }
      assert.ok(isExact(candidate),'Candidate scope mismatch');
      const fields={spokenLanguage:'中文',scriptDuration:15,generateAudio:true};
      const {quote}=await call('/cards/canary',{action:'quote',releaseId:candidate.id,cardVersionId:v.id,userRequest,fields,scenarioKind:'standard',references:[]});
      save('quote-check',quote);
      console.log(JSON.stringify({version:candidate.release_version,quote:quote.id,kind:quote.kind,modelOK:quote.modelId===model.id,provider:quote.estimatedProviderCost,admin:quote.adminWalletCharge,unit:quote.billingUnit,quantity:quote.quantity,status:quote.status}));
      return;
    }
    const q=JSON.parse(read('quote-check.json'));
    const get=()=>call('/cards/canary?quoteId='+q.id);
    let state=await get();
    assert.equal(state.quote.id,q.id);
    assert.equal(state.quote.cardVersionId,v.id);
    assert.equal(state.quote.stableKey,key);
    assert.equal(state.quote.inputFingerprint,q.inputFingerprint);
    if(mode==='trial-once'){
      assert.ok(!seen&&!state.job&&state.quote.status==='quoted'&&!state.quote.expired);
      assert.ok(candidate&&q.releaseId===candidate.id&&q.modelId===model.id&&q.modelConfigHash===model.configHash);
      assert.ok(q.kind==='agent'&&q.scenarioKind==='standard'&&q.billingUnit==='per_use'&&q.quantity===1);
      assert.ok(q.estimatedProviderCost>=0&&q.estimatedProviderCost<=0.01&&q.adminWalletCharge>=0&&q.adminWalletCharge<=0.05);
      assert.equal(process.env.COMMERCE_LOCAL_CONFIRM_QUOTE,q.id);
      save('trial-start',{id:q.id,started:new Date().toISOString()},true);
      state=await call('/cards/canary',{action:'confirm',quoteId:q.id,inputFingerprint:q.inputFingerprint});
    }
    const j=state.job;
    const result={quoteId:state.quote.id,status:j?.status||'unknown',jobId:j?.id,kind:j?.kind,review:state.review?.kind,issues:state.review?.issues,chars:j?.text?.length||0,error:String(j?.error||'').slice(0,140),version:candidate?.release_version,baseVersion:info.release};
    save('trial-state',result);
    if(j?.text)writeFileSync(resolve(dir,'trial-output.txt'),j.text);
    console.log(JSON.stringify(result).slice(0,530));
    return;
  }
  const result={...status,key,state:v.status,cardId:card.id,cardVersionId:v.id,visibility:v.display.visibility,avatar:v.display.icon,avatarSha256:config.avatarSha256,
    promptVersionId:p.id,promptSha256:config.promptSha256,routeId:route.id,operation:op,model:model.displayName,verified:!!model.verifiedAt,priceReady:model.publicPrice>0&&model.costPrice!==null&&model.publicPrice>=model.costPrice,tests:v.test_cases.map(t=>t.status),
    slots:v.material_slots.map(s=>s.label),baseVersion:info.release,unchanged:true,readbackOnly:mode==='readback',published:false};
  writeFileSync(resolve(dir,checkCurrent?'current-card.json':'draft-readback.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({verified:true,name:v.display.name,model:result.model,avatar:true,tests:result.tests,baseUnchanged:true}));
}
run().catch(error=>{console.error(String(error.message||error).slice(0,200));process.exitCode=1;});
