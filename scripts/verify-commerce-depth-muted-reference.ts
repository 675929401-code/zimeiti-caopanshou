import * as depthDirection from '../src/commerce/shared/depth-direction';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as crypto from 'node:crypto';
import ts from 'typescript';
import * as schema from '../src/commerce/server/depth-video-clone-schema';
import * as capability from '../src/commerce/server/video-reference-capabilities';
import * as selection from '../src/commerce/server/prequote-model-selection';
import * as billing from '../src/commerce/server/billing';
import {commerceUnitRate} from '../src/commerce/server/main-site-model-pricing';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {toApisVideoBody,TOAPIS_VIDEO_ENDPOINT} from '../src/lib/toapis-video-contract';
import type {VideoModelConfig} from '../src/lib/video-adapter';
import type {DepthQuote} from '../src/commerce/server/depth-video-clone-claim';
import type {Model} from '../src/commerce/server/models';
import type {JobInput} from '../src/commerce/server/jobs';

const owner='fixture',photo=crypto.randomUUID(),background=crypto.randomUUID(),tone=crypto.randomUUID(),source=crypto.randomUUID();
const prepared={id:'clip',source:{assetId:source,sha256:'source-sha',width:720,height:1280,durationSeconds:10},
  range:{start:0,end:10},clip:{sha256:'video-sha',durationSeconds:10,bytes:120}};
const model:Model={kind:'video',id:'model',internalModelId:'fixture',modelName:'wan3.0-video',displayName:'fixture',source:'main',
  configHash:'a'.repeat(64),billingUnit:'output_second',publicPrice:.2,costPrice:.1,
  capabilities:{available:true,executionSupported:true,supportsSourceVideoInput:true,supportsGenerateAudioToggle:true,supportsImageInput:true,maxReferenceImages:2,
    nativeDurations:[10],supportsAudioInput:true,maxReferenceAudios:1,maxReferenceFiles:3}};
const voice={id:tone,slot:'voice' as const,name:'private-draft-voice.wav',sha256:'voice-sha',bytes:200,type:'audio/wav'};
const session={id:'session',owner,revision:1,history:[],sourceAssetId:source,sourceSha256:'source-sha',
  references:[{id:photo,slot:'product'},{id:background,slot:'background'},{id:tone,slot:'voice'}],preparation:{status:'succeeded',result:prepared},
  config:{...schema.defaultDepthConfig,modelId:model.id,generateAudio:false} as schema.DepthConfig};
let quote:DepthQuote;
const reads:string[]=[],uploads:string[]=[];
function asset(id:string){
  reads.push(id);
  if(id===tone&&!session.config.generateAudio)throw Error('Inactive voice must never be read');
  if(id===tone)return {...voice,size:voice.bytes};
  assert.ok(id===photo||id===background);return {id,name:'image.png',sha256:'image-sha',size:100,type:'image/png'};
}
const files=(key:string)=>readFileSync('src/commerce/server/'+key+'.ts','utf8');
const modules:Record<string,unknown>={
 'depth-direction':depthDirection,
 'node:crypto':crypto,'depth-video-clone-schema':schema,'video-reference-capabilities':capability,
 'prequote-model-selection':selection,
 'operation-routing':{operationFor:()=>({id:schema.DEPTH_PURPOSE,modelId:model.id,promptId:'prompt'}),resolveOperation:()=>({modelId:model.id})},
 'configuration-platform':{stableJson:JSON.stringify,currentPublishedCommerceConfiguration:()=>({paidJobsReady:true}),
   primePublishedCommerceConfiguration:()=>{},assertPublishedCommercePaidJobsReady:()=>{}},
 store:{get:(bucket:string)=>bucket==='depth-video-clones'?session:bucket==='prompt-assists'?
   {id:'analysis',owner,referenceVideo:{assetId:source,sha256:'source-sha'},breakdownJobId:'analysis-job',breakdown:{shots:[{}]}}:quote,
   transaction:(fn:()=>unknown)=>fn(),put:(bucket:string,_id:string,_owner:string,value:DepthQuote)=>{
    assert.equal(bucket,'depth-video-quotes');quote=value;
   }},
 assets:{readAsset:asset},models:{selectedModel:()=>model,modelMatchesIdentifier:(m:Model,id:string)=>m.id===id},
 'model-identity':{modelIdentity:()=>model.configHash},prompts:{template:()=>({id:'prompt'})},
 'model-acceptance':{requireCommerceDepthCloneAcceptance:()=>{}},'depth-reference-mentions':{validateDepthMentions:()=>{}},
 'video-funding-health':{videoFundingHealth:()=>()=>false},'video-picker-catalog':{memberModelTitle:(name:string)=>name},
 'video-source-billing':{withVerifiedSourceSeconds:(input:JobInput)=>{
   if(!session.config.generateAudio)assert.ok(!input.depthSnapshot?.references.some(row=>row.slot==='voice'));
   return {...input,sourceBillingSeconds:10};
 }},
 'video-quote-funding':{checkVideoQuoteFunding:(_model:Model,cost:number)=>assert.equal(cost,2)},
 billing,'main-site-model-pricing':{commerceUnitRate},'depth-video-token':{depthTokenCheckout:()=>undefined},
};
function isolated<T>(code:string,globals:Record<string,unknown>={}){
 const output={} as T;
 const sourceCode=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 runInNewContext(sourceCode,{exports:output,crypto,structuredClone,process:{env:{}},...globals,
  require:(name:string)=>modules[name.split('/').at(-1)!]||{}});
 return output;
}
const preprocess=files('depth-video-preprocess');
const start=preprocess.indexOf('export async function prepareDepthPublicInputs(');
const end=preprocess.indexOf('\n}',start);
assert(start>0&&end>start);
const depthOwnedBytes=async(_owner:string,id:string)=>({asset:asset(id)});
const media=isolated<typeof import('../src/commerce/server/depth-video-preprocess')>(preprocess.slice(start,end+2),{
 numberedDepthImages:depthDirection.numberedDepthImages,
 depthOwnedBytes,ensureDepthClipReference:async()=>'https://example.invalid/source.mp4',
 ensureProviderReference:async(item:{id:string})=>{uploads.push(item.id);return {providerReferenceUrl:'https://example.invalid/'+item.id};},
});
modules['depth-video-preprocess']={...media,readDepthPrepared:async()=>prepared,depthOwnedBytes};
const claim=isolated<typeof import('../src/commerce/server/depth-video-clone-claim')>(files('depth-video-clone-claim'));
modules['depth-video-clone-claim']=claim;
const service=isolated<typeof import('../src/commerce/server/depth-video-clones')>(files('depth-video-clones'));
const config={protocol_type:'toapis_video',api_endpoint:TOAPIS_VIDEO_ENDPOINT,model_name:'wan3.0-video',
 api_protocol_config:{duration_options:[10],aspect_ratios:['9:16'],resolution_options:['720p'],
  max_reference_images:2,max_reference_audios:1,supports_source_video_input:true}} as VideoModelConfig;

async function verify(){
 for(const mode of ['depth','element','shots','original']){
  const base:schema.DepthConfig={...schema.defaultDepthConfig,modelId:model.id,elementMode:mode==='element'};
  if(mode==='element')base.targets=[{id:photo,source:'原商品',scope:'product'},{id:background,source:'原背景',scope:'background'}];
  if(mode==='shots'||mode==='original')base.remixMethod=mode;
  if(mode==='original')base.analysis={projectId:'analysis',jobId:'analysis-job',plan:'重构开场'};
  for(const enabled of [false,true]){
    session.config={...base,generateAudio:enabled};reads.length=uploads.length=0;
    const draft=JSON.stringify(session);
    model.capabilities.maxReferenceFiles=enabled?4:3;
    const result=await service.quoteDepthClone(owner,session.id,session.revision);
    assert.equal(result.payableTotal,4);assert.equal(quote.estimatedTotalCost,2);
    const snapshot=quote.input.depthSnapshot!;
    assert.equal(JSON.stringify(session),draft);
    assert.equal(quote.input.references!.some(ref=>ref.id===tone),enabled);
    assert.equal(!!JSON.parse(quote.input.prompt).voiceReference,enabled);
    assert.equal(snapshot.references.some(ref=>ref.id===tone),enabled);
    assert.equal(reads.includes(tone),enabled);assert.equal(uploads.includes(tone),enabled);
    assert.throws(()=>claim.assertDepthSpokenBinding(quote.input,{...session.config,generateAudio:!enabled}),/重新报价/);
    // An older frozen, already-submitted order may still carry a muted draft voice.
    if(!enabled){
      const old=structuredClone(quote.input);
      old.depthSnapshot!.references.push(voice);old.references!.push({id:tone,slot:'voice'});
      quote={...quote,jobId:'existing',input:old,inputFingerprint:claim.depthInputFingerprint(old),releaseId:undefined};
    }
    const frozen=JSON.stringify(quote);
    const legacy=quote.input.depthSnapshot!;
    claim.assertDepthSelection(model,legacy);
    schema.validateDepthModel(model,legacy);
    assert.equal(!!JSON.parse(claim.compileDepthInput(legacy)).voiceReference,enabled);
    if(!enabled){
      claim.assertDepthSpokenBinding(quote.input,{...session.config,generateAudio:true},false);
      await claim.verifyDepthBytes(owner,quote.input);
    }
    const refs=await media.prepareDepthPublicInputs(owner,legacy);
    const prompt=compileCommercePrompt({systemPrompt:'',knowledge:[],materialBindings:'',configuredFields:{},
      depthSnapshot:legacy,userRequest:quote.input.prompt});
    const params=commerceVideoParameters(config,{prompt,duration:10,resolutionTier:'720p',aspectRatio:'9:16',generateAudio:enabled},refs,false);
    const wire=toApisVideoBody(config,params,'fixture');
    assert.equal(wire.audio,enabled);assert.equal(!!wire.audio_with_roles,enabled);
    assert.equal(JSON.stringify(wire).includes(tone),enabled);
    assert.equal(refs.images.length,2);assert.equal(refs.videos.length,1);assert.equal(refs.audios.length,Number(enabled));
    if(!enabled){
      assert.ok(!reads.includes(tone)&&!uploads.includes(tone));
      assert.doesNotMatch(JSON.stringify(wire),/private-draft-voice|voice-sha|audio_with_roles/);
    }
    assert.equal(JSON.stringify(quote),frozen);assert.equal(JSON.stringify(session),draft);
  }
 }
 console.log('PASS 四种复刻开声和静音报价、原单冻结数据、选模、素材读取、外链与请求体，零上游调用和业务写入');
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
