import { randomUUID } from 'node:crypto';
import type { Job } from './jobs';
import { claimRecordLease, db, get, releaseRecordLease } from './store';

type BoundQuote = {
  id:string; actorId:string; owner:string; inputFingerprint:string; jobId?:string; cardVersionId?:string;
  scenario?:'depth'; status:'quoted'|'submitted'|'completed';
};

// The request and job commit together. The quote's jobId is written immediately
// afterwards, so use the request binding even if that last write never ran.
export function originalCanary(actorId:string, owner:string, quoteId:string, kind:'model'|'card'='model') {
  const isCard=kind==='card';
  const quote=get<BoundQuote>(isCard?'card-canary-quotes':'model-canary-quotes',quoteId,owner);
  if(!quote || quote.owner!==owner || quote.actorId!==actorId || quote.id!==quoteId)
    throw Error('找不到本账号的验收报价');
  const request=db().prepare('SELECT job_id FROM requests WHERE request_key=?').get(owner+':'+quoteId);
  const id=String(request?.job_id || quote.jobId || '');
  if(!id && quote.status==='quoted')return null;
  const task=get<Job>('jobs',id,owner);
  const binding=task?.configurationSnapshot;
  if(!task || task.id!==id || task.owner!==owner || task.input.purpose!==(isCard?'commerce-card-canary':'commerce-canary') ||
     (isCard&&(!quote.cardVersionId||binding?.cardVersionId!==quote.cardVersionId)) ||
     task.input.requestId!==quoteId || (quote.jobId && quote.jobId!==id) ||
     binding?.quoteId!==quoteId || binding.clientRequestId!==quoteId ||
     !quote.inputFingerprint || binding.inputFingerprint!==quote.inputFingerprint)
    throw Error('验收任务与原报价不一致，请先核对原单，勿重复提交');
  return task;
}

export function recentDepthCanary(actorId:string, owner:string) {
  const row=db().prepare(`
    SELECT q.id FROM records q
    LEFT JOIN requests r ON r.request_key=q.owner||':'||q.id
    LEFT JOIN records j ON j.bucket='jobs' AND j.owner=q.owner
      AND j.id=coalesce(r.job_id,json_extract(q.value,'$.jobId'))
    WHERE q.bucket='model-canary-quotes' AND q.owner=?
      AND json_extract(q.value,'$.actorId')=?
      AND json_extract(q.value,'$.scenario')='depth'
      AND (r.job_id IS NOT NULL OR json_extract(q.value,'$.status')!='quoted')
    ORDER BY CASE WHEN json_extract(j.value,'$.status') IN ('succeeded','failed','cancelled') THEN 1 ELSE 0 END,
      json_extract(j.value,'$.createdAt') DESC, q.updated DESC LIMIT 1
  `).get(owner,actorId);
  return row ? originalCanary(actorId,owner,String(row.id)) : null;
}

export function assertDepthAvailable(actorId:string,owner:string) {
  const previous=recentDepthCanary(actorId,owner);
  if(previous && !['succeeded','failed','cancelled'].includes(previous.status))
    throw Error('上次联合验收还没有明确结果，请找回原任务继续查询。');
}

export async function withDepthConfirmation<T>(actorId:string,owner:string,confirm:()=>Promise<T>){
  const lock=claimRecordLease('depth-canary-confirm',owner,owner,randomUUID(),Date.now(),10*60_000);
  if(!lock)throw Error('另一窗口正在提交联合验收，请稍后找回原任务。');
  try {
    assertDepthAvailable(actorId,owner);
    return await confirm();
  } finally { releaseRecordLease(lock); }
}
