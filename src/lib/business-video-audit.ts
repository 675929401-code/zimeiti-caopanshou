import { videoPlaybackIssue } from './video-playback-availability';
import { isStoryboardVideoTask, storyboardVideoDeliveryState } from './storyboard-video-archive-policy';

type Row = Record<string, unknown>;
export const VIDEO_AUDIT_SCHEMA = 'business_video_audit.v1';
export const VIDEO_AUDIT_DATASET = 'video-audit';
export const validAuditTask = (id: string) => /^vt_[0-9a-f]{40}$/.test(id);
const key = (id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0
  ? String(id) : typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) ? id : null;
function money(input: unknown) {
  if (typeof input !== 'number' && !(typeof input === 'string' && /^\d+(\.\d+)?$/.test(input))) return null;
  const n=Number(input);
  return Number.isFinite(n) && n>=0 ? n : null;
}
function classifyCharge(t: Row, ops: Row[], amount: number | null) {
  if (t.billing_state === 'refunded') return 'refund_to_verify';
  if (ops.length > 1) return 'conflict';
  if (ops.length === 0 && !t.billing_operation_id && amount === 0) {
    if (['not_required','exempt'].includes(String(t.billing_state)) && (t.billing_exempt===true || t.explicitly_free===true)) return 'exempt';
    if (['submission_failed','failed','not_charged','cancelled'].includes(String(t.billing_state))) return 'no_debit_recorded';
  }
  const op=ops[0];
  if (!op) return 'unconfirmed';
  const expected='video-terminal:'+String(t.id);
  if (!key(op.id) || key(op.id)!==key(t.billing_operation_id) || op.idempotency_key!==expected || t.billing_idempotency_key!==expected
    || op.wallet!=='cash' || op.operation_kind!=='cash_charge' || op.status!=='completed' || t.billing_state!=='settled'
    || t.explicitly_free===true || t.billing_exempt===true) return 'conflict';
  const delta = typeof op.delta==='number' || (typeof op.delta==='string' && /^-\d+(\.\d+)?$/.test(op.delta)) ? Number(op.delta) : null;
  const bill=money(t.billing_price_yuan);
  return bill!==null && bill>0 && amount!==null && amount>0 && amount===Math.round(bill*100)/100
    && money(op.amount)===bill && delta===-bill ? 'matched_debit' : 'conflict';
}
function delivery(t: Row, now: number) {
  if(t.provider_reconciliation_state==='reconciliation_required' || t.submission_error_code==='VIDEO_SUBMIT_OUTCOME_UNKNOWN')return 'outcome_unknown';
  if(t.status==='failed'||t.status==='cancelled'||t.status==='expired')return 'not_delivered';
  if(t.status!=='completed')return 'pending';
  const problem=videoPlaybackIssue(t,now);
  if(problem)return problem.reason;
  if(![t.storage_url,t.video_url,t.provider_result_url].some(s=>typeof s==='string'&&s.trim()))return 'media_missing';
  if(isStoryboardVideoTask(t)){
    const state=storyboardVideoDeliveryState(t,now);
    if(state==='failed')return 'archive_failed';
    if(state==='saving')return 'archive_pending';
  }
  // A stored link is not evidence of access in the member's own account.
  return 'playback_to_verify';
}
export function videoAuditProjection(input: {taskId:string;userId:string},t:Row,ops:Row[],now=Date.now()){
  if(!validAuditTask(input.taskId)||!input.userId||t.user_id!==input.userId||t.id!==input.taskId||ops.some(o=>o.user_id!==input.userId)){
    throw Error('BUSINESS_VIDEO_SCOPE_MISMATCH');
  }
  const recorded=money(t.price_charged);
  const billing=classifyCharge(t,ops,recorded);
  const deliveryState=delivery(t,now);
  const historicalCost=money(t.billing_cost_price_yuan);
  return {schemaVersion:VIDEO_AUDIT_SCHEMA,taskId:input.taskId,userId:input.userId,
    billing,delivery:deliveryState,recordedDebitRmb:recorded,matchedDebitRmb:billing==='matched_debit'?recorded:null,
    historicalPriceRmb:money(t.billing_price_yuan),historicalCostRmb:historicalCost!==null&&historicalCost>0?historicalCost:null,
    needsReview:true as const,memberPlaybackVerified:false as const,
    // Neither the actual vendor settlement nor a confirmed refund is proven by the task row.
    supplierSettlementVerified:false as const,refundVerified:false as const,allowResubmit:false as const};
}
