import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, require) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    exports: module.exports, module, require, Error, URL,
    fetch() { throw new Error('NETWORK_FORBIDDEN'); },
  }, { filename: file });
  return module.exports;
}

const pricing = load('src/lib/video-token-billing.ts', name => { throw Error(name); });
const sha = 'a'.repeat(64);
const dispatchSha = 'b'.repeat(64);
const model = {
  id: 'native-fixture-model',
  protocol_type: 'toapis_video',
  api_protocol_config: {
    provider_billing_unit: 'token',
    token_billing_adapter_ready: true,
    token_billing_adapter_version: 'video_token_quote.v1',
    token_sale_prices_per_million: { '720p:no_reference_video': 52.92, '720p:reference_video': 32.508 },
    token_cost_prices_per_million: { '720p:no_reference_video': 44.1, '720p:reference_video': 27.09 },
  },
};
const params = { prompt: 'A product next to a window', duration: 4, aspectRatio: '9:16', resolutionTier: '720p', generateAudio: false };
const tokenQuote = pricing.createVideoTokenQuote(model, {
  resolution: '720p', hasReferenceVideo: false,
  maxChargeYuan: 8.25, priceVersion: pricing.getVideoTokenPublicPricing(model).priceVersion,
});
const job = {
  id: '11111111-1111-4111-8111-111111111111', owner: 'owner-fixture', status: 'running', compiledPrompt: params.prompt,
  model: { id: 'pm_fixture', configHash: sha }, route: { id: 'video.generate' },
  input: { kind: 'video', prompt: 'product', duration: 4, aspectRatio: '9:16', resolution: '720P', generateAudio: false, references: [] },
  configurationSnapshot: { tokenCheckout: tokenQuote, quoteId: 'quote-fixture', modelConfigHash: sha, tokenDispatchSha256: dispatchSha, inputFingerprint: sha },
};
const input = { jobId: job.id, owner: job.owner, publicModelId: job.model.id, configHash: sha, dispatchSha256: dispatchSha, model, params };
const calls = [];
const log = (label, result) => async value => { calls.push({ label, value }); return result; };
const modules = {
  'server-only': {},
  './depth-video-token': { matchesDepthWalletQuote: () => false },
  '@/storage/database/supabase-client': { getSupabaseAdminClient: () => ({}) },
  '@/lib/video-budget-reservation': {
    buildVideoGenerationRequestSnapshot(value) { return value; },
    reserveVideoGenerationTask: log('reserve', { created: true }),
  },
  '@/lib/video-routing-snapshot': {
    buildVideoRoutingSnapshot: row => ({ modelId: row.id, protocolType: row.protocol_type, configVersion: sha }),
    persistVideoProviderDispatchReceipt: log('dispatch', true),
    persistVideoProviderSubmissionReceipt: log('submission', true),
  },
  '@/lib/video-terminal-finalizer': {
    bindVideoProviderTask: log('bind', true),
    buildVideoRequestFingerprint: () => sha,
    buildVideoTaskIdentity(userId, requestId) {
      assert.equal(userId, 'main-member');
      assert.equal(requestId, 'commerce:' + job.id);
      return { taskIdInternal: 'vt_original', providerIdempotencyKey: 'video-submit:original' };
    },
    finalizeVideoGenerationFailure: log('failed-task', { priceCharged: 0 }),
    finalizeVideoGenerationSuccess: log('settle', { state: 'completed', priceCharged: 4.23 }),
    markVideoSubmissionFailed: log('failed-submit', true),
    requireVideoPriceSnapshot(row, resolution, _duration, consent) {
      const quote = pricing.createVideoTokenQuote(row, { resolution, ...consent });
      return { billingUnit: 'token', priceYuan: quote.maxChargeYuan, tokenQuote: quote };
    },
  },
  './main-account-access': {
    async authorizeCurrentCommerceOwner(owner) { assert.equal(owner, job.owner); return { mainUserId: 'main-member', role: 'user' }; },
  },
  './store': { get: (_bucket, id, owner) => id === job.id && owner === job.owner ? job : undefined },
  './assets': { readAsset() { throw Error('NO_ASSET_FIXTURE'); } },
  '@/lib/video-doubao-seedance-relay': { isDoubaoSeedanceModel: value => value === 'doubao-seedance-2-5-260628' },
};

const bridge = load('src/commerce/server/main-video-token-wallet.ts', name => {
  if (!Object.hasOwn(modules, name)) throw Error('Unexpected module: ' + name);
  return modules[name];
});
assert.equal(bridge.isCommerceNativeVideoTokenModel(model), true);
assert.equal(bridge.isCommerceNativeVideoTokenModel({ ...model, protocol_type: 'other' }), false);
const secureSkill = { ...model, model_name: 'doubao-seedance-2-5-260628', protocol_type: 'secure_skill_doubao_seedance',
  provider: 'secure_skill_doubao_seedance', api_endpoint: 'https://token.secure-skill.com/',
  api_protocol_config: { ...model.api_protocol_config, provider_channel: 'secure-skill:48' } };
assert.equal(bridge.isCommerceNativeVideoTokenModel(secureSkill), true);
assert.equal(bridge.isCommerceNativeVideoTokenModel({ ...secureSkill, api_endpoint: 'https://other.invalid/' }), false);
assert.equal(bridge.isCommerceNativeVideoTokenModel({ ...secureSkill, api_protocol_config: { ...secureSkill.api_protocol_config, provider_channel: 'secure-skill:37' } }), false);
assert.equal(bridge.isCommerceNativeVideoTokenModel({ ...secureSkill, model_name: 'unknown-video' }), false);
const official = { ...secureSkill,api_endpoint:'https://ark.cn-beijing.volces.com',api_protocol_config:{
  ...model.api_protocol_config,provider_channel:'volcengine-ark-direct',billing_unit:'token',
  submit_path:'/api/v3/contents/generations/tasks',poll_path:'/api/v3/contents/generations/tasks/{id}',
  result_url_path:'content.video_url',usage_total_tokens_path:'usage.total_tokens',usage_completion_tokens_path:'usage.completion_tokens'}};
assert.equal(bridge.isCommerceNativeVideoTokenModel(official),true);
for(const endpoint of ['https://ark.cn-beijing.volces.com.example','http://ark.cn-beijing.volces.com','https://u@ark.cn-beijing.volces.com','https://ark.cn-beijing.volces.com/a','https://token.secure-skill.com']){
 assert.equal(bridge.isCommerceNativeVideoTokenModel({...official,api_endpoint:endpoint}),false);
}
for(const patch of [{token_billing_adapter_ready:false},{public_billing_pending:true},{provider_channel:'secure-skill:48'},{usage_total_tokens_path:undefined},{poll_path:'bad'},{billing_unit:'per_use'}]){
 assert.equal(bridge.isCommerceNativeVideoTokenModel({...official,api_protocol_config:{...official.api_protocol_config,...patch}}),false);
}
const nativeRelay={...official,api_endpoint:'https://relay.example.com',api_protocol_config:{...official.api_protocol_config,provider_channel:'separate-group',result_hostnames:['media.example.com']}};
assert.equal(bridge.isCommerceNativeVideoTokenModel(nativeRelay),true);
assert.equal(bridge.isCommerceNativeVideoTokenModel({...nativeRelay,api_protocol_config:{...nativeRelay.api_protocol_config,result_hostnames:[]}}),false);
const secureSkillCheckout = await bridge.prepareCommerceVideoWallet({ ...input, model: secureSkill });
assert.equal(secureSkillCheckout.wallet.taskIdInternal, 'vt_original');
assert.equal(secureSkillCheckout.wallet.maxChargeYuan, 8.25);

await assert.rejects(bridge.prepareCommerceVideoWallet({ ...input, owner: 'other-owner' }), /CHECKOUT_MISMATCH/u);
await assert.rejects(bridge.prepareCommerceVideoWallet({ ...input, dispatchSha256: 'c'.repeat(64) }), /CHECKOUT_MISMATCH/u);
await assert.rejects(bridge.prepareCommerceVideoWallet({ ...input, params: { ...params, duration: 6 } }), /CHECKOUT_MISMATCH/u);
await assert.rejects(bridge.prepareCommerceVideoWallet({ ...input, params: { ...params, sourceVideoUrl: 'https://fixture.invalid/original' } }), /QUOTE_CHANGED/u);
assert.equal(calls.length, 0);
const checkout = await bridge.prepareCommerceVideoWallet(input);
assert.equal(checkout.wallet.userId, 'main-member');
assert.equal(checkout.wallet.maxChargeYuan, 8.25);
assert.equal(checkout.providerParams.idempotencyKey, 'video-submit:original');
await checkout.reserve();
const reserve = calls.at(-1).value;
assert.equal(reserve.billingExempt, false);
assert.equal(reserve.clientRequestId, 'commerce:' + job.id);
assert.equal(reserve.price.tokenQuote.priceVersion, tokenQuote.priceVersion);
await checkout.recordDispatch({ method: 'POST', bodySha256: sha });
assert.equal(calls.at(-1).value.taskIdInternal, 'vt_original');
assert.equal(await bridge.recordCommerceVideoWalletSubmission(checkout.wallet, { taskId: '', status: 'processing', submissionOutcome: 'unknown' }), 'unknown');
assert.equal(calls.at(-1).value.outcome, 'unknown');
assert.ok(calls.every(call => call.label !== 'bind' && call.label !== 'failed-submit'));
assert.equal(await bridge.recordCommerceVideoWalletSubmission(checkout.wallet, { taskId: 'supplier-original', status: 'queued' }), 'acknowledged');
assert.equal(calls.at(-1).value.providerTaskId, 'supplier-original');
await assert.rejects(bridge.finalizeCommerceVideoWallet(checkout.wallet,'supplier-original',{taskId:'another-task',status:'failed'}), /PROVIDER_TASK_MISMATCH/u);
assert.equal((await bridge.finalizeCommerceVideoWallet(checkout.wallet,'supplier-original',{taskId:'supplier-original',status:'success',videoUrl:'https://fixture.invalid/result',usage:{totalTokens:80_000,completionTokens:80_000}})).priceCharged,4.23);
assert.equal(calls.at(-1).value.usage.totalTokens,80_000);
assert.equal((await bridge.finalizeCommerceVideoWallet(checkout.wallet,'supplier-original',{taskId:'supplier-original',status:'failed'})).priceCharged,0);
assert.equal(calls.at(-1).value.providerTaskId,'supplier-original');
assert.equal(await bridge.recordCommerceVideoWalletSubmission(checkout.wallet,{taskId:'',status:'failed'}),'failed');
assert.equal(calls.at(-1).label,'failed-submit');
assert.ok(calls.every(call=>call.value.taskIdInternal==='vt_original'));
console.log(JSON.stringify({ok:true,actualCommerceBridge:true,cases:['bound-owner','exact-dispatch','immutable-price','native-reserve','unknown-preserved','original-ack','same-task-usage','known-failure'],externalRequests:0,realWalletMutations:0}));
