import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

async function main(){
  const fixture=mkdtempSync(path.join(tmpdir(),'canary-capacity-'));
  process.env.COMMERCE_DATA_DIR=fixture;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  const {db,put,claim}=await import('../src/commerce/server/store');
  const {memberJobCapacity,assertMemberJobCapacity}=await import('../src/commerce/server/job-capacity');
  const owner='fixture',scope='admin-canary',cap=()=>memberJobCapacity(owner,scope);
  const snapshot=()=>({configurationSource:'published-release',quoteId:randomUUID(),inputFingerprint:'a'.repeat(64)});
  const member=(video=false)=>({status:'unknown',route:{selection:video?'user-selection':'operation-default'},
    configurationSnapshot:snapshot(),input:video?{kind:'video'}:{kind:'agent',purpose:'director'}});
  const canary={status:'unknown',route:{selection:'admin-card-canary'},input:{purpose:'commerce-card-canary'}};
  const open={full:false,requiresReconciliation:false},blocked={full:true,requiresReconciliation:true};
  try{
    for(let i=0;i<10;i++)put('jobs','member'+i,owner,member(i===9));
    for(let i=0;i<2;i++)put('jobs','admin'+i,owner,canary);
    for(let i=0;i<3;i++)put('jobs','other'+i,'other',{status:'running'});
    assert.deepEqual(cap(),open);
    assert.deepEqual(memberJobCapacity('other',scope),{full:true,requiresReconciliation:false});
    for(const status of ['queued','running','processing','saving']){
      put('jobs','probe',owner,{...member(),status});
      assert.deepEqual(cap(),{full:true,requiresReconciliation:false});
      assert.throws(()=>assertMemberJobCapacity(owner,'new',scope),/未结束/);
    }
    const ordinary=member();
    for(const job of [canary,{status:'unknown'},{...ordinary,route:undefined},
      {...ordinary,configurationSnapshot:{...snapshot(),inputFingerprint:'bad'}},
      {...ordinary,configurationSnapshot:{...snapshot(),configurationSource:'draft'}},
      {...ordinary,input:{kind:'agent',purpose:'commerce-canary'}},
      {...ordinary,input:{kind:'agent',purpose:'commerce-card-canary'}}]){
      put('jobs','probe',owner,job);
      assert.deepEqual(cap(),blocked);
    }
    claim(owner+':old','old-fingerprint','probe');
    assert.doesNotThrow(()=>assertMemberJobCapacity(owner,'old',scope));
    assert.throws(()=>claim(owner+':old','other','probe'),/不同内容/);
    assert.throws(()=>assertMemberJobCapacity(owner,'fresh',scope),/最近任务/);
    for(const bucket of ['model-canary-quotes','card-canary-quotes']){
      const job=member(),{quoteId,inputFingerprint}=job.configurationSnapshot;
      put('jobs','probe',owner,job);
      assert.deepEqual(cap(),open);
      put(bucket,quoteId,owner,{jobId:'probe',inputFingerprint});
      assert.deepEqual(cap(),blocked);
    }
    const {quoteId,inputFingerprint}=ordinary.configurationSnapshot;
    put('jobs','probe',owner,ordinary);
    put('card-canary-quotes',quoteId,'other',{jobId:'probe',inputFingerprint});
    const before=db().prepare('SELECT * FROM records ORDER BY bucket,id').all();
    assert.deepEqual(cap(),open);
    assert.deepEqual(memberJobCapacity(owner,'member-chat'),open);
    assert.deepEqual(memberJobCapacity(owner,'member'),blocked);
    assert.deepEqual(db().prepare('SELECT * FROM records ORDER BY bucket,id').all(),before);
    const next={releaseId:randomUUID(),cardVersionId:randomUUID(),stableKey:'independent'};
    const eligible=()=>memberJobCapacity(owner,scope,next);
    const old={...canary,route:{selection:'admin-card-canary'},directorReceiptReview:true,
      directorBillsOnResult:true,error:'PROVIDER_RESULT_UNCONFIRMED',dispatchedAt:Date.now()-90000000,
      input:{kind:'agent',purpose:'commerce-card-canary',director:'previous'},
      configurationSnapshot:{...snapshot(),cardVersionId:randomUUID(),releaseId:randomUUID()},
      billing:{status:'awaiting_result',amount:0}};
    const binding=old.configurationSnapshot;
    const commit=(v:Record<string,unknown>)=>put('jobs','probe',owner,v);
    commit(old);
    assert.deepEqual(eligible(),blocked);
    put('card-canary-quotes',binding.quoteId,owner,{...binding,jobId:'probe'});
    put('billing','probe',owner,{...old.billing,jobId:'probe'});
    assert.deepEqual(cap(),blocked);
    assert.deepEqual(eligible(),open);
    for(const identity of [{stableKey:'previous'},{releaseId:binding.releaseId},{cardVersionId:binding.cardVersionId}]){
      assert.deepEqual(memberJobCapacity(owner,scope,{...next,...identity}),blocked);
    }
    for(const mutation of [{dispatchedAt:Date.now()},{error:'OTHER'},{providerTaskId:'still-live'},
       {input:{...old.input,kind:'video'}},{directorReceiptReview:false},{directorBillsOnResult:false},
       {billing:{status:'charged',amount:1}},{configurationSnapshot:{...binding,inputFingerprint:'f'.repeat(64)}}]){
      commit({...old,...mutation});
      assert.deepEqual(eligible(),blocked);
    }
    commit({...old,status:'running'});
    assert.equal(eligible().full,true);
    commit(old);
    put('billing','probe',owner,{...old.billing,amount:1,jobId:'probe'});
    assert.deepEqual(eligible(),blocked);
    put('billing','probe',owner,{...old.billing,jobId:'probe'});
    put('card-canary-quotes',binding.quoteId,owner,{...binding,jobId:'wrong'});
    assert.deepEqual(eligible(),blocked);
    const media=()=>memberJobCapacity(owner,scope,'media-model');
    put('card-canary-quotes',binding.quoteId,owner,{...binding,jobId:'probe'});
    commit(old);
    assert.deepEqual(media(),open);
    commit({...old,billing:{status:'charged',amount:1}});
    assert.deepEqual(media(),blocked);
    const videoBinding={...snapshot(),tokenCheckout:{maxChargeYuan:6}};
    const video={status:'unknown',input:{purpose:'commerce-canary',kind:'video',requestId:videoBinding.quoteId},
      configurationSnapshot:videoBinding,route:{selection:'admin-canary'},videoQuoteExceeded:true,providerTaskId:'bound'};
    commit(video);
    assert.deepEqual(eligible(),blocked);
    put('model-canary-quotes',videoBinding.quoteId,owner,{...videoBinding,jobId:'probe'});
    assert.deepEqual(eligible(),open);
    assert.deepEqual(media(),blocked);
    assert.deepEqual(cap(),blocked);
    for(const patch of [{videoQuoteExceeded:false},{providerTaskId:undefined},{billing:{status:'charged'}},{input:{...video.input,requestId:'wrong'}},{configurationSnapshot:{...videoBinding,tokenCheckout:{maxChargeYuan:8}}}]){
      commit({...video,...patch});
      assert.deepEqual(eligible(),blocked);
    }
    console.log(JSON.stringify({canaryCapacity:'passed',networkCalls:0,paidCalls:0}));
  }finally{
    db().close();
    rmSync(fixture,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
