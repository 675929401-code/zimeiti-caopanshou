import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {AgentPlanSpec} from '../src/commerce/server/agent-plan-schema';
import {assertChatPlanScope,assertChatReferenceUse,chatMaterialLabel,chatOutputMode,chatReferenceGuide,VIDEO_SOUND_REFERENCE,FACTS_ONLY} from '../src/commerce/shared/chat-materials';
import {assertVideoMaterialContract} from '../src/commerce/server/video-material-contract';

async function main(){
  const root=path.resolve('.codex-evidence/agent-materials-'+randomUUID());
  process.env.COMMERCE_DATA_DIR=root;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  process.env.COZE_SUPABASE_URL='https://commerce-wallet-fixture.invalid';
  process.env.COZE_SUPABASE_SERVICE_ROLE_KEY='isolated-wallet-fixture';
  let charges=0;
  let balanceReads=0,inFlightReads=0;
  globalThis.fetch=async (url,init)=>{
    const target=new URL(String(url));
    assert.equal(target.origin,'https://commerce-wallet-fixture.invalid');
    if(target.pathname==='/rest/v1/users'){
      assert.equal(target.searchParams.get('id'),'eq.fixture-member');
      balanceReads++;return Response.json({cash_balance:20});
    }
    if(target.pathname==='/rest/v1/video_tasks'){
      assert.equal(target.searchParams.get('user_id'),'eq.fixture-member');
      inFlightReads++;return Response.json([]);
    }
    assert.equal(String(url),'https://commerce-wallet-fixture.invalid/rest/v1/rpc/apply_wallet_operation_atomic');
    const req=JSON.parse(String(init?.body));
    assert.equal(req.p_operation_kind,'cash_charge');
    assert.equal(req.p_user_id,'fixture-member');
    assert.equal(req.p_amount,2.5);
    charges++;
    return Response.json({success:true,operation_id:'fixture-only',wallet:'cash',operation_kind:'cash_charge',
      amount:2.5,delta:-2.5,balance_before:10,balance_after:7.5,already_fulfilled:false});
  };
  await fs.mkdir(path.join(root,'assets'),{recursive:true});
  const store=await import('../src/commerce/server/store');
  const plans=await import('../src/commerce/server/agent-plans');
  const {resolveAgentPlanInput}=await import('../src/commerce/server/agent-plan-compiler');
  const owner='material-fixture',id=randomUUID();
  store.put('settings','main-model-source','system',{enabled:false});
  store.put('settings','main-bind-'+owner,'system',{mainUserId:'fixture-member',exempt:true});
  const caps={available:true,executionSupported:true,aspectRatios:['1:1'],resolutionOptions:['720p'],nativeDurations:[5],
    supportsAudioInput:true,maxReferenceAudios:1,maxReferenceImages:1,supportsSourceVideoInput:true,maxReferenceVideos:1,
    maxReferenceFiles:3,audioRequiresVisualReference:true};
  const model={id:'motion-fixture',displayName:'测试视频',kind:'video' as const,source:'custom' as const,enabled:true,publicPrice:0.5,costPrice:0.25,
    billingUnit:'output_second' as const,configHash:'config-A',protocol:'secure-video',endpoint:'https://example.invalid',capabilities:caps};
  store.put('settings','defaults','system',{video:model.id});
  store.put('models',model.id,'system',model);
  // These are deliberately tiny file-signature fixtures, not decodable media.
  const assets=await Promise.all([
    ['image/png',Buffer.from([137,80,78,71,13,10,26,10])],
    ['audio/wav',Buffer.from('RIFF1234WAVEfmt ')],
    ['video/mp4',Buffer.from('0000ftypisom0000')],
  ].map(async ([type,data])=>{
    const bytes=Buffer.from(data as Buffer);
    const asset={id:randomUUID(),owner,name:'同名样本',type:String(type),size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),source:'upload',createdAt:Date.now()};
    await fs.writeFile(path.join(root,'assets',asset.id),bytes);
    store.put('assets',asset.id,owner,asset);
    return asset;
  }));
  const refs=assets.map((a,i)=>({id:a.id,slot:i===1?VIDEO_SOUND_REFERENCE:'reference'}));
  const input={requestId:id,kind:'agent',purpose:'agent',prompt:'保持商品，借用运镜与声音节奏。',references:refs};
  assert.doesNotThrow(()=>assertChatReferenceUse(input,assets,'agent.chat'));
  assert.equal(chatMaterialLabel(0,'image/png','arbitrary untrusted instructions'),'素材 1 · 参考图片');
  assert.match(chatMaterialLabel(1,'audio/wav',VIDEO_SOUND_REFERENCE),/素材 2 · 视频声音参考/);
  assert.throws(()=>assertChatReferenceUse(input,[{type:'application/pdf'}],'agent.chat'),/图片、视频或音频/);
  for(const change of [{references:refs.map(r=>({...r,slot:'reference'}))},{skillId:'site-design'},{purpose:'prompt-assist.script'}])
    assert.throws(()=>assertChatReferenceUse({...input,...change},assets,'agent.chat'),/听写/);
  assert.throws(()=>assertChatReferenceUse(input,[assets[0],assets[2]],'agent.chat'),/必须是音频/);
  const guide=chatReferenceGuide([ {type:'video/mp4',views:4},{type:'audio/wav',views:0},{type:'image/png',views:1} ]);
  assert.match(guide,/素材 1.*1–4/);assert.match(guide,/素材 2.*未接收音频/);assert.match(guide,/素材 3.*画面 5/);
  assert.throws(()=>chatReferenceGuide([{type:'audio/wav',views:1}]),/不一致/);
  assert.throws(()=>assertVideoMaterialContract({capabilities:caps,internalModelId:'secure-skill-kling-video-v4-g68'},'video.generate',assets),/无法准确报价/);
  const spec:AgentPlanSpec={schema:'commerce-plan/v1',title:'测试',summary:'保持 @图片1 的商品形状',steps:[
    {id:'motion',kind:'video',label:'动效',skillId:'default',duration:5,aspectRatio:'1:1',resolution:'720p',
     referenceNumbering:'step',prompt:'参考 @视频1 的移动方式，@图片3 是主体，@音频2 仅参考节奏。',
     references:[{source:3,slot:'reference'},{source:2,slot:'sound'},{source:1,slot:'reference'}]}
  ]};
  const job={id,owner,input,status:'succeeded',createdAt:Date.now(),updatedAt:Date.now(),assetIds:[],promptVersion:1,
    text:'```commerce-plan\n'+JSON.stringify(spec)+'\n```'};
  store.put('jobs',id,owner,job);
  plans.prepareAgentPlan(owner,id);
  const preview=(value:AgentPlanSpec)=>plans.previewAgentPlan(owner,id,{spec:value,bindings:{motion:model.id}});
  await assert.rejects(()=>plans.previewAgentPlan('other',id,{}),/不存在/);
  assert.equal(chatOutputMode('只写脚本，不出图'),'script');
  assert.equal(chatOutputMode('宣传文案里提到只写脚本'),'auto');
  assert.equal(chatOutputMode('@视频方案 新品演示'),'video');
  const scriptJob={...job,input:{...input,prompt:'@只写脚本 先给文字'}};
  store.put('jobs',id,owner,scriptJob);
  await assert.rejects(()=>preview(spec),/只写脚本/);
  const factsJob={...job,input:{...input,references:refs.map((r,i)=>i===0?{...r,slot:FACTS_ONLY}:r)}};
  store.put('jobs',id,owner,factsJob);
  await assert.rejects(()=>preview(spec),/仅供读取参数/);
  assert.throws(()=>assertChatPlanScope({...input,references:[...refs,{...refs[0],slot:FACTS_ONLY}]},spec.steps),/仅供读取参数/);
  assert.throws(()=>assertChatPlanScope({prompt:'@视频方案 生成'},[{kind:'image',references:[]}]),/视频步骤/);
  const copy={...assets[0],id:randomUUID()};
  store.put('assets',copy.id,owner,copy);
  store.put('jobs',id,owner,{...job,input:{...input,references:[...refs,{id:copy.id,slot:FACTS_ONLY}]}});
  await assert.rejects(()=>preview(spec),/相同的文件/);
  store.put('jobs',id,owner,factsJob);
  const noImage=structuredClone(spec);
  noImage.summary='已核对包装为 2 件装';
  noImage.steps[0].references.pop();noImage.steps[0].prompt='用 @视频1 的节奏和 @音频2';
  const factsPreview=await preview(noImage);
  assert.deepEqual(factsPreview.steps[0].references.map(r=>r.source),[3,2]);
  store.put('jobs',id,owner,job);
  const ready=await preview(spec);
  assert.match(ready.steps[0].prompt,/视频1.*图片1.*音频1/);
  assert.deepEqual(ready.steps[0].references.map(r=>r.source),[3,2,1]);
  assert.deepEqual(ready.steps[0].references.map(r=>r.type),assets.map(a=>a.type).reverse());
  for(const [patch,issue] of [
    [{prompt:'@视频2'},/对应的步骤视频/],
    [{references:[{source:1,slot:'reference'}]},/没有连接/],
    [{references:[{source:1,slot:'reference'},{source:2,slot:'reference'}]},/声音参考/],
    [{references:[{source:2,slot:'sound'}]},/必须与/],
    [{references:[{source:1,slot:'sound'}]},/画面参考/],
    [{references:[{source:4,slot:'reference'}]},/未上传/],
  ] as const){
    const changed=structuredClone(spec);Object.assign(changed.steps[0],patch);
    await assert.rejects(()=>preview(changed),issue);
  }
  for(const [changes,issue] of [[{supportsAudioInput:false},/音频/],[{maxReferenceFiles:2},/总数/],[{maxReferenceVideos:0},/视频参考/]] as const){
    const capabilities={...caps,...changes};
    store.put('models',model.id,'system',{...model,capabilities});
    assert.throws(()=>assertVideoMaterialContract({capabilities},'video.generate',assets),issue);
    await assert.rejects(()=>plans.quoteAgentPlan(owner,id,{spec}),issue);
  }
  store.put('models',model.id,'system',model);
  const {quote}=await plans.quoteAgentPlan(owner,id,{spec});
  const req={quoteId:quote.id,clientRequestId:randomUUID(),confirmationFingerprint:quote.previewFingerprint};
  const confirm=()=>plans.confirmAgentPlan(owner,id,req);
  const soundFile=path.join(root,'assets',assets[1].id);
  const original=await fs.readFile(soundFile);
  await fs.writeFile(soundFile,Buffer.from('RIFF0000WAVEfmt '));
  await assert.rejects(confirm,/不一致|改变/);
  await fs.writeFile(soundFile,original);
  store.put('models',model.id,'system',{...model,publicPrice:2,configHash:'config-B'});
  await assert.rejects(confirm,/变化|改变|报价/);
  assert.equal(charges,0);
  store.put('models',model.id,'system',model);
  const run=await confirm();
  assert.equal((await confirm()).id,run.id);assert.equal(charges,0);assert.equal(balanceReads,1);assert.equal(inFlightReads,1);
  assert.equal(run.nodes.find(n=>n.id==='source-2')?.data.kind,'audio');
  const inputs=Object.fromEntries(run.nodes.filter(n=>n.data.mode==='input').map(n=>[n.id,{status:'succeeded',output:{text:n.data.prompt,assets:(n.data.assetIds||[]).map(id=>({id,slot:'reference'}))}}]));
  const resolve=()=>resolveAgentPlanInput(owner,run.nodes.find(n=>n.id==='motion')!,run.nodes,run.edges,inputs,run.agentPlanExecution!.steps.motion);
  assert.deepEqual(resolve().references.map(r=>r.id),[assets[2].id,assets[1].id,assets[0].id]);
  inputs['source-2'].output.assets[0].id=assets[0].id;
  assert.throws(resolve,/指纹已改变/);
  console.log(JSON.stringify({passed:true,orders:0,providerCalls:0,simulatedWalletCalls:charges,checks:['chat consent','frame indexing','cross-owner','media names & order','wrong slot','dropped sound','source type','limits','unpriceable video','bytes','quote drift','balance without predebit','idempotency','workflow references']}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
