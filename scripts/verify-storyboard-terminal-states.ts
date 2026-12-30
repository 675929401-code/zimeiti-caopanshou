import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { projectImageOutcomes } from "../src/lib/server/storyboard-image-history-status";
import { imageFailureBillingReferenceId } from "../src/lib/image-failure-history";
import { reconcileStoryboardProjectVideoTasks } from "../src/lib/storyboard-project-video-state";
import { videoWaitNotice } from "../src/lib/video-task-progress";
import { shotState, type HistoryShot } from "../src/lib/storyboard-history-export";
import { canRequestMissing } from "../src/lib/storyboard-history-actions";

type Row = Record<string, unknown>;
const owner = "owner-local-test";
const key = "imgkey_" + "a".repeat(64);
const trace = "imgtrace_" + "a".repeat(64);
const ref = imageFailureBillingReferenceId(owner, key);
const recordId = createHash("sha256").update(owner + "\0" + key).digest("hex");
const now = Date.now();
const attempt: Row = {
  id: "card-b", order: 9, imageClientRequestId: key, imageClientTraceId: trace, imageAttemptOrdinal: 1,
  imageSubmittedAt: now - 60 * 60_000, imageRetryBlocked: true, imageWaitStopped: true,
  imageBillingState: "pending", imageStatus: "failed", imagePrompt: "石桥", videoStatus: "idle",
  imageRequestSnapshot: { strictSingleSubmit: true, cardId: "card-b", runId: "project-1", attemptOrdinal: 1 },
};
const rejected = {
  client_idempotency_key: key, client_trace_id: trace, request_surface: "storyboard-workbench",
  record_id: recordId, state: "failed_unknown", payload_fingerprint: "b".repeat(64),
  response: { schema: "image_request_rejection.v1", source: "platform", code: "STORYBOARD_IMAGE_STOPPED", payloadFingerprint: "b".repeat(64) },
};
async function project(change: Row = {}, receipts: typeof rejected[] = [], wallet: Row[] = [], records: Row[] = receipts, unavailable = false) {
  const db = {
    from(table: string) {
      assert.ok(["wallet_operations", "image_generation_requests"].includes(table));
      return {
        select() { return this; },
        eq(column:string, value:string) { assert.equal(column,"user_id"); assert.equal(value,owner); return this; },
        in(column:string, values:string[]) {
          return { error: unavailable ? new Error("read unavailable") : null,
            data: (table === "wallet_operations" ? wallet : records).filter(row => values.includes(String(row[column]))) };
        },
      };
    },
  } as unknown as SupabaseClient;
  const sample = { ...attempt, ...change };
  await projectImageOutcomes(db,owner,"project-1",[sample],[key],receipts,now);
  return sample;
}

async function main() {
  const missing = await project();
  assert.equal(missing.imageRetryBlocked,false);
  assert.equal(missing.imageBillingState,"not_charged");
  assert.equal(missing.imageClientRequestId,key);
  assert.equal(missing.imageAttemptOrdinal,1);
  assert.equal(shotState(missing as HistoryShot,"image"),"失败");
  assert(canRequestMissing(missing as HistoryShot,"image"));
  for (const update of [
    { imageSubmittedAt: now - 45_000 }, { imageClientTraceId: "legacy" }, { imageRequestSnapshot: undefined },
    { imageAttemptOrdinal: 2 }, { imagePriceCharged: .8 }, { imageRecordId: "owned" }, { imageBillingState: "settled" },
  ]) assert.equal((await project(update)).imageRetryBlocked,true);
  assert.equal((await project({},[],[],[],true)).imageRetryBlocked,true);
  assert.equal((await project({},[],[],[{record_id:recordId,state:"intent"}])).imageRetryBlocked,true);
  assert.equal((await project({},[],[],[{client_trace_id:trace,client_idempotency_key:"different"}])).imageRetryBlocked,true);
  const charge = { idempotency_key:ref, operation_kind:"cash_charge", amount:0.2, status:"completed" };
  assert.equal((await project({},[],[charge])).imageRetryBlocked,true);
  assert.equal((await project({},[rejected],[charge])).imageRetryBlocked,true);
  assert.equal((await project({},[{...rejected, payload_fingerprint:"wrong"}])).imageRetryBlocked,true);
  assert.equal((await project({},[rejected])).imageStatus,"cancelled");
  assert.equal((await project({},[{...rejected,response:{...rejected.response,code:"STORYBOARD_IMAGE_NO_RESULT"}}])).imageStatus,"failed");
  assert.equal(shotState(attempt as HistoryShot,"image"),"已停止等待");
  const orig: {cards: Row[]} = {cards:[{id:"card-a",videoTaskId:"task-1",videoStatus:"queued",videoProgress:27}]};
  const unknown = { id:"task-1", status:"pending", submission_error_code:"VIDEO_SUBMIT_OUTCOME_UNKNOWN" };
  const paused = reconcileStoryboardProjectVideoTasks(orig,[unknown]);
  assert.equal(paused.cards[0].videoMonitoringPaused,true);
  assert.equal(paused.cards[0].videoRetryable,false);
  assert.equal(paused.cards[0].videoProgress,undefined);
  assert.equal(orig.cards[0].videoProgress,27);
  for (const [raw, end] of [["failed","failed"],["rejected","failed"],["cancelled","cancelled"],["completed","done"]]) {
    const result = reconcileStoryboardProjectVideoTasks(paused,[{ ...unknown,status:raw,price_charged:0 }]).cards[0];
    assert.equal(result.videoStatus,end);
    assert.equal(result.videoMonitoringPaused,undefined);
    assert.equal(videoWaitNotice({status:raw,errorCode:unknown.submission_error_code,startedAt:1}),undefined);
  }
  assert.equal(videoWaitNotice({status:"processing",startedAt:now-31*60_000})?.label,"等待超时");
  assert.equal(videoWaitNotice({status:"processing",providerPollFailures:5})?.label,"查询中断");
  assert.equal(videoWaitNotice({status:"pending",errorCode:unknown.submission_error_code,taskIdExternal:"ok"}),undefined);
  assert.equal(videoWaitNotice({status:"pending",errorCode:unknown.submission_error_code})?.label,"提交待确认");
  assert.equal(videoWaitNotice({status:"finalizing",billingState:"quote_exceeded"})?.label,"账单待确认");
  console.log("PASS: storyboard original requests, late receipts, billing and terminal precedence");
}
main().catch(error => { console.error(error); process.exitCode=1; });
