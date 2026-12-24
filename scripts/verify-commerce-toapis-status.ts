import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {pollVideoTask,submitVideoTask,type VideoModelConfig,type VideoTaskResult} from '../src/lib/video-adapter';
import {TOAPIS_VIDEO_ENDPOINT,toApisVideoBody,toApisWanBillingSeconds} from '../src/lib/toapis-video-contract';
import {resolveVideoCharge} from '../src/lib/video-model-capabilities';
import {videoFailureNotice,videoProviderFailureCode} from '../src/lib/video-submission-diagnostics';
import {toApisVideoBalanceInsufficient} from '../src/lib/toapis-video-balance';
import {classifyProviderFailure} from '../src/commerce/server/provider-failure-classification';

const id='task-fixture', modelName='seedance-2-fast', balance='UPSTREAM_BALANCE_EXHAUSTED';
const model:VideoModelConfig={id:'v',name:'fixture',provider:'fixture',model_name:modelName,
  protocol_type:'toapis_video',api_key:'private-test-key',api_endpoint:TOAPIS_VIDEO_ENDPOINT,
  duration_seconds:10,price_per_use:0,supports_image_input:true,
  api_protocol_config:{duration_options:[10],resolution_options:['720p'],aspect_ratios:['9:16']}};
const params={duration:10,resolutionTier:'720p',prompt:'fixture',aspectRatio:'9:16'};
const evidence={id,model:modelName,status:'failed',error:{
  code:'generation_failed',message:'账户余额不足. 请充值后重试.',raw_message:'user quota is not enough',reason:'insufficient_user_balance',
  private:'https://private.example.com/token-secret',
}};
const gateway=readFileSync('src/app/api/commerce-model-gateway/route.ts','utf8');
function snippet(from:string,to:string){
  const start=gateway.indexOf(from),end=gateway.indexOf(to,start);
  assert.ok(start>=0&&end>start,from);
  return gateway.slice(start,end);
}
const observe=snippet('async function observeCommerceVideoWallet(', 'function stable(');
const poll=snippet('let result:Awaited<ReturnType<typeof pollVideoTask>>;', "if (input.action !== 'invoke')").trim().replace(/\}\s*$/u,'');
const preflight=snippet('const useVideoWallet = (model._commerceSnapshot', 'if (useVideoWallet && !tokenOwner)');
assert.ok(gateway.indexOf(preflight)<gateway.indexOf('result=await submitVideoTask(config,params)'));
const code=(s:string)=>ts.transpileModule('(async()=>{'+s+'})()',{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
}).outputText;
const pollJs=code(observe+';let receipt=observed;'+poll);
const preflightJs=code(preflight);
let refunds=0,requests=0;
type Receipt={status:string;error?:string;result:{taskId:string;tokenChargeYuan?:number};terminalAt?:number};
async function readback(token=false,failJournal=false,originalReadback=false):Promise<Receipt>{
  const observed={id:'commerce-fixture',revision:2,status:'processing',result:{taskId:id},
    ...(token?{videoWallet:{},videoWalletBound:true}:{})};
  return runInNewContext(pollJs,{
    observed,providerTaskId:id,providerContentUrl:undefined,originalReadback,model,
    resolveProviderSecret:(value:string)=>value, pollVideoTask, videoProviderFailureCode,
    finalizeCommerceVideoWallet:async(_wallet:unknown,task:string,r:VideoTaskResult)=>{
      assert.equal(task,id);
      if(r.status!=='failed')return;
      if(failJournal)throw Error('wallet unavailable');
      refunds++;return {state:'failed'};
    },
    commitReceiptObservation:async(_id:string,_rev:number,r:Receipt)=>r,
    json:(r:Receipt)=>r,providerAttestation:()=>({}),
  });
}
async function main(){
  const original=globalThis.fetch;
  let output:()=>Response=()=>Response.json(evidence);
  globalThis.fetch=async(input,init)=>{
    requests++;
    if(String(input).endsWith('/balance'))return Response.json({success:true,unlimited_quota:false,remain_balance:0.2});
    assert.equal(String(input),TOAPIS_VIDEO_ENDPOINT+(init?.method==='POST'?'':'/'+id));
    return output();
  };
  try{
    const config={...model,api_protocol_config:{...model.api_protocol_config,price_cny_per_usd:7}};
    await assert.rejects(()=>runInNewContext(preflightJs,{
      model:{...config,_commerceSnapshot:{billingUnit:'output_second'}},config,params,toApisVideoBalanceInsufficient,
      input:{},toApisWanBillingSeconds,resolveVideoCharge:()=>({costPrice:2}),
    }),/UPSTREAM_BALANCE_EXHAUSTED/);
    assert.equal(requests,2);
    const video='https://example.com/clip.mp4';
    for (const name of ['wan3.0-video','wan3.0-video-prime']) {
      const cfg={...config,model_name:name,cost_price:0.7203,billing_unit:'output_second' as const,
        api_protocol_config:{...config.api_protocol_config,supports_source_video_input:true}};
      const wanInput={...params,sourceVideoUrl:video,sourceBillingSeconds:8};
      const wire=toApisVideoBody(cfg,wanInput,id);
      assert.equal(wire.duration,10);
      assert.deepEqual(wire.video_list,[{video_url:video}]);
      assert.ok(!JSON.stringify(wire).includes('sourceBillingSeconds'));
      const check=async(source:unknown,expected:number)=>{
        let checks=0;
        await runInNewContext(preflightJs,{
          config:cfg,params:wanInput,model:{...cfg,_commerceSnapshot:{billingUnit:'output_second'}},
          input:{sourceBillingSeconds:source},toApisWanBillingSeconds,resolveVideoCharge,
          toApisVideoBalanceInsufficient:async(_cfg:unknown,cost:number)=>{
            assert.equal(cost,resolveVideoCharge(cfg,'720p',expected).costPrice);
            assert.ok(Math.abs(cost-0.7203*expected)<0.01);
            checks++;return false;
          }
        });
        assert.equal(checks,1);
      };
      await check(8,18);
      await check(undefined,10);
      assert.equal(toApisWanBillingSeconds(name,15,true,15),30);
      assert.equal(toApisWanBillingSeconds(name,29,true,1),30);
      assert.throws(()=>toApisWanBillingSeconds(name,16,true,15),/TOTAL_DURATION/);
      for(const invalid of [0,16,-1,8.1,NaN,'8',null])assert.throws(()=>toApisWanBillingSeconds(name,10,true,invalid),/SOURCE_DURATION/);
      for(const duration of [1,31,3.7])assert.throws(()=>toApisWanBillingSeconds(name,duration,false),/OUTPUT_DURATION/);
      assert.throws(()=>toApisWanBillingSeconds(name,10,false,8),/SOURCE_DURATION/);
      assert.throws(()=>toApisVideoBody(cfg,{...wanInput,sourceBillingSeconds:16},id),/SOURCE_DURATION/);
      assert.equal(toApisWanBillingSeconds(name,30,false),30);
    }
    assert.equal(toApisWanBillingSeconds('seedance-2-fast',10,true,8),10);
    assert.match(gateway,/singleSourceVideoBridge:true,.*?billsInputVideoSeconds:true/u);
    const jobs=readFileSync('src/commerce/server/jobs.ts','utf8');
    assert.match(jobs,/gatewayInput:\{.*?sourceBillingSeconds!==undefined\?\{sourceBillingSeconds:value\.input\.sourceBillingSeconds\}/u);
    assert.doesNotMatch(gateway.match(/const configHash =[^\n]+/u)?.[0]||'',/billsInputVideoSeconds/u);
    assert.equal(classifyProviderFailure(Error(balance)).status,'failed');
    const submitted=await submitVideoTask(model,params);
    assert.equal(videoProviderFailureCode(submitted,id),balance);
    assert.equal(videoProviderFailureCode(submitted,'different'),'VIDEO_PROVIDER_FAILED');
    assert.equal(videoProviderFailureCode({...submitted,submissionOutcome:'unknown'},id),'VIDEO_PROVIDER_FAILED');
    for(const error of [evidence.error,{reason:'insufficient_user_balance'},{message:'账户余额不足'},{raw_message:'user quota is not enough'}]){
      output=()=>Response.json({...evidence,error});
      const r=await readback();
      assert.equal(r.status,'failed');assert.equal(r.error,balance);assert.equal(r.result.taskId,id);assert.ok(r.terminalAt);
      assert.doesNotMatch(JSON.stringify(r),/private|token-secret|充值|quota|insufficient_user_balance/);
    }
    output=()=>Response.json(evidence);
    const paid=await readback(true);
    assert.equal(paid.error,balance);assert.equal(paid.result.tokenChargeYuan,0);assert.equal(refunds,1);
    assert.equal((await readback(true,true)).status,'processing');
    assert.equal((await readback(true,false,true)).status,'processing');
    for(const state of [
      ()=>{throw Error('network');},()=>new Response('not json'),
      ...[401,402,404,429,500,503].map(status=>()=>Response.json(evidence,{status})),
      ...[{id:'different'},{model:'other'},{status:'running'},{status:'unknown'},{status:'completed'},
          {result:{data:[{url:'https://example.com/video.mp4'}]}}].map(change=>()=>Response.json({...evidence,...change})),
    ]){
      output=state;
      const r=await readback(true);
      assert.equal(r.status,'processing');assert.equal(r.terminalAt,undefined);assert.notEqual(r.error,balance);
      assert.equal(r.result.tokenChargeYuan,undefined);assert.equal(refunds,1);
    }
    output=()=>Response.json({...evidence,error:{message:'other failure private-key'}});
    const other=await readback();
    assert.equal(other.error,'VIDEO_PROVIDER_FAILED');assert.doesNotMatch(JSON.stringify(other),/private-key/);
    output=()=>Response.json({id,model:modelName,status:'completed',result:{data:[{url:'https://example.com/video.mp4'}]}});
    assert.equal((await readback()).status,'success');
    assert.match(videoFailureNotice(balance)!,/切换其他渠道/);
    assert.doesNotMatch(videoFailureNotice(balance,{status:'refunded',amount:6})!,/已退款/);
    assert.match(videoFailureNotice(balance,{status:'refunded',amount:6,refundedAt:123})!,/已退款 ¥6\.00/);
    assert.match(videoFailureNotice(balance,{status:'refund_pending'})!,/退款处理中/);
    assert.match(videoFailureNotice(balance,{status:'not_charged'})!,/未扣费/);
    console.log('PASS ToAPIs gateway preflight, verified failures, original task, wallet evidence and unresolved polls; simulated requests:',requests);
  }finally{globalThis.fetch=original;}
}
void main();
