import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Job} from '../src/commerce/server/jobs';

async function main(){
  const root=await mkdtemp(join(tmpdir(),'commerce-image-review-'));
  process.env.COMMERCE_DATA_DIR=root;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  process.env.COZE_SUPABASE_URL='https://wallet.fixture.invalid';
  process.env.COZE_SUPABASE_SERVICE_ROLE_KEY='isolated-fixture';
  const local=createRequire(import.meta.url);
  let status=404,receiptOverride:Record<string,unknown>={},reads=0,probes=0;
  const owner='image-owner',walletId='fixture-account',url='https://image.fixture.invalid/asset.png';
  const since=Date.now()-50*60*60*1000;
  const model={id:'nano',kind:'image' as const,displayName:'Nano Banana 3',provider:'secure_skill_images',
    modelName:'gemini-nano-banana-3',source:'main' as const,enabled:true,publicPrice:.1,costPrice:.06,
    billingUnit:'per_use' as const,configHash:'f'.repeat(64),capabilities:{available:true}};
  const refunds:string[]=[],losses:string[]=[];
  globalThis.fetch=async (input,init)=>{
    const body=JSON.parse(String(init?.body));
    if(String(input)==='https://wallet.fixture.invalid/rest/v1/revenue_records'){
      assert.equal(body.cost_price,.06);
      assert.equal(body.selling_price,0);
      losses.push(body.task_id);
      return new Response(null,{status:201});
    }
    assert.equal(String(input),'https://wallet.fixture.invalid/rest/v1/rpc/apply_wallet_operation_atomic');
    assert.equal(body.p_user_id,walletId);
    assert.equal(body.p_amount,.1);
    const refund=body.p_operation_kind==='cash_refund';
    if(refund)refunds.push(body.p_idempotency_key);
    else assert.equal(body.p_operation_kind,'cash_charge');
    return Response.json({success:true,operation_id:randomUUID(),wallet:'cash',operation_kind:body.p_operation_kind,
      amount:.1,delta:refund?.1:-.1,balance_before:1,balance_after:refund?1.1:.9,already_fulfilled:false});
  };
  function stub(module:string,replacement:Record<string,unknown>){
    const key=local.resolve(module),original=local(key);
    local.cache[key]!.exports={...original,...replacement};
  }
  stub('../src/commerce/server/public-network.ts',{fetchPublic:async(address:string,init?:RequestInit)=>{
    probes++;
    assert.equal(address,url);
    assert.equal(init?.method||'GET','GET');
    if(status===-1)throw Error('模拟网络超时');
    return new Response(null,{status});
  }});
  stub('../src/commerce/server/models.ts',{gateway:async(input:unknown,id:string)=>{
    assert.equal(input,undefined);
    reads++;
    return {id,status:'success',kind:'image',modelId:model.id,modelConfigHash:model.configHash,
      terminalAt:since+1000,result:{url,taskId:'task'},...receiptOverride};
  }});
  const store=await import('../src/commerce/server/store');
  const jobs=await import('../src/commerce/server/jobs');
  const billing=await import('../src/commerce/server/billing');
  const {deterministicAssetId}=await import('../src/commerce/server/assets');
  const {checkoutUnresolved}=await import('../src/commerce/server/checkout-receipt');
  store.put('settings','main-bind-'+owner,'system',{mainUserId:walletId,exempt:false});
  async function fixture(){
    const id=randomUUID(),quoteId=randomUUID();
    const value:Job={id,owner,status:'save_failed',model,assetIds:[],createdAt:since,updatedAt:since+3000,
      input:{kind:'image',modelId:model.id,prompt:'三视图',requestId:quoteId,skillId:'face-turnaround',aspectRatio:'16:9',resolution:'1K'},
      providerUrl:url,providerTaskId:'task',compiledPrompt:'fixture',promptVersion:1,dispatchedAt:since+100,
      error:'模型返回分辨率低于请求：需要 1368×768，实际 1344×756',
      configurationSnapshot:{quoteId,inputFingerprint:'confirmed',promptVersionId:'p',promptVersion:1,
        routeVersionId:'r',routeVersion:1,knowledgeVersionIds:[],modelConfigHash:model.configHash},
      events:[{stage:'saving',at:since+2000},{stage:'save_failed',at:since+3000}]};
    store.put('commerce-quotes',quoteId,owner,{id:quoteId,status:'consumed',jobId:id,input:value.input,
      inputFingerprint:'confirmed',modelId:model.id,modelConfigHash:model.configHash});
    const state=await billing.chargeJobAtDispatch({...value,status:'running'});
    value.billing=billing.publicBillingState(state!);
    store.put('jobs',id,owner,value);
    return value;
  }
  const review=(job:Job)=>jobs.reconcileJobBilling(job.id,owner,false,'user-request');
  const old=await fixture();
  assert.equal(jobs.publicJob(old).canReviewImageDelivery,true);
  for(const changed of [
    {...old,status:'saving' as const},{...old,assetIds:['already-delivered']},{...old,historySurface:'canvas' as const},
    {...old,model:{...model,source:'custom' as const}},{...old,input:{...old.input,detailQuoteId:'q'}},
    {...old,input:{...old.input,rollingChild:true}},{...old,input:{...old.input,parentJobId:'q'}},
    {...old,events:[{stage:'succeeded',at:since},...old.events!]},{...old,events:[old.events![0],{stage:'save_failed',at:Date.now()}]},
    {...old,billing:undefined},{...old,error:'结果下载失败（404）'},{...old,error:'模型返回分辨率低于请求：需要 1368×768，实际 1368×768'},
    {...old,error:'模型返回分辨率低于请求：需要 1360×768，实际 1344×756'},
  ])assert.equal(jobs.publicJob(changed).canReviewImageDelivery,undefined);
  assert.equal((await jobs.reconcileJobBilling(old.id,owner)).status,'save_failed');
  assert.equal((await jobs.reconcileJobBilling(old.id,owner,true)).status,'save_failed');
  await assert.rejects(()=>jobs.reconcileJobBilling(old.id,'not-owner',false,'user-request'),/任务不存在/);
  assert.equal(reads,0);
  for(const wrong of [{id:'wrong'},{modelId:'other'},{modelConfigHash:'wrong'},{status:'unknown'},{terminalAt:Date.now()},
    {result:{url:url+'2'}},{result:{url,taskId:'other'}}]){
    receiptOverride=wrong;
    await assert.rejects(()=>review(old),/原图回执/);
  }
  receiptOverride={};
  assert.equal(probes,0);
  for(status of [200,302,403,408,429,500,503,-1]){
    await assert.rejects(()=>review(old),/原图/);
    assert.equal(jobs.job(old.id,owner)?.status,'save_failed');
  }
  status=404;
  const assetJob=await fixture();
  store.put('assets',randomUUID(),owner,{jobId:assetJob.id,owner});
  await assert.rejects(()=>review(assetJob),/已保存结果/);
  const fileJob=await fixture();
  await mkdir(join(root,'assets'),{recursive:true});
  await writeFile(join(root,'assets',deterministicAssetId(owner,'job-result:'+fileJob.id)),Buffer.from('incomplete'));
  await assert.rejects(()=>review(fileJob),/已保存结果/);
  const invalid=await fixture(),state=billing.getJobBillingState(invalid)!;
  store.put('billing',invalid.id,owner,{...state,parentQuoteId:'aggregate'});
  await assert.rejects(()=>review(invalid),/原任务账务/);
  store.put('billing',invalid.id,owner,{...state,fingerprint:'changed'});
  await assert.rejects(()=>review(invalid),/账务快照/);
  assert.equal(refunds.length,0);
  const [result]=await Promise.all([review(old),review(old)]);
  assert.equal(result.status,'failed');
  assert.equal(result.billing?.status,'refunded');
  assert.equal(result.providerUrl,undefined);
  assert.equal(result.imageDeliveryEvidence?.expired?.status,404);
  assert.equal('imageDeliveryEvidence' in jobs.publicJob(result),false);
  assert.equal(checkoutUnresolved(result),false);
  await review(old);
  assert.deepEqual(refunds,['commerce-job-'+old.id+'-refund']);
  assert.deepEqual(losses,['commerce-job-'+old.id+'-platform-loss']);
  const gone=await fixture();
  status=410;
  const attempted=await jobs.retrySave(gone.id,owner);
  assert.equal(attempted.status,'save_failed');
  assert.equal(jobs.publicJob(attempted).canReviewImageDelivery,true);
  assert.equal((await review(gone)).billing?.status,'refunded');
  assert.equal(refunds.length,2);
  const ui=await readFile('src/commerce/components/commerce-agent/runtime-ui.tsx','utf8');
  assert.match(ui,/job\.canReviewImageDelivery\?<ImageDeliveryReview/);
  assert.match(ui,/if\(active\.current\|\|finished\)return/);
  assert.match(ui,/disabled=\{busy\} onClick=\{\(\)=>void review\(\)\}/);
  assert.match(ui,/result\.status==='failed'&&result\.billing\?\.status==='refunded'/);
  console.log('PASS user-only delivery review: 404/410, exact proof, 48h, wallet, asset race, negatives, replay, retry, UI guards');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
