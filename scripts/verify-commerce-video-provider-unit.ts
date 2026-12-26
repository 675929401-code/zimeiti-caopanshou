import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {commerceModelPricing,commerceVideoSecondRates} from '../src/commerce/server/main-site-model-pricing';
import {modelIdentity} from '../src/commerce/server/model-identity';
import {commerceVideoBillingIssue,selectPrequoteModel,standardVideoModelReadiness} from '../src/commerce/server/prequote-model-selection';
import * as billing from '../src/commerce/server/billing';
import type {Model} from '../src/commerce/server/models';

function js(text:string){
  return ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
}
function part(text:string,from:string,to:string){
  const start=text.indexOf(from),end=text.indexOf(to,start);
  assert.ok(start>=0&&end>start,from);
  return text.slice(start,end);
}

const gateway=readFileSync('src/app/api/commerce-model-gateway/route.ts','utf8');
const project=runInNewContext(js(part(gateway,'function pricingSnapshot(', 'function supportsCommerceGenerateAudioToggle(')+'\npricingSnapshot;'),{
  commerceModelPricing,commerceVideoSecondRates,createHash:crypto.createHash,stable:(v:unknown)=>v,
  stripClientActivationGate:structuredClone,credentialHash:()=>'',commerceCanary:()=>1,isSecureSkillWan3Dashscope:()=>false,
  isCommerceNativeVideoTokenModel:()=>false,
});
function fixture(providerUnit?:string,unit='output_second',rootUnit?:string):Model{
  const raw={id:'fixture',model_name:'omni',protocol_type:'secure_skill_flow_jobs',cost_price:.12,
    billing_mode:'per_use',provider_billing_unit:rootUnit,api_protocol_config:{provider_channel:'secure-skill:14',
      billing_unit:unit,provider_billing_unit:providerUnit}};
  const entry={publicPrice:.2,capabilities:{available:true,executionSupported:true,nativeDurations:[10]}};
  return {...entry,...project('video',raw,entry),id:'fixture',kind:'video',source:'main',displayName:'fixture',
    modelName:raw.model_name,internalModelId:'fixture'};
}
const valid=fixture('output_second');
const mixed=fixture('per_request');
const route={id:'video.generate',kind:'video' as const,revision:1,modelId:valid.id,selection:'user-selection' as const};
const select=(model:Model)=>selectPrequoteModel(route,[model],{requireStandardVideoCatalog:true});
for(const row of [valid,fixture(),fixture('per_second')]){
  assert.equal(commerceVideoBillingIssue(row),'');
  assert.equal(select(row).model.id,row.id);
}
const old={...mixed};
delete old.providerBillingUnit;
assert.equal(modelIdentity(mixed),modelIdentity(old));
assert.equal(mixed.billingUnit,'output_second');
assert.equal(standardVideoModelReadiness(mixed,true).ready,true);
assert.equal(billing.quotePrice({kind:'video',duration:10},mixed),2);
assert.equal(billing.quotePrice({kind:'video',duration:10},fixture(undefined,'per_use')),.2);
assert.equal(commerceVideoBillingIssue({...mixed,kind:'agent'}),'');
assert.equal(commerceVideoBillingIssue({...mixed,kind:'image'}),'');
const disallowed=[mixed,fixture('per_use'),fixture(' PER-REQUEST '),fixture('per_call'),
  fixture('per_task'),fixture(undefined,'output_second','per_use'),fixture(undefined,'per_use'),fixture('token')];
for(const row of disallowed){
  assert.match(commerceVideoBillingIssue(row),/按次|Token/u);
  assert.throws(()=>select(row),/按次|Token/u);
}

// Exercise the job transaction's actual replay and admission branch without creating an order.
const jobs=readFileSync('src/commerce/server/jobs.ts','utf8');
const branch=part(jobs,'const id=crypto.randomUUID();const fingerprintInput=', 'claimAssist(owner,input,id,model)');
const gate=js('(function(){'+branch+'return "new";})()');
function submit(model:Model,existing=false,rollingChild=false){
  return runInNewContext(gate,{crypto,createHash:crypto.createHash,model,adminCanary:true,owner:'fixture',
    input:{kind:'video',requestId:'same',rollingChild},claim:()=>({created:!existing,id:'old'}),job:()=> 'existing',
    quoteBinding:undefined,quotedModelSelection:undefined,commerceVideoBillingIssue});
}
for(const row of disallowed){
  assert.throws(()=>submit(row),/按次|Token/u);
  assert.equal(submit(row,true),'existing');
  assert.equal(submit(row,false,true),'new');
}
assert.equal(submit(valid),'new');

// Run real test-model quotes and confirmations against an in-memory store and no transport.
async function verify(){
  let selected=valid,submissions=0,original:{id:string}|undefined;
  const quotes=new Map<string,unknown>();
  const mock:Record<string,unknown>={
    'node:crypto':crypto,'./prequote-model-selection':{commerceVideoBillingIssue},
    './models':{selectedModel:async()=>selected},'./billing':billing,
    './model-canary-recovery':{originalCanary:()=>original},
    './video-reference-dimensions':{validateVideoReferenceDimensions:async()=>{}},
    '../shared/video-generation-capabilities':{commerceVideoSupportsAudioToggle:()=>false,assertCommerceVideoAudioSetting:()=>{}},
    './video-source-billing':{withVerifiedSourceSeconds:(input:unknown)=>input},
    './jobs':{createJob:async()=>{submissions++;return {id:'submitted'};},runJob:async()=>{}},
    './store':{get:(_:string,id:string)=>quotes.get(id),put:(_:string,id:string,_owner:string,q:unknown)=>quotes.set(id,q),transaction:(f:()=>unknown)=>f()},
    './configuration-platform':{stableJson:JSON.stringify},
  };
  const actions={} as typeof import('../src/commerce/server/model-canary');
  runInNewContext(js(readFileSync('src/commerce/server/model-canary.ts','utf8')),{exports:actions,require:(id:string)=>mock[id]||{}});
  const quote=()=>actions.createModelCanaryQuote('actor','owner',{kind:'video',modelId:selected.id,duration:10});
  const allowed=await quote();
  assert.equal(allowed.quantity,10);
  assert.equal(allowed.ordinaryUserPrice,2);
  const confirm=()=>actions.confirmModelCanaryQuote('actor','owner',allowed.id,allowed.inputFingerprint);
  for(const rejected of disallowed){
    selected=rejected;
    await assert.rejects(quote(),/按次|Token/u);
    await assert.rejects(confirm(),/按次|Token/u);
  }
  assert.equal(quotes.size,1);
  assert.equal(submissions,0);
  selected=valid;
  assert.equal((await confirm()).job.id,'submitted');
  original={id:'submitted'};
  selected=mixed;
  assert.equal((await confirm()).job.id,'submitted');
  assert.equal(submissions,1);
  console.log('PASS provider unit, legacy prices and identity, ordinary and test quotes, new submission gates, original-order recovery. In memory only.');
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
