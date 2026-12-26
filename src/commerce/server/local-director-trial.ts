import type {NextRequest} from 'next/server';
import {readAdminAccessSnapshot} from '@/lib/server/admin-governance-authority';
import {localSuperAdmin} from '@/lib/server/local-admin-engineering';
import {singleDirectorSelection} from './single-director-selection';
import {readCardDirectory} from './card-directory';
import {commerceAdminOverview, evaluateCommerceCardContractTests, previewReleaseDifference,
  scopedReleaseSelection, validateReleaseManifest} from './configuration-admin';
import {manifestHash, primePublishedCommerceConfiguration} from './configuration-platform';
import {directorModelReadiness} from './director-model-readiness';
import {models} from './models';
import type {CardDirectoryLayout} from '../shared/card-directory';
import type {CommerceReleaseManifest} from '../shared/configuration-types';

type Row = Record<string,unknown>;
type Catalog = {cards: Row[]; cardVersions: Row[]; prompts: Row[]; knowledge: Row[]; routes: Row[]};
function requireValue(condition:unknown, message:string): asserts condition {
  if (!condition) throw Error(message);
}

// Only a draft route chosen in the directory or a listed, structurally checked
// member card may enter the local trial. Never promote unrelated editing drafts.
export function localDirectorSelection(layout:CardDirectoryLayout, current:CommerceReleaseManifest,
  catalog:Catalog, modelId:string) {
  const cardVersionIds:string[]=[], promptVersionIds:string[]=[], knowledgeDocumentIds:string[]=[];
  const routes=new Map(Object.entries(layout.plannedRoutes || {}));
  const memberOps=new Set<string>();
  for (const v of catalog.cardVersions) {
    if (!current.cardVersionIds.includes(String(v.id)) || v.executor_type!=='director' ||
        (v.display as Row)?.visibility!=='members') continue;
    const key = catalog.cards.find(c=>c.id===v.card_id)?.stable_key;
    if (key && (v.model_policy as Row)?.operationId==='director.'+key) memberOps.add(String(key));
  }
  for (const [key,item] of Object.entries(layout.listings)) {
    if (current.cardVersionIds.includes(item.versionId)) continue;
    const identity=catalog.cards.find(c=>c.stable_key===key);
    const v=catalog.cardVersions.find(x=>x.id===item.versionId);
    requireValue(identity && v && identity.id===v.card_id && v.executor_type==='director' &&
      !catalog.cardVersions.some(x=>x.card_id===v.card_id && current.cardVersionIds.includes(String(x.id))) &&
      ['pending_validation','validated'].includes(String(v.status)) &&
      (v.display as Row)?.visibility==='members' && (v.model_policy as Row)?.operationId==='director.'+key &&
      (v.validation_result as Row)?.contractTestsPassed===true && evaluateCommerceCardContractTests(v).ok,
      '编导身份、可见性或结构校验失败 '+key);
    requireValue(!routes.has(key)||routes.get(key)===item.routeId,'编导的两份路由选择不一致');
    const prompt=catalog.prompts.find(p=>p.id===v.prompt_version_id);
    requireValue(prompt && prompt.prompt_key==='director.'+key && String(prompt.content||'').trim() &&
      !catalog.prompts.some(p=>p.prompt_key===prompt.prompt_key && current.promptVersionIds.includes(String(p.id))),
      '专属提示词无效或与原有功能共用 '+key);
    cardVersionIds.push(item.versionId);
    promptVersionIds.push(String(prompt.id));
    for (const id of v.knowledge_document_ids as string[]) {
      const doc=catalog.knowledge.find(x=>x.id===id);
      requireValue(doc && doc.enabled===true && Array.isArray(doc.applicable_card_keys) &&
        doc.applicable_card_keys.length===1 && doc.applicable_card_keys[0]===key &&
        !catalog.knowledge.some(x=>x.knowledge_key===doc.knowledge_key && current.knowledgeDocumentIds.includes(String(x.id))),
        '知识文档不属于本卡 '+key);
      knowledgeDocumentIds.push(id);
    }
    memberOps.add(key);
    routes.set(key,item.routeId);
  }
  const operationRouteIds:string[]=[];
  for (const [key,id] of routes) {
    if (current.operationRouteIds.includes(id)) continue;
    const route=catalog.routes.find(r=>r.id===id);
    requireValue(memberOps.has(key) && route?.operation_id==='director.'+key && route.model_kind==='agent' &&
      route.primary_model_id===modelId && route.user_selectable===false && route.status==='draft' &&
      Array.isArray(route.fallback_model_ids) && !route.fallback_model_ids.length,
      '请选择已经配置好的独立编导对话模型 '+key);
    operationRouteIds.push(id);
  }
  requireValue(operationRouteIds.length,'没有待启用的编导路由');
  return {cardVersionIds,promptVersionIds,knowledgeDocumentIds,operationRouteIds};
}

export function checkTrialIssues(previous:string[], candidate:string[], deferred:Set<string>) {
  const baseline=new Set(previous);
  const blockers=candidate.filter(issue=>!baseline.has(issue)&&!deferred.has(issue));
  requireValue(!blockers.length,'试用出现新的配置错误 '+blockers.join('、').slice(0,300));
}

export async function checkLocalDirectorTrial(request:NextRequest, actorId:string, raw:Row) {
  requireValue(request.headers.get('origin')==='http://127.0.0.1:5000' &&
    localSuperAdmin(request,await readAdminAccessSnapshot(actorId)),'仅限本机超级管理员操作');
  const preview=await previewReleaseDifference(String(raw.releaseId||''));
  requireValue(preview.current && raw.previewSha256===preview.previewSha256,'请重新确认发布差异');
  const [layout,overview,available]=await Promise.all([readCardDirectory(),commerceAdminOverview(),models('agent',true)]);
  const current=overview.current;
  const running=await primePublishedCommerceConfiguration({required:true,force:true});
  requireValue(current && current.releaseId===preview.current.releaseId && running?.releaseId===current.releaseId &&
    running.paidJobsReady && layout.revision===raw.directoryRevision,'目录、会员版本或模型计费状态已变化');
  const model=available.find(m=>m.id===raw.modelId);
  const single=raw.action==='activate-local-card';
  const readiness=model&&directorModelReadiness(model);
  requireValue(model&&readiness?.ready&&model.configHash===raw.modelHash,
    '编导模型或主站计价已变化，请刷新后重新选择');
  if(!single)requireValue(readiness.profileId==='agent-gpt-6-2-astra','批量试用仅支持原目录核验的模型');
  const versions=single
    ? singleDirectorSelection(current.manifest as CommerceReleaseManifest,overview,raw,model.id)
    : localDirectorSelection(layout,current.manifest as CommerceReleaseManifest,overview,model.id);
  if(single){
    const card=overview.cardVersions.find((v:Row)=>v.id===raw.cardVersionId);
    requireValue(card&&evaluateCommerceCardContractTests(card).ok,'请先核对本卡素材和输入合同');
  }
  const {manifest,scopedBase}=await scopedReleaseSelection({baseReleaseId:current.releaseId,versions});
  const candidate=overview.releases.find((r:Row)=>r.id===preview.candidate.releaseId);
  const saved=candidate?.manifest as CommerceReleaseManifest;
  requireValue(saved && candidate?.created_by===actorId &&
    manifestHash(saved)===preview.candidate.manifestSha256 && manifestHash(manifest)===preview.candidate.manifestSha256,
    '候选超出当前目录授权范围或来源已变化');
  const missing=new Set<string>();
  const before=await validateReleaseManifest(current.manifest as CommerceReleaseManifest,false);
  const report=await validateReleaseManifest(saved,false,(id,issue)=>{
    if(versions.cardVersionIds.includes(id))missing.add(issue);
  });
  checkTrialIssues(before.issues,report.issues,missing);
  requireValue((await readCardDirectory()).revision===layout.revision,'目录已变更，请刷新');
  // Retain report.ok and all quality issues exactly as assessed, without inventing acceptance evidence.
  return {preview,validation:{...report,scopedBase,localDirectorTrial:{
    manifestSha256:preview.candidate.manifestSha256,baseReleaseId:current.releaseId,routingReady:true,
    directoryRevision:layout.revision,modelHash:model.configHash,routeCount:versions.operationRouteIds.length,
    ...(single?{cardKey:raw.cardKey,cardVersionId:raw.cardVersionId,routeId:raw.routeId}:{}),
    trialCardIds:versions.cardVersionIds,missingScores:[...missing],baselineIssues:before.issues.length,
  }}};
}
