import {createHash} from 'node:crypto';
import {lstat} from 'node:fs/promises';
import path from 'node:path';
import {deterministicAssetId,publicFetch,withAssetLease} from './assets';
import {assertSameJob,getJobBillingState,jobPrice} from './billing';
import {imageTargetDimensions} from './image-output-contract';
import type {Job,JobExecutionPermit} from './jobs';
import type {StoredQuote} from './quotes';
import {gateway} from './models';
import {db,get,runtimeDir} from './store';

const RECOVERY_MS=48*60*60*1000;
const digest=(url:string)=>createHash('sha256').update(url).digest('hex');
export type ImageDeliveryEvidence={
  urlSha256:string;
  failedAt:number;
  targetWidth:number;targetHeight:number;
  width:number;height:number;
  expired?:{status:404|410;checkedAt:number;receiptAt:number};
};

// Legacy save failures contain dimensions in the exact server-side validator
// message. Never accept a client claim, an arbitrary upstream error or a URL alone.
function rejectedSize(job:Job):ImageDeliveryEvidence|undefined{
  const {input,model,events}=job;
  if(job.status!=='save_failed'||input.kind!=='image'||model.kind!=='image'||model.source!=='main'
    ||!model.configHash||input.modelId!==model.id||!job.providerUrl?.startsWith('https://')
    ||job.historySurface||input.purpose||input.parentJobId||input.regenerationOf||input.imageRevisionQuoteId
    ||input.detailQuoteId||input.detailRunId||input.detailRowId||input.depthQuoteId||input.assistQuoteId
    ||input.rollingPlan||input.rollingChild||input.rollingParentJobId||job.rollingState||job.configurationSnapshot?.tokenCheckout
    ||job.assetIds.length||job.text||job.directorResultToSettle||!job.dispatchedAt
    ||events?.at(-1)?.stage!=='save_failed'||events.at(-2)?.stage!=='saving'||events.some(event=>event.stage==='succeeded')
    ||model.provider==='toapis_images'&&model.modelName==='gpt-image-2.6-sunburst')return;
  const saved=job.imageDeliveryEvidence;
  if(saved?.expired)return;
  const match=/^模型返回分辨率低于请求：需要 ([1-9]\d{0,4})×([1-9]\d{0,4})，实际 ([1-9]\d{0,4})×([1-9]\d{0,4})$/u.exec(job.error||'');
  if(!saved&&!match)return;
  const evidence=saved??{urlSha256:digest(job.providerUrl),failedAt:events.at(-1)!.at,
    targetWidth:Number(match![1]),targetHeight:Number(match![2]),width:Number(match![3]),height:Number(match![4])};
  const {width,height,targetWidth,targetHeight,failedAt}=evidence;
  if(evidence.urlSha256!==digest(job.providerUrl)||!Number.isSafeInteger(failedAt)||failedAt<job.dispatchedAt||
    !events.some(e=>e.stage==='save_failed'&&e.at===failedAt)||width>=targetWidth&&height>=targetHeight||
    Math.abs(Math.log(width/height/(targetWidth/targetHeight)))>0.025)return;
  try{
    const target=imageTargetDimensions(input.aspectRatio,input.resolution);
    if(target.width===targetWidth&&target.height===targetHeight)return evidence;
  }catch{/* A missing historical contract cannot establish non-delivery. */}
}

export function preserveImageDeliveryEvidence(job:Job){
  const evidence=rejectedSize(job);
  if(evidence)job.imageDeliveryEvidence=evidence;
}

export function canReviewImageDelivery(job:Job,now=Date.now()){
  if(job.billing?.status!=='charged'||!(job.billing.amount>0))return false;
  const issue=rejectedSize(job);
  return !!issue&&now-issue.failedAt>=RECOVERY_MS;
}

function assertIndependentCharge(job:Job){
  const snapshot=job.configurationSnapshot;
  const quote=snapshot?.quoteId&&get<StoredQuote>('commerce-quotes',snapshot.quoteId,job.owner);
  if(!quote||quote.id!==snapshot.quoteId||quote.status!=='consumed'||quote.jobId!==job.id||
    quote.modelId!==job.model.id||quote.modelConfigHash!==job.model.configHash||
    !snapshot.inputFingerprint||snapshot.inputFingerprint!==quote.inputFingerprint||
    quote.input.kind!=='image'||(quote.taskRequestId||quote.id)!==job.input.requestId)
    throw Error('原图片订单与报价未能匹配，请保留原任务进行核对。');
  const state=getJobBillingState(job);
  if(!state||state.status!=='charged'||state.owner!==job.owner||state.jobId!==job.id||!state.mainUserId
    ||state.mainUserId!==get<{mainUserId:string}>('settings','main-bind-'+job.owner,'system')?.mainUserId
    ||state.parentQuoteId||state.parentLineKey||state.settlement||state.refundedAt||state.revenueRecordedAt
    ||state.platformLossRecordedAt||state.platformLossPendingAt||!state.chargedAt||state.creditsCharged
    ||state.chargeKey!=='commerce-job-'+job.id||state.refundKey!==state.chargeKey+'-refund'
    ||state.amount!==job.billing?.amount||state.amount!==jobPrice(job))throw Error('原任务账务尚未确认，请保留原单再核对。');
  assertSameJob(job,state,state.amount);
}

export async function reviewImageDelivery(job:Job,permit:JobExecutionPermit,
  confirm:(value:Job,message:string,permit:JobExecutionPermit)=>Promise<void>){
  const issue=rejectedSize(job);
  if(!issue||!canReviewImageDelivery(job))throw Error('当前任务仍可尝试原图恢复，或暂时不符合交付核对条件。');
  assertIndependentCharge(job);
  const receipt=await gateway(undefined,job.id).catch(()=>undefined);
  if(!permit.isCurrent()||receipt?.status!=='success'||receipt.id!==job.id||receipt.kind!=='image'
    ||receipt.modelId!==job.model.id||receipt.modelConfigHash!==job.model.configHash
    ||receipt.result?.url!==job.providerUrl||receipt.result?.taskId&&receipt.result.taskId!==job.providerTaskId
    ||!Number.isSafeInteger(receipt.terminalAt)
    ||receipt.terminalAt<job.createdAt||Date.now()-receipt.terminalAt<RECOVERY_MS)
    throw Error('原图回执尚未核实或仍在恢复期，已保留原任务。');
  // Only a definitive response from the exact URL on the original receipt counts.
  // publicFetch verifies DNS, pins the public address and rejects redirects.
  const response=await publicFetch(job.providerUrl!,{method:'GET',signal:AbortSignal.timeout(15000)})
    .catch(()=>undefined);
  void response?.body?.cancel().catch(()=>{});
  const status=response?.status;
  if(status!==404&&status!==410)throw Error(response?.ok?'原图地址仍可访问，请重试保存原结果。':'暂时无法确认原图是否可恢复，请稍后再核对。');
  const assetId=deterministicAssetId(job.owner,'job-result:'+job.id);
  await withAssetLease(job.owner,assetId,async(asset,current)=>{
    const file=await lstat(path.join(runtimeDir(),'assets',assetId)).catch(error=>{
      if(error.code!=='ENOENT')throw Error('暂时无法核实原图文件，请稍后再核对。');
    });
    const latest=get<Job>('jobs',job.id,job.owner);
    if(asset||file||!current()||!latest||JSON.stringify(latest)!==JSON.stringify(job)||
      db().prepare("SELECT 1 FROM records WHERE bucket='assets' AND (id=? OR (owner=? AND json_extract(value,'$.jobId')=?)) LIMIT 1")
        .get(assetId,job.owner,job.id))throw Error('原任务正在处理或已保存结果，请刷新后核对。');
    assertIndependentCharge(latest);
    latest.imageDeliveryEvidence={...issue,expired:{status,checkedAt:Date.now(),receiptAt:receipt.terminalAt}};
    delete latest.providerUrl;
    // Provider generation succeeded. Delivery permanently failed. Keep the
    // successful receipt, refund the original wallet and retain provider cost.
    await confirm(latest,'原图分辨率未达要求且已失效，无法交付。退款结果请查看原单账务。',permit);
  },permit.isCurrent);
}
