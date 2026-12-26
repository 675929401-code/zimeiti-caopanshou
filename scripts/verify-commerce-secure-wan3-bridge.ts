import assert from 'node:assert/strict';
import {isSecureSkillH3Reference} from '../src/lib/video-secure-skill-h3-reference';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT,WAN3_DASHSCOPE_SUBMIT,isSecureSkillWan3Dashscope,secureSkillWan3DashscopeBody} from '../src/lib/video-secure-skill-wan3-dashscope';
import {getVideoBillingUnit,resolveVideoCharge,videoChargeInMinorUnits} from '../src/lib/video-model-capabilities';
import {commerceModelPricing,commerceVideoSecondRates} from '../src/commerce/server/main-site-model-pricing';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {secureWanBillingSeconds,secureWanSourceBillingEnabled,withVerifiedSourceSeconds} from '../src/commerce/server/video-source-billing';
import {billingQuantity,quotePrice,quoteCost} from '../src/commerce/server/billing';
import type {DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';
import type {VideoGenerateParams,VideoModelConfig} from '../src/lib/video-adapter';

const gateway=readFileSync('src/app/api/commerce-model-gateway/route.ts','utf8');
const direct=readFileSync('src/app/api/video/generate/route.ts','utf8');
const dependencies={isSecureSkillH3Reference,getVideoBillingUnit,isSecureSkillWan3Dashscope,SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT,secureWanSourceBillingEnabled,secureWanBillingSeconds};
function snippet(source:string,start:string,end:string){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert.ok(a>=0&&b>a,start);
 return source.slice(a,b);
}
function compile(code:string){
 return ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
}
const functions=snippet(gateway,'function supportsCommerceGenerateAudioToggle(', 'export async function GET(');
const directory=compile(functions+';({audio:supportsCommerceGenerateAudioToggle(config),...inputVideoBillingCapability(config)})');
const capabilities=(config:unknown)=>runInNewContext(directory,{...dependencies,config});
const preflight=compile('(async()=>{'+functions+snippet(gateway,'if(isSecureSkillWan3Dashscope(config)){','if (useVideoWallet && !tokenOwner)')+';return params})()');
const mainGuard=compile('(()=>{'+snippet(direct,'const selectedProtocolConfig = selectedModel.api_protocol_config','const operatorAdmission = videoOperatorSubmissionAdmission')+';return null})()');
const checkDirect=(selectedModel:unknown,source_video_url?:string,hasPriorWorkspaceRequest=false)=>runInNewContext(mainGuard,{
 ...dependencies,selectedModel,source_video_url,hasPriorWorkspaceRequest,NextResponse:{json:(body:unknown)=>body},
});
const settings={
 adapter_contract:SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT,billing_unit:'output_second' as const,
 resolution_options:['720p','1080p'],default_resolution:'720p',
 resolution_prices:{'720p':.43,'1080p':.59},resolution_cost_prices:{'720p':.3123,'1080p':.4176},
 supports_source_video_input:true,max_reference_videos:1,max_reference_images:3,max_reference_audios:1,
};
const original={
 id:'fixture',name:'fixture',provider:'secure_skill_video',api_endpoint:WAN3_DASHSCOPE_SUBMIT,api_key:'offline',
 protocol_type:'secure_skill_wan3_video',model_name:'wan3.0-video',supports_image_input:true,
 price_per_use:.43,cost_price:.3123,duration_seconds:10,api_protocol_config:settings,
};
const source='https://example.invalid/source.mp4';
async function dispatch(config:VideoModelConfig,input:{sourceBillingSeconds?:unknown;generateAudio?:unknown},video:boolean,unit='output_second'){
 let cost=NaN;
 const params=await runInNewContext(preflight,{
  ...dependencies,config,input:{...input,duration:10,prompt:'商品展示',resolution:'1080p'},
  model:{...config,_commerceSnapshot:{billingUnit:unit}},commerceVideoParameters,resolveVideoCharge,
  videos:video?[source]:[],images:['https://example.invalid/product.png'],audios:[],caps:{},key:'fixture',
  suanlichengBalanceInsufficient:async(_config:unknown,_key:string,amount:number)=>{cost=amount;return false;},
 }) as VideoGenerateParams;
 return {params,cost};
}

async function main(){
 const enabled={...settings,bills_input_video_seconds:true,supports_generate_audio_toggle:true};
 const valid={...original,api_protocol_config:enabled};
 for(const invalid of [
  {...valid,model_name:'wan3.0-video-other'}, {...valid,protocol_type:'secure_skill_video'},
  {...valid,api_endpoint:'https://example.invalid/wan'},
  {...valid,api_protocol_config:{...enabled,adapter_contract:'legacy'}},
 ]){
  assert.equal(capabilities(invalid).audio,false);
  assert.notEqual(capabilities(invalid).billsInputVideoSeconds,true);
  assert.equal(secureWanSourceBillingEnabled(invalid),false);
  assert.equal(checkDirect(invalid,source),null);
 }
 assert.equal(capabilities({...valid,api_protocol_config:{...enabled,supports_generate_audio_toggle:false}}).audio,false);
 assert.equal(capabilities({...original,protocol_type:'toapis_video'}).billsInputVideoSeconds,true);
 assert.equal(capabilities({...original,protocol_type:'secure_skill_doubao_seedance',api_protocol_config:{}}).audio,true);
 assert.equal(capabilities({...original,api_protocol_config:{...settings,bills_input_video_seconds:'true'}}).billsInputVideoSeconds,false);
 for(const model_name of ['wan3.0-video','wan3.0-video-prime']){
  for(const metered of [true,false]){
   const config={...original,model_name,api_protocol_config:{...settings,bills_input_video_seconds:metered}};
   const caps=capabilities(config);
   assert.equal(caps.audio,true);
   assert.equal(caps.billsInputVideoSeconds,metered);
   const pricing=commerceModelPricing('video',config,{publicPrice:config.price_per_use});
   assert.equal(pricing.billingUnit,'output_second');
   const model={...pricing,publicPrice:config.price_per_use,secondRates:commerceVideoSecondRates(config),capabilities:caps};
   assert.equal(checkDirect(config),null);
   const guard=checkDirect(config,source);
   if(metered){
    assert.equal(guard.error_code,'VIDEO_SOURCE_REQUIRES_COMMERCE_QUOTE');
    assert.match(guard.error,/带货创作/);
    assert.equal(guard.task_submitted,false);
    assert.equal(checkDirect(config,source,true).task_submitted,null);
    assert.match(checkDirect(config,source,true).error,/核对原单/);
   }else assert.equal(guard,null);
   for(const video of [true,false]){
    const input={kind:'video' as const,resolution:'1080p',duration:10,references:[],
      ...(video?{depthSnapshot:{prepared:{range:{start:0,end:10},clip:{durationSeconds:10,bytes:1000}}} as DepthSnapshot}:{})};
    const measured=await withVerifiedSourceSeconds(input,model);
    const total=metered&&video?20:10;
    assert.equal(billingQuantity(measured,model),total);
    const gross=resolveVideoCharge(config,input.resolution,total);
    assert.equal(quotePrice(measured,model),videoChargeInMinorUnits(gross.publicPrice)/100);
    assert.equal(quoteCost(measured,model),gross.costPrice);
    for(const generateAudio of [false,true]){
     const {params,cost}=await dispatch(config,{generateAudio,sourceBillingSeconds:measured.sourceBillingSeconds},video);
     assert.equal(cost,quoteCost(measured,model));
     const wire=secureSkillWan3DashscopeBody(config,params);
     assert.equal(wire.parameters.duration,10);
     assert.equal(wire.parameters.audio,generateAudio);
     assert.equal(wire.parameters.resolution,'1080P');
     assert.equal(wire.input.media?.length,video?2:1);
     assert.doesNotMatch(JSON.stringify(wire),/sourceBillingSeconds/);
    }
   }
  }
 }
 assert.equal(secureWanBillingSeconds(valid,10,true,8),18);
 assert.equal(secureWanBillingSeconds(valid,15,true,15),30);
 for(const sourceBillingSeconds of [undefined,null,0,8.5,'8',16,NaN]){
  await assert.rejects(()=>dispatch(valid,{sourceBillingSeconds},true),/BEFORE_DISPATCH/);
 }
 await assert.rejects(()=>dispatch(valid,{sourceBillingSeconds:8},false),/BEFORE_DISPATCH/);
 await assert.rejects(()=>dispatch(original,{sourceBillingSeconds:8},true),/BEFORE_DISPATCH/);
 await assert.rejects(()=>dispatch(valid,{generateAudio:'false'},false),/BEFORE_DISPATCH/);
 await assert.rejects(()=>dispatch(valid,{},false,'per_use'),/BEFORE_DISPATCH/);
 await assert.rejects(()=>dispatch({...valid,api_protocol_config:{...enabled,billing_unit:'per_use'}},{},false),/BEFORE_DISPATCH/);
 assert.throws(()=>secureWanBillingSeconds(valid,16,true,15),/BEFORE_DISPATCH/);
 assert.match(gateway,/\.\.\.inputVideoBillingCapability\(config\)/);
 assert.ok(direct.indexOf('VIDEO_SOURCE_REQUIRES_COMMERCE_QUOTE')<direct.indexOf('const workspaceBilling ='));
 console.log(JSON.stringify({passed:true,models:2,wireChecks:16,sourceSeconds:[0,8,10,15],directGuard:true,providerCalls:0,databaseWrites:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
