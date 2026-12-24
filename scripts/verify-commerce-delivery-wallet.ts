import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import type {Job} from '../src/commerce/server/jobs';

async function main(){
 const dir=await mkdtemp(path.join(os.tmpdir(),'commerce-delivery-'));
 process.env.COMMERCE_DATA_DIR=dir;
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 const before=globalThis.fetch;
 let requests=0;
 globalThis.fetch=async()=>{requests++;throw Error('Unexpected network request');};
 const req=createRequire(import.meta.url);
 const originals=new Map<string,NodeModule>();
 function fake(file:string,methods:Record<string,unknown>){
  const id=req.resolve(file);
  req(id);
  const original=req.cache[id]!;
  originals.set(id,original);
  req.cache[id]={...original,exports:{...original.exports,...methods}} as NodeModule;
 }
 const owner='qa-owner',user='qa-main',other='qa-other';
 let cents=1200,dropReply=false;
 const operations=new Map<string,number>();
 const revenue=new Set<string>();
 let close:(()=>void)|undefined;
 try{
  fake('../src/lib/available-cash-for-charge.ts',{availableCashForCharge:async(id:string)=>{assert.equal(id,user);return cents;}});
  fake('../src/lib/billing.ts',{
   deductCash:async(id:string,amount:number,_reason:string,key:string)=>{
    assert.equal(id,user);
    if(operations.has(key))assert.equal(operations.get(key),amount);
    else{
     if(cents<Math.round(amount*100))return {success:false};
     operations.set(key,amount);cents-=Math.round(amount*100);
    }
    if(dropReply){dropReply=false;throw Error('lost main wallet reply');}
    return {success:true,operationId:key,balanceAfter:cents/100};
   },
   refundCash:async()=>assert.fail('new-order failure must not debit or refund'),
  });
  fake('../src/lib/revenue.ts',{recordRevenue:async(row:{taskId:string})=>{revenue.add(row.taskId);}});
  const store=req('../src/commerce/server/store.ts') as typeof import('../src/commerce/server/store');
  close=()=>store.db().close();
  const wallet=req('../src/commerce/server/billing.ts') as typeof import('../src/commerce/server/billing');
  const files=req('../src/commerce/server/assets.ts') as typeof import('../src/commerce/server/assets');
  fake('../src/lib/operation-flight-recorder.ts',{recordServerOperationPerformanceEventBestEffort:async()=>{}});
  let failPublication=false;
  fake('../src/commerce/server/assets.ts',{publishPaidAsset:async(...args:Parameters<typeof files.publishPaidAsset>)=>{
   if(failPublication){failPublication=false;throw Error('simulated publication lock');}
   return files.publishPaidAsset(...args);
  }});
  let receipt:unknown,reads=0,invokes=0;
  fake('../src/commerce/server/models.ts',{gateway:async(payload?:{action?:string})=>{
   if(payload?.action==='invoke'){invokes++;throw Error('unexpected new dispatch');}
   reads++;
   if(receipt instanceof Error)throw receipt;
   return receipt;
  }});
  const jobs=req('../src/commerce/server/jobs.ts') as typeof import('../src/commerce/server/jobs');
  store.put('settings','main-bind-'+owner,'system',{mainUserId:user});
  function make(kind:'image'|'agent'|'video'='image'){
   const id=randomUUID();
   const job={id,owner,status:'running',cashOnResult:true,assetIds:[],createdAt:Date.now(),updatedAt:Date.now(),
    input:{kind,modelId:'qa-'+kind,prompt:'test',requestId:id,...(kind==='video'?{duration:2}:{}),references:[]},
    model:{kind,source:'main',id:'qa-'+kind,displayName:'测试',configHash:'hash-'+kind,publicPrice:2,costPrice:1,billingUnit:kind==='video'?'output_second':'per_use',capabilities:{}},
    compiledPrompt:'test',events:[],promptVersion:1} as unknown as Job;
   store.put('jobs',id,owner,job);return job;
  }
  const failed=make('video');
  assert.equal((await wallet.chargeJobAtDispatch(failed)).status,'awaiting_result');
  assert.equal(operations.size,0);
  const ambiguous={...failed,status:'unknown' as const};
  await assert.rejects(()=>wallet.refundFailedJob(ambiguous));
  assert.equal(operations.size,0);
  failed.status='failed';
  assert.equal((await wallet.refundFailedJob(failed))?.status,'not_charged');
  await assert.rejects(()=>wallet.settleDeliveredCash(failed));
  assert.equal(operations.size,0);
  const image=make();
  const intent=await wallet.chargeJobAtDispatch(image);
  assert.equal(intent.status,'awaiting_result');
  assert.equal(intent.mainUserId,user);
  assert.equal(wallet.getJobBillingState({...image,owner:other}),undefined);
  image.status='saving';
  await assert.rejects(()=>wallet.settleDeliveredCash(image,'not-staged'));
  const key='job-result:'+image.id;
  const bytes=await sharp({create:{width:32,height:32,channels:3,background:'white'}}).png().toBuffer();
  const asset=await files.storeAsset(owner,bytes,'image/png','test.png','generated',image.id,undefined,key,undefined,true);
  assert.equal(files.readAsset(asset.id,owner),undefined);
  assert.equal(files.privateJobAsset(other,image.id,key),undefined);
  assert.equal(files.assets(owner).length,0);
  await assert.rejects(()=>files.publishPaidAsset(asset),/未确认/);
  assert.equal(files.readAsset(asset.id,owner),undefined);
  assert.equal(operations.size,0);
  image.providerUrl='https://unreachable.invalid/no-download.png';
  store.put('jobs',image.id,owner,image);
  dropReply=true;
  await jobs.recoverSavingJob(image.id,owner);
  assert.equal(jobs.job(image.id,owner)?.status,'saving');
  assert.equal(wallet.getJobBillingState(image)?.status,'charge_pending');
  assert.equal(files.assets(owner).length,0);
  assert.equal(cents,1000);
  await jobs.recoverSavingJob(image.id,owner);
  await jobs.recoverSavingJob(image.id,owner);
  const done=jobs.job(image.id,owner)!;
  assert.equal(done.status,'succeeded');
  assert.deepEqual(done.assetIds,[asset.id]);
  assert.equal(files.readAsset(asset.id,owner)?.sha256,asset.sha256);
  assert.equal(files.readAsset(asset.id,other),undefined);
  assert.equal(files.privateJobAsset(owner,image.id,key),undefined);
  assert.equal(wallet.getJobBillingState(done)?.status,'revenue_recorded');
  assert.equal(operations.size,1);assert.equal(revenue.size,1);
  const text=make('agent');
  await wallet.chargeJobAtDispatch(text);
  text.status='saving';text.cashTextToSettle='已通过校验';
  store.put('jobs',text.id,owner,text);
  assert(!JSON.stringify(jobs.publicJob(text)).includes('已通过校验'));
  await jobs.recoverSavingJob(text.id,owner);
  assert.equal(jobs.job(text.id,owner)?.text,'已通过校验');
  assert.equal(cents,800);
  const line=(key:string)=>({key,kind:'image' as const,modelId:'qa-image',modelConfigHash:'hash-image',billingUnit:'per_use' as const,quantity:1,estimatedTotalCost:1,payableTotal:2});
  const q={id:randomUUID(),owner,payableTotal:6,estimatedTotalCost:3,items:['a','b','c'].map(line)};
  const parent=await wallet.chargeAggregateQuoteAtConfirm(q,'plan','on_delivery');
  assert.equal(parent.status,'per_result');
  assert.equal(cents,800);
  const first=make(),second=make();
  const bind=(j:Job,n:number)=>wallet.bindJobToAggregateCharge(j,q.id,q.items[n]);
  assert.equal(bind(first,0).status,'awaiting_result');
  assert.notEqual(bind(second,1).chargeKey,bind(first,0).chargeKey);
  assert.throws(()=>bind({...first,owner:other},0));
  assert.throws(()=>wallet.bindJobToAggregateCharge(make(),q.id,line('not-in-quote')));
  await wallet.chargeJobAtDispatch(first);
  second.status='failed';await wallet.refundFailedJob(second);
  await wallet.releaseAggregateUnallocatedLines(owner,q.id,['c']);
  assert.equal(cents,800);
  first.status='saving';first.providerUrl='https://unreachable.invalid/never';
  await files.storeAsset(owner,bytes,'image/png','a.png','generated',first.id,undefined,'job-result:'+first.id,undefined,true);
  store.put('jobs',first.id,owner,first);
  await jobs.recoverSavingJob(first.id,owner);
  assert.equal(wallet.aggregateBillingConservation(owner,q.id).debitedAmount,2);
  assert.equal(cents,600);
  const active=make('video');await wallet.chargeJobAtDispatch(active);
  const over=make('video');await assert.rejects(()=>wallet.chargeJobAtDispatch(over),/可用余额/);
  assert.equal(operations.size,3);
  cents=20000;
  const ordinary=req('../src/commerce/server/ordinary-worker.ts') as typeof import('../src/commerce/server/ordinary-worker');
  const rolling=req('../src/commerce/server/rolling-video-worker.ts') as typeof import('../src/commerce/server/rolling-video-worker');
  const persist=(j:Job)=>store.put('jobs',j.id,owner,j);
  // A debit followed by a failed publication must remain recoverable without a fresh provider call.
  const locked=make();await wallet.chargeJobAtDispatch(locked);
  locked.status='saving';locked.providerUrl='https://unreachable.invalid/held';
  const holdKey='job-result:'+locked.id;
  const held=await files.storeAsset(owner,bytes,'image/png','held.png','generated',locked.id,undefined,holdKey,undefined,true);
  persist(locked);failPublication=true;
  await jobs.recoverSavingJob(locked.id,owner);
  const deferred=jobs.job(locked.id,owner)!;
  assert.equal(deferred.status,'saving');assert.equal(deferred.billing?.status,'charged');
  assert(!files.readAsset(held.id,owner));assert.ok(deferred.cashRetryAt);
  assert(!ordinary.commerceOrdinaryCandidates(32,deferred.cashRetryAt!-1).some(c=>c.id===locked.id));
  assert(ordinary.commerceOrdinaryCandidates(32,deferred.cashRetryAt!+1).some(c=>c.id===locked.id));
  const afterCharge=cents;
  await Promise.all([jobs.recoverSavingJob(locked.id,owner),jobs.recoverSavingJob(locked.id,owner)]);
  assert.deepEqual(jobs.job(locked.id,owner)?.assetIds,[held.id]);
  assert.equal(files.readAsset(held.id,owner)?.sha256,held.sha256);assert.equal(cents,afterCharge);
  // Failure to commit the final conversation must leave the paid text staged.
  const interrupted=make('agent');await wallet.chargeJobAtDispatch(interrupted);
  interrupted.cashTextToSettle='recoverable text';interrupted.status='saving';persist(interrupted);
  store.db().exec("CREATE TEMP TRIGGER block_finish BEFORE INSERT ON records WHEN NEW.bucket='jobs' AND json_extract(NEW.value,'$.status')='succeeded' BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;");
  try{await jobs.recoverSavingJob(interrupted.id,owner);}finally{store.db().exec('DROP TRIGGER block_finish');}
  const saved=jobs.job(interrupted.id,owner)!;
  assert.equal(saved.status,'saving');assert.equal(saved.billing?.status,'charged');assert.ok(saved.cashRetryAt);
  assert(!JSON.stringify(jobs.publicJob(saved)).includes('recoverable text'));
  await jobs.recoverSavingJob(interrupted.id,owner);
  assert.equal(jobs.job(interrupted.id,owner)?.text,'recoverable text');assert.equal(cents,afterCharge-200);
  const afterText=cents;
  // Polling is receipt-only, including transient transport errors and foreign responses.
  async function recheck(j:Job,response:unknown){
   const current=jobs.job(j.id,owner)!;current.updatedAt=Date.now()-10000;persist(current);
   receipt=response;await jobs.refreshJob(j.id,owner);return jobs.job(j.id,owner)!;
  }
  const pending=make('agent');await wallet.chargeJobAtDispatch(pending);
  pending.status='unknown';pending.dispatchedAt=Date.now()-30000;persist(pending);
  assert.equal((await recheck(pending,Error('timeout'))).status,'unknown');
  const at=Date.now()+6000;
  const poll=ordinary.commerceOrdinaryCandidates(32,at).find(c=>c.id===pending.id);
  assert.ok(poll);
  const lease=ordinary.claimCommerceOrdinaryLease(poll,'timeout-test',at);
  assert.ok(lease);ordinary.releaseCommerceOrdinaryLease(lease);
  assert(!ordinary.commerceOrdinaryCandidates(32,at+29999).some(c=>c.id===pending.id));
  assert(ordinary.commerceOrdinaryCandidates(32,at+30000).some(c=>c.id===pending.id));
  const foreign=await recheck(pending,{id:randomUUID(),kind:'agent',status:'success',result:{text:'foreign result'}});
  assert.equal(foreign.status,'unknown');assert(!foreign.text);assert.equal(cents,afterText);
  const bad=await recheck(pending,{id:pending.id,kind:'agent',status:'success',result:{text:{unexpected:true}}});
  assert.equal(bad.status,'failed');assert.equal(bad.billing?.status,'not_charged');assert.equal(cents,afterText);
  const rejected=make('image');await wallet.chargeJobAtDispatch(rejected);
  rejected.status='processing';rejected.dispatchedAt=Date.now()-20000;persist(rejected);
  assert.equal((await recheck(rejected,{id:rejected.id,kind:'image',status:'failed',error:'provider failed'})).billing?.status,'not_charged');
  assert.equal(cents,afterText);assert.equal(reads,4);assert.equal(invokes,0);
  const crashed=make();await wallet.chargeJobAtDispatch(crashed);crashed.status='failed';persist(crashed);
  const toClose=ordinary.commerceOrdinaryCandidates(32,Date.now()+6000).find(c=>c.id===crashed.id);
  assert.ok(toClose);await ordinary.reconcileCommerceOrdinaryBatch({candidates:[toClose]});
  assert.equal(wallet.getJobBillingState(crashed)?.status,'not_charged');
  // Expired local retries cannot block the next parent. No encoding or provider work is needed for a retained final.
  for(let i=0;i<4;i++){
   const exhausted=make('video');exhausted.status='save_failed';exhausted.input.rollingPlan={segments:[1,1]};
   exhausted.rollingState={childIds:[],segmentIndex:2,segmentAssetIds:[],restitchAttempts:3};persist(exhausted);
  }
  const film=make('video');film.input.rollingPlan={segments:[1,1]};film.status='saving';
  film.rollingState={childIds:['a','b'],segmentIndex:2,segmentAssetIds:['first','last']};persist(film);
  await wallet.chargeJobAtDispatch(film);
  const final=await files.storeAsset(owner,Buffer.from('0000ftypisom0000'),'video/mp4','film.mp4','generated',film.id,undefined,'rolling-final:'+film.id,undefined,true);
  assert.equal(rolling.commerceRollingCandidates(1)[0]?.id,film.id);
  const beforeFilm=cents;
  for(let i=0;i<4;i++){
   dropReply=true;
   const retry=await rolling.processCommerceRollingJob(film.id,owner,'worker-test',{skipWorkflowSync:true,forceRestitch:true});
   assert.equal(retry?.status,'saving');assert.ok(retry?.cashRetryAt);
   assert.equal(rolling.commerceRollingCandidates(1,retry.cashRetryAt-1).length,0);
   assert.equal(rolling.commerceRollingCandidates(1,retry.cashRetryAt+1)[0]?.id,film.id);
   assert.equal(cents,beforeFilm-400);assert(!files.readAsset(final.id,owner));
  }
  const released=await rolling.processCommerceRollingJob(film.id,owner,'worker-test',{skipWorkflowSync:true,forceRestitch:true});
  assert.equal(released?.status,'succeeded');assert.deepEqual(released?.assetIds,[final.id]);
  assert.equal(cents,beforeFilm-400);assert.equal(wallet.getJobBillingState(film)?.status,'revenue_recorded');
  // A crash after the film was published but before revenue acknowledgement
  // must not require the encoding queue to dispatch the generation again.
  const billed=wallet.getJobBillingState(film)!;
  store.put('billing',film.id,owner,{...billed,status:'revenue_pending',revenueRecordedAt:undefined});
  const closing=ordinary.commerceOrdinaryCandidates(32,Date.now()+61000).find(c=>c.id===film.id);
  assert.ok(closing);
  await ordinary.reconcileCommerceOrdinaryBatch({candidates:[closing]});
  assert.equal(wallet.getJobBillingState(film)?.status,'revenue_recorded');
  assert.equal(cents,beforeFilm-400);assert.deepEqual(jobs.job(film.id,owner)?.assetIds,[final.id]);
  assert.equal(requests,0);assert.equal(invokes,0);
  console.log('PASS main wallet on delivery, upstream failure, lost receipt, private media, text, mixed plan, tenant isolation, amount guard, publication retry, foreign and malformed receipts, rolling recovery after 4 lost replies, queue fairness; network=0');
 }finally{
  globalThis.fetch=before;
  for(const [id,mod] of originals)req.cache[id]=mod;
  close?.();await rm(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
