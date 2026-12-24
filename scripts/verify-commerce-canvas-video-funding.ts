import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import crypto from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const file='src/commerce/server/workflows.ts';
const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
const names=['canvasVideoFunding','quoteCanvasWorkflow','confirmCanvasWorkflow','prepareWorkflowRetry','quoteWorkflowRetry','confirmWorkflowRetry'];
const code=ts.transpileModule([...names.map(name=>{
 const node=source.statements.find(item=>ts.isFunctionDeclaration(item)&&item.name?.text===name);
 assert(node,name);return node.getText(source).replace(/^export /,'');
}),'({'+names.join(',')+'})'].join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
type Model={id:string;configHash:string;kind:string;source:string;provider:string;billingUnit:string;wan:boolean;protocol?:string};
type Draft={id:string;modelId:string;kind:string;duration:number};
type Quote={id:string;workflowId?:string;status:string;clientRequestId?:string;expiresAt:number};
const model:Model={id:'wan',configHash:'a',kind:'video',source:'main',provider:'toapis',billingUnit:'output_second',wan:true};
const owner='member',request=crypto.randomUUID();
const nodes=[5,10].map((duration,index)=>({id:'n'+index,data:{id:'n'+index,kind:'video',modelId:model.id,label:'clip',duration}}));
const steps=Object.fromEntries(nodes.map(n=>[n.id,{requestId:crypto.randomUUID(),status:'failed',billingRelease:{}}]));
const canvas={nodes,edges:[],steps,graphFingerprint:'g'};
const blocked={...canvas,canvasId:'canvas',id:'w',status:'blocked'};
let low=true,receipt='',charges=0,writes=0,probes:number[]=[],last:Quote|undefined;
const noop=()=>{};
const draft=(node:typeof nodes[number])=>node.data;
const context={
 crypto,process:{env:{}},readMaterializedCanvasCertification:noop,workflows:()=>[],prepareWorkflow:()=>canvas,
 primePublishedCommerceConfiguration:noop,assertPublishedCommercePaidJobsReady:noop,currentPublishedCommerceConfiguration:noop,
 canvasQuoteInput:(_owner:string,n:typeof nodes[number])=>({draft:draft(n),assets:[],referenceCount:0,pendingReferenceCount:0}),
 canvasOperation:(d:Draft)=>({id:'video.generate',modelId:d.modelId}),selectedModel:()=>model,verifyCanvasModel:()=>true,
 validateCanvasJob:noop,pricedWorkflowInput:(_o:string,d:Draft)=>d,billingQuantity:(d:Draft)=>d.duration,
 quoteCost:(d:Draft)=>Math.round(d.duration*.7203*10000)/10000,quotePrice:(d:Draft)=>d.duration,
 commerceUnitRate:(_d:Draft,_m:Model,mode:string)=>mode==='cost'?.7203:1,memberModelTitle:()=>'',fixedQuoteUnit:()=>model.billingUnit,
 isWanInputMetered:(m:Model)=>m.wan,publicCanvasQuote:(q:Quote)=>q,publicWorkflowRetryQuote:(q:Quote)=>q,
 get:((bucket:string)=>bucket==='workflows'?blocked:last),put:(_bucket:string,_id:string,_owner:string,q:Quote)=>{writes++;last=q;},
 transaction:()=>assert.fail('unexpected transaction'),getAggregateBillingState:()=>receipt?{status:receipt}:undefined,
 checkVideoQuoteFunding:async(_m:Model,cost:number)=>{probes.push(cost);if(low)throw Error('额度不足');},
 chargeAggregateQuoteAtConfirm:async()=>{charges++;throw Error('wallet boundary');},
 assertCanvasExecutionAllowed:noop,releaseUnstartedWorkflowBilling:noop,workflowInput:noop,canvasJobInput:draft,
 retryWorkflowFingerprint:()=> 'same',stableJson:JSON.stringify,
};
const api=runInNewContext(code,context) as {
 canvasVideoFunding:()=>{add:(m:Model,c:number)=>void;check:(q?:Quote)=>Promise<void>};
 quoteCanvasWorkflow:(owner:string,id:string)=>Promise<Quote>;
 confirmCanvasWorkflow:(owner:string,id:string,request:string,graph:string)=>Promise<unknown>;
 quoteWorkflowRetry:(owner:string,id:string)=>Promise<Quote>;
 confirmWorkflowRetry:(owner:string,id:string,quote:string,request:string)=>Promise<unknown>;
};
async function main(){
 for(const retry of [false,true]){
  low=true;receipt='';probes=[];last=undefined;charges=0;writes=0;
  const quote=()=>retry?api.quoteWorkflowRetry(owner,'w'):api.quoteCanvasWorkflow(owner,'canvas');
  await assert.rejects(quote(),/额度不足/);assert.equal(writes,0);assert.equal(charges,0);
  assert.deepEqual(probes,[10.8045]);
  low=false;const saved=await quote();assert.equal(writes,1);
  const confirm=()=>retry?api.confirmWorkflowRetry(owner,'w',saved.id,request):api.confirmCanvasWorkflow(owner,saved.id,request,'g');
  probes=[];low=true;await assert.rejects(confirm(),/额度不足/);
  assert.deepEqual(probes,[10.8045]);assert.equal(charges,0);
  low=false;await assert.rejects(confirm(),/wallet boundary/);assert.equal(charges,1);assert.equal(probes.length,2);
  low=true;probes=[];
  for(receipt of ['charged','charge_pending'])await assert.rejects(confirm(),/wallet boundary/);
  assert.equal(probes.length,0);assert.equal(charges,3);
  receipt='';saved.status='consumed';saved.clientRequestId=request;saved.workflowId='w';
  assert.equal(await confirm(),blocked);assert.equal(probes.length,0);assert.equal(charges,3);
 }
 low=false;
 const scope=api.canvasVideoFunding();
 for(const patch of [{source:'custom'},{protocol:'secure_skill_wan3_video'},{provider:'secure-skill'},{kind:'image'},{wan:false}]){
  scope.add({...model,...patch},1);
 }
 scope.add(model,0);await scope.check();assert.equal(probes.length,0);
 scope.add({...model,configHash:'b'},2);scope.add(model,.3598);scope.add(model,.7203);
 await scope.check();assert.deepEqual(probes,[2,1.0801]);
 console.log('PASS canvas and retry funding: two-step preflight, aggregate cost, no wallet on shortfall, replay isolation, channel scope');
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
