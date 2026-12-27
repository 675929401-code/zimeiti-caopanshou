import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as videoSettings from '../src/commerce/shared/video-generation-capabilities';
import {assertVideoMaterialContract} from '../src/commerce/server/video-material-contract';
import {assertRollingTailFrameCapacity} from '../src/commerce/server/video-reference-capabilities';
import {cardVideoIssue} from '../src/commerce/shared/card-video-capabilities';
import {depthMemberModels, depthMemberIssues, depthUsagePricing, type DepthMemberModel} from '../src/commerce/shared/depth-member-catalog';
import {depthTokenCheckout} from '../src/commerce/server/depth-video-token';
import {toPublicModelId} from '../src/lib/public-model-dto';
import {DEPTH_PURPOSE} from '../src/commerce/server/depth-video-clone-schema';
import {classifyDepthCloneModel,validateSourceVideoDimensions} from '../src/commerce/server/depth-video-clone-model-profiles';
import {commerceVideoBillingIssue,depthPoolModelIssue,selectPrequoteModel,standardVideoModelReadiness} from '../src/commerce/server/prequote-model-selection';
import {modelMatchesIdentifier,type Model} from '../src/commerce/server/models';
import * as evidence from '../src/commerce/server/model-acceptance';
import type {JobInput} from '../src/commerce/server/jobs';

// Execute the real HTTP handler and claim path, replacing only external reads.
// No filesystem store, identity token, live release or provider is involved.
function isolated<T>(file:string,overrides:Record<string,unknown>,globals:Record<string,unknown>={}):T {
  const local=createRequire(resolve(file)),output:Record<string,unknown>={};
  const source=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,
  }}).outputText;
  runInNewContext(source,{...globals,exports:output,URL,Error,console,require:(id:string)=>{
    const name=id.split('/').at(-1)!;
    return Object.hasOwn(overrides,name)?overrides[name]:local(id);
  }},{filename:file});
  return output as T;
}
const caps={available:true,executionSupported:true,supportsSourceVideoInput:true,supportsImageInput:true,
  supportsAudioInput:true,supportsGenerateAudioToggle:true,maxReferenceImages:9,maxReferenceVideos:3,
  maxReferenceAudios:3,maxReferenceFiles:12,resolutionOptions:['720p'],aspectRatios:['9:16'],nativeDurations:[5,10]};
const model=(channel:string,modelName:string,displayName:string):Model=>({
  id:toPublicModelId('video',channel),internalModelId:channel,modelName,displayName,source:'main',kind:'video',
  publicPrice:1,costPrice:0.5,billingUnit:'output_second',configHash:'b'.repeat(64),enabled:true,
  capabilities:{...caps},
});
const relay=model('new-relay','dreamina-seedance-2-0-fast','Seedance 2.0 Fast');
const direct=model('new-direct','doubao-seedance-2-0-fast-260128','Seedance 2.0 Fast');
const officialToken=model('official-token','doubao-seedance-2-0-fast-260128','Seedance 2.0 Fast');
officialToken.billingUnit='token';
const perUse={...model('per-use','flat-rate','Flat rate'),billingUnit:'per_use' as const};
officialToken.tokenRates={token_sale_prices_per_million:{'720p:no_reference_video':7,'720p:reference_video':9},
  token_cost_prices_per_million:{'720p:no_reference_video':4,'720p:reference_video':5}};
const future=model('future-id','future-reference-video','Future Reference');
const disabled={...model('disabled','blocked','Blocked'),enabled:false};
const unsupported={...model('missing-source','missing-source','Missing source'),capabilities:{...caps,supportsSourceVideoInput:false}};
const malformed={...model('broken-count','broken','Broken'),capabilities:{...caps,maxReferenceAudios:'invalid'}};
const hidden=model('hidden','hidden','Hidden');
const pool=[officialToken,perUse,relay,direct,future,disabled,unsupported,hidden,malformed];
const accepted=new Map<string,evidence.CommerceModelAcceptanceEvidence>();
const key=(m:Model)=>evidence.commerceModelAcceptanceKey('video',m.id,m.configHash);
function pass(m:Model){
  accepted.set(key(m),{modelKind:'video',modelId:m.id,modelConfigHash:m.configHash,verifiedAt:'fixture',canaryJobId:'fixture',
    evidenceSummary:{inputCoverage:{referenceVideos:1,referenceImages:1,referenceAudios:1,duration:5,generateAudio:true},
      outputValidation:{mimeType:'video/mp4',hasAudio:true}}});
}
const depth={operationId:DEPTH_PURPOSE,modelKind:'video',primaryModelId:relay.id,fallbackModelIds:[],
  userSelectable:true,capabilityRequirements:{maxReferenceImages:2},version:4};
const release={paidJobsReady:true,routes:[depth,{...depth,operationId:'video.generate'}],defaultModels:{video:relay.id}};
const pausedIds=new Set<string>();
const insufficient=new Set<string>();
const mockFunding:typeof import('../src/commerce/server/video-quote-funding').videoDirectoryFunding=async m=>insufficient.has(m.id)?'insufficient':'sufficient';
const mocks={
  'video-quote-funding':{videoDirectoryFunding:mockFunding},
  'video-funding-health':{videoFundingMessage:'上游余额不足',videoFundingHealth:()=>((m:Model)=>pausedIds.has(m.id))},
  'configuration-platform':{currentCommerceModelConfiguration:()=>release,commerceConfigurationStatus:()=>({enabled:true}),
    primePublishedCommerceConfiguration:async()=>release},
  'director-catalog':{directorCatalog:()=>[]},
  'model-acceptance':{...evidence,commerceModelAcceptanceIndex:async()=>accepted},
  'model-visibility':{filterModelsByVisibility:(_:string,rows:Model[])=>rows.filter(row=>row.id!==hidden.id)},
  auth:{requireIdentity:()=>({id:'fixture'})},models:{modelDirectory:async()=>pool,modelMatchesIdentifier},
  store:{get:()=>{throw Error('Unexpected persistent read');}},
};
type Directory={unavailableVideoModels?:never;defaultModelId?:string|null;depthFundingPendingIds?:string[];depthPausedNames?:string[];pausedVideoIds?:string[];configurationMessage?:string;models:{id:string;generationReady:boolean;acceptancePending:boolean;memberPrice:string}[];defaultCompatibleModelId:string|null};
const routing=isolated<typeof import('../src/commerce/server/operation-routing')>('src/commerce/server/operation-routing.ts',mocks);
const route=isolated<typeof import('../src/app/api/commerce/models/route')>('src/app/api/commerce/models/route.ts',{...mocks,'operation-routing':routing});
async function directory(op:string=DEPTH_PURPOSE,empty=false):Promise<Directory>{
  const filters=empty||op.includes('&surface=canvas')?'':'sourceVideos=1&referenceImages=1&referenceAudios=1&';
  const response=await route.GET(new Request('http://localhost/fixture?kind=video&'+filters+'operationId='+op));
  assert.equal(response.status,200);
  const data=await response.json();
  assert.doesNotMatch(JSON.stringify(data),/internalModelId|token_cost_prices_per_million|new-direct|new-relay|configHash|fundingUnknown|estimatedCost|2\.8784/);
  return data as Directory;
}
async function main(){
  for(const m of [relay,direct]){
    assert.equal(classifyDepthCloneModel(m),'seedance-2-0-fast');
    assert.throws(()=>validateSourceVideoDimensions(classifyDepthCloneModel(m),400,400),/输入规格/);
    assert.equal(depthPoolModelIssue(m),'');
  }
  assert.equal(classifyDepthCloneModel(future),'pool-reference-video');
  const singleSource={...future,capabilities:{...future.capabilities,maxReferenceVideos:undefined}};
  assert.equal(classifyDepthCloneModel(singleSource),'pool-reference-video');
  assert.equal(depthPoolModelIssue(singleSource),'');
  for(const limit of [0,-1,1.5,NaN]){
    assert.equal(classifyDepthCloneModel({...future,capabilities:{...future.capabilities,maxReferenceVideos:limit}}),null);
  }
  assert.equal(classifyDepthCloneModel({...singleSource,capabilities:{...singleSource.capabilities,supportsSourceVideoInput:false}}),null);
  assert.equal(standardVideoModelReadiness(future).ready,true);
  assert.ok(depthPoolModelIssue(future,{aspectRatios:['16:9']}));
  assert.ok(depthPoolModelIssue(future,{maxReferenceImages:11}));
  for(const m of [disabled,unsupported,officialToken,perUse,{...direct,configHash:'stale'},
    {...future,source:'custom' as const},{...future,publicPrice:0.1},{...future,capabilities:{...caps,maxReferenceFiles:2}},
    {...relay,capabilities:{...caps,supportsGenerateAudioToggle:false}}])assert.ok(depthPoolModelIssue(m));
  const quoteRoute={id:'video.generate',kind:'video' as const,revision:1,modelId:officialToken.id,selection:'operation-default' as const};
  assert.match(commerceVideoBillingIssue(officialToken),/Token/);
  assert.match(commerceVideoBillingIssue(perUse),/按次/);
  assert.equal(commerceVideoBillingIssue({...perUse,kind:'image'}),'');
  for(const row of [officialToken,perUse]){
    assert.throws(()=>selectPrequoteModel({...quoteRoute,modelId:row.id},[row],{allowVideoToken:true}),/按输出秒/);
    assert.equal(standardVideoModelReadiness(row,true).ready,true);
  }
  const chosen=selectPrequoteModel({...quoteRoute,modelCandidateIds:[officialToken.id,perUse.id,direct.id]},pool,{allowVideoToken:true});
  assert.equal(chosen.model.id,direct.id);
  assert.equal(chosen.snapshot.selectedIndex,2);
  const card={...future,memberBilling:{unit:'output_second'}},refs={images:1,audios:1,videos:1};
  assert.equal(cardVideoIssue(card,{duration:5,resolution:'720p',aspectRatio:'9:16',generateAudio:true},refs),'');
  assert.match(cardVideoIssue(card,{duration:11},refs),/时长/);
  assert.match(cardVideoIssue(card,{resolution:'2k'},refs),/分辨率/);
  assert.match(cardVideoIssue(card,{aspectRatio:'16:9'},refs),/画幅/);
  assert.match(cardVideoIssue(card,{}, {...refs,images:10}),/参考图/);
  assert.match(cardVideoIssue(card,{}, {...refs,audios:4}),/音频/);
  assert.match(cardVideoIssue(card,{}, {...refs,videos:4}),/视频/);
  assert.match(cardVideoIssue(card,{}, {...refs,images:9,videos:3}),/总数/);
  assert.match(cardVideoIssue({...card,capabilities:{...caps,supportsGenerateAudioToggle:false}},{generateAudio:false},refs),/声音开关/);
  // A bad tier must not beat another channel of this SKU or become a default.
  const quoteSource=readFileSync('src/commerce/server/quotes.ts','utf8');
  const validateQuote=runInNewContext(ts.transpileModule(
    quoteSource.slice(quoteSource.indexOf('function withValidatedVideoPlan('),quoteSource.indexOf('async function publicQuote('))+'\nwithValidatedVideoPlan;',
    {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,{...videoSettings,DEPTH_PURPOSE,Error});
  const videoQuoteInput={kind:'video',duration:10,resolution:'720p',aspectRatio:'9:16',generateAudio:false};
  assert.equal(validateQuote(videoQuoteInput,caps),videoQuoteInput);
  assert.throws(()=>validateQuote({...videoQuoteInput,aspectRatio:'16:9'},caps),/画幅/);
  assert.throws(()=>validateQuote({...videoQuoteInput,aspectRatio:undefined},caps),/画幅/);
  assert.throws(()=>validateQuote({...videoQuoteInput,resolution:'1080p'},caps),/分辨率/);
  assert.throws(()=>validateQuote(videoQuoteInput,{...caps,supportsGenerateAudioToggle:false}),/切换生成声音/);
  assert.equal(validateQuote({...videoQuoteInput,aspectRatio:'adaptive'},{...caps,aspectRatios:['adaptive']}).aspectRatio,'adaptive');
  assert.equal(validateQuote({...videoQuoteInput,aspectRatio:'adaptive'},{...caps,aspectRatios:[]}).aspectRatio,'adaptive');
  const priorPool=pool.slice();
  const noDuration={...future,capabilities:{...caps,nativeDurations:[],durationMode:'discrete'}};
  pool.splice(0,pool.length,noDuration);
  const missingDuration=await directory('video.generate');
  assert.equal(missingDuration.defaultCompatibleModelId,null);
  assert.equal(missingDuration.models.length,0);
  assert.equal(missingDuration.unavailableVideoModels,undefined);
  assert.throws(()=>selectPrequoteModel({...quoteRoute,modelId:noDuration.id},[noDuration],{requireStandardVideoCatalog:true}),/时长/);
  const badTier={...relay,secondRates:{defaultResolution:'720p',sale:{'720p':.1},cost:{'720p':.2}}};
  pool.splice(0,pool.length,badTier,direct);
  const tiers=await directory('video.generate&duration=10&resolution=720p');
  assert.deepEqual(tiers.models.map(row=>row.id),[direct.id]);
  assert.equal(tiers.defaultCompatibleModelId,direct.id);
  pool.splice(0,pool.length,{...badTier,secondRates:{...badTier.secondRates,cost:{}}});
  const missingCost=await directory('video.generate&duration=10&resolution=720p');
  assert.equal(missingCost.models.length,0);
  assert.equal(missingCost.defaultModelId,null);
  assert.equal(missingCost.unavailableVideoModels,undefined);
  const framed={...future,capabilities:{...caps,requiresImage:true,showFirstFrame:true,showLastFrame:true}};
  pool.splice(0,pool.length,framed);
  const blankCanvas=await directory('video.generate&surface=canvas');
  assert.equal(blankCanvas.models[0]?.id,framed.id);
  assert.equal(blankCanvas.defaultModelId,null);
  const frameQuery='video.generate&referenceImages=2&firstFrame=1&lastFrame=1&duration=';
  assert.equal((await directory(frameQuery+'10',true)).defaultCompatibleModelId,framed.id);
  assert.equal((await directory(frameQuery+'20',true)).models.length,0);
  const files=[{type:'image/png'},{type:'image/jpeg'}],roles=[{slot:'first-frame'},{slot:'last-frame'}];
  assert.doesNotThrow(()=>assertVideoMaterialContract(framed,'video.generate',files,roles));
  assert.throws(()=>assertVideoMaterialContract(framed,'video.generate',files,[...roles].reverse()),/首尾帧/);
  assert.throws(()=>assertRollingTailFrameCapacity(framed.capabilities,files,roles),/首尾帧/);
  const textOnly={...caps,supportsPrompt:true,supportsImageInput:false,supportsReferenceInput:false};
  pool.splice(0,pool.length,{...future,capabilities:textOnly});
  assert.equal((await directory('video.generate&duration=10',true)).defaultCompatibleModelId,null);
  assert.equal((await directory('video.generate&referenceImages=1&duration=10',true)).models.length,0);
  assert.equal((await directory('video.generate&duration=20',true)).models.length,0);
  assert.throws(()=>assertRollingTailFrameCapacity(textOnly,[]),/滚动尾帧/);
  pool.splice(0,pool.length,...priorPool);
  // A native usage channel is opt-in for a verified reference workflow only.
  const seed:Model={...officialToken,...model('native-seed','doubao-seedance-2-5-260628','Seedance 2.5'),
    provider:'secure_skill_doubao_seedance',billingUnit:'token',capabilities:{...caps,resolutionOptions:['720p','1080p']}};
  pool.push(seed);
  const picker=DEPTH_PURPOSE+'&surface=remix&aspectRatio=9:16&duration=10&resolution=';
  const offered=async(resolution='720p')=>(await directory(picker+resolution)).models.find(m=>m.id===seed.id);
  assert.equal(await offered(),undefined);
  pass(seed);
  const selected=await offered() as unknown as DepthMemberModel;
  assert.equal(selected.id,seed.id);
  assert.equal(selected.memberBilling?.unit,'token');
  assert.match(selected.memberPrice!,/9\.00\/百万 Token/);
  assert.equal(depthMemberModels({models:[selected]}).length,1);
  const settings={images:1,voice:true,resolution:'720p',aspectRatio:'9:16',duration:10,
    source:{width:720,height:1280,durationSeconds:12}};
  assert.deepEqual(depthMemberIssues(selected,settings,true),{material:'',settings:''});
  const pricing=depthUsagePricing(selected,'720p')!;
  assert.equal(pricing.rate,9);
  assert.equal(depthUsagePricing(selected,'1080p'),undefined);
  const consent={modelId:seed.id,maxChargeYuan:2,priceVersion:pricing.priceVersion};
  assert.equal(depthTokenCheckout(seed,'720p',consent)?.saleYuanPerMillionTokens,9);
  assert.throws(()=>depthTokenCheckout(seed,'720p',{...consent,priceVersion:'expired'}));
  assert.equal(await offered('1080p'),undefined);
  assert.equal((await directory('video.generate')).models.some(row=>row.id===seed.id),false);
  assert.ok(cardVideoIssue(selected,settings,refs));
  assert.ok(depthPoolModelIssue({...seed,providerBillingUnit:'per_request'}));
  assert.ok(depthPoolModelIssue({...seed,tokenRates:undefined}));
  assert.ok(depthPoolModelIssue({...seed,source:'custom'}));
  pausedIds.add(seed.id);assert.equal(await offered(),undefined);pausedIds.delete(seed.id);
  seed.configHash='c'.repeat(64);assert.equal(await offered(),undefined);
  pool.pop();
  const ordinary=await directory('video.generate');
  assert.ok(ordinary.models.some(m=>m.id===future.id&&m.generationReady));
  assert.ok(ordinary.models.every(m=>![hidden.id,disabled.id,unsupported.id,officialToken.id,perUse.id,malformed.id].includes(m.id)));
  assert.equal(ordinary.unavailableVideoModels,undefined);
  pass(officialToken);pass(perUse);pass(direct);pass(future);pass(hidden);pass(unsupported);
  const catalog=await directory();
  assert.equal(catalog.defaultCompatibleModelId,direct.id);
  assert.equal(catalog.models.length,2);
  assert.ok(catalog.models.some(m=>m.id===future.id&&m.generationReady));
  assert.match(catalog.models.find(m=>m.id===direct.id)!.memberPrice,/秒$/);
  pass(relay);
  assert.equal((await directory()).defaultCompatibleModelId,relay.id);
  insufficient.add(relay.id);
  const funded=await directory();
  assert.equal(funded.defaultCompatibleModelId,direct.id);
  assert.equal(funded.models.some(row=>row.id===relay.id),false);
  const insufficientOrdinary=await directory('video.generate');
  assert.ok(!insufficientOrdinary.models.some(row=>row.id===relay.id));
  assert.ok(insufficientOrdinary.pausedVideoIds?.includes(relay.id));
  assert.ok(insufficientOrdinary.models.some(row=>row.id===direct.id));
  assert.equal(insufficientOrdinary.unavailableVideoModels,undefined);
  insufficient.clear();
  assert.ok((await directory('video.generate')).models.some(row=>row.id===relay.id));
  mocks['video-quote-funding'].videoDirectoryFunding=async m=>m.id===relay.id?'unknown':'sufficient';
  const pendingMember=await directory('video.generate');
  assert.ok(!pendingMember.models.some(row=>row.id===relay.id));
  assert.ok(pendingMember.models.some(row=>row.id===direct.id));
  mocks['video-quote-funding'].videoDirectoryFunding=mockFunding;
  pausedIds.add(relay.id);
  assert.equal((await directory()).defaultCompatibleModelId,direct.id);
  const ordinaryPaused=await directory('video.generate');
  assert.ok(ordinaryPaused.pausedVideoIds?.includes(relay.id));
  assert.ok(ordinaryPaused.models.every(row=>row.id!==relay.id));
  pausedIds.add(direct.id);pausedIds.add(future.id);
  for(const purpose of [DEPTH_PURPOSE,'video.generate']){
    const empty=await directory(purpose);
    assert.equal(empty.models.length,0);
    if(purpose===DEPTH_PURPOSE)assert.match(empty.configurationMessage||'',/余额不足/);
    else assert.doesNotMatch(empty.configurationMessage||'',/余额|额度|上游/);
    if(purpose==='video.generate'){
      assert.equal(empty.defaultModelId,null);
      assert.equal(empty.defaultCompatibleModelId,null);
    }
    assert.equal(empty.unavailableVideoModels,undefined);
  }
  pausedIds.clear();
  assert.equal((await directory()).defaultCompatibleModelId,relay.id);
  accepted.delete(key(relay));depth.userSelectable=false;
  const fixed=await directory();
  assert.equal(fixed.models.length,1);
  assert.equal(fixed.models[0].id,relay.id);
  assert.ok(fixed.models[0].acceptancePending&&!fixed.models[0].generationReady);
  assert.equal(fixed.defaultModelId,null);
  assert.equal(fixed.defaultCompatibleModelId,null);
  depth.userSelectable=true;
  const input={kind:'video',purpose:DEPTH_PURPOSE,modelId:direct.id,depthQuoteId:'q',requestId:'q',
    depthSnapshot:{config:{modelId:direct.id},prepared:{id:'prepared'},references:[]}} as unknown as JobInput;
  const quote={id:'q',releaseId:'release',input,inputFingerprint:'',modelId:direct.id,modelConfigHash:direct.configHash,expiresAt:Date.now()+120000};
  const claim=isolated<typeof import('../src/commerce/server/depth-video-clone-claim')>('src/commerce/server/depth-video-clone-claim.ts',{
    ...mocks,'operation-routing':routing,'configuration-platform':{stableJson:JSON.stringify},
    'depth-video-preprocess':{readDepthPrepared:async()=>({id:'prepared'})},
    store:{get:(bucket:string,id:string,owner:string)=>bucket==='depth-video-quotes'&&id==='q'&&owner==='owner'?quote:null},
  });
  quote.inputFingerprint=claim.depthInputFingerprint(input);
  assert.throws(()=>routing.resolveOperation(input),/尚未发布/);
  await assert.rejects(claim.verifyDepthBytes('other',input),/独立费用确认/);
  await claim.verifyDepthBytes('owner',input);
  assert.equal(routing.resolveOperation(input).modelId,direct.id);
  assert.throws(()=>routing.resolveOperation({...input}),/尚未发布/);
  depth.userSelectable=false;
  assert.throws(()=>routing.resolveOperation(input),/不允许用户覆盖/);
  depth.userSelectable=true;
  accepted.get(key(direct))!.evidenceSummary.outputValidation={mimeType:'video/mp4',hasAudio:false};
  await assert.rejects(claim.verifyDepthBytes('owner',{...input}),/验收已失效/);
  assert.equal((await directory()).defaultCompatibleModelId,future.id);
  pass(direct);direct.configHash='c'.repeat(64);
  assert.equal((await directory()).defaultCompatibleModelId,future.id);
  release.paidJobsReady=false;
  assert.equal((await directory()).models.length,0);
  // Use the real gateway-shaped row (no protocol field), real funding helper
  // and HTTP handler. A slow, unconfirmed primary must not override a ready alternative.
  const prime=model('toapis-wan3-0-video-prime','wan3.0-video-prime','Wan 3.0 Prime');
  prime.provider='toapis';
  prime.capabilities={...caps,billsInputVideoSeconds:true,nativeDurations:[2,4,5,10]};
  prime.secondRates={defaultResolution:'720p',cost:{'480p':.3598,'720p':.7203},sale:{'480p':.43176,'720p':.86436}};
  const h3=model('secure-skill-minimax-h3-ecommerce-ch36','minimax-h3','MiniMax H3');
  pool.splice(0,pool.length,prime,h3);
  release.paidJobsReady=true;depth.primaryModelId=prime.id;release.defaultModels.video=prime.id;
  pass(prime);pass(h3);
  assert.equal((await directory()).defaultCompatibleModelId,prime.id);
  let releaseCheck!:()=>void,checks=0,returned=false;
  const estimated:string[]=[];
  const waiting=new Promise<void>(resolve=>{releaseCheck=resolve;});
  const funding=isolated<typeof import('../src/commerce/server/video-quote-funding')>('src/commerce/server/video-quote-funding.ts',{
    models:{assertMainGatewayReady:async()=>({key:'fixture',origin:'http://127.0.0.1:5000'})},
  },{AbortSignal,setTimeout,clearTimeout,fetch:async(url:URL,options:RequestInit)=>{
    const headers=new Headers(options.headers);
    assert.equal(url.search,'?action=check-video-funding');
    assert.equal(headers.get('X-Commerce-Model'),prime.id);
    assert.equal(headers.get('X-Commerce-Config'),prime.configHash);
    estimated.push(headers.get('X-Commerce-Estimated-Cost')!);
    checks++;await waiting;
    return Response.json({check:'video-funding',insufficient:true});
  }});
  mocks['video-quote-funding'].videoDirectoryFunding=funding.videoDirectoryFunding;
  const pending=directory().then(result=>{returned=true;return result;});
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(checks,1);assert.equal(returned,false);
  const cold=await pending;
  assert.equal(cold.defaultCompatibleModelId,h3.id);
  assert.ok(cold.models.some(m=>m.id===prime.id));
  assert.deepEqual(cold.depthFundingPendingIds,[prime.id]);
  assert.ok(!cold.configurationMessage);
  const nextDepth=directory();
  const ordinaryCheck=directory('video.generate');
  const canvasCheck=directory('video.generate&surface=canvas');
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(checks,2);assert.deepEqual(estimated,['2.8784','0.7196']);
  releaseCheck();
  const fundedDepth=await nextDepth;
  for(const result of await Promise.all([ordinaryCheck,canvasCheck])){
    assert.ok(result.models.some(row=>row.id===h3.id));
    assert.ok(!result.models.some(row=>row.id===prime.id));
    assert.ok(result.pausedVideoIds?.includes(prime.id));
  }
  assert.equal((await ordinaryCheck).unavailableVideoModels,undefined);
  assert.equal((await canvasCheck).unavailableVideoModels,undefined);
  require.extensions['.css']=()=>{};
  const {CommerceVideoPicker}=await import('../src/commerce/components/commerce-agent/video-model-picker');
  const display=renderToStaticMarkup(createElement(CommerceVideoPicker,{
    selected:h3.id,items:[{id:h3.id,displayName:'MiniMax H3',generationReady:true},
      {id:prime.id,displayName:'Wan 3.0 Prime',generationReady:false,readinessMessage:'上游额度不足'},
      {id:'wrong-resolution',displayName:'Kling 4.0',generationReady:true,modeCompatible:false,readinessMessage:'不支持480p'},
      {id:'pending',displayName:'未校验'}],
    onSelect:()=>assert.fail('unexpected selection'),onClose:()=>assert.fail('unexpected close'),
  }));
  assert.doesNotMatch(display,/disabled|额度|不支持|Wan|Kling|未校验/u);
  assert.match(display,/aria-label="选择模型 MiniMax H3"/u);
  assert.doesNotMatch(display,/toapis-wan3|secure-skill/i);
  assert.equal(checks,2);
  assert.equal(fundedDepth.defaultCompatibleModelId,h3.id);
  assert.deepEqual(fundedDepth.models.map(row=>row.id),[h3.id]);
  assert.equal(fundedDepth.depthFundingPendingIds,undefined);
  assert.deepEqual(fundedDepth.depthPausedNames,['Wan 3.0 Prime']);
  assert.equal(cold.depthPausedNames,undefined);
  // A ten-second 720p selection must be evaluated at that tier's cost,
  // even when the same deployment also offers cheaper two-second clips.
  prime.configHash='d'.repeat(64);
  const fullSize=await directory('video.generate&referenceImages=1&resolution=720p&duration=10',true);
  assert.equal(estimated.at(-1),'7.203');
  assert.ok(!fullSize.models.some(row=>row.id===prime.id));
  assert.equal(fullSize.unavailableVideoModels,undefined);
  // A ten-second remix charges both the selected input range and the output.
  // Suppress unfunded deployments and offer a way to adjust incompatible settings.
  const remix=DEPTH_PURPOSE+'&surface=remix&duration=10&aspectRatio=9:16&sourceVideos=1&referenceImages=2&referenceAudios=1';
  // The earlier price test changed the configuration. Only certified rows are probed.
  pass(prime);
  const quoteable=await directory(remix+'&resolution=720p',true);
  assert.equal(Number(estimated.at(-1)),14.406);
  assert.deepEqual(quoteable.models.map(m=>m.id),[h3.id]);
  assert.equal(quoteable.depthPausedNames,undefined);
  assert.doesNotMatch(JSON.stringify(quoteable),/上游额度不足|暂停生成|暂未开放/u);
  const wrongTier=await directory(remix+'&resolution=1080p',true);
  assert.equal(wrongTier.models.length,0);
  assert.deepEqual((wrongTier as Directory&{settingsOptions:{resolutionOptions:string[]}}).settingsOptions.resolutionOptions,['720p']);
  const tooMany=await directory(remix.replace('referenceImages=2','referenceImages=10')+'&resolution=720p',true);
  assert.equal(tooMany.models.length,0);
  const badVoice=await directory(remix.replace('referenceAudios=1','referenceAudios=4')+'&resolution=720p',true);
  assert.equal(badVoice.models.length,0);
  console.log('PASS 普通带货按输出秒、复刻专用参考视频用量报价、旧单校验、视频池动态目录、原生规格、联合验收、同名优先、固定路由、原报价归属与失效保护');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
