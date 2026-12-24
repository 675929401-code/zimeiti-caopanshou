import assert from 'node:assert/strict';
import { detailVersionState, type DetailRenderChoice } from '../src/commerce/shared/detail-render-versions';
import { defaultDetailConfig, type DetailRow } from '../src/commerce/server/detail-set-schema';

const config = { ...defaultDetailConfig, image_model_id: 'public-A' };
const row: DetailRow = {
  id: 'screen-1', index: 1, module_purpose: '结构', aspect_ratio: '3:4',
  canvas: { ratio: '3:4', size: '768x1024', reason: '近景' },
  referenced_image_asset_ids: ['one', 'two'], final_prompt: '同框展示',
};
const choice: DetailRenderChoice = { image_model_id: 'public-A' };
const first = {
  runId: 'run-1', runStatus: 'completed', row, choice,
  job: { status: 'succeeded', input: { resolution: '1k', format: 'png', detailImageQuality: 'medium' }, assetIds: ['A'] },
};
const second = { ...first, runId: 'run-2', job: { ...first.job, assetIds: ['B'] } };
const valid = [first, second];
const select = (versions = valid, id?: string) => detailVersionState(versions, row, config, id);
assert.equal(select().exportId, 'B');
assert.equal(select(valid, 'run-1').exportId, 'A');
assert.equal(select(valid, 'unknown').exportId, 'B');
assert.equal(detailVersionState(valid, undefined, config).exportId, undefined);
assert.equal(detailVersionState(valid, { ...row, index: 2 }, config).exportId, 'B');
for (const changes of [{ resolution: '2K' }, { image_model_id: 'public-B' }, { image_quality: 'high' as const }, { output_format: 'JPEG' as const }]) {
  const stale = detailVersionState(valid, row, { ...config, ...changes });
  assert(stale.needsUpdate);
  assert.equal(stale.exportId, undefined);
}
for (const changes of [{ final_prompt: '近景' }, { referenced_image_asset_ids: ['two', 'one'] }, { id: 'another' }]) {
  assert.equal(detailVersionState(valid, { ...row, ...changes }, config).exportId, undefined);
}
const legacy = { ...first, choice: undefined };
assert.equal(detailVersionState([legacy], row, config).exportId, 'A');
assert.equal(detailVersionState([legacy], row, { ...config, image_quality: 'high' }).exportId, undefined);
const stale = { ...second, row: { ...row, final_prompt: '其他' } };
assert.equal(select([first, stale]).exportId, 'A');
assert.equal(select([first, stale], stale.runId).matchingRunId, 'run-1');
assert.equal(select([first, stale], stale.runId).exportId, undefined);
for (const status of ['queued', 'running', 'processing', 'unknown', 'saving', 'save_failed']) {
  const pending = { ...second, job: { ...second.job, status, assetIds: [] } };
  const state = select([first, pending]);
  assert.equal(state.selected.runId, 'run-2');
  assert.equal(state.unresolved?.runId, 'run-2');
  assert.equal(state.exportId, undefined);
  assert.equal(select([first, pending], 'run-1').unresolved?.runId, 'run-2');
}
const failed = { ...second, job: { ...second.job, status: 'failed', assetIds: [] } };
assert.equal(select([first, failed], 'run-2').hasSuccess, true);
assert.equal(select([failed]).hasSuccess, false);
assert.equal(select([failed]).unresolved, undefined);
assert.equal(detailVersionState([{ ...first, job: undefined, runStatus: 'paused' }], row, config).unresolved?.runId, 'run-1');
const deleted = {...second,job:{...second.job,assetIds:[]}};
assert.equal(select([first,deleted]).exportId,'A');
const oldDeleted=select([first,deleted],'run-2');
assert.equal(oldDeleted.missingOutput,true);
assert.equal(oldDeleted.exportId,undefined);
assert.equal(oldDeleted.matchingRunId,first.runId);
assert.equal(select([deleted]).needsUpdate,true);
assert.equal(select([deleted]).hasSuccess,true);
assert.equal(select([deleted]).unresolved,undefined);
assert.equal(select([deleted]).exportId,undefined);
console.log('Detail render versions passed: current export, legacy, settings, history, recovery. Zero network calls.');
