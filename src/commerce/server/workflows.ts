import {videoFailureNotice} from '../../lib/video-submission-diagnostics';
import {checkoutUnresolved} from './checkout-receipt';
import {memberModelTitle} from '../shared/video-picker-catalog';
import {commerceUnitRate} from './main-site-model-pricing';
import {get,put,list,db,transaction,claim} from './store';
import {assertCanvasExecutionAllowed} from './canvas-import-review';
import {createJob,runJob,refreshJob,retrySave,job,validateCanvasJob,type JobInternalContext} from './jobs';
import {readAsset} from './assets';
import {IMAGE_SKILLS} from '../components/commerce-agent/catalog';
import {selectDependencies,nodeFingerprints} from './workflow-selection';
import {graphOrder,executionEdges} from '../shared/canvas-schema';
import {verifyWorkflowRoles,workflowInput,canvasJobInput,canvasQuoteInput} from './workflow-inputs';
import {verifyPlanAssetBytes,type AgentPlanExecution} from './agent-plan-compiler';
import {selectedModel,type Model} from './models';
import {checkVideoQuoteFunding} from './video-quote-funding';
import {isWanInputMetered,withVerifiedSourceSeconds} from './video-source-billing';
import {resolveCommerceVideoDurationPlan} from '../shared/video-generation-capabilities';
import {resolveOperation} from './operation-routing';
import {billingQuantity,fixedQuoteUnit,quoteCost,quotePrice,getAggregateBillingState,chargeAggregateQuoteAtConfirm,refundAggregateQuoteBeforeDispatch,releaseAggregateUnallocatedLines,type CommerceAggregateBillingLine} from './billing';
import {createHash} from 'node:crypto';
import {assertPublishedCommercePaidJobsReady,currentPublishedCommerceConfiguration,primePublishedCommerceConfiguration,stableJson} from './configuration-platform';
import {readMaterializedCanvasCertification} from './discovery-canvas-certification';
import {requireCommerceModelAcceptance} from './model-acceptance';
import {fixedAssistModel,fixedCanvasTextRoute} from './fixed-assist-model';
import {commerceVideoBillingIssue,assertStandardVideoModelReady,usesStandardVideoModelCatalog} from './prequote-model-selection';
import {assertCuratedMainCatalogExecutionReady,usesCuratedMainCatalogDirectExecution} from './commerce-curated-model-profiles';
type Node={id:string;data:{label:string;kind:'text'|'image'|'video'|'audio';prompt:string;modelId?:string;skillId?:string;mode?:string;assetIds?:string[];resolution?:string;aspectRatio?:string;duration?:number;outputFormat?:string;generateAudio?:boolean;}};
type Edge={source:string;target:string;data?:{role?:string;edgeType?:'instruction'|'reference'|'derived'}};
type Output={text:string;assets:{id:string;slot:string}[];};
type CanvasStepBillingSnapshot={sourceBillingSeconds?:number;referenceCount?:number;pendingReferenceCount?:number;nodeId:string;label:string;kind:'agent'|'image'|'video';operationId:string;modelId:string;modelName:string;modelConfigHash:string;billingUnit:'per_use'|'output_second';quantity:number;unitCost:number;estimatedTotalCost:number;unitPrice:number;payableTotal:number};
type CanvasQuoteExecution={quoteId:string;quoteFingerprint:string;clientRequestId:string;releaseId?:string;releaseVersion?:number;manifestSha256?:string;steps:Record<string,CanvasStepBillingSnapshot>};
type MaterializedSnapshotExecution={sourceSha256:string;graphSha256:string;billingMode:'zero-cost-owned-assets'};
type CanvasWorkflowQuote={version:1;id:string;owner:string;canvasId:string;selected?:string[];graphFingerprint:string;executionMode:'generation'|'materialized-snapshot';materializedSnapshot?:MaterializedSnapshotExecution;createdAt:number;expiresAt:number;currency:'CNY';estimatedTotalCost:number;payableTotal:number;profitAmount:number;releaseId?:string;releaseVersion?:number;manifestSha256?:string;status:'quoted'|'consumed'|'expired';items:CanvasStepBillingSnapshot[];clientRequestId?:string;workflowId?:string};
type WorkflowRetryBillingAttempt={quoteId:string;quoteFingerprint:string;clientRequestId:string;releaseId?:string;releaseVersion?:number;manifestSha256?:string;snapshot:CanvasStepBillingSnapshot};
type WorkflowStep={requestId:string;jobId?:string;status:string;output?:Output;fingerprint?:string;reused?:boolean;billingAttempt?:WorkflowRetryBillingAttempt;billingRelease?:{quoteId:string;lineKey:string;amount:number;refundedAt:number}};
type WorkflowRetryItem=CanvasStepBillingSnapshot&{sourceJobId?:string;retryReason:'failed'|'released-unstarted'};
type WorkflowRetryQuote={schema:'commerce-workflow-retry-quote/v1';id:string;owner:string;workflowId:string;workflowFingerprint:string;createdAt:number;expiresAt:number;currency:'CNY';estimatedTotalCost:number;payableTotal:number;profitAmount:number;releaseId?:string;releaseVersion?:number;manifestSha256?:string;status:'quoted'|'consumed'|'expired';items:WorkflowRetryItem[];clientRequestId?:string};
export type Workflow={agentPlanExecution?:AgentPlanExecution;canvasQuoteExecution?:CanvasQuoteExecution;materializedSnapshotExecution?:MaterializedSnapshotExecution;id:string;owner:string;canvasId:string;title:string;nodes:Node[];edges:Edge[];createdAt:number;updatedAt:number;status:'running'|'waiting'|'succeeded'|'blocked'|'paused';error?:string;steps:Record<string,WorkflowStep>;};
const state=globalThis as unknown as {commerceActiveWorkflows?:Set<string>};const running=state.commerceActiveWorkflows||=new Set<string>();
type AggregateStepBillingSnapshot=Pick<CanvasStepBillingSnapshot,'nodeId'|'kind'|'modelId'|'modelConfigHash'|'billingUnit'|'quantity'|'estimatedTotalCost'|'payableTotal'>;
function aggregateLine(snapshot:AggregateStepBillingSnapshot):CommerceAggregateBillingLine{return {key:snapshot.nodeId,kind:snapshot.kind,modelId:snapshot.modelId,modelConfigHash:snapshot.modelConfigHash,billingUnit:snapshot.billingUnit,quantity:snapshot.quantity,estimatedTotalCost:snapshot.estimatedTotalCost,payableTotal:snapshot.payableTotal};}
function aggregateJobContext(quoteId:string,quoteFingerprint:string,clientRequestId:string,nodeId:string,snapshot:AggregateStepBillingSnapshot,release?:{releaseId?:string;releaseVersion?:number;manifestSha256?:string}):JobInternalContext{return {aggregateBilling:{quoteId,quoteFingerprint,clientRequestId,nodeId,item:aggregateLine(snapshot),...(release?.releaseId?{releaseId:release.releaseId,releaseVersion:release.releaseVersion,manifestSha256:release.manifestSha256}:{})}};}
export function workflows(owner:string){return list<Workflow>('workflows',owner);}
// A saved run may predate the current UI. Translate at the public boundary
// so recovery works without rewriting old jobs, invoices or provider evidence.
function workflowNotice(value:Workflow){
 if(value.status!=='blocked')return value.error;
 const entry=Object.entries(value.steps).find(([,s])=>['unknown','save_failed','failed'].includes(s.status));
 const label=value.nodes.find(n=>n.id===entry?.[0])?.data.label||'当前步骤';
 const raw=value.error||'';
 const message=(reason:string)=>label+'：'+reason;
 const recheck=value.agentPlanExecution?'重新核对原任务':'核对原任务并继续';
 if(entry?.[1].status==='save_failed')return message('已有生成结果，保存未完成。请选择“重试保存原结果并继续”，无需重新生成。');
 if(entry?.[1].status==='unknown'||/VIDEO_SUBMISSION_UNCONFIRMED|PROVIDER_RESULT_UNCONFIRMED|VIDEO_PROVIDER_POLL_UNCONFIRMED/u.test(raw)){
  if(/VIDEO_TOKEN_BILLING_REVIEW|费用超出本次上限|实际费用需要核对/u.test(raw))
   return message('视频已生成，实际费用仍需核对。请保留原任务，不要重新提交。');
  const reason=/VIDEO_SUBMISSION_UNCONFIRMED/u.test(raw)?'尚未确认视频请求是否已受理':
   /VIDEO_PROVIDER_POLL_UNCONFIRMED/u.test(raw)?'暂时查不到视频处理进度':'暂时无法确认生成结果';
  return message(reason+'，后续步骤已暂停。请点“'+recheck+'”，不要重复生成。');
 }
 if(entry?.[1].status==='failed'){
  const code=raw.match(/\bVIDEO_(?:SUBMISSION_REJECTED_[A-Z]+|PROVIDER_FAILED)\b/u)?.[0];
  const reason=videoFailureNotice(code)||'本次生成失败。';
  return message(reason+'后续步骤已暂停。请先获取失败步骤的新报价，确认后再重试。');
 }
 // Keep useful local guidance while suppressing raw codes and diagnostics.
 if(!raw||!/[\u3400-\u9fff]/u.test(raw)||/[A-Z]{2,}_|https?:|Bearer\s|[A-Za-z0-9_-]{30,}/iu.test(raw))
  return '画布执行已暂停。请先核对原任务，确认处理状态后再继续。';
 return raw;
}
export function publicWorkflow(value:Workflow){const {owner:_,agentPlanExecution:__,canvasQuoteExecution:___,materializedSnapshotExecution:____,...rest}=value;return {...rest,error:workflowNotice(value),steps:Object.fromEntries(Object.entries(rest.steps).map(([id,{billingAttempt:_____,billingRelease:______,...step}])=>[id,step])),nodes:rest.nodes.map((node)=>node.data.kind==='video'?node:{...node,data:Object.fromEntries(Object.entries(node.data).filter(([key])=>key!=='modelId')) as Node['data']})};}
type WorkflowPricingInput = ReturnType<typeof canvasJobInput> & { sourceBillingSeconds?:number };
type WorkflowPricingAsset = {id:string;type:string;owner?:string;sha256?:string};
async function pricedWorkflowInput(owner:string,input:WorkflowPricingInput,model:Model,projected?:readonly WorkflowPricingAsset[]):Promise<WorkflowPricingInput>{
 if(input.kind!=='video'||!isWanInputMetered(model))return input;
 const assets=projected??input.references.map(ref=>{
  const asset=readAsset(ref.id,owner);
  if(!asset)throw Error('源素材已删除或不可用，请重新选择并报价');
  return asset;
 });
 // Canvas preflight uses id/type placeholders for unfinished upstream nodes.
 // Never estimate their length from the requested output or charge before probing.
 if(assets.some(a=>a.type.startsWith('video/')&&!a.owner&&!a.sha256))throw Error('请先单独生成上游视频，再选择当前节点重新报价。源视频的实际时长会计入费用。');
 const measured=await withVerifiedSourceSeconds(input,model,assets);
 if(measured.sourceBillingSeconds!==undefined)resolveCommerceVideoDurationPlan(model.capabilities,input.duration,{allowRolling:false});
 return measured;
}

async function restoreBilledSource(owner:string,input:WorkflowPricingInput,model:Model,snapshot:{quantity:number;sourceBillingSeconds?:number}){
 // An already confirmed legacy line has no source charge. Keep its original quantity.
 if(snapshot.sourceBillingSeconds===undefined)return;
 const verified=await pricedWorkflowInput(owner,input,model);
 if(verified.sourceBillingSeconds!==snapshot.sourceBillingSeconds)throw Error('源视频时长已变化，请重新报价');
 input.sourceBillingSeconds=verified.sourceBillingSeconds;
}

async function verifyPlanBillingSnapshot(owner:string,node:Node,input:WorkflowPricingInput,execution:AgentPlanExecution,planStep:NonNullable<AgentPlanExecution['steps'][string]>){
 const snapshot=planStep.billingSnapshot;if(!execution.quoteId||!execution.quoteFingerprint||!execution.clientRequestId||!snapshot)throw Error('执行计划缺少已确认的服务端报价快照');
 const route=resolveOperation(input),model=await selectedModel(input.kind,route.modelId);
 if(route.id!==snapshot.operationId||route.modelId!==snapshot.modelId||node.data.modelId!==snapshot.modelId||model.configHash!==snapshot.modelConfigHash||model.billingUnit!==snapshot.billingUnit||commerceUnitRate(input,model,'sale')!==snapshot.unitPrice||commerceUnitRate(input,model,'cost')!==snapshot.unitCost)throw Error('执行计划对应的模型配置或价格已经变化，请重新报价');
 await restoreBilledSource(owner,input,model,snapshot);
 if(billingQuantity(input,model)!==snapshot.quantity||quoteCost(input,model)!==snapshot.estimatedTotalCost||quotePrice(input,model)!==snapshot.payableTotal)throw Error('执行计划计费数量已经变化，请重新报价');
}
function canvasOperation(input:ReturnType<typeof canvasJobInput>){
 const route=resolveOperation(input);
 if(input.kind==='image'&&input.modelId&&route.modelId!==input.modelId){
  throw Error('画布所选图片模型已不可用，请重新选择后再报价');
 }
 return route;
}
async function verifyCanvasModel(route:ReturnType<typeof resolveOperation>,model:Awaited<ReturnType<typeof selectedModel>>,existingOrder=false){
 const billingIssue=commerceVideoBillingIssue(model);
 if(!existingOrder&&billingIssue)throw Error(billingIssue);
 if(fixedCanvasTextRoute(route)){
  if(!currentPublishedCommerceConfiguration()||!fixedAssistModel(model))throw Error('画布文本模型与已发布的固定绑定不一致，请刷新后重试');
  await requireCommerceModelAcceptance(model);
  return true;
 }
 // Match the standard video quote path only for a selectable, explicitly
 // selected video.generate model. Default/fixed video still needs acceptance.
 if(route.selection==='user-selection'&&usesStandardVideoModelCatalog(route)){
  assertStandardVideoModelReady(model,existingOrder);
  return true;
 }
 const direct=usesCuratedMainCatalogDirectExecution(model.kind);
 if(direct)assertCuratedMainCatalogExecutionReady(model);
 return direct;
}
async function verifyCanvasBillingSnapshot(owner:string,input:WorkflowPricingInput,execution:CanvasQuoteExecution,snapshot:CanvasStepBillingSnapshot){
 const route=canvasOperation(input),model=await selectedModel(input.kind,route.modelId);
 await verifyCanvasModel(route,model,true);
 await restoreBilledSource(owner,input,model,snapshot);
 if(route.id!==snapshot.operationId||model.id!==snapshot.modelId||model.configHash!==snapshot.modelConfigHash||model.billingUnit!==snapshot.billingUnit||commerceUnitRate(input,model,'sale')!==snapshot.unitPrice||commerceUnitRate(input,model,'cost')!==snapshot.unitCost)throw Error(`“${snapshot.label}”的模型配置或价格已经变化，请重新报价`);
 if(billingQuantity(input,model)!==snapshot.quantity||quoteCost(input,model)!==snapshot.estimatedTotalCost||quotePrice(input,model)!==snapshot.payableTotal)throw Error(`“${snapshot.label}”的计费数量已经变化，请重新报价`);
 if(!execution.quoteId||!execution.quoteFingerprint||!execution.clientRequestId)throw Error('画布执行缺少已确认的父报价快照');
}
async function verifyRetryBillingSnapshot(owner:string,input:WorkflowPricingInput,attempt:WorkflowRetryBillingAttempt){
 const execution:CanvasQuoteExecution={quoteId:attempt.quoteId,quoteFingerprint:attempt.quoteFingerprint,clientRequestId:attempt.clientRequestId,...(attempt.releaseId?{releaseId:attempt.releaseId,releaseVersion:attempt.releaseVersion,manifestSha256:attempt.manifestSha256}:{}),steps:{[attempt.snapshot.nodeId]:attempt.snapshot}};
 await verifyCanvasBillingSnapshot(owner,input,execution,attempt.snapshot);
}
// A long-lived account may have more than 500 runs across all canvases.
// Scope the lookup before ordering or limiting it, including in recovery.
export function latestCanvasWorkflow(owner:string,canvasId:string):Workflow|undefined{
 const row=db().prepare(`SELECT value FROM records WHERE bucket='workflows' AND owner=?
   AND json_extract(value,'$.canvasId')=?
   ORDER BY json_extract(value,'$.createdAt') DESC,updated DESC,id DESC LIMIT 1`).get(owner,canvasId);
 return row?JSON.parse(String(row.value)):undefined;
}
function canvasWorkflowHistory(owner:string,canvasId:string):Workflow[]{return db().prepare("SELECT value FROM records WHERE bucket='workflows' AND owner=? AND json_extract(value,'$.canvasId')=? ORDER BY updated DESC").all(owner,canvasId).map(row=>JSON.parse(String(row.value)));}
function verifyPreviousWorkflowTerminals(owner:string,history:Workflow[]){
 for(const prior of history)for(const step of Object.values(prior.steps)){
  if(!step.jobId){if(['unknown','save_failed'].includes(step.status))throw Error('原画布存在尚未确认的任务，请先核对原执行记录');continue;}
  const original=job(step.jobId,owner);
  if(!original)throw Error('原画布任务记录无法确认，请先核对原执行记录');
  if(original.status==='save_failed')throw Error('原画布已有生成结果待保存，请先保存原结果，不能重新提交');
  if(original.status!=='succeeded'&&original.status!=='failed')throw Error('原画布任务尚未结束或结果未知，请先核对原执行记录，不能重新提交');
 }
}
export function validateGraph(nodes:Node[],edges:Edge[],limit=30){if(!nodes.length)throw Error('请选择有效执行节点');return graphOrder(nodes,edges,limit);}
function prepareWorkflow(owner:string,canvasId:string,selected?:string[]){
 const canvas=get<{id:string;title:string;nodes:Node[];edges:Edge[]}>('canvases',canvasId,owner);if(!canvas)throw Error('请先保存画布');
 assertCanvasExecutionAllowed(owner,canvasId,canvas.nodes);
 const history=canvasWorkflowHistory(owner,canvasId),ongoing=history.find(w=>['running','waiting','paused'].includes(w.status));if(ongoing)throw Error('这份画布已有未结束的执行记录，请先暂停、恢复或等待原任务');
 verifyPreviousWorkflowTerminals(owner,history);validateGraph(canvas.nodes,canvas.edges,100);
 const selection=selected?.length?[...new Set(selected)].sort():undefined;
 const {nodes,edges}=selectDependencies(canvas.nodes,canvas.edges,selection);validateGraph(nodes,edges);verifyWorkflowRoles(nodes,edges);
 const fingerprints=nodeFingerprints(nodes,edges);
 for(const n of nodes){if(n.data.kind==='audio'&&n.data.mode!=='input')throw Error('音频节点当前作为参考素材输入，请连接支持音频的视频模型');if(n.data.mode==='input'&&n.data.kind!=='text'&&!n.data.assetIds?.length)throw Error(`请为“${n.data.label}”选择输入素材`);if(n.data.mode!=='input'&&n.data.kind==='video'&&!n.data.modelId)throw Error(`请为“${n.data.label}”选择视频模型`);for(const id of n.data.assetIds||[])if(!readAsset(id,owner))throw Error('节点引用的素材不存在');}
 const steps:Workflow['steps']=Object.fromEntries(nodes.map(n=>[n.id,{requestId:crypto.randomUUID(),status:'pending',fingerprint:fingerprints[n.id]}]));
 if(selection?.length)for(const n of nodes){if(selection.includes(n.id))continue;for(const prior of history){const step=prior.steps[n.id];if(step?.status!=='succeeded'||!step.output||step.fingerprint!==fingerprints[n.id])continue;if(step.jobId&&job(step.jobId,owner)?.status!=='succeeded')continue;if(step.output.assets.some(a=>!readAsset(a.id,owner)))continue;steps[n.id]={...step,reused:true};break;}}
 const graphFingerprint=createHash('sha256').update(stableJson({canvasId,title:canvas.title,nodes,edges,selection,fingerprints,reused:Object.entries(steps).filter(([,step])=>step.reused).map(([id])=>id).sort()})).digest('hex');
 return {canvas,history,nodes,edges,selection,fingerprints,steps,graphFingerprint};
}
function publicCanvasQuote(value:CanvasWorkflowQuote){return {id:value.id,canvasId:value.canvasId,graphFingerprint:value.graphFingerprint,executionMode:value.executionMode,currency:value.currency,payableTotal:value.payableTotal,releaseVersion:value.releaseVersion,expiresAt:value.expiresAt,status:value.status,items:value.items.map(item=>({nodeId:item.nodeId,referenceCount:item.referenceCount,pendingReferenceCount:item.pendingReferenceCount,label:item.label,kind:item.kind,model:{...(item.kind==='video'?{id:item.modelId}:{}),displayName:memberModelTitle(item.modelName)},billingUnit:item.billingUnit,quantity:item.quantity,payableTotal:item.payableTotal}))};}
// Funding is advisory until checkout. Recheck the verified line totals at
// first confirmation, but never interfere with recovery of an existing debit.
function canvasVideoFunding(){
 const lines=new Map<string,{model:Model;costUnits:number}>();
 return {
  add(model:Model,cost:number){
   if(model.kind!=='video'||model.source!=='main'||!isWanInputMetered(model)||cost<=0)return;
   // Catalog rows can omit protocol. Other providers sharing a Wan SKU
   // must not inherit the ToAPIs account check.
   if(model.protocol?model.protocol!=='toapis_video':model.provider!=='toapis'&&!model.internalModelId?.startsWith('toapis-'))return;
   const key=model.id+':'+model.configHash;
   lines.set(key,{model,costUnits:(lines.get(key)?.costUnits??0)+Math.round(cost*10000)});
  },
  async check(quote?:Pick<CanvasWorkflowQuote,'id'|'owner'|'expiresAt'>){
   const replay=()=>quote&&getAggregateBillingState(quote.owner,quote.id);
   if(!lines.size||replay())return;
   try{
    await Promise.all([...lines.values()].map(({model,costUnits})=>checkVideoQuoteFunding(model,costUnits/10000)));
    if(quote&&quote.expiresAt<Date.now())throw Error('画布报价已过期，请重新报价');
   }catch(error){
    // Another confirmation can have committed a wallet intent during the probe.
    if(!replay())throw error;
   }
  }
 };
}

export async function quoteCanvasWorkflow(owner:string,canvasId:string,selected?:string[]){
 const materialized=readMaterializedCanvasCertification(owner,canvasId);
 if(workflows(owner).filter(r=>['running','waiting'].includes(r.status)).length>=2)throw Error('已有两份画布正在运行');
 const prepared=prepareWorkflow(owner,canvasId,selected);
 const needsPublishedRoute=!materialized&&prepared.nodes.some(node=>!prepared.steps[node.id].reused&&node.data.mode!=='input'&&(node.data.kind==='video'||node.data.kind==='text'&&node.data.mode==='generate'));
 if(!materialized)await primePublishedCommerceConfiguration({required:needsPublishedRoute&&process.env.SHARED_CONFIGURATION_ENABLED==='1'});
 if(needsPublishedRoute)assertPublishedCommercePaidJobsReady();
 const published=needsPublishedRoute?currentPublishedCommerceConfiguration():undefined,certification=materialized&&readMaterializedCanvasCertification(owner,canvasId),items:CanvasStepBillingSnapshot[]=[];
 const verifiedAssets=new Set<string>(),funding=canvasVideoFunding();
 for(const node of prepared.nodes){const step=prepared.steps[node.id];if(step.reused||node.data.mode==='input'||node.data.kind==='text'&&node.data.mode!=='generate')continue;if(node.data.kind==='audio')throw Error('音频生成模型尚未配置');const {draft,assets,referenceCount,pendingReferenceCount}=await canvasQuoteInput(owner,node,prepared.nodes,prepared.edges,prepared.steps,verifiedAssets);const route=canvasOperation(draft),model=await selectedModel(draft.kind,route.modelId),catalogDirect=await verifyCanvasModel(route,model);validateCanvasJob({...draft,modelId:route.modelId,requestId:step.requestId},model,assets,route.id);if(!model.configHash)throw Error(`“${node.data.label}”的模型配置哈希缺失，已停止报价`);if(published&&!catalogDirect)await requireCommerceModelAcceptance(model,`“${node.data.label}”使用的模型`);const input=await pricedWorkflowInput(owner,{...draft,modelId:route.modelId},model,assets),quantity=billingQuantity(input,model),estimatedTotalCost=quoteCost(input,model),payableTotal=quotePrice(input,model);if(payableTotal<estimatedTotalCost)throw Error(`“${node.data.label}”的模型售价低于成本`);if(payableTotal===0&&model.capabilities.explicitlyFree!==true)throw Error(`“${node.data.label}”的 0 元模型没有明确标记免费`);funding.add(model,estimatedTotalCost);items.push({nodeId:node.id,...(input.sourceBillingSeconds!==undefined?{sourceBillingSeconds:input.sourceBillingSeconds}:{}),referenceCount,pendingReferenceCount,label:node.data.label,kind:input.kind,operationId:route.id,modelId:model.id,modelName:memberModelTitle(model.displayName,model.modelName),modelConfigHash:model.configHash,billingUnit:fixedQuoteUnit(model),quantity,unitCost:commerceUnitRate(input,model,'cost'),estimatedTotalCost,unitPrice:commerceUnitRate(input,model,'sale'),payableTotal});}
 if(!items.length&&!certification)throw Error('所选范围没有需要调用模型的节点');
 if(!certification)await funding.check();
 const now=Date.now(),estimatedTotalCost=Math.round(items.reduce((sum,item)=>sum+item.estimatedTotalCost,0)*10000)/10000,payableTotal=Math.round(items.reduce((sum,item)=>sum+item.payableTotal,0)*10000)/10000;
 const value:CanvasWorkflowQuote={version:1,id:crypto.randomUUID(),owner,canvasId,selected:prepared.selection,graphFingerprint:prepared.graphFingerprint,executionMode:certification?'materialized-snapshot':'generation',...(certification?{materializedSnapshot:{sourceSha256:certification.sourceSha256,graphSha256:certification.graphSha256,billingMode:certification.billingMode}}:{}),createdAt:now,expiresAt:now+600000,currency:'CNY',estimatedTotalCost,payableTotal,profitAmount:Math.round((payableTotal-estimatedTotalCost)*10000)/10000,...(published&&!certification?{releaseId:published.releaseId,releaseVersion:published.releaseVersion,manifestSha256:published.manifestSha256}:{}),status:'quoted',items};
 put('canvas-workflow-quotes',value.id,owner,value);return publicCanvasQuote(value);
}
export async function confirmCanvasWorkflow(owner:string,quoteId:string,clientRequestId:string,graphFingerprint:string){
 if(!/^[a-f0-9-]{36}$/i.test(quoteId)||!/^[a-f0-9-]{36}$/i.test(clientRequestId))throw Error('画布报价或客户端请求号无效');
 const quote=get<CanvasWorkflowQuote>('canvas-workflow-quotes',quoteId,owner);if(!quote)throw Error('画布报价不存在或不属于当前账号');if(quote.graphFingerprint!==graphFingerprint)throw Error('画布报价指纹不一致');
 if(quote.workflowId){if(quote.clientRequestId!==clientRequestId)throw Error('该画布报价已由另一客户端请求确认');const previous=get<Workflow>('workflows',quote.workflowId,owner);if(!previous)throw Error('画布报价已确认但执行记录待对账');return previous;}
 if(quote.expiresAt<Date.now()){put('canvas-workflow-quotes',quote.id,owner,{...quote,status:'expired'});throw Error('画布报价已过期，请重新报价');}
 const needsPublishedRoute=quote.executionMode!=='materialized-snapshot'&&quote.items.some(item=>item.kind==='video'||item.kind==='agent');
 if(quote.executionMode!=='materialized-snapshot')await primePublishedCommerceConfiguration({force:Boolean(quote.releaseId),required:needsPublishedRoute&&process.env.SHARED_CONFIGURATION_ENABLED==='1'});
 if(needsPublishedRoute)assertPublishedCommercePaidJobsReady();
 const prepared=prepareWorkflow(owner,quote.canvasId,quote.selected);if(prepared.graphFingerprint!==quote.graphFingerprint)throw Error('画布或所选节点已变化，请重新报价');
 const published=needsPublishedRoute?currentPublishedCommerceConfiguration():undefined;if(quote.releaseId&&(!published||published.releaseId!==quote.releaseId||published.releaseVersion!==quote.releaseVersion||published.manifestSha256!==quote.manifestSha256))throw Error('画布报价对应的配置版本已经变化，请重新报价');
 const chargeNodes=prepared.nodes.filter(node=>!prepared.steps[node.id].reused&&node.data.mode!=='input'&&!(node.data.kind==='text'&&node.data.mode!=='generate'));
 if(chargeNodes.length!==quote.items.length||chargeNodes.some(node=>!quote.items.some(item=>item.nodeId===node.id)))throw Error('画布执行节点与报价不一致');
 const certification=quote.executionMode==='materialized-snapshot'?readMaterializedCanvasCertification(owner,quote.canvasId):undefined;
 if(quote.executionMode==='materialized-snapshot'&&(!quote.materializedSnapshot||!certification||certification.sourceSha256!==quote.materializedSnapshot.sourceSha256||certification.graphSha256!==quote.materializedSnapshot.graphSha256||certification.billingMode!==quote.materializedSnapshot.billingMode||quote.items.length||chargeNodes.length||quote.payableTotal!==0||quote.estimatedTotalCost!==0))throw Error('素材快照认证已经变化，请重新报价');
 const verifiedAssets=new Set<string>(),funding=canvasVideoFunding();
 if(quote.executionMode!=='materialized-snapshot')for(const item of quote.items){const node=prepared.nodes.find(value=>value.id===item.nodeId)!;const {draft,assets,referenceCount,pendingReferenceCount}=await canvasQuoteInput(owner,node,prepared.nodes,prepared.edges,prepared.steps,verifiedAssets);if(referenceCount!==(item.referenceCount??0)||pendingReferenceCount!==(item.pendingReferenceCount??0))throw Error('画布参考素材已变化，请重新报价');const route=canvasOperation(draft),model=await selectedModel(draft.kind,route.modelId);await verifyCanvasModel(route,model);const input=await pricedWorkflowInput(owner,{...draft,modelId:route.modelId},model,assets);if(input.sourceBillingSeconds!==item.sourceBillingSeconds)throw Error('源视频计费时长已变化，请重新报价');validateCanvasJob({...input,requestId:prepared.steps[node.id].requestId},model,assets,route.id);if(route.id!==item.operationId||model.id!==item.modelId||model.configHash!==item.modelConfigHash||model.billingUnit!==item.billingUnit||commerceUnitRate(input,model,'cost')!==item.unitCost||commerceUnitRate(input,model,'sale')!==item.unitPrice||billingQuantity(input,model)!==item.quantity||quoteCost(input,model)!==item.estimatedTotalCost||quotePrice(input,model)!==item.payableTotal)throw Error(`“${item.label}”的模型、能力或价格已经变化，请重新报价`);funding.add(model,item.estimatedTotalCost);}
 if(quote.executionMode!=='materialized-snapshot')await funding.check(quote);
 if(quote.executionMode!=='materialized-snapshot')await chargeAggregateQuoteAtConfirm({id:quote.id,owner:quote.owner,payableTotal:quote.payableTotal,estimatedTotalCost:quote.estimatedTotalCost,items:quote.items.map(item=>({key:item.nodeId,kind:item.kind,modelId:item.modelId,modelConfigHash:item.modelConfigHash,billingUnit:item.billingUnit,quantity:item.quantity,estimatedTotalCost:item.estimatedTotalCost,payableTotal:item.payableTotal}))},`带货Agent 画布执行 · ${quote.items.length} 个生成节点`,'on_delivery');
 try{return transaction(()=>{const current=get<CanvasWorkflowQuote>('canvas-workflow-quotes',quote.id,owner)!;if(current.workflowId){if(current.clientRequestId!==clientRequestId)throw Error('该画布报价已由另一客户端请求确认');const previous=get<Workflow>('workflows',current.workflowId,owner);if(!previous)throw Error('画布执行记录待对账');return previous;}const confirmation=claim(`${owner}:canvas-workflow-quote:${quote.id}`,quote.graphFingerprint,clientRequestId);if(!confirmation.created&&confirmation.id!==clientRequestId)throw Error('该画布报价已由另一客户端请求确认');const execution:CanvasQuoteExecution|undefined=quote.executionMode==='materialized-snapshot'?undefined:{quoteId:quote.id,quoteFingerprint:quote.graphFingerprint,clientRequestId,...(quote.releaseId?{releaseId:quote.releaseId,releaseVersion:quote.releaseVersion,manifestSha256:quote.manifestSha256}:{}),steps:Object.fromEntries(quote.items.map(item=>[item.nodeId,item]))};const workflow=createWorkflowInTransaction(owner,quote.canvasId,quote.selected,undefined,execution,quote.materializedSnapshot);put('canvas-workflow-quotes',quote.id,owner,{...current,status:'consumed',clientRequestId,workflowId:workflow.id});return workflow;});}catch(error){const currentQuote=get<CanvasWorkflowQuote>('canvas-workflow-quotes',quote.id,owner);if(quote.executionMode!=='materialized-snapshot'&&!currentQuote?.workflowId)await refundAggregateQuoteBeforeDispatch(owner,quote.id);throw error;}
}

function retryWorkflowFingerprint(value:Workflow,items:WorkflowRetryItem[],published?:ReturnType<typeof currentPublishedCommerceConfiguration>){
 return createHash('sha256').update(stableJson({
  workflowId:value.id,canvasId:value.canvasId,nodes:value.nodes,edges:value.edges,
  steps:Object.fromEntries(Object.entries(value.steps).map(([id,step])=>[id,{status:step.status,jobId:step.jobId,fingerprint:step.fingerprint,output:step.output}])),
  retryItems:items.map(item=>({nodeId:item.nodeId,retryReason:item.retryReason,sourceJobId:item.sourceJobId,modelId:item.modelId,modelConfigHash:item.modelConfigHash,billingUnit:item.billingUnit,quantity:item.quantity,estimatedTotalCost:item.estimatedTotalCost,payableTotal:item.payableTotal})),
  releaseId:published?.releaseId,releaseVersion:published?.releaseVersion,manifestSha256:published?.manifestSha256,
 })).digest('hex');
}

function publicWorkflowRetryQuote(value:WorkflowRetryQuote){
 return {schema:value.schema,id:value.id,workflowId:value.workflowId,workflowFingerprint:value.workflowFingerprint,currency:value.currency,payableTotal:value.payableTotal,releaseVersion:value.releaseVersion,expiresAt:value.expiresAt,status:value.status,items:value.items.map(item=>({nodeId:item.nodeId,label:item.label,kind:item.kind,retryReason:item.retryReason,model:{...(item.kind==='video'?{id:item.modelId}:{}),displayName:memberModelTitle(item.modelName)},billingUnit:item.billingUnit,quantity:item.quantity,payableTotal:item.payableTotal}))};
}

async function prepareWorkflowRetry(owner:string,id:string,refresh:boolean){
 const initial=get<Workflow>('workflows',id,owner);if(!initial)throw Error('执行记录不存在');assertCanvasExecutionAllowed(owner,initial.canvasId,initial.nodes);
 if(initial.status!=='blocked')throw Error('只有被明确阻断的执行记录可以为失败节点重新报价');
 // Quoting a retry may poll an existing request, never dispatch a queued one.
 if(refresh)for(const step of Object.values(initial.steps)){
  if(!step.jobId||step.status==='succeeded')continue;
  const original=job(step.jobId,owner);
  if(original&&['unknown','processing'].includes(original.status))await refreshJob(original.id,owner);
 }
 let value=get<Workflow>('workflows',id,owner)!;
 // A crash may happen after the wallet accepted an unstarted-line refund but
 // before billingRelease was projected onto the workflow. Replaying uses the
 // same refund key, then rebuilds the workflow projection before retry quote
 // selection so no debited line becomes permanently unreachable.
 await releaseUnstartedWorkflowBilling(value);
 value=get<Workflow>('workflows',id,owner)!;
 const candidates:{nodeId:string;sourceJobId?:string;retryReason:'failed'|'released-unstarted'}[]=[];
 for(const [nodeId,step] of Object.entries(value.steps)){
  if(step.status==='succeeded')continue;
  if(!step.jobId){
   if(['unknown','save_failed'].includes(step.status))throw Error('原执行记录状态尚未确认，不能创建新的付费重试');
   if(step.billingRelease)candidates.push({nodeId,retryReason:'released-unstarted'});
   continue;
  }
  const source=job(step.jobId,owner);if(!source)throw Error('原失败任务记录不存在，已停止重新报价');
  if(source.status==='unknown')throw Error('原任务结果仍未知，只能继续查询原任务，不能重新提交');
  if(source.status==='save_failed')throw Error('原任务已有供应商结果，请先重新保存，不能再次生成');
  if(source.status==='failed'&&checkoutUnresolved(source))throw Error('原任务已有结果或费用尚未核清，请先核对原任务。');
  if(source.status==='failed')candidates.push({nodeId,sourceJobId:source.id,retryReason:'failed'});
  else if(source.status==='succeeded')throw Error('原任务已经成功，请先核对并恢复原结果');
  else throw Error('原任务仍在运行，只能继续查询原任务，不能重新提交');
 }
 if(!candidates.length)throw Error('没有可重新报价的失败节点或已退款未启动节点');
 const needsPublishedRoute=candidates.some(({nodeId})=>value.nodes.some(node=>node.id===nodeId&&(node.data.kind==='video'||node.data.kind==='text'&&node.data.mode==='generate')));
 await primePublishedCommerceConfiguration({required:needsPublishedRoute&&process.env.SHARED_CONFIGURATION_ENABLED==='1'});
 if(needsPublishedRoute)assertPublishedCommercePaidJobsReady();
 const published=needsPublishedRoute?currentPublishedCommerceConfiguration():undefined,items:WorkflowRetryItem[]=[],funding=canvasVideoFunding();
 for(const retryItem of candidates){
  const node=value.nodes.find(candidate=>candidate.id===retryItem.nodeId);if(!node)throw Error('重试节点已经不存在，已停止重新报价');
  const planStep=value.agentPlanExecution?.steps[node.id];if(planStep)await verifyPlanAssetBytes(owner,planStep.references);
  const assembled=workflowInput(owner,node,value.nodes,value.edges,value.steps,planStep),draft=canvasJobInput(node,assembled),route=planStep?resolveOperation(draft):canvasOperation(draft),model=await selectedModel(draft.kind,route.modelId),catalogDirect=await verifyCanvasModel(route,model);
  const projected=!planStep&&draft.kind==='video'&&isWanInputMetered(model)?await canvasQuoteInput(owner,node,value.nodes,value.edges,value.steps,new Set<string>()):undefined;
  const input=await pricedWorkflowInput(owner,{...(projected?.draft??draft),modelId:route.modelId},model,projected?.assets);
  if(!model.configHash)throw Error(`“${node.data.label}”的模型配置哈希缺失，已停止重新报价`);
  if(published&&!catalogDirect)await requireCommerceModelAcceptance(model,`“${node.data.label}”使用的模型`);
  const quantity=billingQuantity(input,model),estimatedTotalCost=quoteCost(input,model),payableTotal=quotePrice(input,model);
  if(payableTotal<estimatedTotalCost)throw Error(`“${node.data.label}”的模型售价低于成本`);
  if(payableTotal===0&&model.capabilities.explicitlyFree!==true)throw Error(`“${node.data.label}”的 0 元模型没有明确标记免费`);
  funding.add(model,estimatedTotalCost);
  items.push({nodeId:node.id,...(input.sourceBillingSeconds!==undefined?{sourceBillingSeconds:input.sourceBillingSeconds}:{}),...(retryItem.sourceJobId?{sourceJobId:retryItem.sourceJobId}:{}),retryReason:retryItem.retryReason,label:node.data.label,kind:input.kind,operationId:route.id,modelId:model.id,modelName:memberModelTitle(model.displayName,model.modelName),modelConfigHash:model.configHash,billingUnit:fixedQuoteUnit(model),quantity,unitCost:commerceUnitRate(input,model,'cost'),estimatedTotalCost,unitPrice:commerceUnitRate(input,model,'sale'),payableTotal});
 }
 return {value,published,items,funding,fingerprint:retryWorkflowFingerprint(value,items,published)};
}

export async function quoteWorkflowRetry(owner:string,id:string){
 const prepared=await prepareWorkflowRetry(owner,id,true);
 await prepared.funding.check();
 const now=Date.now(),estimatedTotalCost=Math.round(prepared.items.reduce((sum,item)=>sum+item.estimatedTotalCost,0)*10000)/10000,payableTotal=Math.round(prepared.items.reduce((sum,item)=>sum+item.payableTotal,0)*10000)/10000;
 const quote:WorkflowRetryQuote={schema:'commerce-workflow-retry-quote/v1',id:crypto.randomUUID(),owner,workflowId:id,workflowFingerprint:prepared.fingerprint,createdAt:now,expiresAt:now+600000,currency:'CNY',estimatedTotalCost,payableTotal,profitAmount:Math.round((payableTotal-estimatedTotalCost)*10000)/10000,...(prepared.published?{releaseId:prepared.published.releaseId,releaseVersion:prepared.published.releaseVersion,manifestSha256:prepared.published.manifestSha256}:{}),status:'quoted',items:prepared.items};
 put('workflow-retry-quotes',quote.id,owner,quote);return publicWorkflowRetryQuote(quote);
}

export async function confirmWorkflowRetry(owner:string,id:string,quoteId:string,clientRequestId:string){
 if(!/^[a-f0-9-]{36}$/i.test(quoteId)||!/^[a-f0-9-]{36}$/i.test(clientRequestId))throw Error('失败节点报价或客户端请求号无效');
 const quote=get<WorkflowRetryQuote>('workflow-retry-quotes',quoteId,owner);if(!quote||quote.workflowId!==id)throw Error('失败节点报价不存在或不属于当前账号');
 if(quote.status==='consumed'){if(quote.clientRequestId!==clientRequestId)throw Error('该失败节点报价已由另一客户端请求确认');const previous=get<Workflow>('workflows',id,owner);if(!previous)throw Error('失败节点执行记录待对账');return previous;}
 if(quote.expiresAt<Date.now()){put('workflow-retry-quotes',quote.id,owner,{...quote,status:'expired'});throw Error('失败节点报价已过期，请重新报价');}
 const prepared=await prepareWorkflowRetry(owner,id,false),published=prepared.published;
 if(quote.releaseId&&(!published||published.releaseId!==quote.releaseId||published.releaseVersion!==quote.releaseVersion||published.manifestSha256!==quote.manifestSha256))throw Error('失败节点报价对应的配置版本已经变化，请重新报价');
 if(prepared.fingerprint!==quote.workflowFingerprint||stableJson(prepared.items)!==stableJson(quote.items))throw Error('失败节点、模型、素材或价格已经变化，请重新报价');
 await prepared.funding.check(quote);
 await chargeAggregateQuoteAtConfirm({id:quote.id,owner:quote.owner,payableTotal:quote.payableTotal,estimatedTotalCost:quote.estimatedTotalCost,items:quote.items.map(item=>({key:item.nodeId,kind:item.kind,modelId:item.modelId,modelConfigHash:item.modelConfigHash,billingUnit:item.billingUnit,quantity:item.quantity,estimatedTotalCost:item.estimatedTotalCost,payableTotal:item.payableTotal}))},`带货Agent 失败节点重试 · ${quote.items.length} 个生成节点`,'on_delivery');
 try{return transaction(()=>{
  const currentQuote=get<WorkflowRetryQuote>('workflow-retry-quotes',quote.id,owner)!;if(currentQuote.status==='consumed'){if(currentQuote.clientRequestId!==clientRequestId)throw Error('该失败节点报价已由另一客户端请求确认');return get<Workflow>('workflows',id,owner)!;}
  const confirmation=claim(`${owner}:workflow-retry-quote:${quote.id}`,quote.workflowFingerprint,clientRequestId);if(!confirmation.created&&confirmation.id!==clientRequestId)throw Error('该失败节点报价已由另一客户端请求确认');
  const value=get<Workflow>('workflows',id,owner);if(!value||value.status!=='blocked'||retryWorkflowFingerprint(value,quote.items,published)!==quote.workflowFingerprint)throw Error('失败节点执行状态已经变化，请重新报价');
  for(const item of quote.items){
   const step=value.steps[item.nodeId],source=step?.jobId?job(step.jobId,owner):undefined;
   if(!step)throw Error(`“${item.label}”的重试节点已经不存在，请重新报价`);
   if(item.retryReason==='failed'){
    if(!item.sourceJobId||source?.id!==item.sourceJobId||source.status!=='failed'||checkoutUnresolved(source))throw Error(`“${item.label}”的原失败任务已经变化，请重新报价`);
   }else if(step.jobId||!step.billingRelease){
    throw Error(`“${item.label}”的已退款未启动状态已经变化，请重新报价`);
   }
   step.requestId=crypto.randomUUID();step.jobId=undefined;step.status='pending';step.output=undefined;step.billingRelease=undefined;step.billingAttempt={quoteId:quote.id,quoteFingerprint:quote.workflowFingerprint,clientRequestId,...(quote.releaseId?{releaseId:quote.releaseId,releaseVersion:quote.releaseVersion,manifestSha256:quote.manifestSha256}:{}),snapshot:item};
  }
  value.status='waiting';value.error=undefined;save(value,false);put('workflow-retry-quotes',quote.id,owner,{...currentQuote,status:'consumed',clientRequestId});return value;
 })}catch(error){const currentQuote=get<WorkflowRetryQuote>('workflow-retry-quotes',quote.id,owner);if(currentQuote?.status!=='consumed')await refundAggregateQuoteBeforeDispatch(owner,quote.id);throw error;}
}
// Internal composition entry: the caller owns the transaction and all rollback.
export function createWorkflowInTransaction(owner:string,canvasId:string,selected?:string[],agentPlanExecution?:AgentPlanExecution,canvasQuoteExecution?:CanvasQuoteExecution,materializedSnapshotExecution?:MaterializedSnapshotExecution){if(!agentPlanExecution&&!canvasQuoteExecution&&!materializedSnapshotExecution)throw Error('画布执行必须先取得并确认服务端报价');if(materializedSnapshotExecution){const certification=readMaterializedCanvasCertification(owner,canvasId);if(!certification||certification.sourceSha256!==materializedSnapshotExecution.sourceSha256||certification.graphSha256!==materializedSnapshotExecution.graphSha256||certification.billingMode!==materializedSnapshotExecution.billingMode)throw Error('素材快照认证已经变化，请重新报价');}const prepared=prepareWorkflow(owner,canvasId,selected);const value:Workflow={...(agentPlanExecution?{agentPlanExecution}:{}),...(canvasQuoteExecution?{canvasQuoteExecution}:{}),...(materializedSnapshotExecution?{materializedSnapshotExecution}:{}),id:crypto.randomUUID(),owner,canvasId,title:prepared.canvas.title,nodes:prepared.nodes,edges:prepared.edges,createdAt:Date.now(),updatedAt:Date.now(),status:'running',steps:prepared.steps};put('workflows',value.id,owner,value);return value;}
function save(value:Workflow,preservePause=true){if(preservePause&&get<Workflow>('workflows',value.id,value.owner)?.status==='paused')value.status='paused';value.updatedAt=Date.now();put('workflows',value.id,value.owner,value);}
async function releaseUnstartedWorkflowBilling(value:Workflow){
 const groups=new Map<string,string[]>();
 for(const [nodeId,step] of Object.entries(value.steps)){
  if(step.jobId||step.status==='succeeded'||step.reused||step.billingRelease)continue;
  const retry=step.billingAttempt;
  const original=value.agentPlanExecution?.steps[nodeId]?.billingSnapshot&&value.agentPlanExecution?.quoteId
   ?{quoteId:value.agentPlanExecution.quoteId,lineKey:nodeId}
   :value.canvasQuoteExecution?.steps[nodeId]
    ?{quoteId:value.canvasQuoteExecution.quoteId,lineKey:nodeId}
    :undefined;
  const target=retry?{quoteId:retry.quoteId,lineKey:retry.snapshot.nodeId}:original;
  if(!target)continue;
  groups.set(target.quoteId,[...(groups.get(target.quoteId)||[]),target.lineKey]);
 }
 for(const [quoteId,lineKeys] of groups){
  const releases=await releaseAggregateUnallocatedLines(value.owner,quoteId,lineKeys);
  for(const release of releases){
   const step=value.steps[release.lineKey];
   if(step&&!step.jobId&&release.status==='refunded'&&release.refundedAt)step.billingRelease={quoteId,lineKey:release.lineKey,amount:release.amount,refundedAt:release.refundedAt};
  }
 }
 save(value,false);
}
export function pauseWorkflow(id:string,owner:string){const value=get<Workflow>('workflows',id,owner);if(!value)throw Error('执行记录不存在');if(['running','waiting'].includes(value.status)){value.status='paused';save(value);}return value;}
export async function resumeWorkflow(id:string,owner:string,retryFailed=false,retryOriginalSave=false){
 const original=get<Workflow>('workflows',id,owner);
 if(!original)throw Error('执行记录不存在');
 assertCanvasExecutionAllowed(owner,original.canvasId,original.nodes);
 if(!['blocked','paused'].includes(original.status))return original;
 if(retryFailed)throw Error('失败节点需要重新选择并取得新报价，不能复用旧报价再次扣费');
 if(retryOriginalSave&&(original.status!=='blocked'||!Object.values(original.steps).some(step=>step.jobId&&step.status==='save_failed')))throw Error('当前没有可重试保存的原结果，请先核对原任务');
 // Only an explicit save action may recover a persisted provider result.
 // Polling, ordinary resume and background workers never opt in to this.
 for(const step of Object.values(original.steps)){
  if(!step.jobId||step.status==='succeeded')continue;
  const current=job(step.jobId,owner);
  if(retryOriginalSave&&step.status==='save_failed'&&current?.status==='save_failed'){
   if(current.input.requestId!==step.requestId)throw Error('节点与原任务不一致，请刷新画布');
   await retrySave(step.jobId,owner);
  }else if(current&&['unknown','processing'].includes(current.status))await refreshJob(step.jobId,owner);
 }
 let newlyFailed=false;
 const value=transaction(()=>{
  const run=get<Workflow>('workflows',id,owner);
  if(!run)throw Error('执行记录不存在');
  if(!['blocked','paused'].includes(run.status))return run;
  assertCanvasExecutionAllowed(owner,run.canvasId,run.nodes);
  let error='';
  for(const [nodeId,step] of Object.entries(run.steps)){
   if(!step.jobId||step.status==='succeeded')continue;
   const current=job(step.jobId,owner);
   if(!current)throw Error('原任务记录不存在');
   // A late provider response can change an unknown step into a failed
   // or save-only step. Persist that distinction so the next action is valid.
   if(current.status==='failed'||current.status==='save_failed'||current.status==='unknown'){
    if(current.status==='failed'&&step.status!=='failed')newlyFailed=true;
    step.status=current.status;
    const label=run.nodes.find(n=>n.id===nodeId)?.data.label||'当前节点';
    const reason=current.status==='failed'?'原任务已确认失败，可为失败节点重新报价。':
      current.status==='save_failed'?'原结果尚未保存，请重试保存，无需重新生成。':'原任务结果仍在核对，请稍后再查。';
    error ||= label+'：'+(current.error||reason);
   }else step.status='running';
  }
  run.status=error?'blocked':'waiting';
  run.error=error||undefined;
  save(run,false);
  return run;
 });
 if(newlyFailed)await releaseUnstartedWorkflowBilling(value);
 return value;
}
export async function advanceWorkflow(id:string,owner:string){
 if(running.has(id))return;const value=get<Workflow>('workflows',id,owner);if(!value||['blocked','succeeded','paused'].includes(value.status))return;running.add(id);
 try{
  assertCanvasExecutionAllowed(owner,value.canvasId,value.nodes);const order=validateGraph(value.nodes,value.edges);
  for(const nodeId of order){
   assertCanvasExecutionAllowed(owner,value.canvasId,value.nodes);if(get<Workflow>('workflows',id,owner)?.status==='paused')return;
   const node=value.nodes.find(n=>n.id===nodeId)!,step=value.steps[nodeId];if(step.status==='succeeded')continue;
   const incoming=executionEdges(value.edges).filter(e=>e.target===nodeId);if(incoming.some(e=>value.steps[e.source].status!=='succeeded')){value.status='waiting';save(value);return;}
   if(node.data.mode==='input'||node.data.kind==='text'&&node.data.mode!=='generate'){step.status='succeeded';step.output={text:node.data.prompt,assets:(node.data.assetIds||[]).map(assetId=>({id:assetId,slot:'reference'}))};save(value);continue;}
   if(node.data.kind==='audio')throw Error('音频生成模型尚未配置');
   if(!step.jobId){
    const planStep=value.agentPlanExecution?.steps[nodeId],canvasSnapshot=value.canvasQuoteExecution?.steps[nodeId],retryAttempt=step.billingAttempt;
    if(planStep)await verifyPlanAssetBytes(owner,planStep.references);
    if(!planStep&&!canvasSnapshot&&!retryAttempt)throw Error(`“${node.data.label}”缺少已确认的服务端报价`);
    const assembled=workflowInput(owner,node,value.nodes,value.edges,value.steps,planStep),jobInput={requestId:step.requestId,...canvasJobInput(node,assembled)};
    let jobContext:JobInternalContext|undefined;
    if(retryAttempt){
     await verifyRetryBillingSnapshot(owner,jobInput,retryAttempt);
     jobContext=aggregateJobContext(retryAttempt.quoteId,retryAttempt.quoteFingerprint,step.requestId,nodeId,retryAttempt.snapshot,retryAttempt);
    }else if(planStep&&value.agentPlanExecution){
     await verifyPlanBillingSnapshot(owner,node,jobInput,value.agentPlanExecution,planStep);
     jobContext=aggregateJobContext(value.agentPlanExecution.quoteId!,value.agentPlanExecution.quoteFingerprint!,step.requestId,nodeId,{nodeId,kind:jobInput.kind,...planStep.billingSnapshot!},value.agentPlanExecution);
    }else if(canvasSnapshot&&value.canvasQuoteExecution){
     await verifyCanvasBillingSnapshot(owner,jobInput,value.canvasQuoteExecution,canvasSnapshot);
     jobContext=aggregateJobContext(value.canvasQuoteExecution.quoteId,value.canvasQuoteExecution.quoteFingerprint,step.requestId,nodeId,canvasSnapshot,value.canvasQuoteExecution);
    }
    const created=await createJob(owner,jobInput,node.data.kind==='image'?{imageWorkflowContext:{workflowId:value.id,targetNodeId:nodeId}}:undefined,jobContext);
    step.jobId=created.id;step.status='running';save(value);await runJob(created.id,owner);
   }else await refreshJob(step.jobId,owner);
   const result=job(step.jobId,owner)!;
   if(result.status==='succeeded'){step.status='succeeded';step.output={text:result.text||node.data.prompt,assets:result.assetIds.map(assetId=>({id:assetId,slot:'reference'}))};save(value);}
    else if(['failed','unknown','save_failed'].includes(result.status)){step.status=result.status;value.status='blocked';value.error=`${node.data.label}：${result.error||'原任务尚未得到可用结果'}。后续节点未提交。`;save(value);if(result.status==='failed')await releaseUnstartedWorkflowBilling(value);return;}
   else{value.status='waiting';save(value);return;}
  }
  value.status='succeeded';save(value);
  }catch(e){value.status='blocked';value.error=e instanceof Error?e.message:'画布执行未完成';save(value);await releaseUnstartedWorkflowBilling(value).catch(()=>undefined);}finally{running.delete(id);}
}
