import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function verify(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'commerce-voice-draft-'));
 process.env.COMMERCE_DATA_DIR=dir;
 Reflect.set(process.env,'NODE_ENV','test');
 const network=globalThis.fetch;
 let requests=0;
 globalThis.fetch=async()=>{requests++;throw Error('NETWORK_FORBIDDEN');};
 const store=await import('../src/commerce/server/store');
 try{
  const {readOwnedVoiceDraft,voiceJob,publicVoiceJob}=await import('../src/commerce/server/voice-jobs');
  const owner='owner-a',user='user-a',id='job-a',text='private-audio-input';
  const parameters={speedRatio:1.25,pitch:-1,emotion:'neutral',format:'wav',sampleRate:48000};
  const input={voiceId:'published-id',speakerId:'public-speaker-id',text,textHash:createHash('sha256').update(text).digest('hex'),parameters,configHash:'not-for-client'};
  const row={owner,mainUserId:user,id,status:'succeeded',input,events:[],quoteId:'must-not-reuse'};
  const save=(value:unknown)=>store.put('voice-jobs',id,owner,value);
  save(row);
  const draft=readOwnedVoiceDraft(owner,user,id);
  assert.deepEqual(draft,{jobId:id,voiceId:input.voiceId,speakerId:input.speakerId,text,parameters});
  assert.ok(!JSON.stringify(publicVoiceJob(voiceJob(owner,id)!)).includes(text));
  assert.equal(readOwnedVoiceDraft('owner-b',user,id),undefined);
  assert.equal(readOwnedVoiceDraft(owner,'user-b',id),undefined);
  assert.equal(readOwnedVoiceDraft(owner,user,'missing'),undefined);
  assert.equal(readOwnedVoiceDraft(owner,'',id),undefined);
  assert.deepEqual(voiceJob(owner,id),row);
  assert.equal(store.list('voice-quotes',owner).length,0);
  for(const status of ['queued','failed','billing_pending','submission_unknown','cancelled','running']){
    save({...row,status});assert.equal(readOwnedVoiceDraft(owner,user,id),undefined);
  }
  save({...row,input:{...input,text:'wrong text'}});assert.equal(readOwnedVoiceDraft(owner,user,id),undefined);
  assert.equal(requests,0);
  console.log('PASS owner and main-account boundaries, text integrity, parameters, terminal status, public redaction, zero new quotes and zero network');
 }finally{
  globalThis.fetch=network;
  (store.db() as unknown as {close:()=>void}).close();
  await fs.rm(dir,{recursive:true,force:true});
 }
}
void verify().catch(e=>{console.error(e);process.exitCode=1;});
