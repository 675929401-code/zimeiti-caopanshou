import assert from 'node:assert/strict';
import {videoRejectionCategory,videoProviderFailureCode,videoFailureNotice} from '../src/lib/video-submission-diagnostics';

for(const [status,details,category] of [
  [401,'invalid_api_key','ACCESS'],[413,'','SIZE'],[429,'','RATE'],
  [429,'insufficient_quota','QUOTA'],[400,'unsupported_media_type','MEDIA'],
  [400,'input contains real people','PORTRAIT'],[400,'content_policy_violation','POLICY'],
  [503,'no available accounts','CAPACITY'],[400,'invalid parameter','INPUT'],
  [404,'model not found','MODEL'],[409,'','OTHER']
] as const){
  const reason=videoRejectionCategory(status,details+' https://private.invalid/example?private=1');
  assert.equal(reason,category);
  const result={status:'failed',submissionRejection:reason};
  const code=videoProviderFailureCode(result);
  assert.equal(code,'VIDEO_SUBMISSION_REJECTED_'+category);
  assert.doesNotMatch(videoFailureNotice(code)!,/private|http|VIDEO_/u);
  assert.equal(videoProviderFailureCode(result,'task-1'),'VIDEO_PROVIDER_FAILED');
  assert.equal(videoProviderFailureCode({...result,submissionOutcome:'unknown'}),'VIDEO_PROVIDER_FAILED');
}
const failed='VIDEO_PROVIDER_FAILED';
assert.doesNotMatch(videoFailureNotice(failed)!,/已退款/u);
assert.match(videoFailureNotice(failed,{status:'refunded',amount:5.6,refundedAt:1})!,/已退款 ¥5\.60/u);
assert.doesNotMatch(videoFailureNotice(failed,{status:'refunded',amount:5.6})!,/已退款/u);
assert.match(videoFailureNotice(failed,{status:'refund_pending'})!,/处理中/u);
assert.match(videoFailureNotice(failed,{status:'reconciliation_required'})!,/勿重复提交/u);
assert.equal(videoFailureNotice('VIDEO_SUBMISSION_REJECTED_constructor'),undefined);
assert.equal(videoFailureNotice('VIDEO_SUBMISSION_REJECTED_private'),undefined);
assert.equal(videoFailureNotice('PROVIDER_WAIT_INTERRUPTED'),undefined);
console.log('PASS: 11 refusal categories, redaction, acknowledgement, uncertainty and refund evidence');
