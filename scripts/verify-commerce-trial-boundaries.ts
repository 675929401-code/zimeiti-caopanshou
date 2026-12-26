import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cleanCardChecks,recommendedCardChecks,retainDraftSettings} from '../src/commerce/shared/card-checks';
import {evaluateCommerceCardContractTests} from '../src/commerce/server/configuration-admin';
import {inspectCardTrial,readCardCanaryVideoDraft,readSavedCanaryComparison,recoverCardTrial,confirmCardCanaryQuote} from '../src/commerce/server/card-canary';
import {createHash} from 'node:crypto';
import {stableJson} from '../src/commerce/server/configuration-platform';
import {assertDirectorTrial,trialDirection} from '../src/commerce/server/card-trial-workflow';
import {assertCommerceWorkflowEntry} from '../src/commerce/server/fixed-assist-model';
import type {CardCanaryExecutionContext,JobInput} from '../src/commerce/server/jobs';
import {put} from '../src/commerce/server/store';

async function main(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id)); CREATE TABLE requests(request_key TEXT PRIMARY KEY,fingerprint TEXT,job_id TEXT);');
 const state=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
 assert.ok(!state.commerceDatabase);
 state.commerceDatabase=db;
 const prior=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('network forbidden')};
 try{
  const source={executor_type:'director',display:{sort:11,recommended:true,visibility:'members'},model_policy:{operationId:'director.pair'},knowledge_document_ids:['manual'],video_defaults:{duration:15},
   input_fields:[{id:'scriptDuration',type:'number',title:'时长',required:true,defaultValue:15,validation:{min:5,max:90}}],
   material_slots:[{id:'clothes',label:'外套',responsibility:'商品事实',mediaTypes:['image'],minCount:1,maxCount:2,maxFileBytes:512000}],
   output_contract:{schema:'director-script/v2',applicationRequired:true}};
  const tests=recommendedCardChecks('director');
  const result=evaluateCommerceCardContractTests({...source,test_cases:tests},new Date(0).toISOString());
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.testCases.length,5);
  assert.equal(recommendedCardChecks('image_skill').length,4);
  const custom=[{id:'custom',kind:'standard',name:'原样本',input:{fields:{scriptDuration:7}},status:'passed',assertions:['old']}];
  const edited=retainDraftSettings({executorType:'director',display:{name:'改名',visibility:'admins'},modelPolicy:{},knowledgeDocumentIds:[],testCases:custom},source);
  assert.deepEqual(edited.modelPolicy,source.model_policy);assert.deepEqual(edited.videoDefaults,source.video_defaults);
  assert.deepEqual(edited.knowledgeDocumentIds,['manual']);assert.equal((edited.display as Record<string,unknown>).visibility,'members');
  assert.equal(edited.testCases[0].input.fields.scriptDuration,7);assert.ok(!('status' in edited.testCases[0]));
  assert.throws(()=>cleanCardChecks([false]));assert.throws(()=>retainDraftSettings({executorType:'image_skill'},source));
  const actor='admin',owner='local',id='quote-pair';
  const q={id,owner,actorId:actor,input:{kind:'agent'},cardVersionId:'card-v3',inputFingerprint:'bound',status:'quoted',expiresAt:1,marker:'sample',modelConfigHash:'model1'};
  const task={id:'one',owner,input:{kind:'agent',purpose:'commerce-card-canary',requestId:id,prompt:'[sample] 试穿',scriptDuration:15},model:{displayName:'test'},status:'succeeded',
   configurationSnapshot:{quoteId:id,clientRequestId:id,inputFingerprint:q.inputFingerprint,cardVersionId:q.cardVersionId}};
  put('card-canary-quotes',id,owner,q);
  const find=()=>recoverCardTrial(actor,owner,id,'');
  assert.equal(find().job,null);await assert.rejects(()=>confirmCardCanaryQuote(actor,owner,id,'bound'),/过期/);
  put('jobs',task.id,owner,task);
  db.prepare('INSERT INTO requests VALUES(?,?,?)').run(owner+':'+id,'db-hash',task.id);
  assert.equal(find().quote.jobId,task.id);
  assert.equal(recoverCardTrial(actor,owner,'',task.id).job?.id,task.id);
  assert.throws(()=>recoverCardTrial('other',owner,id,''));assert.throws(()=>recoverCardTrial(actor,'other',id,''));
  assert.throws(()=>recoverCardTrial(actor,owner,id,'wrong'));
  const receipts=await Promise.all(Array.from({length:12},()=>confirmCardCanaryQuote(actor,owner,id,'bound')));
  assert.ok(receipts.every(r=>r.job.id===task.id));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM requests').get()?.n,1);
  await assert.rejects(()=>confirmCardCanaryQuote(actor,owner,id,'other'),/输入已变化/);
  const original=readSavedCanaryComparison(owner,task.id,actor);
  const asking={...task,input:{...task.input,generateAudio:true,spokenLanguage:'中文'},
    text:JSON.stringify({schema:'director-script/v2',replyType:'needs_input',questions:['请提供外套正面图。'],script:null,skillKey:'store-fitting-pair',durationSeconds:15,generateAudio:true,spokenLanguage:'中文'})};
  put('card-canary-quotes',id,owner,{...q,stableKey:'store-fitting-pair',contractInput:{fields:{}},context:{card:{executorType:'director'}}});
  put('jobs',task.id,owner,asking);
  const ask=find();
  assert.ok(ask.job);
  assert.deepEqual(inspectCardTrial(owner,ask.job,ask.quote),{kind:'question',questions:['请提供外套正面图。']});
  assert.throws(()=>readCardCanaryVideoDraft(owner,task.id,actor),/补充资料/);
  assert.equal(inspectCardTrial(owner,{...ask.job,text:'not a script'},ask.quote)?.kind,'invalid');
  assert.equal(original.original,'试穿');
  put('jobs',task.id,owner,{...task,input:{...task.input,scriptDuration:20}});
  assert.notEqual(original.fingerprint,readSavedCanaryComparison(owner,task.id,actor).fingerprint);
  put('jobs',task.id,owner,{...task,configurationSnapshot:{...task.configurationSnapshot,cardVersionId:'different'}});
  assert.throws(find,/不一致/);
  put('jobs',task.id,owner,{...task,input:{...task.input,purpose:'commerce-canary'}});
  assert.throws(find,/不一致/);
  const director='store-fitting-pair',operation='director.'+director;
  const input:JobInput={requestId:'trial-2',modelId:'model',director,kind:'agent',purpose:'commerce-card-canary',prompt:'参考咖啡店的故事，做两件外套的比较',scriptDuration:15,generateAudio:true,spokenLanguage:'中文',references:[{slot:'reference_1',id:'spec'}]};
  const candidate={card:{id:'v3',stableKey:director,executorType:'director'},prompt:{id:'p'},role:{versionId:'r'},
    manifestSha256:'hash',releaseId:'draft',route:{operationId:operation,id:'route'}} as CardCanaryExecutionContext;
  const bound={schema:'commerce-card-canary-quote/v2',owner,actorId:actor,id:input.requestId,input,stableKey:director,modelId:'model',modelConfigHash:'m',cardVersionId:'v3',
    manifestSha256:'hash',releaseId:'draft',context:candidate,status:'quoted',expiresAt:Date.now()+30000,
    inputFingerprint:createHash('sha256').update(stableJson(input)).digest('hex')};
  const identity={quoteId:bound.id,clientRequestId:bound.id,inputFingerprint:bound.inputFingerprint};
  const before={candidate,modelId:'model'};
  assert.throws(()=>assertCommerceWorkflowEntry(operation,input),/编导会话/);
  assert.throws(()=>assertDirectorTrial(owner,operation,input,identity,before),/不一致/);
  put('card-canary-quotes',bound.id,owner,bound);
  assertDirectorTrial(owner,operation,input,identity,before);
  const guide=trialDirection(input,[{name:'样衣规格',type:'image/png'}],candidate);
  assert.match(guide,/规格、数值、单位/);assert.match(guide,/"skillKey":"store-fitting-pair"/);
  assert.match(guide,/"durationSeconds":15/);assert.match(guide,/"generateAudio":true/);
  assert.throws(()=>assertDirectorTrial(owner,operation,{...input,purpose:'director'},identity,before));
  assert.throws(()=>assertDirectorTrial(owner,operation,{...input,scriptDuration:90},identity,before));
  assert.throws(()=>assertDirectorTrial(owner,operation,input,identity,{...before,candidate:{...candidate,releaseId:'other'}}));
  assert.throws(()=>assertDirectorTrial('other',operation,input,identity,before));
  assert.throws(()=>assertDirectorTrial(owner,'director.other',input,identity,before));
  assert.throws(()=>assertDirectorTrial(owner,operation,input,identity,{...before,modelId:'other'}));
  const saved={...identity,releaseId:'draft',manifestSha256:'hash',cardVersionId:'v3',promptVersionId:'p',modelConfigHash:'m',routeVersionId:'route'};
  const dispatch={jobId:'job',modelId:'model'};
  assert.throws(()=>assertDirectorTrial(owner,operation,input,saved,dispatch));
  put('card-canary-quotes',bound.id,owner,{...bound,jobId:'job',status:'submitted',expiresAt:1});
  assertDirectorTrial(owner,operation,input,saved,dispatch);
  assert.throws(()=>assertDirectorTrial(owner,operation,input,{...saved,cardVersionId:'other'},dispatch));
  assert.throws(()=>assertDirectorTrial(owner,operation,input,{...saved,routeVersionId:'other'},dispatch));
  assert.throws(()=>assertDirectorTrial(owner,operation,input,saved,{...dispatch,jobId:'other'}));
  assert.throws(()=>assertDirectorTrial(owner,operation,input,identity,before));
  console.log(JSON.stringify({ok:true,trialCreation:true,trialDispatch:true,memberGuard:true,checks:5,retainedSettings:true,replayedConfirmations:12,orders:1,network:false,changedTimingRejected:true}));
 }finally{globalThis.fetch=prior;delete state.commerceDatabase;db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
