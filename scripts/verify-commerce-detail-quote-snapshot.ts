import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

async function main(){
 const fixture=path.resolve('.codex-evidence/commerce-detail-quote-'+Date.now());process.env.COMMERCE_DATA_DIR=fixture;process.env.SHARED_CONFIGURATION_ENABLED='0';await fs.mkdir(fixture,{recursive:true});
 const store=await import('../src/commerce/server/store'),detail=await import('../src/commerce/server/detail-sets');
 const {resolveOperation}=await import('../src/commerce/server/operation-routing');
 const owner='detail-owner',assetId='11111111-1111-4111-8111-111111111111';
 const agentModel={id:'3a998bfc-aab4-4f8f-9128-b27498894a7b',displayName:'后台商详分析',kind:'agent' as const,source:'main' as const,enabled:true,publicPrice:1.5,costPrice:1,billingUnit:'per_use' as const,configHash:'a'.repeat(64),modelName:'claude-sonnet-4-6',protocol:'openai-chat',endpoint:'https://example.invalid',capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,imageParsing:true}};
 const imageModel={id:'gpt-image-2-chA-1',displayName:'后台商详生图',kind:'image' as const,source:'main' as const,enabled:true,publicPrice:2,costPrice:1.2,billingUnit:'per_use' as const,configHash:'b'.repeat(64),modelName:'gpt-image-2',provider:'openai_compat',protocol:'openai-image',endpoint:'https://example.invalid',capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,supportsImageInput:true,supportsReferenceInput:true,maxReferenceImages:5,aspectRatios:['3:4'],resolutionOptions:['1K']}};
 store.put('settings','main-model-source','system',{enabled:false});store.put('settings','defaults','system',{agent:agentModel.id,image:imageModel.id});store.put('models',agentModel.id,'system',agentModel);store.put('models',imageModel.id,'system',imageModel);store.put('assets',assetId,owner,{id:assetId,owner,name:'商品.png',type:'image/png',size:128,sha256:'a'.repeat(64),origin:'upload',createdAt:Date.now()});
 assert.equal(resolveOperation({kind:'image',purpose:'detail-set.generate',modelId:imageModel.id}).modelId,imageModel.id);
 assert.throws(()=>resolveOperation({kind:'image',purpose:'detail-set.generate',modelId:'unreviewed-fixture'}),/已审核白名单/u);
 assert.throws(()=>resolveOperation({kind:'agent',purpose:'detail-set.analyze',modelId:agentModel.id}),/不允许用户覆盖/u);
 const analysis=detail.openDetailSet(owner,{contextId:'22222222-2222-4222-8222-222222222222',references:[{id:assetId,slot:'reference'}]});
 const analysisQuote=await detail.quoteDetailSet(owner,analysis.id,analysis.revision,'analyze');assert.equal(analysisQuote.estimatedPrice,1.5);assert.equal(analysisQuote.unitPrice,1.5);assert.equal('estimatedCost' in analysisQuote,false);assert.equal('modelId' in analysisQuote,false);
 const storedAnalysis=store.get<Record<string,any>>('detail-set-quotes',analysisQuote.id,owner)!;assert.equal(storedAnalysis.unitCost,1);assert.equal(storedAnalysis.estimatedCost,1);assert.equal(storedAnalysis.profitAmount,.5);assert.equal(storedAnalysis.modelConfigHash,agentModel.configHash);
 const analysisConfirmation=await detail.confirmDetailSet(owner,analysisQuote.id);const analysisJob=store.get<Record<string,any>>('jobs',analysisConfirmation.jobId!,owner)!;assert.equal(analysisJob.configurationSnapshot.quoteId,analysisQuote.id);assert.equal(analysisJob.configurationSnapshot.inputFingerprint,storedAnalysis.contentFingerprint);assert.equal(analysisJob.configurationSnapshot.clientRequestId,analysisJob.input.requestId);

 const generation=detail.openDetailSet(owner,{contextId:'33333333-3333-4333-8333-333333333333',references:[{id:assetId,slot:'reference'}]});const parentId='44444444-4444-4444-8444-444444444444';store.put('jobs',parentId,owner,{id:parentId,owner,input:{requestId:parentId,kind:'agent',modelId:agentModel.id,prompt:'商详分析'},model:agentModel,status:'succeeded',createdAt:Date.now(),updatedAt:Date.now(),assetIds:[],promptVersion:1,compiledPrompt:'fixture',text:'fixture'});
 const rows=[1,2].map(index=>({id:'screen-'+index,index,module_purpose:index===1?'首图 / 主视觉':'卖点图 / 功效',aspect_ratio:'3:4',canvas:{ratio:'3:4',size:'1200x1600',reason:'移动端'},referenced_image_asset_ids:[assetId],final_prompt:`第${index}屏商品方案`}));store.put('detail-sets',generation.id,owner,{...generation,analysisJobId:parentId,analysisEdited:true,config:{...generation.config,image_count:2},rows});
 const generateQuote=await detail.quoteDetailSet(owner,generation.id,generation.revision,'generate');assert.equal(generateQuote.imageCount,2);assert.equal(generateQuote.unitPrice,2);assert.equal(generateQuote.estimatedPrice,4);assert.equal('estimatedCost' in generateQuote,false);assert.equal('modelId' in generateQuote,false);
 const storedGenerate=store.get<Record<string,any>>('detail-set-quotes',generateQuote.id,owner)!;assert.equal(storedGenerate.quantity,2);assert.equal(storedGenerate.estimatedCost,2.4);assert.equal(storedGenerate.profitAmount,1.6);assert.equal(storedGenerate.modelConfigHash,imageModel.configHash);
 const confirmed=await detail.confirmDetailSet(owner,generateQuote.id);assert.ok(confirmed.runId);const run=store.get<Record<string,any>>('detail-set-runs',confirmed.runId!,owner)!;assert.equal(run.rows.length,2);assert.equal(run.rows.some((row:any)=>row.jobId),false);assert.equal(store.list('jobs',owner).length,2);
 const capacity=await import('../src/commerce/server/job-capacity');
 const pendingIds=['waiting-A','waiting-B','waiting-C'];
 for(const id of pendingIds)store.put('jobs',id,owner,{id,owner,status:'unknown'});
 store.transaction(()=>{for(let i=0;i<505;i++)store.put('jobs','old-screen-'+i,owner,{status:'succeeded'});});
 assert.equal(capacity.memberJobCapacity(owner).requiresReconciliation,true);
 assert.equal(capacity.memberJobCapacity('other-member').full,false);
 // Old reconciliation records must not disable new conversations. Capacity
 // for real work, unrelated media operations and administrative tests stays intact.
 const chatOwner='test-member-chat', otherOwner='other-member-chat';
 const chat=capacity.capacityScope('director.alien-tutor');
 assert.equal(chat,'member-chat');
 assert.equal(capacity.capacityScope('agent.chat'),chat);
 assert.equal(capacity.capacityScope('video.generate'),'member');
 assert.equal(capacity.capacityScope('detail-set.analyze'),'member');
 assert.equal(capacity.capacityScope('director.alien-tutor',true),'admin-canary');
 for(const id of pendingIds)store.put('jobs','chat-'+id,chatOwner,{status:'unknown'});
 const snapshot=()=>store.db().prepare("SELECT id,value,updated FROM records WHERE owner=? AND bucket='jobs' AND json_extract(value,'$.status')='unknown' ORDER BY id").all(chatOwner);
 const original=snapshot();
 assert.equal(original.length,3);
 assert.deepEqual(capacity.memberJobCapacity(chatOwner,chat),{full:false,requiresReconciliation:false});
 assert.doesNotThrow(()=>capacity.assertMemberJobCapacity(chatOwner,'fresh',chat));
 const reconciliationError=(error:unknown)=>error instanceof capacity.MemberJobCapacityError
   && error.requiresReconciliation && error.message==='请先在最近任务中查看未完成的生成。';
 assert.throws(()=>capacity.assertMemberJobCapacity(chatOwner,'media','member'),reconciliationError);
 for(const status of ['running','processing'])store.put('jobs','chat-'+status,chatOwner,{status});
 assert.doesNotThrow(()=>capacity.assertMemberJobCapacity(chatOwner,'last-slot',chat));
 for(const status of ['queued','saving']){
   store.put('jobs','chat-third',chatOwner,{status});
   assert.deepEqual(capacity.memberJobCapacity(chatOwner,chat),{full:true,requiresReconciliation:false});
   assert.throws(()=>capacity.assertMemberJobCapacity(chatOwner,'overflow',chat),/未结束/);
   assert.doesNotThrow(()=>capacity.assertMemberJobCapacity(otherOwner,'overflow',chat));
 }
 store.db().prepare('INSERT INTO requests VALUES(?,?,?)').run(chatOwner+':already-created','fingerprint','chat-third');
 assert.doesNotThrow(()=>capacity.assertMemberJobCapacity(chatOwner,'already-created',chat));
 assert.deepEqual(snapshot(),original);
 assert.deepEqual(await detail.confirmDetailSet(owner,generateQuote.id),confirmed);
 await detail.advanceDetailSet(owner,generation.id);
 const paused=detail.readDetailSet(owner,generation.id);
 assert.equal(paused.activeRunId,confirmed.runId);
 const held=store.get<typeof run>('detail-set-runs',confirmed.runId!,owner)!;
 assert.equal(held.status,'paused');
 assert.equal(held.rows.some((row:any)=>row.jobId),false);
 const released=detail.releasePausedDetailRun(owner,generation.id,paused.revision);
 assert.equal(released.activeRunId,undefined);
 assert.deepEqual(released.rows,paused.rows);
 assert.deepEqual(released.references,paused.references);
 assert.equal(detail.publicDetailSet(released).runs[0].status,'ended');
 const nextQuote=await detail.quoteDetailSet(owner,generation.id,released.revision,'generate');
 assert.equal(nextQuote.submissionHold,'请先在最近任务中查看未完成的生成。');
 await assert.rejects(detail.confirmDetailSet(owner,nextQuote.id),reconciliationError);
 assert.equal(detail.readDetailSet(owner,generation.id).activeRunId,undefined);
 for(const id of pendingIds)assert.equal(store.get<{status:string}>('jobs',id,owner)?.status,'unknown');
 for(const id of pendingIds)store.put('jobs',id,owner,{id,owner,status:'processing'});
 assert.deepEqual(capacity.memberJobCapacity(owner),{full:true,requiresReconciliation:false});
 assert.throws(()=>capacity.assertMemberJobCapacity(owner,'new-request'),/未结束/);
 assert.doesNotThrow(()=>capacity.assertMemberJobCapacity(owner,analysisJob.input.requestId));
 const adminOwner='member-with-admin-tests';
 for(const [index,id] of pendingIds.entries()){
   const quoteId='admin-test-'+id, fingerprint='fingerprint-'+id;
   store.put('jobs',quoteId,adminOwner,{status:'unknown',configurationSnapshot:{quoteId,inputFingerprint:fingerprint}});
   store.put(index===0?'card-canary-quotes':'model-canary-quotes',quoteId,adminOwner,{jobId:quoteId,inputFingerprint:fingerprint});
 }
 assert.equal(capacity.memberJobCapacity(adminOwner).full,false);
 assert.equal(capacity.memberJobCapacity(adminOwner,'admin-canary').requiresReconciliation,true);
 for(const id of pendingIds){
   const quoteId='admin-test-'+id;
   store.put('jobs',quoteId,adminOwner,{status:'running',configurationSnapshot:{quoteId,inputFingerprint:'fingerprint-'+id}});
 }
 assert.equal(capacity.memberJobCapacity(adminOwner).full,true);
 for(const id of pendingIds){
   const quoteId='admin-test-'+id;
   store.put('jobs',quoteId,adminOwner,{status:'unknown',input:{purpose:'commerce-canary'},configurationSnapshot:{quoteId,inputFingerprint:'unmatched'}});
 }
 assert.equal(capacity.memberJobCapacity(adminOwner).requiresReconciliation,true);
 const ui=await fs.readFile(new URL('../src/commerce/components/commerce-agent/detail-set-studio.tsx',import.meta.url),'utf8');assert.doesNotMatch(ui,/modelId/);
 console.log(JSON.stringify({quoteChecks:22,capacityAndRecovery:'passed',networkCalls:0,paidCalls:0,checks:['analysis-price','analysis-unit-price','analysis-public-cost-hidden','analysis-public-model-hidden','analysis-unit-cost-snapshot','analysis-total-cost-snapshot','analysis-profit-snapshot','analysis-config-hash','analysis-quote-bound-to-job','analysis-fingerprint-bound-to-job','generate-count','generate-unit-price','generate-total-price','generate-public-cost-hidden','generate-public-model-hidden','generate-quantity','generate-total-cost','generate-profit','generate-config-hash','parent-run-confirmed','no-child-created-before-scheduling','hidden-client-model-absent'],fixture}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
