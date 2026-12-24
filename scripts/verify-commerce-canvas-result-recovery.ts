import {videoFailureNotice} from '../src/lib/video-submission-diagnostics';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import type {Workflow} from '../src/commerce/server/workflows';

async function main(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE records (bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id))');
 const save=db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?)');
 const read=db.prepare('SELECT value FROM records WHERE bucket=? AND id=? AND owner=?');
 const get=(bucket:string,id:string,owner:string)=>{
   const record=read.get(bucket,id,owner);
   return record?JSON.parse(String(record.value)):undefined;
 };
 const put=(bucket:string,id:string,owner:string,value:unknown)=>save.run(bucket,id,owner,JSON.stringify(value),Date.now());
 const clicks:string[]=[];
 let jobState='save_failed',pollResult='unknown',requestId='request';
 const path='src/commerce/server/workflows.ts';
 const source=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 const dependencies:Record<string,unknown>={
  '../../lib/video-submission-diagnostics':{videoFailureNotice},
  './store':{db:()=>db,get,put,transaction:(fn:()=>unknown)=>fn()},
  './canvas-import-review':{assertCanvasExecutionAllowed:(owner:string)=>assert.equal(owner,'a')},
  '../shared/canvas-schema':{graphOrder:()=>['clip'],executionEdges:()=>[]},
  './jobs':{
   job:(id:string,owner:string)=>{assert.equal(owner,'a');assert.equal(id,'job');return {id,input:{requestId},status:jobState,assetIds:['result']};},
   retrySave:(id:string,owner:string)=>{assert.equal(owner,'a');assert.equal(id,'job');clicks.push('save');jobState='succeeded';},
   refreshJob:()=>{if(jobState==='unknown'){clicks.push('read');jobState=pollResult;}},
   createJob:()=>assert.fail('unexpected new job'),
   runJob:()=>assert.fail('unexpected dispatch')
  }
 };
 runInNewContext(source,{exports,require:(name:string)=>dependencies[name]||{}});
 const {latestCanvasWorkflow,resumeWorkflow,advanceWorkflow,publicWorkflow}=exports as typeof import('../src/commerce/server/workflows');
 const base:Workflow={id:'run',owner:'a',canvasId:'canvas',createdAt:7,updatedAt:8,title:'旧画布',nodes:[{id:'clip',data:{kind:'video',prompt:'片段',label:'片段'}}],edges:[],status:'blocked',steps:{clip:{status:'save_failed',jobId:'job',requestId}}};
 const uncertain={...base,error:'生成短片：VIDEO_SUBMISSION_UNCONFIRMED。后续节点未提交。',steps:{clip:{...base.steps.clip,status:'unknown'}}};
 const safe=publicWorkflow(uncertain);
 assert.match(safe.error||'',/尚未确认视频请求是否已受理.+核对原任务并继续/);
 assert.doesNotMatch(safe.error||'',/VIDEO_|已退款|已扣款|未扣款/);
 assert.match(uncertain.error,/VIDEO_SUBMISSION_UNCONFIRMED/);
 assert.match(publicWorkflow({...uncertain,error:'VIDEO_PROVIDER_POLL_UNCONFIRMED'}).error||'',/查不到视频处理进度/);
 assert.match(publicWorkflow({...uncertain,error:'VIDEO_TOKEN_BILLING_REVIEW'}).error||'',/费用仍需核对/);
 const rejected=publicWorkflow({...uncertain,error:'VIDEO_SUBMISSION_REJECTED_ACCESS https://api.example.invalid/key',steps:{clip:{...base.steps.clip,status:'failed'}}});
 assert.doesNotMatch(rejected.error||'',/VIDEO_|https|api\.example|已退款/);
 assert.match(rejected.error||'',/新报价/);
 assert.match(publicWorkflow(base).error||'',/重试保存原结果并继续/);
 const pending={...uncertain,steps:{clip:{...base.steps.clip,status:'processing'}}};
 put('workflows','run','a',pending);
 jobState='processing';
 await assert.rejects(()=>resumeWorkflow('run','a',false,true),/没有可重试保存/);
 assert.equal(clicks.length,0);
 jobState='save_failed';
 put('workflows','run','a',base);
 put('workflows','other','b',{...base,id:'other',owner:'b',createdAt:5000});
 for(let i=0;i<501;i++)put('workflows','f'+i,'a',{...base,id:'f'+i,canvasId:'different',createdAt:i+20});
 put('workflows','older','a',{...base,id:'older',createdAt:5});
 assert.equal(latestCanvasWorkflow('a','canvas')?.id,'run');
 assert.equal(latestCanvasWorkflow('b','canvas')?.id,'other');
 assert.equal(latestCanvasWorkflow('b','different'),undefined);
 await assert.rejects(()=>resumeWorkflow('run','b',false,true),/不存在/);
 await assert.rejects(()=>resumeWorkflow('run','a',true,true),/新报价/);
 assert.equal((await resumeWorkflow('run','a')).status,'blocked');
 assert.equal(clicks.length,0);
 requestId='unrelated';
 await assert.rejects(()=>resumeWorkflow('run','a',false,true),/不一致/);
 assert.equal(clicks.length,0);
 requestId='request';
 assert.equal((await resumeWorkflow('run','a',false,true)).status,'waiting');
 await resumeWorkflow('run','a',false,true);
 await advanceWorkflow('run','a');
 const recovered=latestCanvasWorkflow('a','canvas');
 assert.equal(recovered?.status,'succeeded');
 assert.equal(recovered?.steps.clip.jobId,'job');
 assert.equal(recovered?.steps.clip.output?.assets[0]?.id,'result');
 assert.deepEqual(clicks,['save']);
 base.steps.clip.status='unknown';
 for(const outcome of ['unknown','failed','save_failed']){
   put('workflows','run','a',base);
   jobState='unknown';pollResult=outcome;
   await assert.rejects(()=>resumeWorkflow('run','a',false,true),/没有可重试保存/);
   const updated=await resumeWorkflow('run','a');
   assert.equal(updated.status,'blocked');
   assert.equal(updated.steps.clip.status,outcome);
   assert.equal(latestCanvasWorkflow('a','canvas')?.steps.clip.status,outcome);
 }
 assert.deepEqual(clicks,['save','read','read','read']);
 const client=readFileSync('src/commerce/components/commerce-agent/canvas-live.tsx','utf8');
 assert.match(client,/outOfDate&&!live&&!unsettled/);
 assert.match(client,/needsSave\?'retry-save':'resume'/);
 assert.match(client,/encodeURIComponent\(assetId\)\+'\?download=1'/);
 db.close();
 console.log('Canvas recovery passed: 501 newer runs, owner isolation, 1 original save, 0 new dispatches, 3 late responses');
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
