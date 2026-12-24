import assert from "node:assert/strict";
import { videoHistoryCost, videoMemberReceipt } from "../src/lib/video-member-receipt";

const task = { id:"vt_0123456789", user_id:"member", status:"completed", billing_state:"settled",
  price_charged:"0.240000", billing_operation_id:11, billing_idempotency_key:"original-key", billing_reserved_yuan:2 };
const operation = { user_id:"member", id:11, legacy_transaction_id:"cash-17", wallet:"cash", operation_kind:"cash_charge", status:"completed",
  idempotency_key:"original-key", amount:0.24, delta:"-0.24", metadata:{ video_task_id:task.id, internal:"private" } };
const entry = { id:"cash-17", user_id:"member", reference_id:"original-key", type:"consume", amount:0.24,
  balance_after:"1.76", created_at:"2026-12-13T01:00:00Z", metadata:{ wallet_operation_id:11 } };
const matched = videoMemberReceipt(task, operation, entry);
assert.deepEqual(matched, { state:"matched",taskId:task.id,chargeFen:24,balanceAfter:176,paidAt:entry.created_at,transactionId:entry.id });
const failed = { ...task, status:"failed", billing_state:"submission_failed", price_charged:0, billing_operation_id:null };
const free = { ...failed, status:"completed", billing_state:"not_required", explicitly_free:true };
assert.equal(videoMemberReceipt(failed).state,"no_charge");
assert.equal(videoMemberReceipt(free).state,"no_charge");
assert.equal(videoMemberReceipt({...failed, status:"cancelled",billing_state:"failed"}).state,"no_charge");
const invalid = [
  videoMemberReceipt(failed,operation),videoMemberReceipt(free,null,entry),
  videoMemberReceipt(task,null,entry),videoMemberReceipt(task,operation,null),
  videoMemberReceipt({...failed,price_charged:null}),videoMemberReceipt({...failed,billing_state:"refunded"}),
  ...[null,"","   ",undefined,NaN,true,0,-0.24,"0.241","0.240001",2].map(price_charged=>videoMemberReceipt({...task,price_charged},operation,entry)),
  ...["usage_pending","billing_review","quote_exceeded","refunded","settled_pending_commit"].map(billing_state=>videoMemberReceipt({...task,billing_state},operation,entry)),
  ...[{id:12},{user_id:"other"},{wallet:"credits"},{delta:0.24},{amount:2},{status:"pending"},
      {legacy_transaction_id:"cash-18"},{metadata:{video_task_id:"vt_other"}},{idempotency_key:"other"}]
    .map(patch=>videoMemberReceipt(task,{...operation,...patch},entry)),
  ...[{id:"cash-16"},{reference_id:"other"},{user_id:"other"},{amount:0},{type:"refund"},{metadata:{wallet_operation_id:12}}]
    .map(patch=>videoMemberReceipt(task,operation,{...entry,...patch})),
];
for (const result of invalid) assert.deepEqual(result,{taskId:task.id,state:"unconfirmed"});
for (const status of ["pending","queued","processing","generating","billing_pending","finalizing"]) {
  assert.deepEqual(videoMemberReceipt({...task,status},operation,entry),{taskId:task.id,state:"pending"});
}
assert.equal(videoHistoryCost("settled",0.24),"任务记录 ¥0.24");
assert.equal(videoHistoryCost("not_required",0),"无需付费");
for(const price of [null, undefined, 0, " ", -1]) assert.equal(videoHistoryCost("settled",price),"费用待核对");
console.log("PASS verified task, operation and cash entry, 3 no-charge cases, 6 pending states,",invalid.length,"unconfirmed cases and 7 history labels");
