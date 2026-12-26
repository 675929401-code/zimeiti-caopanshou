import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { claim, put } from '../src/commerce/server/store';
import { originalCanary, recentDepthCanary, withDepthConfirmation } from '../src/commerce/server/model-canary-recovery';

async function main(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE records (bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id));
 CREATE TABLE requests(request_key TEXT PRIMARY KEY,fingerprint TEXT,job_id TEXT);`);
 const state=globalThis as typeof globalThis & {commerceDatabase?:DatabaseSync};
 assert.ok(!state.commerceDatabase);
 state.commerceDatabase=sql;
 try{
  const actor='qa-admin', owner='qa-workspace';
  const q={id:randomUUID(),owner,actorId:actor,input:{kind:'video'},inputFingerprint:randomUUID(),status:'quoted',scenario:'depth',expiresAt:1};
  const task={id:randomUUID(),owner,status:'unknown',createdAt:10,input:{purpose:'commerce-canary',requestId:q.id},
    configurationSnapshot:{quoteId:q.id,clientRequestId:q.id,inputFingerprint:q.inputFingerprint}};
  const pending=()=>originalCanary(actor,owner,q.id);
  const recent=()=>recentDepthCanary(actor,owner);
  put('model-canary-quotes',q.id,owner,q);
  assert.equal(pending(),null);assert.equal(recent(),null);
  let count=0;
  async function issue(){
    await Promise.resolve();
    count++;
    assert.ok(claim(owner+':'+q.id,'fingerprint',task.id).created);
    put('jobs',task.id,owner,task);
    // Lose the reply before writing back quote.jobId.
    throw Error('response lost');
  }
  const both=await Promise.allSettled([withDepthConfirmation(actor,owner,issue),withDepthConfirmation(actor,owner,issue)]);
  assert.deepEqual(both.map(x=>x.status==='rejected'?x.reason.message:null),['response lost','另一窗口正在提交联合验收，请稍后找回原任务。']);
  assert.equal(count,1);
  assert.equal(pending()?.id,task.id);
  assert.equal(recent()?.id,task.id);
  assert.equal(recentDepthCanary('other',owner),null);
  assert.equal(recentDepthCanary(actor,'other'),null);
  assert.throws(()=>originalCanary('other',owner,q.id),/找不到/);
  assert.throws(()=>originalCanary(actor,'other',q.id),/找不到/);
  await assert.rejects(()=>withDepthConfirmation(actor,owner,issue),/还没有明确结果/);
  assert.equal(count,1);
  const {confirmModelCanaryQuote}=await import('../src/commerce/server/model-canary');
  const matched=await confirmModelCanaryQuote(actor,owner,q.id,q.inputFingerprint);
  assert.equal(matched.job.id,task.id);
  assert.equal(matched.job.status,'unknown');
  await assert.rejects(()=>confirmModelCanaryQuote(actor,owner,q.id,'wrong'),/指纹不一致/);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM requests').get()?.n,1);
  put('jobs',task.id,owner,{...task,status:'succeeded',assetIds:['local-test-only']});
  assert.equal(recent()?.assetIds[0],'local-test-only');
  assert.equal(await withDepthConfirmation(actor,owner,async()=>true),true);
  put('jobs',task.id,owner,{...task,configurationSnapshot:{...task.configurationSnapshot,inputFingerprint:'wrong'}});
  assert.throws(recent,/不一致/);
  put('jobs',task.id,owner,{...task,input:{...task.input,purpose:'member'}});
  assert.throws(pending,/不一致/);
  put('jobs',task.id,owner,task);
  put('model-canary-quotes',q.id,owner,{...q,status:'submitted',jobId:randomUUID()});
  assert.throws(pending,/不一致/);
  console.log('PASS in-memory SQLite, lost reply, refresh before binding, concurrent confirmation, expired quote replay, unchanged original, owner and actor boundaries, corrupt records. No wallet/provider.');
 }finally{delete state.commerceDatabase;sql.close();}
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
