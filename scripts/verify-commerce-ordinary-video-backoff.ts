import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

async function main(){
 const state=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
 assert.equal(state.commerceDatabase,undefined);
 const database=state.commerceDatabase=new DatabaseSync(':memory:');
 const previousFetch=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('Unexpected network request');};
 try{
  database.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id))');
  const {commerceOrdinaryCandidates,claimCommerceOrdinaryLease,releaseCommerceOrdinaryLease}=await import('../src/commerce/server/ordinary-worker');
  const now=2_000_000,owner='isolated',base={status:'unknown',input:{kind:'video'},model:{source:'main'},
   error:'VIDEO_SUBMISSION_UNCONFIRMED',dispatchedAt:now-900_000};
  const insert=database.prepare('INSERT INTO records VALUES(?,?,?,?,?)');
  const job=(id:string,changes:Record<string,unknown>={},age=5_000)=>
   insert.run('jobs',id,owner,JSON.stringify({id,owner,...base,...changes}),now-age);
  const candidates=(at=now,limit=32)=>commerceOrdinaryCandidates(limit,at);
  const ids=(at=now)=>candidates(at).map(item=>item.id).sort();

  job('stale',{},299_999);
  job('new-work',{status:'queued',dispatchedAt:undefined},0);
  assert.deepEqual(candidates(now,1).map(item=>item.id),['new-work'],'filter before LIMIT');
  assert.deepEqual(ids(now+1),['new-work','stale'],'eligible after five minutes');
  const due=candidates(now+1,1)[0];
  const lease=claimCommerceOrdinaryLease(due,'fixture',now+1,10_000);
  assert.ok(lease);
  assert.ok(releaseCommerceOrdinaryLease(lease));
  assert.deepEqual(ids(now+300_000),['new-work'],'failed read must not cause a hot loop');
  assert.deepEqual(ids(now+300_001),['new-work','stale']);

  job('before-grace',{dispatchedAt:now-59_999});
  job('after-grace',{dispatchedAt:now-60_000});
  job('blank-task',{providerTaskId:''});
  job('null-task',{providerTaskId:null});
  job('too-recent',{providerTaskId:'has-id'},4_999);
  job('task',{providerTaskId:'has-id'});
  job('different-error',{error:'OTHER'});
  job('missing-error',{error:undefined});
  job('custom',{model:{source:'custom'}});
  job('legacy',{dispatchedAt:undefined});
  job('image',{input:{kind:'image'}});
  job('processing',{status:'processing'});
  job('saving',{status:'saving'});
  job('manual',{input:{kind:'agent'},directorReceiptReview:true});
  job('token',{videoQuoteExceeded:true,providerTaskId:'known'});
  job('settle',{status:'failed'});
  insert.run('billing','settle',owner,JSON.stringify({status:'refund_pending'}),now);
  database.exec('PRAGMA query_only=ON');
  assert.deepEqual(ids(),['before-grace','custom','different-error','image','legacy','missing-error','new-work','processing','saving','settle','task']);
  assert.equal(ids(now+1).includes('before-grace'),false);
  assert.equal(ids(now+1).includes('too-recent'),true);
  assert.equal(calls,0);
  console.log('PASS in-memory auto selection, one-minute grace, five-minute retry, failed read, batch priority, ordinary polling and settlement. No network or billing.');
 }finally{globalThis.fetch=previousFetch;delete state.commerceDatabase;database.close();}
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
