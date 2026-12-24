import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import crypto from 'node:crypto';
import ts from 'typescript';
import * as billing from '../src/commerce/server/billing';
import {inputVideoRateFactor} from '../src/commerce/shared/video-picker-catalog';
import {depthQuoteConfig,validateDepthRemix} from '../src/commerce/server/depth-video-clone-schema';
import {commerceUnitRate} from '../src/commerce/server/main-site-model-pricing';
import {withVerifiedSourceSeconds} from '../src/commerce/server/video-source-billing';
import {videoSecondsLabel} from '../src/commerce/components/commerce-agent/video-preflight';
import type {JobInput} from '../src/commerce/server/jobs';
import type {Model} from '../src/commerce/server/models';

// Exercise all three production quote builders in memory. The ordinary video
// measurement is a fixture, the prepared clip validation and prices are real.
const model:Model={kind:'video',source:'main',id:'pm_'+'a'.repeat(24),displayName:'Wan',publicPrice:0.2,costPrice:0.1,
  modelName:'wan3.0-video',billingUnit:'output_second',configHash:'f'.repeat(64),capabilities:{billsInputVideoSeconds:true,nativeDurations:[10]}};
const records=new Map<string,{input:JobInput;inputFingerprint:string}>();
const picture=crypto.randomUUID(),source=crypto.randomUUID();
const asset=(id:string)=>({id,type:id===picture?'image/png':'video/mp4',size:512,sha256:'a'.repeat(64),name:'asset'});
const prepared={id:'clip',source:{assetId:source,durationSeconds:45},range:{start:0,end:10},clip:{durationSeconds:10.02,bytes:1024}};
const session={revision:2,config:{duration:10,aspectRatio:'9:16',resolution:'720p',generateAudio:true},references:[{id:picture,slot:'product'}],preparation:{status:'succeeded',result:prepared}};
const noop=()=>undefined;
let sourceSeconds=8;
const checkedCosts:number[]=[];
const modules:Record<string,unknown>={
 'node:crypto':crypto,billing,'main-site-model-pricing':{commerceUnitRate},
 'video-source-billing':{withVerifiedSourceSeconds:async(input:JobInput,m:Model,refs?:ReturnType<typeof asset>[])=>{
   assert.equal(input.sourceBillingSeconds,undefined);
   if(!refs)return withVerifiedSourceSeconds(input,m);
   if(!refs.length)return input;
   assert.equal(refs[0].id,source);
   return {...input,sourceBillingSeconds:sourceSeconds};
 }},
 'video-quote-funding':{checkVideoQuoteFunding:async (_model:Model,cost:number)=>{checkedCosts.push(cost);}},
 'video-funding-health':{videoFundingHealth:()=>()=>false,videoCatalogForNewQuote:(_:string,rows:Model[])=>rows},
 store:{put:(bucket:string,_id:string,_owner:string,value:{input:JobInput;inputFingerprint:string})=>records.set(bucket,value),
   get:(bucket:string)=>bucket==='depth-video-clones'?session:undefined,transaction:(fn:()=>unknown)=>fn()},
 'configuration-platform':{stableJson:JSON.stringify,currentPublishedCommerceConfiguration:noop,primePublishedCommerceConfiguration:noop,assertPublishedCommercePaidJobsReady:noop},
 models:{models:()=>[model],selectedModel:()=>model},assets:{readAsset:asset},
 'video-reference-dimensions':{validateVideoReferenceDimensions:noop},'media-reference':{ensureProviderReference:noop},
 'operation-routing':{resolveOperation:()=>({id:'video.generate',revision:1,modelId:model.id})},
 'video-generation-capabilities':{assertCommerceVideoAudioSetting:noop,commerceVideoSupportsAudioToggle:()=>true,
   assertCommerceVideoResolution:noop,resolveCommerceVideoDurationPlan:()=>({native:true})},
 'depth-video-clone-schema':{depthQuoteConfig,validateDepthRemix,DEPTH_PURPOSE:'depth-video-clone.generate',depthImageIds:()=>[picture],validateDepthModel:noop},
 'depth-reference-mentions':{validateDepthMentions:noop},
 'depth-video-preprocess':{readDepthPrepared:()=>prepared,depthOwnedBytes:()=>({asset:asset(picture)}),prepareDepthPublicInputs:noop},
 'depth-video-clone-claim':{assertDepthAnalysis:noop,compileDepthInput:()=>'',depthInputFingerprint:JSON.stringify,depthRouteFingerprint:()=>''},
 'depth-video-token':{depthTokenCheckout:noop},'model-identity':{modelIdentity:()=>''},
 'detail-image-quality':{assertWorkspaceImageQuality:noop},'image-revision-state':{originalImageSelection:noop},
 'chat-materials':{assertChatReferenceUse:noop},'direct-video-brief':{audioOnlyReferenceIssue:noop},
 'video-material-contract':{assertVideoMaterialContract:noop},'fixed-assist-model':{assertCommerceWorkflowEntry:noop},
 'checkout-receipt':{previousCheckout:noop},'prompt-assist-claim':{verifyAssistApplication:noop},
 'prequote-model-selection':{usesStandardVideoModelCatalog:()=>true,commerceVideoBillingIssue:()=>'',selectPrequoteModel:()=>({model,snapshot:{candidates:[]}})},
 'commerce-curated-model-profiles':{usesCuratedMainCatalogDirectExecution:()=>false},
 'video-picker-catalog':{inputVideoRateFactor,memberModelTitle:()=>model.displayName},prompts:{resolveOperationPrompt:()=>({prompt:{}})},
 'commerce-roles':{resolveRole:noop,roleSystemPrompt:()=>''},jobs:{preflightVideoPrompt:noop},'prompt-package-identity':{resolveCommercePromptPackageIdentity:noop},
};
function load<T>(name:string){
 const output={};
 const file='src/commerce/server/'+name+'.ts';
 const source=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 runInNewContext(source,{exports:output,crypto,process:{env:{}},structuredClone,require:(path:string)=>modules[path.split('/').at(-1)!]||{}},{filename:file});
 return output as T;
}
async function main(){
 const {createCommerceQuote}=load<typeof import('../src/commerce/server/quotes')>('quotes');
 const request={kind:'video',duration:10,resolution:'720p',prompt:'clip',references:[{id:source,slot:'reference'}]};
 const quote=await createCommerceQuote('fixture',request,{},{persist:false});
 assert.equal(quote.quantity,18);
 assert.equal(quote.payableTotal,3.6);
 assert.equal(videoSecondsLabel(quote),'原片按 8 秒计费 + 输出 10 秒，合计计费 18 秒');
 assert.equal(videoSecondsLabel({...quote,inputVideoPriceFactor:0.6}),'原片 8 秒（按成片每秒单价的 60% 计费）+ 输出 10 秒');
 await assert.rejects(createCommerceQuote('fixture',{...request,inputVideoPriceFactor:0.6},{},{persist:false}),/客户端无权/);
 await assert.rejects(createCommerceQuote('fixture',{...request,sourceBillingSeconds:1},{},{persist:false}),/客户端无权/);
 sourceSeconds=7;
 const changed=await createCommerceQuote('fixture',request,{},{persist:false});
 assert.notEqual(quote.inputFingerprint,changed.inputFingerprint);
 sourceSeconds=8;
 const simple=await createCommerceQuote('fixture',{...request,references:[]},{},{persist:false});
 assert.equal(simple.quantity,10);assert.equal(simple.payableTotal,2);
 assert.equal(videoSecondsLabel(simple),'');assert.ok(!Object.hasOwn(simple,'sourceBillingSeconds'));
 const {createModelCanaryQuote}=load<typeof import('../src/commerce/server/model-canary')>('model-canary');
 const canary=await createModelCanaryQuote('actor','fixture',{...request,referenceAssetIds:[source]});
 assert.equal(canary.quantity,18);assert.equal(canary.ordinaryUserPrice,3.6);
 const saved=records.get('model-canary-quotes')!;
 assert.equal(saved.input.sourceBillingSeconds,8);
 assert.equal(saved.inputFingerprint,crypto.createHash('sha256').update(JSON.stringify(saved.input)).digest('hex'));
 await assert.rejects(createModelCanaryQuote('actor','fixture',{...request,sourceBillingSeconds:1}),/服务端/);
 const {quoteDepthClone}=load<typeof import('../src/commerce/server/depth-video-clones')>('depth-video-clones');
 const depth=await quoteDepthClone('fixture','session',2);
 assert.deepEqual(checkedCosts,[2]); // 10 seconds of source + 10 seconds of output, not sale price.
 assert.equal(depth.sourceDuration,45);
 assert.equal(depth.sourceBillingSeconds,10);assert.equal(depth.outputBillingSeconds,10);assert.equal(depth.payableTotal,4);
 assert.equal(videoSecondsLabel(depth,true),'已截取原片按 10 秒计费 + 输出 10 秒，合计计费 20 秒');
 assert.equal(JSON.parse(records.get('depth-video-quotes')!.inputFingerprint).sourceBillingSeconds,10);
 Object.assign(session.config,{spokenMode:'rewrite',spokenSource:'原片台词',spokenScript:'看杯沿的蓝釉。',spokenConfirmed:false});
 await assert.rejects(quoteDepthClone('fixture','session',2),/确认改写/);
 assert.deepEqual(checkedCosts,[2]);
 Object.assign(session.config,{spokenConfirmed:true});
 const spokenQuote=await quoteDepthClone('fixture','session',2);
 assert.equal(spokenQuote.payableTotal,depth.payableTotal);
 const take=records.get('depth-video-quotes')!.input.depthSnapshot!.config;
 assert.equal(take.spokenScript,'看杯沿的蓝釉。');
 assert.equal(Object.hasOwn(take,'spokenSource'),false);
 prepared.range.end=16;prepared.clip.durationSeconds=16;
 await assert.rejects(quoteDepthClone('fixture','session',2),/1–15 秒/);
 // A validated Prime row preserves input seconds and prices those seconds at the source rate.
 Object.assign(model,{modelName:'happywan-prime',provider:'toapis'});
 Object.assign(model.capabilities,{happyWanReference:true,inputVideoPriceFactor:0.6,nativeDurations:[10,45]});
 const ordinaryPrime=await createCommerceQuote('fixture',request,{},{persist:false});
 assert.equal(ordinaryPrime.inputVideoPriceFactor,0.6);
 assert.equal(ordinaryPrime.sourceBillingSeconds,8);
 assert.equal(ordinaryPrime.payableTotal,2.96);
 assert.match(videoSecondsLabel(ordinaryPrime),/60%/);
 prepared.range.end=45;prepared.clip.durationSeconds=45;session.config.duration=45;
 const prime=await quoteDepthClone('fixture','session',2);
 assert.equal(prime.inputVideoPriceFactor,0.6);assert.equal(prime.outputBillingSeconds,45);
 assert.equal(prime.sourceBillingSeconds,45);assert.equal(prime.payableTotal,14.4);
 assert.match(videoSecondsLabel(prime,true),/60%/);
 assert.doesNotMatch(videoSecondsLabel(prime,true),/合计计费 90/);
 console.log('PASS 普通原片 8+10 秒、复刻截取 10+10 秒、实测报价、输入防篡改、指纹联动及无原片旧价');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
