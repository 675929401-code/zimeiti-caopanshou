import {linkWork} from './conversation-work-index';
import {createHash} from 'node:crypto';
import type {Job} from './jobs';
import type {StoredQuote} from './quotes';
import {claim,get,put,transaction} from './store';
import {getJobBillingState} from './billing';
import {stableJson} from './configuration-platform';
import {assertAssetIntegrity,readAsset} from './assets';

export type CheckoutRequest={taskId:string;revision:string;requestId:string;thread?:string};
export type CheckoutSeal={
  version:1;routeRevision:number;request?:CheckoutRequest;
  materials:Array<{id:string;type:string;size:number;sha256:string;slot:string;instanceId?:string}>;
};
const quotes='commerce-quotes',heads='commerce-checkout-heads';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const hash=(value:unknown)=>createHash('sha256').update(stableJson(JSON.parse(JSON.stringify(value)))).digest('hex');

export function readCheckoutRequest(raw:unknown):CheckoutRequest{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('请重新打开创作任务。');
  const {taskId,revision,requestId}=raw as CheckoutRequest;
  if(typeof taskId!=='string'||!uuid.test(taskId)||typeof requestId!=='string'||!uuid.test(requestId)||
    typeof revision!=='string'||!(uuid.test(revision)||/^\d{1,10}$/.test(revision)))
    throw Error('任务版本或提交编号无效，请重新打开草稿。');
  const {thread}=raw as CheckoutRequest;
  if(thread!==undefined&&(typeof thread!=='string'||!uuid.test(thread)))throw Error('原对话编号无效。');
  return {taskId,revision,requestId,...(thread?{thread}:{})};
}
type Head={quoteId:string};
function headKey(owner:string,kind:string,taskId:string){return hash([owner,kind,taskId]);}
function currentHead(owner:string,kind:string,request:CheckoutRequest){
  return get<Head>(heads,headKey(owner,kind,request.taskId),owner)?.quoteId;
}
export function spokenCopyCheckoutHead(owner:string,sessionId:string){
  return currentHead(owner,'agent',{taskId:sessionId,requestId:sessionId,revision:'0'});
}
export function checkoutUnresolved(job:Job){
  if(!['failed','succeeded'].includes(job.status)||job.billingError)return true;
  const state=getJobBillingState(job)?.status??job.billing?.status;
  if(job.status==='failed'){
    if(job.assetIds.length||job.text||job.providerUrl||job.directorResultToSettle)return true;
    return !!state&&!['not_charged','refunded','exempt','zero_price'].includes(state);
  }
  return !!state&&!['revenue_recorded','exempt','zero_price','not_charged'].includes(state);
}

export function previousCheckout(owner:string,kind:string,request?:CheckoutRequest){
  if(!request)return;
  const id=currentHead(owner,kind,request);
  if(!id)return;
  const previous=get<StoredQuote>(quotes,id,owner);
  if(!previous)throw Error('原报价记录缺失，请先核对原任务。');
  if(previous.jobId){
    const job=get<Job>('jobs',previous.jobId,owner);
    if(!job||checkoutUnresolved(job))throw Error('同一创作的原任务尚未结束或费用待核对，请先查原任务。');
  }
  return id;
}

// Hash the serialized representation so omitted optional fields are stable
// across SQLite round trips. Mutable lifecycle fields never enter this digest.
function checkoutHash(quote:StoredQuote){
  const payload:Partial<StoredQuote>={...quote};
  for(const key of ['inputFingerprint','jobId','clientRequestId','status','confirmedAt','jobFingerprint','closedReason'] as const)
    delete payload[key];
  return hash(payload);
}
function assertSeal(quote:StoredQuote){
  if(!quote.checkout||quote.checkout.version!==1||checkoutHash(quote)!==quote.inputFingerprint)
    throw Error('报价内容、素材或版本已变化，请重新报价。');
}
export function freezeCheckout(quote:StoredQuote,seal:CheckoutSeal){
  quote.checkout=seal;
  quote.inputFingerprint=checkoutHash(quote);
}
function checkMaterials(quote:StoredQuote){
  return (quote.checkout?.materials||[]).map(snapshot=>{
    const asset=readAsset(snapshot.id,quote.owner);
    if(!asset||asset.type!==snapshot.type||asset.size!==snapshot.size||asset.sha256!==snapshot.sha256)
      throw Error('报价引用的素材已变化，请重新报价。');
    return asset;
  });
}
async function checkBytes(quote:StoredQuote){
  for(const asset of checkMaterials(quote)){
    try{await assertAssetIntegrity(asset);}catch{throw Error('原素材缺失或内容已变化，请重新选择素材并重新报价。');}
  }
}
export function saveCheckout(quote:StoredQuote,previous?:string){
  const request=quote.checkout?.request;
  transaction(()=>{
    checkMaterials(quote);
    if(request){
      // A slow older quote must not replace a newer quote that won the race.
      const id=previousCheckout(quote.owner,quote.input.kind,request);
      if(id!==previous)throw Error('该任务已在其他窗口更新，请重新报价。');
      const reserve=claim(quote.owner+':checkout-request:'+request.requestId,quote.inputFingerprint,quote.id);
      if(!reserve.created)throw Error('该提交编号已使用，请先查原任务。');
      if(id){
        const old=get<StoredQuote>(quotes,id,quote.owner)!;
        if(!old.jobId&&old.status==='quoted')put(quotes,id,quote.owner,{...old,status:'expired',closedReason:'revised'});
      }
      put(heads,headKey(quote.owner,quote.input.kind,request.taskId),quote.owner,{quoteId:quote.id});
    }
    put(quotes,quote.id,quote.owner,quote);
  });
}
function assertOpen(quote:StoredQuote,clientId:string){
  const request=quote.checkout?.request;
  if(quote.jobId||quote.status!=='quoted'||quote.expiresAt<=Date.now()||
    request&&currentHead(quote.owner,quote.input.kind,request)!==quote.id)
    throw Error('原报价已失效，请重新报价。');
  if(request&&request.requestId!==clientId)throw Error('提交编号与原报价不一致，请查原任务。');
}
export async function verifyCheckout(quote:StoredQuote,clientId:string,routeRevision:number){
  assertOpen(quote,clientId);
  assertSeal(quote);
  if(quote.checkout!.routeRevision!==routeRevision)throw Error('工具版本已变化，请重新报价。');
  await checkBytes(quote);
}
function executionHash(job:Job){
  return hash([job.id,job.owner,job.input,job.model.id,job.model.configHash,job.route?.id,job.route?.revision,job.compiledPrompt]);
}
// Called only inside createJob's BEGIN IMMEDIATE transaction, before either
// the queued job or its chat message can become visible to a worker.
export function consumeCheckout(job:Job){
  const snap=job.configurationSnapshot;
  if(!snap?.quoteId||!snap.clientRequestId||!snap.modelSelection||job.input.rollingChild)return;
  const quote=get<StoredQuote>(quotes,snap.quoteId,job.owner);
  if(!quote||quote.inputFingerprint!==snap.inputFingerprint||quote.modelId!==job.model.id||
     quote.modelConfigHash!==job.model.configHash||quote.operationId!==job.route?.id)
    throw Error('报价与当前任务不一致，请重新报价。');
  assertOpen(quote,snap.clientRequestId);
  assertSeal(quote);
  checkMaterials(quote);
  const reserved=claim(job.owner+':commerce-quote:'+quote.id,quote.inputFingerprint,snap.clientRequestId);
  if(reserved.id!==snap.clientRequestId)throw Error('该报价已由另一客户端请求确认');
  const origin=quote.checkout?.request;
  if(origin?.thread){
    if(job.input.kind!=='image'&&job.input.kind!=='video')throw Error('此任务不支持关联媒体作品。');
    linkWork(job.owner,origin.thread,{kind:'generated',jobId:job.id,taskId:origin.taskId},job.input.prompt);
  }
  put(quotes,quote.id,job.owner,{...quote,status:'consumed',clientRequestId:snap.clientRequestId,
    jobId:job.id,confirmedAt:Date.now(),jobFingerprint:executionHash(job)});
}
export async function verifyCheckoutBeforeDispatch(job:Job){
  const snap=job.configurationSnapshot;
  if(!snap?.quoteId||!snap.modelSelection||job.input.rollingChild)return;
  const quote=get<StoredQuote>(quotes,snap.quoteId,job.owner);
  if(!quote?.checkout&&!quote?.jobFingerprint)return; // Already issued by a pre-upgrade client.
  assertSeal(quote);
  if(quote.status!=='consumed'||quote.jobId!==job.id||quote.clientRequestId!==snap.clientRequestId||
    quote.inputFingerprint!==snap.inputFingerprint||quote.jobFingerprint!==executionHash(job))
    throw Error('执行内容与已确认的原报价不一致，已停止提交。');
  await checkBytes(quote);
}

// Lookup never claims, runs, refunds or retries a job. Closing an unconfirmed
// quote races with the same transaction as queue insertion, never with a POST replay.
export function recoverCheckout(owner:string,id:string,requestId:string,close=false){
  const lookup=()=>{
    const quote=uuid.test(id)&&uuid.test(requestId)?get<StoredQuote>(quotes,id,owner):undefined;
    if(!quote?.checkout?.request||quote.checkout.request.requestId!==requestId)throw Error('无法核实这笔报价，请确认当前账号和原提交编号。');
    assertSeal(quote);
    if(quote.jobId){
      const job=get<Job>('jobs',quote.jobId,owner);
      const snap=job?.configurationSnapshot;
      if(!job||quote.clientRequestId!==requestId||snap?.quoteId!==id||snap?.clientRequestId!==requestId||
        snap.inputFingerprint!==quote.inputFingerprint)throw Error('原任务记录待核对，请勿重复提交。');
      return {state:'submitted' as const,job,blocked:checkoutUnresolved(job)};
    }
    if(quote.status==='consumed')throw Error('原任务记录待核对，请勿重复提交。');
    if(quote.status==='expired'||quote.expiresAt<=Date.now())return {state:'closed' as const};
    if(!close)return {state:'open' as const};
    put(quotes,id,owner,{...quote,status:'expired',closedReason:'withdrawn'});
    return {state:'closed' as const};
  };
  return close?transaction(lookup):lookup();
}
