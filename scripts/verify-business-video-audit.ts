import assert from 'node:assert/strict';
import { videoAuditProjection, validAuditTask } from '../src/lib/business-video-audit';
import { readBusinessVideoAudit } from '../src/lib/server/business-video-audit-read';

const query={taskId:'vt_'+'b'.repeat(40),userId:'33333333-3333-4333-8333-333333333333'};
const now=Date.parse('2027-01-01T00:00:00Z');
const task={id:query.taskId,user_id:query.userId,status:'completed',billing_state:'settled',billing_operation_id:'9',
  billing_idempotency_key:'video-terminal:'+query.taskId,price_charged:24,billing_price_yuan:24,billing_cost_price_yuan:14,
  completed_at:'2026-12-31T23:30:00Z',video_url:'https://example.invalid/private',prompt:'sensitive-input'};
const charge={id:9,user_id:query.userId,idempotency_key:task.billing_idempotency_key,wallet:'cash',operation_kind:'cash_charge',status:'completed',amount:'24.00',delta:-24};
const audit=(props:Record<string,unknown>={},ops:Record<string,unknown>[]=[charge])=>videoAuditProjection(query,{...task,...props},ops,now);
const result=audit();
assert.equal(result.billing,'matched_debit');
assert.equal(result.matchedDebitRmb,24);
assert.equal(result.historicalCostRmb,14);
assert.equal(result.delivery,'playback_to_verify');
assert.equal(result.memberPlaybackVerified,false);
assert.equal(result.supplierSettlementVerified,false);
assert.equal(result.allowResubmit,false);
assert.doesNotMatch(JSON.stringify(result),/private|sensitive-input|video-terminal|https:|video_url/);
assert.equal(validAuditTask(query.taskId+'x'),false);
assert.equal(validAuditTask('../bad'),false);
assert.throws(()=>audit({user_id:'other'}),/SCOPE/);
assert.throws(()=>audit({id:'wrong'}),/SCOPE/);
assert.throws(()=>audit({},[{...charge,user_id:'other'}]),/SCOPE/);
for(const change of [{delta:24},{id:10},{amount:'NaN'},{amount:1},{status:'queued'},{wallet:'credits'},{operation_kind:'refund'},{idempotency_key:'different'}]){
  assert.equal(audit({},[{...charge,...change}]).matchedDebitRmb,null);
}
assert.equal(audit({},[charge,charge]).billing,'conflict');
assert.equal(audit({},[]).billing,'unconfirmed');
assert.equal(audit({billing_cost_price_yuan:0}).historicalCostRmb,null);
assert.equal(audit({price_charged:null}).matchedDebitRmb,null);
assert.equal(audit({billing_state:'refunded'}).refundVerified,false);
assert.equal(audit({status:'failed',billing_state:'refunded'}).billing,'refund_to_verify');
assert.equal(audit({status:'failed',submission_error_code:'VIDEO_SUBMIT_OUTCOME_UNKNOWN'}).delivery,'outcome_unknown');
assert.equal(audit({provider_reconciliation_state:'reconciliation_required'}).delivery,'outcome_unknown');
assert.equal(audit({history_hidden_at:'2027-01-01T00:00:00Z'}).delivery,'history_hidden');
assert.equal(audit({source_expired_at:'2027-01-01T00:00:00Z'}).delivery,'source_expired');
assert.equal(audit({task_label:'分镜工作台',completed_at:'2026-12-01T00:00:00Z'}).delivery,'archive_expired');
assert.equal(audit({video_url:null}).delivery,'media_missing');
assert.equal(audit({status:'pending',price_charged:0,billing_state:'pending',billing_operation_id:null},[]).billing,'unconfirmed');
assert.equal(audit({billing_state:'not_required',billing_operation_id:null,billing_exempt:true,price_charged:0},[]).billing,'exempt');

async function verifyReader() {
  const calls:string[]=[];
  let changing=false,missing=false;
  const db={from(table:string){
    const filters:Record<string,unknown>={};
    calls.push(table);
    const queryBuilder={
      select(fields:string){assert.doesNotMatch(fields,/prompt|metadata|routing_snapshot|request_snapshot|task_id_external/);return this},
      eq(k:string,v:unknown){filters[k]=v;return this},
      limit(n:number){assert.equal(n,2);return this},
      abortSignal(){
        assert.equal(filters.user_id,query.userId);
        if(table==='wallet_operations'){assert.equal(filters.idempotency_key,charge.idempotency_key);return Promise.resolve({data:[charge]})}
        assert.equal(table,'video_tasks');assert.equal(filters.id,query.taskId);
        return {maybeSingle:async()=>({data:missing?null:changing&&calls.length===3?{...task,status:'failed'}:task})};
      }
    };
    return queryBuilder;
  }};
  const run=()=>readBusinessVideoAudit(query.userId,query.taskId,db as unknown as Parameters<typeof readBusinessVideoAudit>[2]);
  assert.equal((await run())?.billing,'matched_debit');
  assert.deepEqual(calls,['video_tasks','wallet_operations','video_tasks']);
  calls.length=0;changing=true;
  await assert.rejects(run(),/VIDEO_CHANGED/);
  calls.length=0;missing=true;
  assert.equal(await run(),null);assert.deepEqual(calls,['video_tasks']);
  console.log(JSON.stringify({scope:'video-audit',projection:'passed',reader:'passed',liveRequests:0,writes:0}));
}
verifyReader().catch(()=>{console.error('VIDEO_AUDIT_TEST_FAILED');process.exitCode=1});
