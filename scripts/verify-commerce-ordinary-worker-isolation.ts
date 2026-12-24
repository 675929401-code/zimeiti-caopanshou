import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {DurableQueueLoop} from '../src/lib/durable-queue-loop';
import * as store from '../src/commerce/server/store';

async function until(ok:()=>boolean,message:string){
 const deadline=Date.now()+2000;
 while(!ok()){
  assert.ok(Date.now()<deadline,message);
  await delay(10);
 }
}

async function main(){
 const database=new DatabaseSync(':memory:');
 database.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id))');
 const globals=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
 assert.equal(globals.commerceDatabase,undefined);
 globals.commerceDatabase=database;
 const owner='fixture',started:string[]=[],holds=new Map<string,()=>void>(),warnings:string[]=[];
 const write=(id:string,status:string,purpose='video')=>{
  store.put('jobs',id,owner,{id,status,input:{purpose}});
  database.prepare("UPDATE records SET updated=updated-10000 WHERE bucket='jobs' AND id=?").run(id);
 };
 const hold=async(id:string)=>{
  started.push(id);
  await new Promise<void>(resolve=>holds.set(id,resolve));
  write(id,'succeeded');
  if(id==='poll')throw Error('simulated poll failure');
 };
 const mocks:Record<string,unknown>={
  'node:crypto':{default:crypto},'node:os':{default:os},'../../lib/durable-queue-loop':{DurableQueueLoop},
  './store':store,'./prompt-assist-reference':{referencePreparationLeaseBucket:'references'},
  './worker-runtime-observation':{recordCommerceWorkerSettings:()=>{}},
  './voice-replace':{voiceReplacementCandidates:()=>[]},
  './jobs':{job:(id:string)=>store.get('jobs',id,owner),runJob:hold,recoverSavingJob:hold,refreshJob:hold,
   jobExecutionLeaseMs:()=>60000,undispatchedRecoveryLeaseMs:()=>60000},
 };
 const moduleExports={};
 const source=ts.transpileModule(readFileSync('src/commerce/server/ordinary-worker.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:false},
 }).outputText;
 runInNewContext(source,{
  exports:moduleExports,require:(key:string)=>mocks[key]??{},process:{pid:1,env:{COMMERCE_PROVIDER_CONCURRENCY:'3'}},
  console:{warn:(message:string)=>warnings.push(message)},__commerceAssetMaintenanceAt:Date.now(),
  setInterval,clearInterval,setTimeout,clearTimeout,
 });
 const worker=moduleExports as typeof import('../src/commerce/server/ordinary-worker');
 const loop=worker.createCommerceOrdinaryCoordinator({limit:1},100);
 const candidate=(id:string)=>({kind:'job' as const,id,owner,updatedAt:0});
 try{
  write('save','saving');
  assert.ok(loop.start());
  await until(()=>holds.has('save'),'save did not start');
  write('poll','processing');
  await until(()=>holds.has('poll'),'save blocked the next poll');
  const at=Date.now();
  write('director','queued','director');
  await until(()=>holds.has('director'),'save or poll blocked director');
  const refillMs=Date.now()-at;
  assert.equal(worker.claimCommerceOrdinaryLease(candidate('save'),'second'),null);
  assert.equal(worker.claimCommerceOrdinaryLease(candidate('fourth'),'second'),null);
  write('later','queued','director');
  await delay(220);
  assert.deepEqual(started,['save','poll','director']);
  holds.get('poll')!();
  await until(()=>holds.has('later'),'failed poll leaked a slot');
  assert.equal(warnings.length,1);
  // Simulate losing a heartbeat. An unfinished local save must not be launched twice.
  database.prepare("UPDATE records SET value=json_set(value,'$.expiresAt',0) WHERE id='job:save'").run();
  holds.get('later')!();
  write('next','queued','director');
  await until(()=>holds.has('next'),'lost lease hid the next queued job');
  assert.deepEqual(started,['save','poll','director','later','next']);
  const stop=loop.stop(1500);
  write('after-stop','queued','director');
  holds.get('director')!();holds.get('next')!();
  await delay(125);
  assert.equal(loop.snapshot().inFlight,true);
  assert.equal(holds.has('after-stop'),false);
  holds.get('save')!();
  assert.equal(await stop,true);
  assert.equal(loop.snapshot().inFlight,false);
  let done=false;
  const manual=worker.reconcileCommerceOrdinaryBatch({candidates:[candidate('manual')],processCandidate:c=>hold(c.id)}).then(()=>{done=true;});
  await until(()=>holds.has('manual'),'manual reconcile did not start');
  await delay(20);
  assert.equal(done,false);
  holds.get('manual')!();await manual;
  assert.equal(done,true);
  const draining=worker.createCommerceOrdinaryCoordinator({},100);
  assert.ok(draining.start());
  await until(()=>holds.has('after-stop'),'new worker could not recover queued job');
  assert.equal(await draining.stop(105),false);
  assert.ok(draining.snapshot().inFlight);
  holds.get('after-stop')!();
  await until(()=>!draining.snapshot().inFlight,'timed out task leaked');
  assert.equal(database.prepare("SELECT count(*) active FROM records WHERE bucket='commerce-ordinary-worker-leases' AND json_extract(value,'$.expiresAt')>0").get()?.active,0);
  console.log(JSON.stringify({passed:true,refillMs,started,concurrency:3,drain:true,timeout:true,manual:true,providerCalls:0}));
 }finally{
  for(const release of holds.values())release();
  await loop.stop(500);
  delete globals.commerceDatabase;
  database.close();
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
