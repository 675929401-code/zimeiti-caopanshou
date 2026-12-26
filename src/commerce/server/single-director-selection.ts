import type { CommerceReleaseManifest } from '../shared/configuration-types';

type Row=Record<string,unknown>;
type Catalog={cards:Row[];cardVersions:Row[];prompts:Row[];routes:Row[]};
function check(value:unknown, message:string): asserts value {
  if(!value)throw Error(message);
}

// Resolve identifiers from the selected card. The caller also verifies model pricing,
// contract tests, the complete candidate manifest and the current release fingerprint.
export function singleDirectorSelection(current:CommerceReleaseManifest,catalog:Catalog,raw:Row,modelId:string){
  const key=String(raw.cardKey||''),operation='director.'+key;
  const identity=catalog.cards.find(row=>row.stable_key===key);
  check(identity&&key!=='default-director','通用编导影响多张卡，请在管理工具中核对');
  const versions=catalog.cardVersions.filter(v=>v.card_id===identity.id);
  const live=versions.find(v=>current.cardVersionIds.includes(String(v.id)));
  const card=versions.find(v=>v.id===raw.cardVersionId);
  const route=catalog.routes.find(r=>r.id===raw.routeId&&r.operation_id===operation);
  check(card&&card.executor_type==='director'&&(card.display as Row)?.visibility==='members'&&
    (card.model_policy as Row)?.operationId===operation,'请核对本卡的编导类型、会员可见性和独立路由');
  check(route&&route.model_kind==='agent'&&route.primary_model_id===modelId&&route.user_selectable===false&&
    Array.isArray(route.fallback_model_ids)&&!route.fallback_model_ids.length,'只可试用本卡已核价的独立对话模型，不含候补');
  const changeCard=card!==live,changeRoute=!current.operationRouteIds.includes(String(route.id));
  check(changeCard||changeRoute,'本卡已在使用所选版本');
  if(changeCard)check(['pending_validation','validated'].includes(String(card.status))&&
    (card.validation_result as Row)?.contractTestsPassed===true,'请先通过本卡输入和素材测试');
  if(changeRoute)check(route.status==='draft','请选择本卡模型草稿');
  const prompt=catalog.prompts.find(p=>p.id===card.prompt_version_id);
  check(prompt&&prompt.prompt_key===operation&&String(prompt.content||'').trim(),'需要先保存并绑定本卡独立提示词');
  const previous=catalog.prompts.find(p=>p.prompt_key===operation&&current.promptVersionIds.includes(String(p.id)));
  const changePrompt=!current.promptVersionIds.includes(String(prompt.id));
  if(changePrompt)check(changeCard&&prompt.status==='draft'&&(!previous||previous.id===live?.prompt_version_id),'提示词不属于本次单卡变更');
  const oldRoute=catalog.routes.find(r=>r.operation_id===operation&&current.operationRouteIds.includes(String(r.id)));
  check(live||!oldRoute,'该路由已由其他功能使用，请在管理工具中核对');
  for(const other of catalog.cardVersions){
    if(other.card_id===identity.id||!current.cardVersionIds.includes(String(other.id)))continue;
    check((other.model_policy as Row)?.operationId!==operation&&
      !(previous&&other.prompt_version_id===previous.id),'模型或提示词由多张卡共用，请先建立独立绑定');
  }
  const docs=card.knowledge_document_ids;
  check(Array.isArray(docs)&&docs.every(id=>current.knowledgeDocumentIds.includes(String(id))),'单卡试用不能附带待发布知识');
  return {cardVersionIds:changeCard?[String(card.id)]:[],promptVersionIds:changePrompt?[String(prompt.id)]:[],
    knowledgeDocumentIds:[] as string[],operationRouteIds:changeRoute?[String(route.id)]:[]};
}
