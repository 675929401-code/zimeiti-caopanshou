import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function verify(){
 const root=mkdtempSync(join(tmpdir(),'social-recovery-'));
 process.env.COMMERCE_DATA_DIR=root;
 const {db,get,put}=await import('../src/commerce/server/store');
 const {readSocialVideo,advanceSocialVideo,socialHistory}=await import('../src/commerce/server/social-video');
 const account={mainUserId:'test',username:'member',role:'user',memberStatus:'active'} as const;
 const bucket='social-video-jobs',owner='creator',other='second',id=randomUUID();
 const base={id,owner,created:Date.now(),mainUserId:account.mainUserId,price:0.02,workId:'000000000000000',
  providerVersion:'private-version',providerOrigin:'private-origin',notePage:'private-page',media:'private-file',task:'internal'};
 const originalFetch=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('Unexpected network request');};
 try{
  for(const status of ['quoted','charging','dispatching','polling','saving','settling','refunding','unknown','failed','done']){
   const value={...base,status,charged:!['quoted','charging','failed'].includes(status),refunded:status==='failed',
    asset:{id:'demo',name:'file.mp4',url:'/demo'},caption:'public only on completion'};
   put(bucket,id,owner,value);
   const job=readSocialVideo(owner,id);
   assert.equal(job?.status,status);
   assert.equal(readSocialVideo(other,id),undefined);
   assert.deepEqual(socialHistory(other),[]);
   assert.equal(socialHistory(owner).length,status==='quoted'?0:1);
   assert.equal(job?.refunded,status==='failed');
   assert.equal(Boolean(job?.asset),status==='done');
   assert.equal(Boolean(job?.caption),status==='done');
   for(const field of ['task','media','notePage','providerOrigin','providerVersion','owner','mainUserId'])assert.ok(!(field in job!));
   if(['charging','unknown','failed','done'].includes(status)){
    assert.deepEqual(await advanceSocialVideo(owner,account,id,false),job);
   }
   assert.deepEqual(get(bucket,id,owner),value);
  }
  assert.equal(calls,0);
  console.log(JSON.stringify({states:10,ownerIsolation:true,privateFieldsHidden:true,readOnly:true,refreshWhileChargingNoDebit:true,networkCalls:calls}));
 }finally{
  globalThis.fetch=originalFetch;
  db().close();
  rmSync(root,{recursive:true,force:true});
 }
}
void verify();
