import * as depthDirection from '../src/commerce/shared/depth-direction';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as schema from '../src/commerce/server/depth-video-clone-schema';
import * as mentions from '../src/commerce/server/depth-reference-mentions';
import * as timing from '../src/commerce/shared/depth-shot-timing';
import type {ReferenceBreakdown,ReferenceEvidenceSummary} from '../src/commerce/server/reference-video-schema';
import type {DepthQuote} from '../src/commerce/server/depth-video-clone-claim';
import type {JobInput} from '../src/commerce/server/jobs';
import type {Model} from '../src/commerce/server/models';

const owner='user',src:string=crypto.randomUUID(),photo=crypto.randomUUID(),sha='a'.repeat(64);
const evidence:ReferenceEvidenceSummary={id:'evidence',version:'v1',assetId:src,sha256:sha,durationSeconds:10,fps:24,
 frames:[{id:'f1',timeSeconds:2.5}],hasAudioTrack:true,blackTail:false};
const breakdown:ReferenceBreakdown={sourceDurationSeconds:10,shootingMethod:null,contentType:null,script:'原商品原话',
 shots:[{start:0,end:10,frameIds:['f1'],visualText:'旧品牌',action:'握住',camera:'特写',transition:'',
  staging:{camera:'fixed',beats:[{frameId:'f1',action:'grasp'}]}}],
 audio:{track:'present',speech:'unknown',music:'unknown'},uncertainties:[]};
const linked={id:'analysis',owner,referenceVideo:{assetId:src,sha256:sha},breakdownJobId:'job',breakdown,
 preparation:{status:'succeeded',evidence}};
const table={projectId:linked.id,jobId:linked.breakdownJobId,seconds:10,text:timing.buildShotTiming(breakdown,evidence,10)};
assert.match(table.text,/2\.5秒/);assert.doesNotMatch(table.text,/原商品原话|旧品牌/);
const config:schema.DepthConfig={...schema.defaultDepthConfig,modelId:'model',duration:10,remixMethod:'shots'};
const applied={...config,shotTiming:table};
for(const bad of [{remixMethod:undefined},{remixMethod:'original'},{remixMethod:undefined,elementMode:true},
 {duration:8},{shotTiming:{...table,text:''}},{shotTiming:{...table,text:'字'.repeat(1601)}},{shotTiming:{...table,jobId:' '}}])
 assert.throws(()=>schema.depthConfig({...applied,...bad}),/时间表/);
const prepared={id:'clip',source:{assetId:src,sha256:sha,width:720,height:1280,durationSeconds:10},
 range:{mode:'leading',start:0,end:10},clip:{sha256:'clip'}};
const original={id:'session',owner,revision:1,history:[],sourceAssetId:src,sourceSha256:sha,sourceSnapshot:prepared.source,
 references:[{id:photo,slot:'product'}],preparation:{status:'succeeded',result:prepared},config};
const model:Model={id:'model',kind:'video',source:'main',modelName:'wan3.0-video',displayName:'demo',billingUnit:'output_second',
 publicPrice:.2,costPrice:.1,configHash:sha,internalModelId:'model',capabilities:{supportsGenerateAudioToggle:true,
 supportsImageInput:true,supportsSourceVideoInput:true,nativeDurations:[10],maxReferenceImages:1}};
let current=structuredClone(original) as unknown as schema.DepthSession;
let assist=structuredClone(linked),quote:DepthQuote|undefined,changeDuringQuote=false,orders=0;
const modules:Record<string,unknown>={
 'depth-direction':depthDirection,
 'node:crypto':crypto,'depth-shot-timing':timing,'depth-video-clone-schema':schema,'depth-reference-mentions':mentions,
 store:{transaction:(fn:()=>unknown)=>fn(),get:(bucket:string,id:string,who:string)=>{
   const row=bucket==='depth-video-clones'?current:bucket==='prompt-assists'?assist:quote;
   return row?.id===id&&row.owner===who?structuredClone(row):undefined;
 },put:(bucket:string,_id:string,who:string,value:unknown)=>{
   assert.equal(who,owner);
   if(bucket==='depth-video-clones')current=structuredClone(value) as schema.DepthSession;
   else{assert.equal(bucket,'depth-video-quotes');quote=structuredClone(value) as DepthQuote;}
 }},
 assets:{readAsset:(id:string)=>({id,type:id===photo?'image/jpeg':'video/mp4',sha256:sha})},
 'depth-video-preprocess':{readDepthPrepared:()=>prepared,depthOwnedBytes:()=>({asset:{name:'photo',type:'image/jpeg',sha256:'img',size:10}}),
  prepareDepthPublicInputs:()=>{}},
 'operation-routing':{operationFor:()=>({id:'route',promptId:'prompt'}),resolveOperation:()=>({modelId:model.id})},
 'configuration-platform':{primePublishedCommerceConfiguration:()=>{},assertPublishedCommercePaidJobsReady:()=>{},
  currentPublishedCommerceConfiguration:()=>undefined,stableJson:JSON.stringify},
 models:{selectedModel:()=>model},prompts:{template:()=>({id:'prompt'})},'model-identity':{modelIdentity:()=>sha},
 'video-funding-health':{videoFundingHealth:()=>()=>false},'prequote-model-selection':{commerceVideoBillingIssue:()=>undefined},
 'video-source-billing':{withVerifiedSourceSeconds:(input:JobInput)=>input},'depth-video-token':{depthTokenCheckout:()=>undefined},
 'video-picker-catalog':{memberModelTitle:()=>model.displayName},'main-site-model-pricing':{commerceUnitRate:()=>.2},
 billing:{quoteCost:()=>1,quotePrice:()=>2},
 'video-quote-funding':{checkVideoQuoteFunding:()=>{if(changeDuringQuote)assist.breakdownJobId='new-job';}},
 jobs:{createJob:(who:string,input:JobInput)=>{
  claim.claimDepthClone(who,input,'order',model);orders++;return {id:'order'};
 },job:()=>({configurationSnapshot:{quoteId:quote?.id,inputFingerprint:quote?.inputFingerprint,clientRequestId:quote?.input.requestId}})}
};
function isolated<T>(name:string){
 const code=readFileSync('src/commerce/server/'+name+'.ts','utf8');
 const output={} as T;
 runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
  {exports:output,crypto,structuredClone,process:{env:{}},require:(path:string)=>modules[path.split('/').at(-1)!]||{}});
 return output;
}
const claim=isolated<typeof import('../src/commerce/server/depth-video-clone-claim')>('depth-video-clone-claim');
modules['depth-video-clone-claim']=claim;
const service=isolated<typeof import('../src/commerce/server/depth-video-clones')>('depth-video-clones');
const edit=(draft:schema.DepthConfig)=>service.editDepthClone(owner,current.id,current.revision,{config:draft});
const price=()=>service.quoteDepthClone(owner,current.id,current.revision);
async function verify(){
 await price();assert.equal(JSON.parse(quote!.input.prompt).shotTiming,undefined);
 for(const invalid of [{owner:'other'},{referenceVideo:{assetId:'other',sha256:sha}},{referenceVideo:{assetId:src,sha256:'other'}},
  {breakdownJobId:'other'}, {breakdown:{...breakdown,shots:[]}}, {preparation:{status:'failed',evidence}},
  {preparation:{status:'succeeded',evidence:{...evidence,frames:[]}}},{preparation:{status:'succeeded',evidence:{...evidence,sha256:'other'}}}]){
  assist={...structuredClone(linked),...invalid};assert.throws(()=>edit(applied),/分镜/);
 }
 assist=structuredClone(linked);
 assert.throws(()=>edit({...applied,shotTiming:{...table,text:table.text+' '}}),/时间表/);
 assert.deepEqual(edit(applied).config.shotTiming,table);
 assert.equal(edit({...applied,duration:8}).config.shotTiming,undefined);
 current=structuredClone(original) as unknown as schema.DepthSession;edit(applied);
 assert.equal(service.editDepthClone(owner,current.id,current.revision,{sourceAssetId:crypto.randomUUID()}).config.shotTiming,undefined);
 current=structuredClone(original) as unknown as schema.DepthSession;edit(applied);
 assist.breakdownJobId='other';await assert.rejects(price(),/分镜/);
 assert.equal(edit(config).config.shotTiming,undefined,'cancellation stays available with stale analysis');
 assist=structuredClone(linked);edit(applied);
 changeDuringQuote=true;await assert.rejects(price(),/分镜/);changeDuringQuote=false;
 assist=structuredClone(linked);const result=await price();const input=quote!.input;
 assert.equal(JSON.parse(input.prompt).shotTiming,table.text);
 assert.equal(input.depthSnapshot!.config.shotTiming?.text,table.text);
 const confirm=()=>service.confirmDepthClone(owner,result.id);
 assist.preparation.evidence.frames[0].timeSeconds=3;await assert.rejects(confirm(),/时间表/);
 assist=structuredClone(linked);current.config=config;await assert.rejects(confirm(),/时间表/);
 assert.equal(orders,0);current.config=applied;
 const accepted=await confirm();assert.equal(accepted.jobId,'order');assert.equal(orders,1);
 const frozen=JSON.stringify(quote);
 assist.owner='other';claim.verifyDepthDispatch(owner,input,model);
 assert.equal((await confirm()).jobId,accepted.jobId);assert.equal(orders,1);assert.equal(JSON.stringify(quote),frozen);
 console.log('PASS 分镜时间表可选、归属/原片/证据/拆解绑定、逐字重建、换片改时取消、报价竞态、确认与旧单冻结。无网络或业务写入。');
}
void verify();
