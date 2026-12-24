import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {isSecureSkillH3Reference,secureSkillH3ReferenceBody,SECURE_SKILL_H3_REFERENCE_CONTRACT,SECURE_SKILL_H3_REFERENCE_FILE_LIMIT} from '../src/lib/video-secure-skill-h3-reference';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {portableExchangeRow,completeModelExchangeConnection,parseModelExchangeRow,exchangeRecord} from '../src/lib/model-exchange';
import {getVideoInputContract} from '../src/lib/video-input-contract';
import {classifyDepthCloneModel} from '../src/commerce/server/depth-video-clone-model-profiles';
import {videoReferenceIssue} from '../src/commerce/server/video-reference-capabilities';
import type {VideoModelConfig} from '../src/lib/video-adapter';

const body=readFileSync('src/app/api/commerce-model-gateway/route.ts','utf8');
const code=body.slice(body.indexOf('function supportsCommerceGenerateAudioToggle('),body.indexOf('export async function GET('));
const source=ts.transpileModule(code+';({audio:supportsCommerceGenerateAudioToggle(config),...inputVideoBillingCapability(config)})',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const inspect=(config:unknown)=>runInNewContext(source,{config,isSecureSkillH3Reference,SECURE_SKILL_H3_REFERENCE_FILE_LIMIT});
const settings={provider_group_id:36,provider_channel:'secure-skill:36',adapter_contract:SECURE_SKILL_H3_REFERENCE_CONTRACT,billing_unit:'output_second',
  supports_source_video_input:true,supports_source_video:true,supports_generate_audio_toggle:false,max_reference_videos:1,max_reference_images:9,
  supports_audio_input:true,max_reference_audios:3,workflow_input_mode:'flexible_image',resolution_options:['720p'],resolution_cost_prices:{'720p':0.08},resolution_prices:{'720p':0.2}};
const base={id:'group-test',api_endpoint:'https://token.secure-skill.com/',protocol_type:'secure_skill_video',provider:'secure_skill_video',
  name:'H3',model_name:'minimax-h3',supports_image_input:true,cost_price:0.08,price_per_use:0.2,api_key_configured:true,api_protocol_config:settings};
const cfg=base as unknown as VideoModelConfig;
const features=inspect(cfg);
assert.equal(features.audio,true);
assert.equal(features.audioOutputPolicy,'native-with-local-mute');
assert(!features.billsInputVideoSeconds);
assert.equal(features.maxReferenceFiles,12);
assert.equal(features.audioRequiresVisualReference,true);
const caps={...getVideoInputContract(base),...features,supportsImageInput:true,supportsAudioInput:true,supportsGenerateAudioToggle:features.audio,available:true,executionSupported:true};
assert.equal(classifyDepthCloneModel({id:'test',displayName:'MiniMax H3',kind:'video',source:'main',modelName:base.model_name,internalModelId:'group-test',configHash:'a'.repeat(64),capabilities:caps}),'pool-reference-video');
const exchange=portableExchangeRow('video',base);
assert(exchange);
const binding={endpoint:base.api_endpoint,protocol:base.protocol_type,provider:base.provider,config:settings};
const restore=(row:unknown)=>completeModelExchangeConnection(parseModelExchangeRow(row),binding);
const restored=exchangeRecord(restore(exchange).api_protocol_config);
assert.equal(restored.supports_source_video_input,true);
assert.equal(restored.adapter_contract,settings.adapter_contract);
for(const bad of [{provider_group_id:37},{billing_unit:'per_use'},{supports_generate_audio_toggle:true},{bills_input_video_seconds:true}]){
  assert.throws(()=>restore({...exchange,api_protocol_config:{...settings,...bad}}));
}
const media={images:['https://media.example/product.jpg','https://media.example/person.jpg','https://media.example/scene.jpg'],videos:['https://media.example/clip.mp4'],audios:['https://media.example/tone.wav']};
const input={prompt:'台词：先看杯沿。',duration:10,aspectRatio:'9:16',resolutionTier:'720p'};
const nineImages=Array.from({length:9},(_,i)=>'https://media.example/product-'+i+'.jpg');
const threeAudios=Array.from({length:3},(_,i)=>'https://media.example/voice-'+i+'.wav');
for(const refs of [
  {images:[],videos:[],audios:[]},
  {images:[],videos:media.videos,audios:threeAudios},
  {images:nineImages,videos:[],audios:threeAudios},
  {images:nineImages,videos:media.videos,audios:threeAudios.slice(0,2)},
  {images:nineImages.slice(0,8),videos:media.videos,audios:threeAudios},
]){
  assert.equal(videoReferenceIssue(caps,{images:refs.images.length,videos:refs.videos.length,audios:refs.audios.length}),'');
  const wire=secureSkillH3ReferenceBody(cfg,commerceVideoParameters(cfg,input,refs,false));
  assert.deepEqual(wire.image_urls??[],refs.images);
  assert.deepEqual(wire.video_urls??[],refs.videos);
  assert.deepEqual(wire.audio_urls??[],refs.audios);
}
for(const refs of [
  {images:nineImages,videos:media.videos,audios:threeAudios},
  {images:[],videos:[],audios:media.audios},
]){
  const reason=refs.images.length?/参考素材总数/:/参考音频必须/;
  assert.match(videoReferenceIssue(caps,{images:refs.images.length,videos:refs.videos.length,audios:refs.audios.length}),reason);
  assert.throws(()=>secureSkillH3ReferenceBody(cfg,{...input,imageUrls:refs.images,sourceVideoUrl:refs.videos[0],audioUrls:refs.audios}),reason);
  assert.throws(()=>commerceVideoParameters(cfg,input,refs,false),/BEFORE_DISPATCH/);
}
for(const generateAudio of [true,false]){
  const job={...input,generateAudio};
  const params=commerceVideoParameters(cfg,job,media,false);
  assert.equal(job.generateAudio,generateAudio);
  const wire=secureSkillH3ReferenceBody(cfg,params);
  assert.deepEqual(wire.image_urls,media.images);
  assert.deepEqual(wire.video_urls,media.videos);
  assert.deepEqual(wire.audio_urls,media.audios);
  assert.equal(wire.duration,10);
  assert.equal(wire.prompt,input.prompt);
  assert(!('generate_audio' in wire));
}
assert.throws(()=>commerceVideoParameters(cfg,input,{...media,videos:[...media.videos,...media.videos]},false),/BEFORE_DISPATCH/);
assert.throws(()=>commerceVideoParameters(cfg,input,media,true),/BEFORE_DISPATCH/);
const otherGroup=inspect({...base,api_protocol_config:{...settings,provider_group_id:99}});
assert.equal(otherGroup.audio,false);
assert.equal(otherGroup.maxReferenceFiles,undefined);
assert.equal(otherGroup.audioRequiresVisualReference,undefined);
console.log('PASS H3 commerce gateway, depth admission, 12-file limit, visual requirement for audio, exchange fields, source + 3 images + audio, save mute boundary and no source surcharge.');
