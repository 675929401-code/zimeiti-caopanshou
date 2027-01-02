import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { videoAuditProjection, validAuditTask } from '../business-video-audit';

const fields = [
  'id','user_id','task_label','status','completed_at','price_charged','billing_state','billing_operation_id',
  'billing_idempotency_key','billing_price_yuan','billing_cost_price_yuan','billing_exempt','explicitly_free',
  'submission_error_code','provider_reconciliation_state','history_hidden_at','source_expired_at',
  'storage_url','video_url','provider_result_url','storyboard_archive_expires_at','storyboard_archive_state',
].join(',');

// The caller verifies both admin scope and target account before invoking this read.
// No auto-repair, provider request, generated link, raw storage key or prompt leaves the reader.
export async function readBusinessVideoAudit(userId:string,taskId:string,db=getSupabaseAdminClient()){
  if(!validAuditTask(taskId)||!userId)throw Error('BUSINESS_VIDEO_ID_INVALID');
  const read=async()=>{
    const {data,error}=await db.from('video_tasks').select(fields).eq('user_id',userId).eq('id',taskId)
      .abortSignal(AbortSignal.timeout(6000)).maybeSingle();
    if(error)throw Error('BUSINESS_VIDEO_UNAVAILABLE');
    if(!data)return null;
    const row:Record<string,unknown>=data;
    if(row.user_id!==userId||row.id!==taskId)throw Error('BUSINESS_VIDEO_SCOPE_MISMATCH');
    return row;
  };
  const task=await read();
  if(!task)return null;
  const {data:ops,error}=await db.from('wallet_operations')
    .select('id,user_id,idempotency_key,wallet,operation_kind,status,amount,delta')
    .eq('user_id',userId).eq('idempotency_key','video-terminal:'+taskId).limit(2)
    .abortSignal(AbortSignal.timeout(6000));
  if(error||!Array.isArray(ops))throw Error('BUSINESS_VIDEO_WALLET_UNAVAILABLE');
  const after=await read();
  if(!after||fields.split(',').some(name=>task[name]!==after[name]))throw Error('BUSINESS_VIDEO_CHANGED');
  return videoAuditProjection({userId,taskId},task,ops);
}
