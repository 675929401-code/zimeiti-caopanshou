import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {directorScenes,directorRoleTarget,sceneBriefKey} from '../src/commerce/shared/director-scenarios';
import {trialScene,describeTrialScene,sceneStamp} from '../src/commerce/server/director-trial-scene';
import {roleFromEntry} from '../src/commerce/shared/commerce-roles';
import {resolveRole,roleEntries,roleTarget} from '../src/commerce/server/commerce-roles';
import {assertDirectorTrial,trialDirection} from '../src/commerce/server/card-trial-workflow';
import {cardContractHash} from '../src/commerce/server/card-acceptance';
import {stableJson} from '../src/commerce/server/configuration-platform';
import {put} from '../src/commerce/server/store';
import type {JobInput,CardCanaryExecutionContext} from '../src/commerce/server/jobs';

const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id));');
const state=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
assert.ok(!state.commerceDatabase);
state.commerceDatabase=db;
const previous=globalThis.fetch;
let network=0;
globalThis.fetch=async()=>{network++;throw Error('offline test only')};
try{
 const op='director.default-director',key='default-director',owner='fixture';
 const card={id:'cv7',stableKey:key,executorType:'director',modelPolicy:{operationId:op}};
 const entries=roleEntries(),tasks=Object.keys(directorScenes) as (keyof typeof directorScenes)[];
 const prompts=tasks.map((task,i)=>{
   const entry=entries.find(e=>e.key==='scene.'+task);
   assert.ok(entry);
   return {id:'role-'+task,version:2,name:entry.name,promptKey:'role.scene-'+i,content:JSON.stringify(roleFromEntry(entry))};
 });
 const hashes=new Set([cardContractHash(card)]);
 const common=trialScene(card,undefined,[]);
 assert.equal(common,undefined);
 assert.equal(cardContractHash(card,undefined,common),cardContractHash(card));
 assert.throws(()=>trialScene(card,'missing',[]));
 assert.throws(()=>trialScene(card,'__proto__',[]));
 assert.throws(()=>trialScene({...card,stableKey:'brand'},tasks[0],[]));
 assert.throws(()=>trialScene({...card,executorType:'image_skill'},tasks[0],[]));
 assert.throws(()=>trialScene({...card,modelPolicy:{operationId:'director.other'}},tasks[0],[]));
 for(const [i,task] of tasks.entries()){
   const other=tasks[(i+1)%tasks.length],roleKey='scene.'+task;
   const sceneSource={id:'source-'+i,promptKey:sceneBriefKey(task),version:3,content:'仅在该场景加入标志 '+task+'。'};
   const unrelated={...sceneSource,promptKey:sceneBriefKey(other),content:'不应进入当前场景的相邻规则'};
   const scene=trialScene(card,task,[unrelated,sceneSource]);
   assert.ok(scene);assert.equal(scene.task,task);
   assert.throws(()=>trialScene(card,task,[sceneSource,sceneSource]));
   assert.throws(()=>trialScene(card,task,[{...sceneSource,content:' '}]));
   assert.equal(describeTrialScene(scene).sceneBriefVersion,3);
   assert.equal(trialScene(card,task,[unrelated])?.versionId,null);
   assert.equal(sceneStamp(scene).contentSha256,createHash('sha256').update(sceneSource.content).digest('hex'));
   const member={directorTurn:{settings:{sceneTask:task}}};
   const role=resolveRole(op,member,prompts);
   assert.equal(directorRoleTarget(op,task),roleKey);assert.equal(roleTarget(op,member),roleKey);
   assert.equal(role?.versionId,'role-'+task);
   const hash=cardContractHash(card,'shared-role-id',scene);
   assert.ok(!hashes.has(hash));hashes.add(hash);
   assert.notEqual(hash,cardContractHash(card,'shared-role-id'));
   assert.notEqual(hash,cardContractHash(card,'other-version',scene));
   assert.notEqual(hash,cardContractHash(card,'shared-role-id',{...scene,contentSha256:'changed'}));
   const candidate={card,role,scene,route:{operationId:op,id:'route'},prompt:{id:'pr',content:''},releaseId:'rl',manifestSha256:'snapshot'} as unknown as CardCanaryExecutionContext;
   const id='q'+i;
   const input:JobInput={requestId:id,kind:'agent',purpose:'commerce-card-canary',modelId:'m',director:key,
      trialScene:task,spokenLanguage:'中文',scriptDuration:15,prompt:'我是服装店主，拍出这件外套的细节。'};
   const q={schema:'commerce-card-canary-quote/v2',id,actorId:'admin',owner,context:candidate,modelId:'m',input,
      stableKey:key,cardVersionId:card.id,modelConfigHash:'cfg',releaseId:'rl',manifestSha256:'snapshot',status:'quoted',expiresAt:Date.now()+60000,
      inputFingerprint:createHash('sha256').update(stableJson(input)).digest('hex')};
   const binding={quoteId:id,inputFingerprint:q.inputFingerprint,clientRequestId:id,routeVersionId:'route',promptVersionId:'pr',
      cardVersionId:card.id,releaseId:q.releaseId,modelConfigHash:q.modelConfigHash,manifestSha256:q.manifestSha256};
   put('card-canary-quotes',id,owner,q);
   const text=trialDirection(input,[],candidate);
   assert.ok(text.includes(sceneSource.content)&&text.includes(directorScenes[task].name));
   assert.ok(!text.includes(unrelated.content));
   assertDirectorTrial(owner,op,input,binding,{candidate,modelId:'m'});
   assert.throws(()=>assertDirectorTrial(owner,op,{...input,trialScene:other},binding,{candidate,modelId:'m'}));
   assert.throws(()=>assertDirectorTrial(owner,op,input,binding,{candidate:{...candidate,scene:undefined},modelId:'m'}));
   assert.throws(()=>assertDirectorTrial(owner,op,input,binding,{candidate:{...candidate,role:resolveRole(op,{directorTurn:{settings:{sceneTask:other}}},prompts)},modelId:'m'}));
   put('card-canary-quotes',id,owner,{...q,status:'submitted',jobId:'job'});
   assertDirectorTrial(owner,op,input,binding,{jobId:'job',modelId:'m'});
   assert.throws(()=>assertDirectorTrial(owner,op,{...input,trialScene:other},binding,{jobId:'job',modelId:'m'}));
 }
 assert.equal(network,0);
 console.log(JSON.stringify({passed:true,scenes:tasks.length,uniqueHashes:hashes.size,network,paid:0}));
}finally{globalThis.fetch=previous;delete state.commerceDatabase;db.close();}
