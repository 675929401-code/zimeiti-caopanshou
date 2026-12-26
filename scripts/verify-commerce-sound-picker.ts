import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {openDirectorSelection,soundSelectionUsage,soundSelectionNumber,type AttachedFile} from '../src/commerce/components/commerce-agent/director-picker-selection';
import {selectionError,type SelectionLimits} from '../src/commerce/components/commerce-agent/material-selection';
import type {MaterialSlot} from '../src/commerce/components/commerce-agent/catalog';

const sound:MaterialSlot={id:'sounds',label:'声音',min:0,max:10,kinds:['audio']};
const limits:SelectionLimits={total:30,byKind:{image:30,audio:10}};
const item=(id:string,partnerId?:string):AttachedFile=>({id,partnerId,name:id,slot:sound.id,url:'/media/'+id,type:'audio/wav',size:4096});
const role:AttachedFile={...item('role'),type:'image/png',slot:'roles'};
const voice=item('paired','role'),beat=item('rhythm');
const open=openDirectorSelection([role,voice,beat],'sounds',true);
assert.deepEqual(open.chosen.map(v=>v.id),['rhythm']);
assert.deepEqual(soundSelectionUsage(open.outside,'sounds',10,open.chosen.length,limits),{count:1,capacity:9,reserved:1,total:2,audioLimit:10});
assert.deepEqual(soundSelectionUsage([role,voice,beat],'sounds',10,0,limits),{count:1,capacity:9,reserved:1,total:2,audioLimit:10});
assert.equal(soundSelectionUsage(open.outside,'sounds',10,0,{...limits,total:3}).capacity,1);
assert.equal(soundSelectionUsage([role,voice],'sounds',10,0,{...limits,total:2}).capacity,0);
assert.equal(soundSelectionUsage([],'sounds',10,0).capacity,3);
assert.equal(soundSelectionUsage([],'sounds',2,0,limits).capacity,2);
assert.equal(soundSelectionUsage([],'sounds',10,0,{total:15,byKind:{audio:0}}).capacity,0);

assert.equal(soundSelectionNumber(soundSelectionUsage([beat],'sounds',3,1),1,0),2);
assert.equal(soundSelectionNumber(soundSelectionUsage([role,voice],'sounds',10,2,limits),2,0),1);
assert.equal(soundSelectionNumber(soundSelectionUsage([role,voice],'sounds',10,2,limits),2,1),2);
let matrix=0;
for(const max of [1,3,10])for(const total of [3,6,15,30])for(const audio of [0,1,3,10])for(const count of [0,1,2,3]){
 const current={total,byKind:{audio}},outside=[role,...Array.from({length:count},(_,i)=>item('voice-'+i,'role'))];
 const usage=soundSelectionUsage(outside,sound.id,max,0,current);
 for(let i=0;i<=usage.capacity;i++){
   const chosen=Array.from({length:i},(_,j)=>item('choice-'+j));
   assert.equal(!selectionError(outside,chosen,item('extra'),{...sound,max},current),i<usage.capacity);
   matrix++;
 }
}
async function verifyCatalog(){
 Reflect.set(process.env,'NODE_ENV','test');
 const root=await mkdtemp(path.join(tmpdir(),'commerce-voice-catalog-'));
 const file=path.join(root,'catalog.sqlite');
 process.env.VOICE_SQLITE_PATH=file;
 process.env.COMMERCE_DATA_DIR=root;
 const fixture=new Database(file);
 let close:(()=>void)|undefined;
 try{
   fixture.exec('CREATE TABLE Voice(id TEXT,speakerId TEXT,name TEXT,language TEXT,gender TEXT,category TEXT,description TEXT,tags TEXT,type TEXT,isActive INTEGER,isRecommended INTEGER); CREATE TABLE VoiceCatalogOverride(speakerId TEXT PRIMARY KEY,isActive INTEGER,isRecommended INTEGER,name TEXT,description TEXT)');
   const {getVoiceReadonlyDb}=await import('../src/lib/voice-studio/db');
   close=()=>getVoiceReadonlyDb().close();
   const bridge=await import('../src/commerce/server/voice-bridge');
   bridge.setCommerceVoiceBridgeForTesting({providerSnapshot:async()=>({configured:false,source:'none'}),pricing:(charCount,modelId)=>({charCount,pricing:{id:'test',name:'TTS',modelId,totalPrice:1,totalChars:1000,costPrice:0.01,unit:'千字符',profitMargin:100,isActive:true},sellPriceRmb:0.02,costPriceRmb:0.01,profitRmb:0.01,creditsToCharge:1})});
   const baseline=await bridge.commerceVoiceCatalog();
   assert.ok(baseline.length>1);
   const first=baseline[0];
   assert.equal(first.voiceId,'v2-'+first.speakerId);
   fixture.prepare('INSERT INTO Voice(id,speakerId,isActive) VALUES(?,?,?)').run('admin-row',first.speakerId,1);
   fixture.prepare('INSERT INTO VoiceCatalogOverride(speakerId,isActive,name) VALUES(?,?,?)').run(first.speakerId,1,'测试重命名');
   const active=(await bridge.commerceVoiceCatalog()).find(x=>x.speakerId===first.speakerId);
   assert.equal(active?.voiceId,first.voiceId);
   assert.equal(active?.name,'测试重命名');
   assert.equal(active?.generationReady,false);
   fixture.prepare('UPDATE VoiceCatalogOverride SET isActive=0 WHERE speakerId=?').run(first.speakerId);
   assert.equal((await bridge.commerceVoiceCatalog()).some(x=>x.speakerId===first.speakerId),false);
   await assert.rejects(bridge.freezeCommerceVoiceInput({voiceId:first.voiceId,text:'核对已下架的音色'}),{code:'VOICE_NOT_AVAILABLE'});
   bridge.setCommerceVoiceBridgeForTesting(undefined);
   console.log(JSON.stringify({matrix,catalog:baseline.length,stablePublicId:true,delistedBlocked:true,providerRequests:0,paid:0}));
 }finally{
   close?.();fixture.close();await rm(root,{recursive:true,force:true});
 }
}
void verifyCatalog().catch(error=>{console.error(error);process.exitCode=1;});
