import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';

async function main(){
  const dir=join(process.cwd(),'.codex-evidence');
  await mkdir(dir,{recursive:true});
  const fixture=await mkdtemp(join(dir,'commerce-workflow-source-seconds-'));
  process.env.COMMERCE_DATA_DIR=fixture;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  process.env.COZE_SUPABASE_URL='https://wallet.fixture.invalid';
  process.env.COZE_SUPABASE_SERVICE_ROLE_KEY='isolated-fixture';
  const charges:number[]=[];
  globalThis.fetch=async(url,init)=>{
    assert.equal(String(url),'https://wallet.fixture.invalid/rest/v1/rpc/apply_wallet_operation_atomic');
    const body=JSON.parse(String(init?.body));
    assert.ok(['cash_charge','cash_refund'].includes(body.p_operation_kind));
    const delta=body.p_operation_kind==='cash_charge'?-body.p_amount:body.p_amount;
    assert.equal(body.p_user_id,'wan-fixture');
    charges.push(-delta);
    return Response.json({success:true,operation_id:randomUUID(),wallet:'cash',operation_kind:body.p_operation_kind,
      amount:body.p_amount,delta,balance_before:20,balance_after:20+delta,already_fulfilled:false});
  };
  const store=await import('../src/commerce/server/store');
  // Exercise the real creation and aggregate allocation paths, stopping at dispatch.
  const local=createRequire(import.meta.url),jobsFile=local.resolve('../src/commerce/server/jobs.ts');
  // Isolate only the upstream balance probe. Keep real pricing and wallet fixtures.
  const fundingFile=local.resolve('../src/commerce/server/video-quote-funding.ts');
  const funding=local(fundingFile) as typeof import('../src/commerce/server/video-quote-funding');
  const fundingChecks:number[]=[];
  const checkVideoQuoteFunding:typeof funding.checkVideoQuoteFunding=async(selected,cost)=>{
    assert.equal(selected.id,'wan-fixture');
    assert.equal(selected.configHash,'a'.repeat(64));
    assert.ok(cost===0.5||cost===0.8,'Expected 5 or 8 seconds at the fixture cost of 0.1/s');
    fundingChecks.push(cost);
  };
  local.cache[fundingFile]!.exports={...funding,checkVideoQuoteFunding};
  const jobs=local(jobsFile) as typeof import('../src/commerce/server/jobs');
  const dispatched:string[]=[];
  local.cache[jobsFile]!.exports={...jobs,runJob:async(jobId:string)=>{dispatched.push(jobId);}};
  const workflow=await import('../src/commerce/server/workflows');
  const plans=await import('../src/commerce/server/agent-plans');
  const {runFFmpeg}=await import('../src/commerce/server/media-tools');
  const owner='wan-owner',id=randomUUID();
  await mkdir(join(fixture,'assets'),{recursive:true});
  await runFFmpeg(['-hide_banner','-nostdin','-f','lavfi','-i','testsrc2=size=320x240:rate=24:duration=2.25',
    '-c:v','libx264','-threads','2','-pix_fmt','yuv420p','sample.mp4'],30000,4000,fixture);
  const bytes=await readFile(join(fixture,'sample.mp4'));
  await writeFile(join(fixture,'assets',id),bytes);
  store.put('assets',id,owner,{id,owner,type:'video/mp4',name:'原片.mp4',size:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex'),source:'upload',createdAt:Date.now()});
  const model={id:'wan-fixture',internalModelId:'toapis-wan3-0-video',modelName:'wan3.0-video',displayName:'Wan 3.0',
    kind:'video',source:'main',enabled:true,protocol:'toapis_video',publicPrice:0.2,costPrice:0.1,
    billingUnit:'output_second',configHash:'a'.repeat(64),endpoint:'https://model.fixture.invalid',
    capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,
      aspectRatios:['16:9'],resolutionOptions:['720p'],nativeDurations:[5],durationMode:'fixed',defaultDuration:5,minDuration:5,maxDuration:5,
      supportsImageInput:true,supportsSourceVideoInput:true,maxReferenceVideos:1,singleSourceVideoBridge:true,supportsPrompt:true}};
  store.put('settings','main-model-source','system',{enabled:false});
  store.put('settings','defaults','system',{video:model.id});
  store.put('settings','main-bind-'+owner,'system',{mainUserId:'wan-fixture',exempt:false});
  store.put('models',model.id,'system',model);

  const result={id:'result',position:{x:0,y:0},data:{label:'成片',kind:'video',mode:'generate',prompt:'展示水杯',
    modelId:model.id,skillId:'default',aspectRatio:'16:9',resolution:'720p',duration:5,sourceBillingSeconds:99}};
  const clip={id:'clip',position:{x:0,y:0},data:{label:'参考片',kind:'video',mode:'input',prompt:'',assetIds:[id]}};
  function saveCanvas(canvasId:string,source?:typeof clip|typeof result,target=result){
    store.put('canvases',canvasId,owner,{id:canvasId,title:canvasId,nodes:source?[source,target]:[target],
      edges:source?[{id:'edge',source:source.id,target:target.id,data:{role:'reference',edgeType:'reference'}}]:[],
      groups:[],viewport:{x:0,y:0,zoom:1},createdAt:Date.now(),updatedAt:Date.now()});
  }
  saveCanvas('plain');
  saveCanvas('metered',clip);
  saveCanvas('future',{...result,id:'pending'});
  const plain=await workflow.quoteCanvasWorkflow(owner,'plain');
  assert.equal(plain.items[0].quantity,5);
  assert.equal(plain.payableTotal,1);
  assert.deepEqual(fundingChecks,[0.5]);
  await assert.rejects(()=>workflow.quoteCanvasWorkflow(owner,'future'),/先单独生成上游视频/);
  const unmetered={...model,id:'standard-fixture',internalModelId:'standard-video',protocol:'other',modelName:'other-video'};
  store.put('models',unmetered.id,'system',unmetered);
  saveCanvas('standard',clip,{...result,data:{...result.data,modelId:unmetered.id}});
  assert.equal((await workflow.quoteCanvasWorkflow(owner,'standard')).items[0].quantity,5);
  assert.deepEqual(fundingChecks,[0.5]);
  const q=await workflow.quoteCanvasWorkflow(owner,'metered');
  assert.equal(q.items[0].quantity,8);
  assert.equal(q.payableTotal,1.6);
  type Charge={sourceBillingSeconds?:number;estimatedTotalCost:number};
  const saved=store.get<{items:Charge[]}>('canvas-workflow-quotes',q.id,owner)!;
  assert.equal(saved.items[0].sourceBillingSeconds,3);
  assert.equal(saved.items[0].estimatedTotalCost,0.8);
  saved.items[0].sourceBillingSeconds=4;
  store.put('canvas-workflow-quotes',q.id,owner,saved);
  await assert.rejects(()=>workflow.confirmCanvasWorkflow(owner,q.id,randomUUID(),q.graphFingerprint),/源视频计费时长.*重新报价/);
  assert.deepEqual(charges,[]);
  assert.deepEqual(fundingChecks,[0.5,0.8]);

  const sourceId=randomUUID(),fence=String.fromCharCode(96).repeat(3);
  const spec={schema:'commerce-plan/v1',title:'商品展示',summary:'展示水杯',steps:[{id:'step',kind:'video',label:'产品展示',
    prompt:'展示水杯',skillId:'default',aspectRatio:'16:9',resolution:'720p',duration:5,references:[{source:1,slot:'reference'}]}]};
  store.put('jobs',sourceId,owner,{id:sourceId,owner,status:'succeeded',assetIds:[],createdAt:Date.now(),updatedAt:Date.now(),
    text:fence+'commerce-plan\n'+JSON.stringify(spec)+'\n'+fence,
    input:{requestId:sourceId,kind:'agent',modelId:'agent-source',prompt:'制作商品展示',references:[{id,slot:'reference'}]}});
  plans.prepareAgentPlan(owner,sourceId);
  const {preview,quote}=await plans.quoteAgentPlan(owner,sourceId,{bindings:{step:model.id}});
  assert.equal(preview.steps[0].referencePrice,1.6);
  assert.equal(quote.steps[0].quantity,8);
  assert.equal(quote.payableTotal,1.6);
  const planQuote=store.get<{steps:Charge[]}>('agent-plan-quotes',quote.id,owner)!;
  assert.equal(planQuote.steps[0].estimatedTotalCost,0.8);
  assert.equal(planQuote.steps[0].sourceBillingSeconds,3);
  const confirmation={quoteId:quote.id,clientRequestId:randomUUID(),confirmationFingerprint:quote.previewFingerprint};
  const run=await plans.confirmAgentPlan(owner,sourceId,confirmation);
  assert.equal((run.agentPlanExecution?.steps.step.billingSnapshot as Charge).sourceBillingSeconds,3);
  assert.equal((await plans.confirmAgentPlan(owner,sourceId,confirmation)).id,run.id);
  assert.deepEqual(charges,[1.6]);
  const beforeCanvas=fundingChecks.length;
  const cq=await workflow.quoteCanvasWorkflow(owner,'metered');
  const canvasRun=await workflow.confirmCanvasWorkflow(owner,cq.id,randomUUID(),cq.graphFingerprint);
  assert.deepEqual(fundingChecks.slice(beforeCanvas),[0.8,0.8]);
  for(const [work,node] of [[run,'step'],[canvasRun,'result']] as const){
    await workflow.advanceWorkflow(work.id,owner);
    const waiting=store.get<typeof work>('workflows',work.id,owner)!;
    assert.equal(waiting.status,'waiting',waiting.error);
    const jobId=waiting.steps[node].jobId!;
    assert.ok(dispatched.includes(jobId));
    const job=jobs.job(jobId,owner)!;
    assert.equal(job.input.sourceBillingSeconds,3);
    assert.equal(job.input.duration,5);
    store.put('jobs',jobId,owner,{...job,status:'failed',error:'供应商明确失败'});
    const {refundFailedJob}=await import('../src/commerce/server/billing');
    const refund=await refundFailedJob(jobs.job(jobId,owner)!);
    assert.equal(refund?.status,'refunded');
    assert.equal(refund?.amount,1.6);
    waiting.status='blocked';
    waiting.steps[node].status='failed';
    store.put('workflows',work.id,owner,waiting);
    const beforeRetry=fundingChecks.length;
    const retry=await workflow.quoteWorkflowRetry(owner,work.id);
    assert.equal(retry.items[0].quantity,8);
    assert.equal(retry.payableTotal,1.6);
    const resumed=await workflow.confirmWorkflowRetry(owner,work.id,retry.id,randomUUID());
    assert.deepEqual(fundingChecks.slice(beforeRetry),[0.8,0.8]);
    assert.equal(resumed.steps[node].billingAttempt?.snapshot.sourceBillingSeconds,3);
    await workflow.advanceWorkflow(work.id,owner);
    const retried=store.get<typeof work>('workflows',work.id,owner)!;
    assert.equal(retried.status,'waiting',retried.error);
    assert.equal(jobs.job(retried.steps[node].jobId!,owner)!.input.sourceBillingSeconds,3);
  }
  assert.equal(dispatched.length,4);
  assert.deepEqual(charges,[1.6,1.6,-1.6,1.6,-1.6,1.6]);
  console.log('PASS source billing: actual MP4, non-Wan, canvas, upstream, tampering, plan, confirmation, replay, creation, retry');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
