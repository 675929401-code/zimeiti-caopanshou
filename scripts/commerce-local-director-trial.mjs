// Local admin tool. Preview, confirm an exact preview, or read the actual member bindings.
// Run via with-local-admin-session and with-local-admin-step-up-session. Never sends a model request.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
require('tsx/cjs');
const {visibleSceneCards,directorCardPath,resolveDirectorRoute}=require('../src/features/commerce-studio/scene-storyboards.ts');

async function main() {
  const [mode,expected,signature]=process.argv.slice(2);
  assert.ok(['preview','activate','check'].includes(mode));
  const {LOCAL_NAV_ORIGIN:origin,LOCAL_NAV_ADMIN_TOKEN:token,LOCAL_ADMIN_STEP_UP_TOKEN:step}=process.env;
  assert.equal(origin,'http://127.0.0.1:5000');
  assert.ok(token&&step);
  async function api(path,body) {
    const r=await fetch(origin+path,{redirect:'error',method:body?'POST':'GET',signal:AbortSignal.timeout(120000),
      headers:{authorization:'Bearer '+token,cookie:'auth_token='+token+'; zimeiti_admin_step_up='+step,
        origin,referer:origin+'/admin','content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    const d=await r.json();
    if (!r.ok||d.ok===false) throw Error('HTTP '+r.status+' '+String(d.error||d.code||'').slice(0,320));
    return d;
  }
  const base='/api/admin/commerce',endpoint=base+'/releases';
  const d=await api(base);
  assert.ok(d.current&&d.storage.configuration==='local-acceptance'&&d.storage.businessData==='local');
  const {revision,listings,plannedRoutes}=d.cardDirectory;
  const current=d.current.manifest;
  const model=d.models.find(m=>m.directorProfile==='agent-gpt-6-2-astra');
  assert.ok(model?.available&&model.directorTokenReady&&model.billingUnit==='token'&&model.configHash);
  if(mode==='check'){
    const {directors}=await api('/api/commerce/v1/director-catalog');
    const members=visibleSceneCards(directors);
    const resolved=members.map(c=>{
      const scene=new URL(directorCardPath(c.key),origin).searchParams.get('scene');
      const selected=resolveDirectorRoute(scene,directors);
      const binding=d.directorBindings.find(b=>b.key===selected?.card.key);
      const ready=!!binding?.prompt&&binding.primaryModelId===model.id&&binding.releaseId===d.current.releaseId
        &&!binding.fallbackModelIds.length&&!c.pendingActivation&&!c.plannedModelLabel&&!!c.modelLabel;
      return {key:c.key,name:c.name,scene,route:binding?.key,model:c.modelLabel,ready};
    });
    const failed=resolved.filter(c=>!c.ready).map(c=>c.key);
    console.log(JSON.stringify({release:d.current.releaseVersion,revision,visible:members.length,
      enabled:members.length-failed.length,unique:new Set(members.map(c=>c.key)).size,
      routes:new Set(resolved.map(c=>c.route)).size,failed,first:resolved.slice(0,5),billing:model.billingUnit}));
    return;
  }
  if(mode==='preview'){
    assert.equal(expected,d.current.manifestSha256,'基线已改变');
    const routes=new Set(Object.values(plannedRoutes||{}).filter(id=>!current.operationRouteIds.includes(id)));
    const cards=[],prompts=[],docs=[];
    for(const entry of Object.values(listings)){
      if(current.cardVersionIds.includes(entry.versionId))continue;
      const v=d.cardVersions.find(row=>row.id===entry.versionId);
      assert.ok(v?.prompt_version_id&&v.executor_type==='director'&&v.display.visibility==='members');
      cards.push(v.id);prompts.push(v.prompt_version_id);docs.push(...v.knowledge_document_ids);routes.add(entry.routeId);
    }
    assert.ok(routes.size);
    for(const id of routes){
      const r=d.routes.find(item=>item.id===id);
      assert.ok(r?.operation_id.startsWith('director.')&&r.status==='draft'&&r.model_kind==='agent'&&r.primary_model_id===model.id);
    }
    const versions={cardVersionIds:cards,promptVersionIds:prompts,knowledgeDocumentIds:docs,operationRouteIds:[...routes]};
    const {release}=await api(endpoint,{action:'scoped-draft',baseReleaseId:d.current.releaseId,versions});
    const {preview}=await api(endpoint+'?previewReleaseId='+release.id);
    console.log(JSON.stringify({id:release.id,release:release.release_version,revision,base:d.current.releaseVersion,
      previewSha256:preview.previewSha256,issues:release.validation_result.issues.length,
      added: Object.fromEntries(['cards','prompts','knowledge','routes'].map(k=>[k,preview.diff[k].added.length])),
      removed: Object.fromEntries(['cards','prompts','knowledge','routes'].map(k=>[k,preview.diff[k].removed.length])),
      defaultsChanged:preview.diff.defaultModels.some(m=>m.changed)}));
    return;
  }
  assert.match(expected,/^[a-f0-9-]{36}$/);assert.match(signature,/^[a-f0-9]{64}$/);
  const {release}=await api(endpoint,{action:'activate-local-directors',releaseId:expected,previewSha256:signature,
    modelId:model.id,modelHash:model.configHash,directoryRevision:revision});
  assert.equal(release.id,expected);assert.ok(release.is_current);
  console.log(JSON.stringify({release:release.release_version,previous:d.current.releaseVersion,
    current:release.is_current,sha:release.manifest_sha256,mode:'local-director-trial'}));
}

main().catch(error=>{console.error(String(error.message).slice(0,350));process.exitCode=1;});
