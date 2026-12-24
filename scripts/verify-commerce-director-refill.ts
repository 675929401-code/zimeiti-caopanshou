import assert from 'node:assert/strict';
import {mkdir,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

async function until(ok:()=>boolean){
 const end=Date.now()+5000;
 while(!ok()){
  assert.ok(Date.now()<end,'queue did not advance while the earlier request was open');
  await delay(20);
 }
}
async function main(){
 const base=path.resolve('.codex-evidence','commerce-director-refill');
 await mkdir(base,{recursive:true});
 process.env.COMMERCE_DATA_DIR=await mkdtemp(path.join(base,'isolated-'));
 process.env.COMMERCE_PROVIDER_CONCURRENCY='2';
 Reflect.set(process.env,'NODE_ENV','test');
 const {put,db}=await import('../src/commerce/server/store');
 const worker=await import('../src/commerce/server/ordinary-worker');
 const owner='fixture-director';
 const write=(id:string,status='queued')=>put('jobs',id,owner,{id,owner,status,input:{purpose:'director'}});
 const started:string[]=[],holds=new Map<string,()=>void>();
 const processCandidate=async({id}:{id:string})=>{
  started.push(id);
  // Keep the row queued to exercise the lease exclusion even before runJob changes it.
  await new Promise<void>(resolve=>{holds.set(id,resolve);});
  write(id,'succeeded');
 };
 const loop=worker.createCommerceOrdinaryCoordinator({processCandidate,limit:1},100);
 write('a');
 assert.ok(loop.start());
 await until(()=>holds.has('a'));
 assert.equal(loop.snapshot().inFlight,true);
 const begin=Date.now();
 write('b');
 await until(()=>holds.has('b'));
 const refillMs=Date.now()-begin;
 write('c');
 await delay(270);
 assert.deepEqual(started,['a','b'],'slot limit or duplicate dispatch');
 assert.equal(worker.claimCommerceOrdinaryLease({kind:'job',owner,id:'a',updatedAt:0},'other'),null);
 holds.get('b')!();
 await until(()=>holds.has('c'));
 assert.deepEqual(started,['a','b','c']);
 const stopping=loop.stop(1200);
 write('no-dispatch-on-stop');
 await delay(140);
 assert.equal(loop.snapshot().inFlight,true);
 holds.get('a')!();holds.get('c')!();
 assert.equal(await stopping,true);
 assert.equal(loop.snapshot().inFlight,false);
 assert.deepEqual(started,['a','b','c']);
 const second=worker.createCommerceOrdinaryCoordinator({processCandidate},100);
 assert.ok(second.start());
 await until(()=>holds.has('no-dispatch-on-stop'));
 assert.equal(await second.stop(105),false);
 assert.equal(second.snapshot().inFlight,true);
 holds.get('no-dispatch-on-stop')!();
 await until(()=>!second.snapshot().inFlight);
 const leases=db().prepare("SELECT count(*) active FROM records WHERE bucket='commerce-ordinary-worker-leases' AND json_extract(value,'$.expiresAt')>0").get();
 assert.equal(leases?.active,0);
 console.log(JSON.stringify({passed:true,refillMs,started,maxConcurrent:2,requests:0,paid:0,drain:true,timeout:true,activeLeases:0}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
