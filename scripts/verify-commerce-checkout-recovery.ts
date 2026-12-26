import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {StoredQuote} from '../src/commerce/server/quotes';
import type {Job} from '../src/commerce/server/jobs';

async function main(){
  const fixture=await fs.mkdtemp(path.resolve('.codex-evidence/commerce-checkout-'));
  process.env.COMMERCE_DATA_DIR=fixture;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  let network=0;
  globalThis.fetch=async()=>{network++;throw Error('CHECKOUT_NETWORK_FORBIDDEN');};
  const store=await import('../src/commerce/server/store');
  assert.equal(store.runtimeDir(),fixture);
  const quotes=await import('../src/commerce/server/quotes');
  const checkout=await import('../src/commerce/server/checkout-receipt');
  const {storeAsset}=await import('../src/commerce/server/assets');
  const sharp=(await import('sharp')).default;
  const owner='isolated-checkout',checks:string[]=[];
  const agentModel={id:'3a998bfc-aab4-4f8f-9128-b27498894a7b',displayName:'后台对话能力',kind:'agent' as const,source:'main' as const,enabled:true,publicPrice:1.5,costPrice:1,billingUnit:'per_use' as const,configHash:'a'.repeat(64),modelName:'claude-sonnet-4-6',protocol:'openai-chat',endpoint:'https://example.invalid',capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,imageParsing:true}};
  store.put('settings','main-model-source','system',{enabled:false});
  store.put('settings','defaults','system',{agent:agentModel.id});
  store.put('models',agentModel.id,'system',agentModel);
  const png=await sharp({create:{width:64,height:64,channels:3,background:'#227766'}}).png().toBuffer();
  const ref=await storeAsset(owner,png,'image/png','杯盖.png');
  const file=path.join(fixture,'assets',ref.id);
  const tampered=Buffer.from(png);tampered[40]^=1;
  const taskId=crypto.randomUUID(),conversationId=crypto.randomUUID();
  const request=()=>({taskId,revision:crypto.randomUUID(),requestId:crypto.randomUUID()});
  const raw={kind:'agent',modelId:agentModel.id,purpose:'agent',conversationId,prompt:'请只写一段杯盖口播稿',
    references:[{id:ref.id,slot:'reference',instanceId:crypto.randomUUID()}]};
  const price=(meta=request(),prompt=raw.prompt)=>quotes.createCommerceQuote(owner,{...raw,prompt},{checkout:meta});
  const get=(id:string)=>store.get<StoredQuote>('commerce-quotes',id,owner)!;
  const confirm=(q:Awaited<ReturnType<typeof price>>)=>({quoteId:q.id,clientRequestId:q.checkout!.requestId,inputFingerprint:q.inputFingerprint});
  const first=await price(),next=request();
  await quotes.createCommerceQuote(owner,raw,{checkout:next},{persist:false});
  assert.equal(get(first.id).status,'quoted');
  assert.equal(store.list('commerce-quotes',owner).length,1);
  const q=await price(next,'只写 15 秒的杯盖口播稿'),binding=confirm(q);
  const lookup=(close=false)=>checkout.recoverCheckout(owner,q.id,next.requestId,close);
  assert.equal(get(first.id).closedReason,'revised');
  assert.deepEqual(q.checkout,next);
  assert.equal(lookup().state,'open');
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,confirm(first)),/重新报价/);
  await assert.rejects(()=>quotes.confirmCommerceQuote('wrong',binding),/账号/);
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,{...binding,inputFingerprint:'0'.repeat(64)}),/指纹/);
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,{...binding,clientRequestId:crypto.randomUUID()}),/提交编号/);
  assert.throws(()=>checkout.recoverCheckout('wrong',q.id,next.requestId,true),/账号/);
  assert.throws(()=>checkout.recoverCheckout(owner,q.id,crypto.randomUUID(),true),/编号/);
  assert.throws(()=>checkout.readCheckoutRequest({...next,revision:'invalid'}),/版本/);
  checks.push('estimate non-mutating','replacement closes prior revision','owner, revision, fingerprint and confirmation identity');

  const original=get(q.id);
  assert.equal(original.checkout!.materials[0].sha256,ref.sha256);
  assert.equal(original.checkout!.materials[0].instanceId,raw.references[0].instanceId);
  for(const edit of [
    (v:StoredQuote)=>{v.input.prompt='替换文案';},
    (v:StoredQuote)=>{v.input.references![0].slot='other';},
    (v:StoredQuote)=>{v.checkout!.request!.revision=crypto.randomUUID();},
    (v:StoredQuote)=>{v.unitPrice+=0.001;},
    (v:StoredQuote)=>{v.checkout!.routeRevision++;},
  ]){
    const changed=structuredClone(original);edit(changed);
    store.put('commerce-quotes',q.id,owner,changed);
    await assert.rejects(()=>quotes.confirmCommerceQuote(owner,binding),/重新报价|素材/);
    store.put('commerce-quotes',q.id,owner,original);
  }
  await assert.rejects(()=>checkout.verifyCheckout(original,next.requestId,original.checkout!.routeRevision+1),/工具版本/);
  store.put('models',agentModel.id,'system',{...agentModel,publicPrice:2.1});
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,binding),/价格|重新报价/);
  store.put('models',agentModel.id,'system',agentModel);
  await fs.writeFile(file,tampered);
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,binding),/素材/);
  await fs.writeFile(file,png);
  assert.equal(store.list('jobs',owner).length,0);
  checks.push('text, role, revision, price and tool seal','same ID and size, changed bytes at confirm','current tool and price drift');

  const db=store.db();
  const claims=()=>db.prepare('SELECT count(*) AS n FROM requests').get()!.n;
  const before=claims();
  db.exec("CREATE TEMP TRIGGER stop_first_job BEFORE INSERT ON records WHEN NEW.bucket='jobs' BEGIN SELECT RAISE(ABORT,'fixture interruption'); END;");
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,binding),/fixture interruption/);
  db.exec('DROP TRIGGER temp.stop_first_job');
  assert.equal(get(q.id).status,'quoted');assert.equal(get(q.id).jobId,undefined);
  assert.equal(store.list('jobs',owner).length,0);assert.equal(store.list('conversations',owner).length,0);
  assert.equal(claims(),before);
  const [a,b]=await Promise.all([quotes.confirmCommerceQuote(owner,binding),quotes.confirmCommerceQuote(owner,binding)]);
  assert.equal(a.id,b.id);assert.equal(store.list('jobs',owner).length,1);
  assert.equal(get(q.id).jobId,a.id);assert.ok(get(q.id).confirmedAt);
  const resolved=lookup(true);assert.ok(resolved.state==='submitted'&&resolved.blocked&&resolved.job.id===a.id);
  assert.equal((await quotes.confirmCommerceQuote(owner,binding)).id,a.id);
  checks.push('rollback includes task, claim and chat','concurrent duplicate returns one job','late withdrawal returns committed order');
  await checkout.verifyCheckoutBeforeDispatch(a);
  await assert.rejects(()=>checkout.verifyCheckoutBeforeDispatch({...a,input:{...a.input,prompt:'改写'}}),/执行内容/);
  await fs.writeFile(file,tampered);
  await assert.rejects(()=>checkout.verifyCheckoutBeforeDispatch(a),/素材/);
  await fs.writeFile(file,png);
  checks.push('pre-dispatch execution and file checks');
  for(const status of ['queued','running','saving','unknown','save_failed'] as const){
    store.put('jobs',a.id,owner,{...a,status});
    await assert.rejects(()=>price(),/原任务/);
    const record=lookup();assert.ok(record.state==='submitted'&&record.blocked);
  }
  store.put('jobs',a.id,owner,{...a,status:'failed'});
  store.put('billing',a.id,owner,{status:'refund_pending'});
  await assert.rejects(()=>price(),/费用/);
  store.put('billing',a.id,owner,{status:'refunded'});
  store.put('jobs',a.id,owner,{...a,status:'succeeded',text:'保留此稿'});
  store.put('billing',a.id,owner,{status:'revenue_recorded'});
  const done=lookup();assert.ok(done.state==='submitted'&&!done.blocked);
  const withdraw=await price();
  assert.equal(checkout.recoverCheckout(owner,withdraw.id,withdraw.checkout!.requestId,true).state,'closed');
  assert.equal(checkout.recoverCheckout(owner,withdraw.id,withdraw.checkout!.requestId,true).state,'closed');
  await assert.rejects(()=>quotes.confirmCommerceQuote(owner,confirm(withdraw)),/重新报价/);
  const now=Date.now;
  try{
    const expire=await price();
    Date.now=()=>expire.expiresAt+1;
    assert.equal(checkout.recoverCheckout(owner,expire.id,expire.checkout!.requestId).state,'closed');
    await assert.rejects(()=>quotes.confirmCommerceQuote(owner,confirm(expire)),/过期/);
    assert.equal((await quotes.confirmCommerceQuote(owner,binding)).id,a.id);
  }finally{Date.now=now;}
  assert.equal(store.list<Job>('jobs',owner)[0].text,'保留此稿');
  assert.equal(store.list('jobs',owner).length,1);
  checks.push('running, unknown and existing result block replacement','unsettled fees block replacement','withdrawal wins delayed confirmation','expiry keeps committed original and result');
  assert.equal(network,0);
  console.log(JSON.stringify({passed:checks.length,checks,network,fixture}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
