import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {isExplicitProviderRejection} from '../src/commerce/server/provider-failure-classification';

const file='src/commerce/server/jobs.ts';
const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
function declaration(name:string){
 const node=source.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);
 assert.ok(node,name);return node.getText(source);
}
// Exercise the actual dispatch catch as well as the polling path, without
// invoking any job creation, provider, file storage, or billing operation.
const run=declaration('runJobWithExecutionLease');
const acceptance=run.indexOf('await applyReceipt(value,receipt,executionPermit)');
assert.ok(acceptance>0);
const compiled=ts.transpileModule([
 declaration('publicJob').replace(/^export /,''),
 declaration('applyReceipt'),declaration('refreshJobWithExecutionLease'),
 'async function dispatch(value,receipt,executionPermit){const id=value.id,dispatched=true,billingCommitted=true;try{'+run.slice(acceptance),
 '({applyReceipt,dispatch,refreshJobWithExecutionLease,publicJob})',
].join('\n'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
type Job={
 id:string;owner:string;input:{kind:string};model:{id:string;source:string;kind:string};status:string;updatedAt:number;
 providerTaskId?:string;videoQuoteExceeded?:boolean;videoReceiptMismatch?:boolean;error?:string;
 billing?:{status:string;amount:number};configurationSnapshot?:{tokenCheckout:{maxChargeYuan:number}};
};
type Receipt={status:string;result?:Record<string,unknown>;error?:string};
type Permit={isCurrent:()=>boolean};
type Accept=(value:Job,receipt:Receipt,permit:Permit)=>Promise<void>;
const lease={isCurrent:()=>true};
const review=(taskId?:string):Receipt=>({status:'manual_reconciliation',error:'VIDEO_TOKEN_BILLING_REVIEW',
 result:{taskId,tokenBillingState:'quote_exceeded'}});
const success=(taskId?:string):Receipt=>({status:'success',result:{taskId,videoUrl:'https://example.invalid/clip',tokenChargeYuan:3}});
function fixture(token:boolean,bound=true){
 const job:Job={id:'original',owner:'local',status:'processing',updatedAt:0,input:{kind:'video'},model:{source:'main',kind:'video',id:'model'},
  ...(bound?{providerTaskId:'bound'}:{}),...(token?{configurationSnapshot:{tokenCheckout:{maxChargeYuan:6}}}:{billing:{status:'charged',amount:11.28}})};
 const saved:Job[]=[],polls:string[]=[],completions:Receipt['result'][]=[];
 let refunds=0,next:Receipt=review('foreign');
 const api=runInNewContext(compiled,{
  active:new Set(),job:()=>job,memberModelTitle:()=>'',canReviewImageDelivery:()=>false,
  isExplicitProviderRejection,ModelChangedBeforeDispatch:class extends Error{},
  gateway:async(request:{id:string;action:string})=>{polls.push(request.action+':'+request.id);return next;},
  persistJob:(value:Job)=>saved.push(structuredClone(value)),
  complete:async(_value:Job,result:Receipt['result'])=>{completions.push(result);},
  applyConfirmedFailureBilling:async()=>{refunds++;},failConfirmed:async()=>{refunds++;},
 }) as {applyReceipt:Accept;dispatch:Accept;publicJob:(value:Job)=>Job;
        refreshJobWithExecutionLease:(id:string,owner:string,rolling:undefined,permit:Permit)=>Promise<void>};
 return {job,saved,polls,completions,refunds:()=>refunds,publicJob:()=>api.publicJob(job),
  apply:(receipt:Receipt,permit=lease)=>api.applyReceipt(job,receipt,permit),
  dispatch:(receipt:Receipt)=>api.dispatch(job,receipt,lease),
  poll:(receipt:Receipt)=>{next=receipt;return api.refreshJobWithExecutionLease(job.id,job.owner,undefined,lease);}};
}

async function main(){
 let rejected=0;
 for(const token of [true,false])for(const entry of ['apply','dispatch','poll'] as const){
  for(const receipt of [review('foreign'),success('foreign'),{status:'failed',error:'UPSTREAM_BALANCE_EXHAUSTED',result:{taskId:'foreign'}}]){
   const f=fixture(token),original=structuredClone(f.job);
   await f[entry](receipt);
   assert.equal(f.job.status,'unknown');assert.equal(f.job.providerTaskId,'bound');
   assert.equal(f.job.videoReceiptMismatch,true);assert.equal(f.job.videoQuoteExceeded,undefined);
   assert.equal(f.saved.length,1);assert.deepEqual(f.saved[0],f.job);
   assert.deepEqual(f.job.billing,original.billing);assert.deepEqual(f.job.configurationSnapshot,original.configurationSnapshot);
   assert.match(f.publicJob().error||'',/回执与原任务不一致.*待核对/);
   assert.doesNotMatch(JSON.stringify(f.publicJob()),/videoReceiptMismatch|foreign|example\.invalid|UPSTREAM_BALANCE_EXHAUSTED/);
   assert.equal(isExplicitProviderRejection(f.job.error),false);
   // Another conflict or a response with the ID removed must not clear review.
   await f.poll(receipt);await f.poll(success());await f.poll({status:'failed'});
   assert.ok(f.polls.every(item=>item==='poll:original'));assert.ok(f.polls.length>=3);
   assert.equal(f.saved.length,1);assert.equal(f.completions.length,0);assert.equal(f.refunds(),0);
   await f.poll(success('bound'));
   assert.equal(f.job.videoReceiptMismatch,undefined);
   assert.equal(f.completions.length,1);assert.equal(f.completions[0]?.taskId,'bound');
   assert.equal(f.refunds(),0);rejected++;
  }
 }
 for(const bound of [true,false]){
  const f=fixture(true,bound);await f.apply(review('bound'));
  assert.equal(f.job.providerTaskId,'bound');assert.equal(f.job.videoQuoteExceeded,true);
  assert.equal(f.job.videoReceiptMismatch,undefined);assert.equal(f.job.billing,undefined);
 }
 const first=fixture(false,false);await first.apply({status:'processing',result:{taskId:123}});
 assert.equal(first.job.providerTaskId,'123');await first.apply(success('123'));assert.equal(first.completions.length,1);
 const noId=fixture(true,false);await noId.apply(review());assert.equal(noId.job.videoQuoteExceeded,undefined);
 const expired=fixture(false),prior=structuredClone(expired.job);
 await expired.apply(success('foreign'),{isCurrent:()=>false});
 assert.deepEqual(expired.job,prior);assert.equal(expired.saved.length,0);
 const image=fixture(false);image.job.input.kind='image';await image.apply(success('image-id'));
 assert.equal(image.job.providerTaskId,'image-id');assert.equal(image.completions.length,1);
 const failed=fixture(false);await failed.apply({status:'failed',result:{taskId:'bound'}});
 assert.equal(failed.refunds(),1);assert.equal(failed.job.status,'failed');
 console.log(JSON.stringify({passed:true,rejected,firstReceipt:true,matchingRecovery:true,expiredLease:true,network:0,businessWrites:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
