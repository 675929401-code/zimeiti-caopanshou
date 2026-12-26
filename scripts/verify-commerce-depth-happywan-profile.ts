import assert from 'node:assert/strict';
import type {Model} from '../src/commerce/server/models';
import {classifyDepthCloneModel,depthCloneProfilesForModels} from '../src/commerce/server/depth-video-clone-model-profiles';
import {depthAcceptanceDuration,depthDuration,depthModelDurationOptions} from '../src/commerce/server/depth-video-clone-schema';
import {depthPoolModelIssue} from '../src/commerce/server/prequote-model-selection';
import {checkedVideoSeconds} from '../src/commerce/server/video-source-billing';
import {billingQuantity} from '../src/commerce/server/billing';
import {inputVideoRateFactor,memberModelTitle,memberVideoBillingText,videoPickerProfile} from '../src/commerce/shared/video-picker-catalog';
import {videoSecondsLabel} from '../src/commerce/components/commerce-agent/video-preflight';

for(const sku of ['happywan','happywan-prime'] as const){
 const prime=sku==='happywan-prime',factor=prime?0.6:1,label=prime?'HappyWan Prime':'HappyWan';
 const caps={happyWanReference:true,billsInputVideoSeconds:true,inputVideoPriceFactor:factor,
   available:true,executionSupported:true,supportsSourceVideoInput:true,supportsImageInput:true,
   supportsAudioInput:true,supportsGenerateAudioToggle:true,maxReferenceImages:15,maxReferenceVideos:1,
   maxReferenceAudios:3,maxReferenceFiles:15,resolutionOptions:['480p','720p','1080p'],aspectRatios:['9:16'],
   durationMode:'range',minDuration:2,maxDuration:45,durationStep:1};
 const model:Model={id:'pm_'+'x'.repeat(24),source:'main',kind:'video',displayName:label,
   provider:'toapis',modelName:sku,internalModelId:'toapis-'+sku,configHash:'a'.repeat(64),
   publicPrice:1,costPrice:0.5,billingUnit:'output_second',capabilities:caps};
 assert.equal(classifyDepthCloneModel(model),sku);
 assert.equal(depthPoolModelIssue(model),'');
 assert.equal(memberModelTitle('Private channel label',sku),label);
 assert.equal(videoPickerProfile(label)?.family,'Wan');
 assert.equal(inputVideoRateFactor(caps),factor);
 for(const change of [{source:'custom' as const},{modelName:'happywan-hdr'},{provider:'other'},{protocol:'other'},
   {enabled:false},{internalModelId:undefined},{configHash:''},{billingUnit:'per_use' as const},{providerBillingUnit:'per_use' as const}]){
  assert.equal(classifyDepthCloneModel({...model,...change}),null);
 }
 for(const change of [{happyWanReference:undefined},{billsInputVideoSeconds:false},{inputVideoPriceFactor:prime?1:0.6},
    {maxReferenceVideos:0},{maxReferenceImages:0},{maxReferenceAudios:0},{maxReferenceFiles:2},
    {firstFrameInputOnly:true},{supportsAudioInput:false},{supportsGenerateAudioToggle:false},{executionSupported:false}]){
  assert.equal(classifyDepthCloneModel({...model,capabilities:{...caps,...change}}),null);
 }
 const unavailable=depthCloneProfilesForModels([model]).find(item=>item.id===sku);
 assert.equal(unavailable?.status,'missing');
 const profile=depthCloneProfilesForModels([{...model,generationReady:true}]).find(item=>item.id===sku);
 assert.equal(profile?.status,'ready');assert.equal(profile?.boundModelName,label);
 assert.equal(profile?.durationPolicy.singleRequestMaxSeconds,45);
 assert.equal(profile?.officialBoundary.referenceImages.technicalMax,9);
 assert.equal(depthAcceptanceDuration(caps),4);
 assert.equal(depthDuration(80,45),45);
 const choices=depthModelDurationOptions(caps,80);
 assert.equal(choices[0],4);assert.equal(choices.at(-1),45);
 assert.equal(depthModelDurationOptions(caps,12.8).at(-1),12);
 assert.equal(depthModelDurationOptions({...caps,maxDuration:80},80).at(-1),45);
 assert.equal(checkedVideoSeconds(45,45,true),45);
 assert.throws(()=>checkedVideoSeconds(46,45,true));
 assert.equal(billingQuantity({kind:'video',duration:45,sourceBillingSeconds:45},model),prime?72:90);
 assert.equal(memberVideoBillingText({unit:'output_second',resolutionPrices:{'720p':0.9},inputVideoPriceFactor:factor},'720p'),
  prime?'成片 ¥0.90/秒 · 原片 ¥0.54/秒':'原片和成片各 ¥0.90/秒');
 const summary=videoSecondsLabel({sourceBillingSeconds:45,outputBillingSeconds:45,inputVideoPriceFactor:factor},true);
 if(prime){assert.match(summary,/60%/);assert.doesNotMatch(summary,/合计计费 90/);}
 else assert.match(summary,/合计计费 90/);
}
assert.equal(inputVideoRateFactor({billsInputVideoSeconds:true,inputVideoPriceFactor:0.6}),undefined);
assert.equal(inputVideoRateFactor({happyWanReference:true,billsInputVideoSeconds:true,inputVideoPriceFactor:0.5}),undefined);
assert.throws(()=>checkedVideoSeconds(45,45));
console.log('PASS two HappyWan profiles, strict pool admission, independent reference rates, 4–45s depth limits and legacy pricing');
