import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import type {Job} from '../src/commerce/server/jobs';
import type {Model} from '../src/commerce/server/models';
import {selectPrequoteModel,assertFrozenPrequoteSelection} from '../src/commerce/server/prequote-model-selection';

const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE records(bucket TEXT NOT NULL,id TEXT NOT NULL,owner TEXT NOT NULL,value TEXT NOT NULL,
 updated INTEGER NOT NULL,PRIMARY KEY(bucket,id));
 CREATE INDEX records_owner ON records(bucket,owner,updated);`);
const health={} as typeof import('../src/commerce/server/video-funding-health');
const source=ts.transpileModule(readFileSync('src/commerce/server/video-funding-health.ts','utf8'),{compilerOptions:{
 module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
}}).outputText;
let now=1750000000000;
const queryPlans:string[]=[];
const mockDb={prepare(sql:string){
 if(sql.startsWith('SELECT'))queryPlans.push(sql);
 return db.prepare(sql);
}};
runInNewContext(source,{exports:health,Date:{now:()=>now},require:(name:string)=>{
 assert.equal(name,'./store');return {db:()=>mockDb};
}});
const model:Model={kind:'video',source:'main',id:'pm_'+'x'.repeat(24),displayName:'同款',publicPrice:2,costPrice:1,
  billingUnit:'output_second',configHash:'a'.repeat(64),capabilities:{available:true,executionSupported:true}};
const alternate={...model,id:'pm_'+'y'.repeat(24)};
const newConfig={...model,configHash:'b'.repeat(64)};
function outcome(status:Job['status'],at=now,error='UPSTREAM_BALANCE_EXHAUSTED'):Job{
 return {id:'private-job',owner:'owner-A',input:{kind:'video'},status,model,dispatchedAt:at-100,events:[{at,stage:status}],error} as Job;
}
const active=(owner='other-owner')=>health.videoFundingHealth(owner)(model);
const route={id:'video.generate',kind:'video' as const,revision:7,modelId:model.id,modelCandidateIds:[model.id,alternate.id],selection:'operation-default' as const};
const original=selectPrequoteModel(route,[model,alternate]);
assert.equal(active(),false);
health.recordVideoFundingOutcome(outcome('unknown'));
health.recordVideoFundingOutcome(outcome('failed',now,'VIDEO_SUBMISSION_UNCONFIRMED'));
health.recordVideoFundingOutcome(outcome('failed',now,'UPSTREAM_BALANCE_EXHAUSTED?'));
health.recordVideoFundingOutcome({...outcome('failed'),dispatchedAt:undefined});
assert.equal(active(),false);
health.recordVideoFundingOutcome(outcome('failed'));
assert.equal(active(),true);
assert.equal(health.videoFundingHealth('other-owner')(newConfig),false);
assert.equal(health.videoFundingHealth('other-owner')(alternate),false);
const stored=db.prepare("SELECT * FROM records WHERE bucket='video-funding-health'").get()!;
assert.equal(stored.owner,'system');
assert.deepEqual(JSON.parse(String(stored.value)),{at:now,blocked:true});
assert.doesNotMatch(JSON.stringify(stored),/owner-A|private-job|UPSTREAM_BALANCE/);
const candidates=health.videoCatalogForNewQuote('other-owner',[model,alternate]);
const chosen=selectPrequoteModel(route,candidates);
assert.equal(chosen.model.id,alternate.id);
assert.equal(chosen.snapshot.fallbackUsed,true);
assert.throws(()=>selectPrequoteModel({...route,modelCandidateIds:[model.id],selection:'user-selection'},candidates),/上游余额不足/);
assert.equal(model.capabilities.available,true);
assertFrozenPrequoteSelection(original.snapshot,route,model);
health.recordVideoFundingOutcome(outcome('succeeded',now-10));
assert.equal(active(),true);
health.recordVideoFundingOutcome(outcome('succeeded',++now));
assert.equal(active(),false);
health.recordVideoFundingOutcome(outcome('failed',++now));
now+=299_999;
assert.equal(active(),true);
now++;
assert.equal(active(),false);
const put=db.prepare("INSERT INTO records VALUES('jobs',?,'owner-A',?,?)");
put.run('new',JSON.stringify(outcome('failed')),now);
assert.equal(active('owner-A'),true);
assert.equal(active('owner-B'),false);
put.run('stale',JSON.stringify(outcome('succeeded',now-310000)),now+1);
assert.equal(active('owner-A'),true);
put.run('ok',JSON.stringify(outcome('succeeded',++now)),now);
assert.equal(active('owner-A'),false);
put.run('quota',JSON.stringify(outcome('failed',++now,'VIDEO_SUBMISSION_REJECTED_QUOTA')),now);
assert.equal(active('owner-A'),true);
assert.equal(active('owner-B'),false);
health.recordVideoFundingOutcome(outcome('failed',++now,'VIDEO_SUBMISSION_REJECTED_PORTRAIT'));
assert.equal(active('owner-B'),false);
health.recordVideoFundingOutcome(outcome('failed',++now,'VIDEO_SUBMISSION_REJECTED_QUOTA'));
assert.equal(active('owner-B'),true);
assert.equal(health.videoFundingHealth('owner-B')(alternate),false);
health.recordVideoFundingOutcome(outcome('succeeded',++now));
assert.equal(active('owner-A'),false);
for(const query of new Set(queryPlans)){
 const parameters=query.includes("bucket='jobs'")?['owner-A',now-300000]:['video-funding-health',now-300000,now];
 const detail=db.prepare('EXPLAIN QUERY PLAN '+query).all(...parameters).map(row=>String(row.detail)).join('\n');
 assert.match(detail,/SEARCH records USING INDEX records_owner/);
 assert.doesNotMatch(detail,/SCAN records/);
}
db.close();
assert.doesNotThrow(()=>health.recordVideoFundingOutcome(outcome('failed')));
console.log('PASS 线路缺额隔离、匿名标记、同配置成功与五分钟恢复、旧报价不变、错误不影响原单、两条读取均走索引');
