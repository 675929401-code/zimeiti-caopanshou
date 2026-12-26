import {db} from './store';

const limit=3;
export const reconciliationCapacityMessage='请先在最近任务中查看未完成的生成。';

type CapacityScope='member'|'member-chat'|'admin-canary';

const boundCanary=`EXISTS (
  SELECT 1 FROM records q
  WHERE q.bucket IN ('model-canary-quotes','card-canary-quotes') AND q.owner=j.owner
    AND q.id=json_extract(j.value,'$.configurationSnapshot.quoteId')
    AND json_extract(q.value,'$.jobId')=j.id
    AND json_extract(q.value,'$.inputFingerprint')=json_extract(j.value,'$.configurationSnapshot.inputFingerprint')
)`;

// Use the resolved server route at both quote and dispatch, never a client flag.
export function capacityScope(operationId:string,adminCanary=false):CapacityScope{
  if(adminCanary)return 'admin-canary';
  return operationId==='agent.chat'||operationId.startsWith('director.')?'member-chat':'member';
}

export type IndependentDirectorTrial = {releaseId:string;cardVersionId:string;stableKey:string};
// Manual reconciliation keeps the original quote, job and zero-balance hold intact.
// Only a server-bound, unrelated director card in a different release can proceed.
// A live dispatch or even a partial / inconsistent receipt always keeps its slot.
// A terminal, over-budget video remains held for reconciliation. Only unrelated
// text-card work can stop counting it as a running generation.
const overBudgetVideoReview=` AND NOT coalesce((
  json_extract(j.value,'$.status')='unknown'
  AND json_extract(j.value,'$.videoQuoteExceeded')=1
  AND json_extract(j.value,'$.input.kind')='video'
  AND json_extract(j.value,'$.input.purpose')='commerce-canary'
  AND json_extract(j.value,'$.route.selection')='admin-canary'
  AND length(json_extract(j.value,'$.providerTaskId'))>0
  AND json_extract(j.value,'$.billing') IS NULL
  AND EXISTS (SELECT 1 FROM records q
     WHERE q.bucket='model-canary-quotes' AND q.owner=j.owner
     AND q.id=json_extract(j.value,'$.configurationSnapshot.quoteId')
     AND q.id=json_extract(j.value,'$.input.requestId')
     AND json_extract(q.value,'$.jobId')=j.id
     AND json_extract(q.value,'$.inputFingerprint')=json_extract(j.value,'$.configurationSnapshot.inputFingerprint')
     AND length(json_extract(q.value,'$.inputFingerprint'))=64
     AND json_extract(q.value,'$.tokenCheckout.maxChargeYuan')>0
     AND json_extract(q.value,'$.tokenCheckout.maxChargeYuan')=json_extract(j.value,'$.configurationSnapshot.tokenCheckout.maxChargeYuan'))
),0)`;

type IndependentTrial=IndependentDirectorTrial|'media-model';
function archivedDirectorReview(trial:IndependentTrial) {
  const media=trial==='media-model';
  if (!media&&(!trial.releaseId || !trial.cardVersionId || !trial.stableKey)) throw Error('验收卡片身份缺失');
  return ` AND NOT coalesce((
    json_extract(j.value,'$.status')='unknown'
    AND json_extract(j.value,'$.input.kind')='agent'
    AND json_extract(j.value,'$.input.purpose')='commerce-card-canary'
    AND json_extract(j.value,'$.route.selection')='admin-card-canary'
    AND json_extract(j.value,'$.directorReceiptReview')=1
    AND json_extract(j.value,'$.directorBillsOnResult')=1
    AND json_extract(j.value,'$.error')='PROVIDER_RESULT_UNCONFIRMED'
    AND json_extract(j.value,'$.providerTaskId') IS NULL
    AND json_extract(j.value,'$.dispatchedAt') BETWEEN 1 AND ?
    AND length(json_extract(j.value,'$.input.director'))>0
    ${media?'':`AND json_extract(j.value,'$.input.director')<>?
    AND json_extract(j.value,'$.configurationSnapshot.releaseId')<>?
    AND json_extract(j.value,'$.configurationSnapshot.cardVersionId')<>?` }
    AND json_extract(j.value,'$.billing.status')='awaiting_result'
    AND json_extract(j.value,'$.billing.amount')=0
    AND EXISTS (
      SELECT 1 FROM records b
      WHERE b.bucket='billing' AND b.owner=j.owner AND b.id=j.id
      AND json_extract(b.value,'$.jobId')=j.id
      AND json_extract(b.value,'$.status')='awaiting_result'
      AND json_extract(b.value,'$.amount')=0
    ) AND EXISTS (
      SELECT 1 FROM records q
      WHERE q.bucket='card-canary-quotes' AND q.owner=j.owner
      AND q.id=json_extract(j.value,'$.configurationSnapshot.quoteId')
      AND json_extract(q.value,'$.jobId')=j.id
      AND json_extract(q.value,'$.inputFingerprint')=json_extract(j.value,'$.configurationSnapshot.inputFingerprint')
      AND length(json_extract(q.value,'$.inputFingerprint'))=64
      AND json_extract(q.value,'$.cardVersionId')=json_extract(j.value,'$.configurationSnapshot.cardVersionId')
      AND json_extract(q.value,'$.releaseId')=json_extract(j.value,'$.configurationSnapshot.releaseId')
    )),0)`;
}

export function memberJobCapacity(owner:string, submission:CapacityScope='member', trial?:IndependentTrial){
  // Unknown outcomes still belong to their original request and conversation.
  // They must not prevent an independent member message from being delivered.
  if(submission==='member-chat'){
    const active=db().prepare(`SELECT count(*) AS count FROM records
      WHERE bucket='jobs' AND owner=?
      AND json_extract(value,'$.status') IN ('queued','running','processing','saving')`).get(owner)!;
    return {full:Number(active.count)>=limit,requiresReconciliation:false};
  }
  // A canary may ignore an unresolved member job only with a persisted member
  // route and release snapshot. Unclassified jobs and bound canaries still count.
  // Running work always shares the same per-owner limit across both paths.
  const independent=submission==='admin-canary'?trial:undefined;
  const director=independent&&independent!=='media-model'?independent:undefined;
  const extra=independent?archivedDirectorReview(independent)+(director?overBudgetVideoReview:''):'';
  const args=independent?[Date.now()-86400000,...(director?[director.stableKey,director.releaseId,director.cardVersionId]:[])]:[];
  const counts=db().prepare(`SELECT count(*) AS active,
    count(CASE WHEN json_extract(j.value,'$.status')='unknown' THEN 1 END) AS unknown
    FROM records j WHERE j.bucket='jobs' AND j.owner=?
    AND json_extract(j.value,'$.status') IN ('queued','running','processing','saving','unknown')
    AND (json_extract(j.value,'$.status') <> 'unknown' OR
      CASE WHEN ?='admin-canary' THEN
        NOT coalesce(
          json_extract(j.value,'$.route.selection') IN ('operation-default','user-selection')
          AND json_extract(j.value,'$.configurationSnapshot.configurationSource')='published-release'
          AND length(json_extract(j.value,'$.configurationSnapshot.quoteId'))=36
          AND length(json_extract(j.value,'$.configurationSnapshot.inputFingerprint'))=64
          AND coalesce(json_extract(j.value,'$.input.purpose'),'') NOT IN ('commerce-canary','commerce-card-canary'),0)
        OR ${boundCanary}
      ELSE coalesce(json_extract(j.value,'$.input.kind'),'') <> 'agent' AND NOT ${boundCanary}
      END)${extra}`).get(owner,submission,...args)!;
  return {full:Number(counts.active)>=limit,requiresReconciliation:Number(counts.unknown)>=limit};
}

export class MemberJobCapacityError extends Error {
  constructor(public readonly requiresReconciliation:boolean){
    super(requiresReconciliation?reconciliationCapacityMessage:'当前有 3 个未结束的任务，请稍后再试。');
  }
}

/** Called within the job creation transaction. Existing requests still pass through the fingerprint check. */
export function assertMemberJobCapacity(owner:string,requestId:string,submission:CapacityScope='member',trial?:IndependentTrial){
  const capacity=memberJobCapacity(owner,submission,trial);
  if(!capacity.full)return;
  if(db().prepare('SELECT 1 FROM requests WHERE request_key=?').get(owner+':'+requestId))return;
  throw new MemberJobCapacityError(capacity.requiresReconciliation);
}
