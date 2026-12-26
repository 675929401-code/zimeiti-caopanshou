import assert from 'node:assert/strict';
import type { Job } from '../src/commerce/server/jobs';
import { originalImageSelection, imageRevisionPollDelay } from '../src/commerce/shared/image-revision-state';

const request = { kind: 'image', skillId: 'change-cloth', regenerationOf: 'original', imageRevisionQuoteId: 'request', modelId: 'untrusted' };
const userChoice = {
  selectionSource: 'user-selection', selectedModelId: 'chosen', operationId: 'image.change-cloth', selectedModelConfigHash: 'hash',
};
const source = {
  id: 'original', owner: 'owner', input: { kind: 'image', skillId: 'change-cloth', modelId: 'chosen' },
  status: 'succeeded', assetIds: ['asset'], model: { id: 'chosen', configHash: 'hash' },
  configurationSnapshot: { modelSelection: userChoice },
};
const read = (origin?: unknown) => originalImageSelection('owner', request, 'request', (id, owner) => {
  assert.equal(id, 'original');
  assert.equal(owner, 'owner');
  return origin as Job;
});
assert.equal(read(source), 'chosen');
for (const selectionSource of ['operation-default', 'kind-default']) {
  assert.equal(read({ ...source, configurationSnapshot: { modelSelection: { ...userChoice, selectionSource } } }), undefined);
}
assert.equal(read({ ...source, configurationSnapshot: undefined }), undefined);
for (const patch of [{ owner: 'other' }, { id: 'foreign' }, { status: 'running' }, { assetIds: [] },
  { input: { ...source.input, skillId: 'change-face' } }, { model: { ...source.model, configHash: 'different' } },
  { model: { ...source.model, id: 'different' } }, { input: { ...source.input, modelId: 'different' } }]) {
  assert.throws(() => read({ ...source, ...patch }));
}
assert.throws(() => read(undefined));
for (const id of [undefined, 'different']) {
  assert.equal(originalImageSelection('owner', request, id, () => assert.fail('unexpected job lookup')), undefined);
}
assert.equal(originalImageSelection('owner', { ...request, kind: 'video' }, 'request', () => assert.fail('not a revision')), undefined);
for (const status of [undefined, 'succeeded', 'failed', 'cancelled', 'save_failed']) assert.equal(imageRevisionPollDelay(status), 0);
for (const status of ['queued', 'running', 'processing', 'saving']) assert.equal(imageRevisionPollDelay(status), 4000);
assert.equal(imageRevisionPollDelay('unknown'), 15000);
console.log('Image revision selection, ownership, model integrity and polling passed. Zero network calls.');

async function verifyOriginalSelection() {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  process.env.COMMERCE_DATA_DIR = await mkdtemp(join(tmpdir(), 'commerce-revision-selection-'));
  process.env.SHARED_CONFIGURATION_ENABLED = '0';
  const store = await import('../src/commerce/server/store');
  const revisions = await import('../src/commerce/server/image-revisions');
  const quotes = await import('../src/commerce/server/quotes');
  const jobs = await import('../src/commerce/server/jobs');
  const primary = {
    id: 'gpt-image-2-chA-1', displayName: '出图模型 A', kind: 'image', source: 'main', enabled: true,
    publicPrice: 2, costPrice: 1.2, billingUnit: 'per_use', configHash: 'a'.repeat(64), modelName: 'gpt-image-2',
    provider: 'openai_compat', protocol: 'openai-image', endpoint: 'https://example.invalid',
    capabilities: { available: true, executionSupported: true, credentialsConfigured: true, endpointConfigured: true,
      protocolConfigured: true, supportsImageInput: true, supportsReferenceInput: true, aspectRatios: ['1:1'],
      resolutionOptions: ['1K'], maxReferenceImages: 9 },
  };
  const chosen = { ...primary, id: 'pending-cover-model-gpt-image-2-official', displayName: '出图模型 B',
    publicPrice: 3, configHash: 'b'.repeat(64) };
  store.put('settings', 'main-model-source', 'system', { enabled: false });
  store.put('settings', 'defaults', 'system', { image: primary.id });
  for (const model of [primary, chosen]) store.put('models', model.id, 'system', model);
  const owner = 'selection-fixture';
  const initial = await quotes.createCommerceQuote(owner, {
    kind: 'image', modelId: chosen.id, skillId: 'default', prompt: '原图', aspectRatio: '1:1', resolution: '1K', references: [],
  });
  const original = await quotes.confirmCommerceQuote(owner, { quoteId: initial.id, clientRequestId: crypto.randomUUID(), inputFingerprint: initial.inputFingerprint });
  assert.equal(original.model.id, chosen.id);
  store.put('jobs', original.id, owner, { ...original, status: 'succeeded', assetIds: [crypto.randomUUID()] });
  const price = await revisions.quoteImageRevision(owner, original.id, '保持商品一致，背景改为浅灰色');
  assert.equal(price.payableTotal, chosen.publicPrice);
  const confirm = { quoteId: price.id, clientRequestId: crypto.randomUUID(), inputFingerprint: price.inputFingerprint };
  const revised = await quotes.confirmCommerceQuote(owner, confirm);
  assert.equal(revised.model.id, chosen.id);
  assert.equal(revised.configurationSnapshot?.modelSelection?.selectionSource, 'user-selection');
  assert.equal(revised.input.regenerationOf, original.id);
  assert.equal('modelId' in jobs.publicJob(revised).input, false);
  assert.equal((await quotes.confirmCommerceQuote(owner, confirm)).id, revised.id);
  await assert.rejects(revisions.quoteImageRevision('other', original.id, '换色'), /请选择已经生成成功的图片/);
  store.put('models', chosen.id, 'system', { ...chosen, capabilities: { ...chosen.capabilities, available: false } });
  await assert.rejects(revisions.quoteImageRevision(owner, original.id, '不能换模型'), /原图选用的模型当前不可用/);
  console.log('Isolated revision quote, confirmation, replay, unavailability and owner isolation passed. No provider calls.');
}
verifyOriginalSelection().catch(error => { console.error(error); process.exitCode = 1; });
