import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import * as contract from '../src/lib/toapis-video-contract';
import {pollVideoTask,submitVideoTask,type VideoGenerateParams,type VideoModelConfig} from '../src/lib/video-adapter';
import {completeModelExchangeConnection,parseModelExchangeRow,portableExchangeRow} from '../src/lib/model-exchange';
import {getVideoBillingUnit,resolveVideoCharge} from '../src/lib/video-model-capabilities';
import {commerceVideoSecondRates} from '../src/commerce/server/main-site-model-pricing';
import {billingQuantity,quoteCost,quotePrice} from '../src/commerce/server/billing';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {checkedVideoSeconds,withVerifiedSourceSeconds} from '../src/commerce/server/video-source-billing';
import type {DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';

const gateway=readFileSync('src/app/api/commerce-model-gateway/route.ts','utf8');
const direct=readFileSync('src/app/api/video/generate/route.ts','utf8');
function part(s:string,start:string,end:string){
 const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a,start);return s.slice(a,b);
}
const compile=(s:string)=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const catalog=compile(part(gateway,'function supportsCommerceGenerateAudioToggle(','export async function GET(')
 +';({audio:supportsCommerceGenerateAudioToggle(config),...inputVideoBillingCapability(config)})');
const preflight=compile('(async()=>{'+part(gateway,'const explicitFrames=input.videoFrameMode','if (useVideoWallet && !tokenOwner)')+';return params;})()');
const mainGuard=compile('(()=>{'+part(direct,'const selectedProtocolConfig = selectedModel.api_protocol_config','const operatorAdmission = videoOperatorSubmissionAdmission')+';return null;})()');
const {TOAPIS_VIDEO_ENDPOINT,TOAPIS_HAPPYWAN_CONTRACT,toApisVideoBody,isToApisHappyWan,toApisWanBillingSeconds}=contract;
const source='https://example.invalid/input.mp4',photo='https://example.invalid/photo.png',voice='https://example.invalid/voice.mp3';
const params={duration:10,prompt:'商品展示',aspectRatio:'9:16',resolutionTier:'720p'};
const rates={happywan:{'480p':.04,'720p':.08,'1080p':.16},'happywan-prime':{'480p':.0612,'720p':.126,'1080p':.252,'4k':.459}};
function fixture(model_name:keyof typeof rates){
 const prices=Object.entries(rates[model_name]);
 const settings={adapter_contract:TOAPIS_HAPPYWAN_CONTRACT,price_cny_per_usd:7,billing_unit:'output_second' as const,
   supports_source_video:true,supports_source_video_input:true,bills_input_video_seconds:true,supports_audio_input:true,supports_generate_audio_toggle:true,
   max_reference_videos:1,max_reference_images:15,max_reference_audios:3,max_reference_files:15,
   duration_options:Array.from({length:44},(_,i)=>i+2),resolution_options:Object.keys(rates[model_name]),default_resolution:'720p',
   aspect_ratios:['1:1','9:16','16:9'],resolution_prices:Object.fromEntries(prices.map(([k,p])=>[k,p*7*1.2])),
   resolution_cost_prices:Object.fromEntries(prices.map(([k,p])=>[k,p*7]))};
 return {id:'toapis-'+model_name,name:model_name,provider:'toapis',api_endpoint:TOAPIS_VIDEO_ENDPOINT,protocol_type:'toapis_video',
   model_name,api_key:'offline',api_key_configured:true,duration_seconds:10,supports_image_input:true,price_per_use:.9,cost_price:.7,
   api_protocol_config:settings};
}
const decode=(config:VideoModelConfig)=>runInNewContext(catalog,{...contract,config}) as Record<string,unknown>;
async function precheck(config:VideoModelConfig,resolution:string,hasVideo:boolean,sourceBillingSeconds?:unknown,unit='output_second'){
 let cost=NaN;
 const checked=await runInNewContext(preflight,{...contract,config,caps:{},images:[photo],videos:hasVideo?[source]:[],audios:[voice],
  input:{duration:10,id:'fixture',prompt:params.prompt,resolution,generateAudio:false,sourceBillingSeconds},
  model:{...config,_commerceSnapshot:{billingUnit:unit}},getVideoBillingUnit,commerceVideoParameters,resolveVideoCharge,
  toApisVideoBalanceInsufficient:async(_config:unknown,c:number)=>{cost=c;return false;},
 }) as VideoGenerateParams;
 return {cost,checked};
}
// Run the actual quote-time decoder arguments with in-memory audio, never a workspace asset.
async function audioChecks(){
 const sourceText=readFileSync('src/commerce/server/video-source-billing.ts','utf8');
 const runtime={} as typeof import('../src/commerce/server/video-source-billing');
 const rows=new Map<string,{id:string;type:string;sha256:string;owner:string;size:number;data:Buffer}>();
 const audio=(seconds:number,type='audio/wav')=>{
  const id=String(rows.size+1),rate=8000,n=rate*2*seconds;
  let data:Buffer=Buffer.alloc(44+n);
  data.write('RIFF');data.writeUInt32LE(n+36,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
  data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(n,40);
  if(type==='audio/mpeg'){
   const converted=spawnSync(ffmpeg!,['-v','error','-f','wav','-i','pipe:0','-f','mp3','pipe:1'],{windowsHide:true,input:data});
   assert.equal(converted.status,0);data=converted.stdout;
  }
  const row={id,type,owner:'owner',sha256:'digest',size:data.length,data};
  rows.set(id,row);return row;
 };
 runInNewContext(compile(sourceText),{exports:runtime,require:(id:string)=>{
  if(id==='node:path')return {default:path};
  if(id==='./store')return {runtimeDir:()=>'/isolated'};
  if(id.includes('video-secure-skill-wan3-dashscope'))return {};
  if(id==='./depth-video-preprocess')return {depthOwnedBytes:async(owner:string,key:string,hash:string)=>{
    const asset=rows.get(key);assert.equal(owner,asset?.owner);assert.equal(hash,asset?.sha256);return {asset};
  }};
  assert.equal(id,'./media-tools');
  return {runFFmpeg:async(args:string[],_timeout:number,_tail:number,_cwd:unknown,pcm:{chunks:Buffer[]})=>{
   const file=args.indexOf('-i')+1,input=rows.get(path.basename(args[file]))!.data;
   args[file]='pipe:0';
   const result=spawnSync(ffmpeg!,args,{input,windowsHide:true,timeout:10_000});
   assert.equal(result.status,0,result.stderr?.toString());pcm.chunks.push(result.stdout);
  }};
 }});
 const model={billingUnit:'output_second',capabilities:{billsInputVideoSeconds:true,happyWanReference:true}};
 const run=(...refs:ReturnType<typeof audio>[])=>runtime.withVerifiedSourceSeconds({kind:'video',duration:10},model,refs);
 await run(audio(2),audio(43));await run(audio(45));await run(audio(3,'audio/mpeg'));
 await assert.rejects(run(audio(1)),/2–45/);await assert.rejects(run(audio(46)),/2–45/);
 await assert.rejects(run(audio(30),audio(16)),/合计/);
 await assert.rejects(run({...audio(2),size:15*1024*1024+1}),/15 MB/);
 await assert.rejects(run(audio(2,'audio/ogg')),/MP3/);
 await assert.rejects(run({...audio(2),owner:''}),/未就绪/);
 const depth={kind:'video',duration:10,depthSnapshot:{references:[{...audio(3),slot:'voice'}]} as unknown as DepthSnapshot};
 await runtime.withVerifiedSourceSeconds(depth,model,undefined,'owner');
 await assert.rejects(runtime.withVerifiedSourceSeconds(depth,model),/未就绪/);
 await runtime.withVerifiedSourceSeconds({kind:'video',duration:10},{...model,capabilities:{billsInputVideoSeconds:true}},[audio(1)]);
}
async function main(){
 await audioChecks();
 const original=globalThis.fetch;
 let posts=0,polls=0,model='',tiers=0;
 globalThis.fetch=async(url,init)=>{
  if(init?.method==='POST'){
   assert.equal(String(url),TOAPIS_VIDEO_ENDPOINT);
   const body=JSON.parse(String(init.body));model=body.model;
   assert.equal(body.reference_task_type,'reference');assert.equal(body.audio,false);assert.equal(body.duration,10);
   assert.equal(body.video_with_roles[0].url,source);assert.ok(body.client_business_id);
   posts++;return Response.json({id:'tsk_vid_test',model,status:'queued'});
  }
  assert.equal(String(url),TOAPIS_VIDEO_ENDPOINT+'/tsk_vid_test');polls++;
  return Response.json({id:'tsk_vid_test',model,status:'completed',result:{data:[{url:'https://example.invalid/out.mp4'}]}});
 };
 try{
  for(const name of ['happywan','happywan-prime'] as const){
   const config=fixture(name),p=config.api_protocol_config,factor=name==='happywan'?1:.6;
   const caps=decode(config);
   assert.equal(caps.billsInputVideoSeconds,true);assert.equal(caps.inputVideoPriceFactor,factor);
   assert.equal(caps.happyWanReference,true);assert.equal(caps.audio,true);
   const portable=portableExchangeRow('video',config);assert.ok(portable);assert.doesNotMatch(JSON.stringify(portable),/offline/);
   const connection={endpoint:config.api_endpoint,protocol:config.protocol_type,provider:'toapis',config:p};
   assert.ok(isToApisHappyWan(completeModelExchangeConnection(parseModelExchangeRow(portable),connection)));
   for(const patch of [{api_endpoint:TOAPIS_VIDEO_ENDPOINT+'/'},{protocol_type:'other'},{provider:'other'},
     {api_protocol_config:{...p,adapter_contract:'other'}},{api_protocol_config:{...p,billing_unit:'per_use'}},
     {api_protocol_config:{...p,bills_input_video_seconds:false}},{api_protocol_config:{...p,price_cny_per_usd:0}}]){
     const broken={...config,...patch};
     assert.equal(isToApisHappyWan(broken),false);
     assert.throws(()=>toApisVideoBody(broken as VideoModelConfig,params,'bad'));
   }
   const directCheck=(clip?:string)=>runInNewContext(mainGuard,{selectedModel:config,source_video_url:clip,
     hasPriorWorkspaceRequest:false,NextResponse:{json:(body:unknown)=>body}});
   assert.equal(directCheck(source).error_code,'VIDEO_SOURCE_REQUIRES_COMMERCE_QUOTE');
   assert.equal(directCheck(),null);
   const snapshot={billingUnit:'output_second' as const,modelName:name,capabilities:caps,
     costPrice:config.cost_price,publicPrice:config.price_per_use,secondRates:commerceVideoSecondRates(config)};
   const clip=(duration:number)=>({kind:'video' as const,duration,depthSnapshot:{prepared:{
     range:{start:0,end:duration},clip:{durationSeconds:duration,bytes:1024}}} as DepthSnapshot});
   const long=await withVerifiedSourceSeconds(clip(45),snapshot);
   assert.equal(long.sourceBillingSeconds,45);assert.equal(billingQuantity(long,snapshot),45+45*factor);
   await assert.rejects(()=>withVerifiedSourceSeconds(clip(46),snapshot));
   await assert.rejects(()=>withVerifiedSourceSeconds({...clip(45),sourceBillingSeconds:1},snapshot));
   assert.equal(checkedVideoSeconds(8.04166,45,true),8);
   assert.throws(()=>checkedVideoSeconds(1.5,10,true));assert.throws(()=>checkedVideoSeconds(45.3,10,true));
   assert.throws(()=>billingQuantity(long,{...snapshot,capabilities:{...caps,inputVideoPriceFactor:.1}}));
   for(const [resolution,rate] of Object.entries(rates[name])){
    for(const seconds of [undefined,8,45]){
     const hasVideo=seconds!==undefined;
     const input={...clip(10),resolution,sourceBillingSeconds:seconds};
     const quantity=10+(seconds||0)*factor,expectedCost=Math.round(rate*7*quantity*10000)/10000;
     assert.equal(billingQuantity(input,snapshot),quantity);
     assert.equal(quotePrice(input,snapshot),Math.round(rate*7*quantity*1.2*100)/100);
     assert.equal(quoteCost(input,snapshot),expectedCost);
     const {checked,cost}=await precheck(config,resolution,hasVideo,seconds);
     assert.equal(cost,expectedCost);assert.equal(checked.sourceBillingSeconds,seconds);
     const body=toApisVideoBody(config,checked,'order');
     assert.equal(body.duration,10);assert.equal(body.ratio,'9:16');assert.equal(body.audio,false);
     assert.equal(body.resolution,resolution==='4k'?'4K':resolution);
     assert.equal(body.dynamic_range,name==='happywan-prime'?'sdr':undefined);
     assert.equal(body.reference_task_type,'reference');assert.deepEqual(body.reference_images,[photo]);
     assert.deepEqual(body.audio_with_roles,[{url:voice,role:'reference_audio'}]);
     assert.deepEqual(body.video_with_roles,hasVideo?[{url:source,role:'reference_video'}]:undefined);
     assert.doesNotMatch(JSON.stringify(body),/sourceBillingSeconds|inputVideoPriceFactor|video_list|aspect_ratio/);tiers++;
    }
   }
   for(const bad of [undefined,1,2.1,46,'8',null]){
    await assert.rejects(()=>precheck(config,'720p',true,bad),/BEFORE_DISPATCH/);
   }
   await assert.rejects(()=>precheck(config,'720p',false,8),/BEFORE_DISPATCH/);
   await assert.rejects(()=>precheck(config,'720p',true,8,'token'),/BEFORE_DISPATCH/);
   const wire=(overrides:Partial<VideoGenerateParams>)=>toApisVideoBody(config,{...params,...overrides},'order');
   assert.equal(wire({duration:2}).reference_task_type,'auto');
   assert.equal(wire({duration:45,generateAudio:true}).audio,true);
   assert.equal(wire({audioUrls:[voice]}).reference_task_type,'reference');
   assert.deepEqual(wire({lastFrameUrl:photo}).image_with_roles,[{url:photo,role:'last_frame'}]);
   for(const bad of [{duration:-1},{duration:46},{duration:4.5},{imageUrl:photo,audioUrls:[voice]},
     {imageUrls:['data:image/png;base64,local']},{audioUrls:Array.from({length:4},(_,i)=>voice+i)},
     {imageUrls:Array.from({length:15},(_,i)=>photo+i),audioUrls:[voice]},{prompt:'x'.repeat(25001)}])assert.throws(()=>wire(bad));
   if(name==='happywan')assert.throws(()=>wire({resolutionTier:'4k'}));
   assert.throws(()=>toApisWanBillingSeconds(name,10,true,undefined));
   const {checked}=await precheck(config,'720p',true,8);
   const submitted=await submitVideoTask(config,checked);
   assert.equal(submitted.status,'queued');
   const result=await pollVideoTask(config,submitted.taskId);assert.equal(result.status,'success');
  }
  assert.equal(posts,2);assert.equal(polls,2);assert.equal(tiers,21);
  console.log({pass:true,audioDecoder:true,priceChecks:tiers,mockedSubmits:posts,mockedPolls:polls,providerCalls:0,databaseWrites:0});
 }finally{globalThis.fetch=original;}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
