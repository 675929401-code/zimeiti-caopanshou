import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { IMAGE_RAIL_ITEMS, imageRailHref, imageRailSkillFromPath } from '../src/commerce/components/commerce-agent/image-rail-menu-data';
import { getImageInputContract } from '../src/commerce/image-input-contract';
import { createImageReferenceDocument } from '../src/commerce/shared/image-reference-mentions';

async function verify() {
  process.env.COMMERCE_DATA_DIR = await mkdtemp(join(tmpdir(), 'commerce-image-rail-'));
  process.env.SHARED_CONFIGURATION_ENABLED = '0';
  const store = await import('../src/commerce/server/store');
  const { storeAsset, readAsset, assetBytes } = await import('../src/commerce/server/assets');
  const { createCommerceQuote, confirmCommerceQuote } = await import('../src/commerce/server/quotes');
  const { job, workspaceJobs } = await import('../src/commerce/server/jobs');
  const { assetDelivery } = await import('../src/commerce/server/asset-delivery');
  const { imageRevisions, quoteImageRevision } = await import('../src/commerce/server/image-revisions');
  const { verifyImageReferenceBytes } = await import('../src/commerce/server/image-reference-context');
  const model = {
    id: 'gpt-image-2-chA-1', displayName: '图片路由夹具', kind: 'image', source: 'main', enabled: true,
    publicPrice: 2, costPrice: 1, billingUnit: 'per_use', configHash: 'a'.repeat(64), modelName: 'gpt-image-2',
    provider: 'openai_compat', protocol: 'openai-image', endpoint: 'https://example.invalid',
    imageRates: { resolution_prices: { '2K': 0.3 }, resolution_cost_prices: { '2K': 0.2 },
      reference_image_unit_price: 0.05, reference_image_unit_cost: 0.04, default_resolution: '2K' },
    capabilities: { available: true, executionSupported: true, credentialsConfigured: true, endpointConfigured: true,
      protocolConfigured: true, supportsImageInput: true, supportsReferenceInput: true, aspectRatios: ['1:1'],
      resolutionOptions: ['2K'], maxReferenceImages: 9 },
  };
  store.put('settings', 'main-model-source', 'system', { enabled: false });
  store.put('settings', 'defaults', 'system', { image: model.id });
  store.put('models', model.id, 'system', model);
  assert.equal(IMAGE_RAIL_ITEMS.length, 11);
  const routed = new Set<string>();
  for (const skill of IMAGE_RAIL_ITEMS) {
    const route = imageRailSkillFromPath(imageRailHref(skill.sourceId));
    assert.equal(route?.localId, skill.localId);
    const contract = getImageInputContract(skill.localId);
    const owner = 'fixture-' + skill.localId;
    const references = [];
    for (const [position, slot] of contract.slots.entries()) {
      const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: position * 40, g: 125, b: 174 } } }).png().toBuffer();
      const file = await storeAsset(owner, bytes, 'image/png', '同名.png');
      references.push({ id: file.id, slot: slot.id, instanceId: crypto.randomUUID() });
    }
    const prompt = references.map((_, index) => '@图片' + (index + 1)).join('、') + ' 保留商品原有信息';
    const imageReferenceDocument = createImageReferenceDocument(prompt, references.map(r => ({
      instanceId: r.instanceId, assetId: r.id, slot: r.slot, name: '同名.png',
    })), contract.slots.map(slot => slot.id));
    const input = { kind: 'image', skillId: skill.localId, prompt, aspectRatio: '1:1', resolution: '2K', format: 'PNG', references, imageReferenceDocument };
    await assert.rejects(createCommerceQuote('other', input), /不存在或不属于/);
    await assert.rejects(createCommerceQuote(owner, { ...input, references: [] }), /至少需要/);
    const quote = await createCommerceQuote(owner, input);
    assert.equal(quote.operationId, 'image.' + skill.localId);
    assert.equal(quote.payableTotal, (30 + references.length * 5) / 100);
    const confirmation = { quoteId: quote.id, clientRequestId: crypto.randomUUID(), inputFingerprint: quote.inputFingerprint };
    const created = await confirmCommerceQuote(owner, confirmation);
    assert.equal(created.status, 'queued');
    assert.equal(created.route?.id, quote.operationId);
    assert.equal(created.configurationSnapshot?.quoteId, quote.id);
    assert.deepEqual(created.input.references, references);
    assert.equal(created.imageReferenceSnapshot?.mode, 'mentions');
    await verifyImageReferenceBytes(owner, created.input, created.imageReferenceSnapshot);
    assert.equal((await confirmCommerceQuote(owner, confirmation)).id, created.id);
    const stored = job(created.id, owner);
    assert(stored?.compiledPrompt.includes('保留商品原有信息'));
    assert.equal(job(created.id, 'other'), undefined);
    // No provider is called. Stand-in result bytes exercise real storage,
    // version recovery and delivery independently of generation quality.
    const storeFixture = async (task: typeof created, color: string) => {
      const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
      const file = await storeAsset(owner, bytes, 'image/png', skill.label, 'generated', task.id);
      store.put('jobs', task.id, owner, { ...task, assetIds: [file.id], status: 'succeeded' });
      return { file, bytes };
    };
    const original = await storeFixture(created, '#125463');
    const nextText = prompt + '，只改背景';
    const revisedDocument = createImageReferenceDocument(nextText, references.map(r => ({
      instanceId: r.instanceId, assetId: r.id, slot: r.slot, name: '同名.png',
    })), contract.slots.map(slot => slot.id));
    const price = await quoteImageRevision(owner, created.id, nextText, revisedDocument);
    const revision = await confirmCommerceQuote(owner, {
      quoteId: price.id, clientRequestId: crypto.randomUUID(), inputFingerprint: price.inputFingerprint,
    });
    assert.equal(imageRevisions(owner, created.id).unsettledJob?.id, revision.id);
    assert.deepEqual(revision.input.references, references);
    assert.equal(revision.input.regenerationOf, created.id);
    const second = await storeFixture(revision, '#941234');
    const historical = imageRevisions(owner, created.id);
    assert.equal(historical.unsettledJob, undefined);
    assert.deepEqual(historical.original.assetIds, [original.file.id]);
    assert.deepEqual(historical.versions[0]?.job?.assetIds, [second.file.id]);
    assert.throws(() => imageRevisions('other', created.id), /请选择已经生成成功的图片/);
    const list = workspaceJobs(owner);
    for (const result of [original, second]) {
      const id = result.file.id;
      assert(list.some(item => item.id === result.file.jobId && item.assetIds.includes(id)));
      assert.equal(readAsset(id, 'other'), undefined);
      const asset = readAsset(id, owner)!;
      const recovered = await assetBytes(asset);
      const response = assetDelivery(new Request('https://example.invalid/asset/' + id + '?download=1'),
        { bytes: recovered, type: asset.type, name: asset.name }, { 'Cache-Control': 'private, no-store' });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('Content-Disposition') || '', /attachment;.*\.png$/);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), result.bytes);
    }
    routed.add(quote.operationId);
  }
  assert.equal(routed.size, IMAGE_RAIL_ITEMS.length);
  console.log(JSON.stringify({ routed: routed.size, stored: true, checkedReferenceBytes: true, replay: true,
    providerRequests: 0, paidCalls: 0, verifiedUntil: 'queued', fixtureDownloads: routed.size * 2, fixtureRevisions: routed.size }));
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
