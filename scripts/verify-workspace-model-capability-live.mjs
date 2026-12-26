import fs from "node:fs/promises";
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
const origin=process.env.LOCAL_NAV_ORIGIN, token=process.env.LOCAL_NAV_ADMIN_TOKEN, step=process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
assert.equal(origin,'http://127.0.0.1:5000');
assert.ok(step&&token);
const headers={Authorization:'Bearer '+token,'x-admin-step-up':step,'Content-Type':'application/json',Origin:origin};
const folder = '.codex-evidence/workspace-catalog-' + Date.now();
await fs.mkdir(folder,{recursive:true});
const file = folder + '/check';
console.log('Evidence', folder);
const endpoint='/api/admin/workspace-models';
async function read(url,body,opts={}){const r=await fetch(origin+url,{headers:{...headers,...opts},method:body?'POST':'GET',cache:'no-store',body:body&&JSON.stringify(body),signal:AbortSignal.timeout(35000)}); if(!r.ok) throw Error('http '+r.status+' '+url+' '+(await r.json().catch(()=>({}))).error?.slice(0,110));return r.json()}
const catalog=await read(endpoint);
assert.equal(catalog.access?.mode,'manage');
const entries=catalog.surfaces.map(s=>[s.id,s.models.map(({id,name,modelName,active,hidden,assigned,publishable,priceReady,activationReady,compatible,capabilityLabels,compatibilityCode,availabilityMessage})=>({id,name,modelName,active,hidden,assigned,publishable,priceReady,activationReady,compatible,capabilityLabels,compatibilityCode,availabilityMessage}))]);
const dir=Object.fromEntries(entries); console.log('current',catalog.publication)
for(const [id,ms] of entries){console.log(id,ms.filter(m=>m.assigned).length,'ready',ms.filter(m=>m.assigned&&m.publishable).length,'add',ms.filter(m=>!m.assigned&&m.publishable).length)}
await fs.writeFile(file+'-admin.json',JSON.stringify(dir,null,2));
const publicChecks={};
const surfaceKeys={'cover-studio':'cover-studio','storyboard-image':'storyboard-workbench','storyboard-video':'storyboard-workbench',
  'free-canvas-image':'free-canvas','free-canvas-video':'free-canvas','film-studio-image':'film-studio','film-studio-video':'film-studio',
  'video-page':'video-page','publish-center-image':'publish-center-image','publish-center-video':'publish-center-video','image-workbench':'image-workbench'};
const opaque=(kind,id)=>'pm_'+createHmac('sha256',process.env.PUBLIC_MODEL_ID_SECRET||process.env.JWT_SECRET)
  .update(kind+':'+id).digest('base64url').slice(0,24);
for(const [key,surface] of Object.entries(surfaceKeys)){
  const isVideo=key.endsWith('-video')||key==='video-page';
  const {models}=await read((isVideo?'/api/video/models':'/api/cover-models')+'?surface='+surface);
  const assigned=dir[key].filter(m=>m.assigned).map(m=>opaque(isVideo?'video':'cover',m.id));
  const ready=models.filter(m=>m.capabilities?.available!==false&&m.capabilities?.generationReady!==false);
  const missing=assigned.filter(id=>!models.some(m=>m.id===id));
  const unexpected=ready.filter(m=>!assigned.includes(m.id)).map(m=>m.displayName);
  const disabled=models.filter(m=>assigned.includes(m.id)&&!ready.includes(m)).map(m=>[m.displayName,m.capabilities?.availabilityMessage]);
  publicChecks[key]={assigned:assigned.length,total:models.length,ready:ready.length,missing,unexpected,disabled};
  console.log('public',key,ready.length,'missing',missing.length,'unexpected',unexpected.length,'disabled',disabled.length);
}
await fs.writeFile(file+'-public.json',JSON.stringify(publicChecks,null,2));
const overview=await read('/api/admin/commerce');
const current=overview.releases.find(row=>row.is_current);
assert.ok(current?.manifest);
const activeRoutes=overview.routes.filter(row=>current.manifest.operationRouteIds.includes(row.id))
  .map(({operation_id,model_kind,primary_model_id,fallback_model_ids,user_selectable})=>({operation_id,model_kind,primary_model_id,fallback_model_ids,user_selectable}));
const activeModels=overview.models.map(({id,displayName,kind,configHash,available,verifiedAt,sourceVideoProfile,publicPrice,costPrice})=>({id,displayName,kind,configHash,available,verifiedAt,sourceVideoProfile,publicPrice,costPrice}));
await fs.writeFile(file+'-routes.json',JSON.stringify({activeRoutes,activeModels,defaults:current.manifest.defaultModels,modelBindings:overview.modelBindings},null,2));
console.log('commerce',current.release_version,activeRoutes.length,activeModels.length,'matching evidence',activeModels.filter(m=>m.verifiedAt).map(m=>m.displayName));
if(process.argv.includes('--inventory-only'))process.exit(0);
const effective=overview.modelBindings;
assert.equal(effective.routes.length,activeRoutes.length);
for(const r of effective.routes){
  for(const id of [r.primaryModelId,...r.fallbackModelIds]){
    const publicId=id.startsWith('pm_')?id:opaque(({image:'cover',agent:'llm',video:'video'})[r.modelKind],id);
    const row=activeModels.find(m=>m.kind===r.modelKind&&(m.id===publicId||m.id===id));
    if(!row?.available)console.log('unresolved',r.operationId,id);
  }
}
const imageOps=Object.fromEntries(activeRoutes.filter(r=>r.model_kind==='image').map(r=>[r.operation_id,'kind=image&operationId='+r.operation_id+'&referenceImages='+(r.user_selectable?1:9)]));
const session='/api/commerce/session';
const bind=await fetch(origin+session,{method:'POST',headers,body:JSON.stringify({action:'main-bind',mainToken:token})});
const cookie=(bind.headers.get('set-cookie')||'').split(';')[0]; assert.ok(bind.ok&&cookie,'commerce session '+bind.status);
try{
const info={};
for(const [key,args] of Object.entries({...imageOps,agent:'kind=agent',chat:'kind=agent&operationId=agent.chat',image:'kind=image&operationId=image.default',scene:'kind=image&operationId=image.default&referenceImages=3',first:'kind=video&operationId=video.generate&referenceImages=1&firstFrame=1',multi:'kind=video&operationId=video.generate&referenceImages=5',detail:'kind=image&operationId=detail-set.generate&referenceImages=2',video:'kind=video&operationId=video.generate',ref:'kind=video&operationId=video.generate&referenceImages=3',clone:'kind=video&operationId=depth-video-clone.generate&referenceImages=1&sourceVideos=1',voice:'kind=video&operationId=depth-video-clone.generate&referenceImages=3&sourceVideos=1&referenceAudios=1'})){
const data=await read('/api/commerce/models?'+args,null,{cookie});
const ms=data.models.map(({id,displayName,modeCompatible,selectionCompatible,generationReady,readinessMessage,incompatibleReasons,selectionIncompatibleReasons,capabilities:c,depthCloneProfileId})=>({id,displayName,modeCompatible,selectionCompatible,generationReady,readinessMessage,incompatibleReasons,selectionIncompatibleReasons,depthCloneProfileId,refs:c?.maxReferenceImages,video:c?.supportsSourceVideoInput,audio:c?.supportsAudioInput,sound:c?.supportsGenerateAudioToggle,execution:c?.executionSupported}));
info[key]={models:ms,default:data.defaultModelId,compatibleDefault:data.defaultCompatibleModelId,ready:data.generationReadyCount};
if(!imageOps[key]||!data.generationReadyCount||!data.defaultCompatibleModelId)console.log(key,ms.length,'ready',data.generationReadyCount,'default',ms.find(m=>m.id===data.defaultCompatibleModelId)?.displayName,'sample',ms.filter(m=>m.generationReady&&m.modeCompatible).map(m=>m.displayName).slice(0,7).join('|'),'issues',[...new Set(ms.filter(m=>!m.generationReady).map(m=>m.readinessMessage))].slice(0,3));
}
await fs.writeFile(file+'-commerce.json',JSON.stringify(info,null,2));
for(const [key,data] of Object.entries(publicChecks)) {
  assert.equal(data.missing.length+data.unexpected.length,0,key+' catalog differs from saved assignments');
}
for(const key of [...Object.keys(imageOps),'chat','image','video','scene','ref','multi','first']) {
  const data=info[key];
  assert.ok(data.models.some(m=>m.id===data.compatibleDefault&&m.generationReady&&m.modeCompatible),key+' lacks a ready default');
}
console.log('PASS public catalog and effective defaults',Object.keys(imageOps).length,'image routes');
}finally{await read(session,{action:'logout'},{cookie})}
