import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {rewriteSpec,spokenCopyPrompt,spokenCopyTooClose} from '../src/commerce/shared/depth-rewrite-contract';

async function main(){
  const dir=path.resolve('.codex-evidence','spoken-copy-'+randomUUID());
  process.env.COMMERCE_DATA_DIR=dir;process.env.SHARED_CONFIGURATION_ENABLED='0';
  await fs.mkdir(dir,{recursive:true});
  const store=await import('../src/commerce/server/store');
  const {reviewSpokenCopy}=await import('../src/commerce/server/commerce-spoken-copy');
  const owner='copy-check',sessionId=randomUUID();
  const model={id:'3a998bfc-aab4-4f8f-9128-b27498894a7b',displayName:'改稿测试',kind:'agent' as const,source:'main' as const,
    enabled:true,publicPrice:1.5,costPrice:1,billingUnit:'per_use' as const,configHash:'a'.repeat(64),
    modelName:'claude-sonnet-4-6',protocol:'openai-chat',endpoint:'https://example.invalid',
    capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,imageParsing:true}};
  store.put('settings','main-model-source','system',{enabled:false});
  store.put('settings','defaults','system',{agent:model.id});store.put('models',model.id,'system',model);
  store.put('depth-video-clones',sessionId,owner,{id:sessionId});
  const source='挑杯子，我会先试试杯把。再转过来，看看杯沿这圈细细的棕边。你平时怎么握？';
  const compressed='挑杯子我会先试试杯把，转过来看看杯沿这圈细棕边，你平时怎么握？';
  const rewritten='你习惯怎么握杯？我先试杯把，转一下，杯沿那道细棕边就看得清了。';
  assert.equal(spokenCopyTooClose(source,compressed),true);
  assert.equal(spokenCopyTooClose(source,source.replace(/[，。？]/gu,' ')),true);
  assert.equal(spokenCopyTooClose(source,rewritten),false);
  assert.equal(spokenCopyTooClose('杯沿一圈细棕边','杯把好握吗？'),false);
  assert.equal(spokenCopyTooClose('',''),false);
  assert.equal(spokenCopyTooClose('ABＣ１２３','abc123'),true);
  const request={sessionId,source,duration:10};
  const act=(action:string,extra:Record<string,unknown>={})=>reviewSpokenCopy(owner,{...request,action,...extra});
  assert.equal((await act('read')).state,'none');
  await assert.rejects(reviewSpokenCopy('other',{...request,action:'quote'}),/工作区/);
  for(const source of [' ',null,'好'.repeat(2001)])await assert.rejects(act('quote',{source}),/原口播/);
  await assert.rejects(act('quote',{duration:-1}),/时长/);
  const p=spokenCopyPrompt(rewriteSpec('原话“保留”\n第二句',10));
  assert.ok(p.includes('35 个汉字')&&p.endsWith(JSON.stringify({原口播:'原话“保留”\n第二句'})));
  assert.match(p,/开场和叙述角度/u);
  assert.match(p,/重组信息顺序和句式/u);
  assert.match(p,/商品名称、颜色、部位、形状、数字/u);
  assert.match(p,/只删了几个字/u);
  assert.ok(!p.includes('杯把'));
  const q=await act('quote');
  assert.equal(q.state,'quoted');assert.equal(q.amount,1.5);
  const bound={quoteId:q.quoteId,fingerprint:q.fingerprint};
  assert.equal((await act('read')).matches,true);
  assert.equal((await act('read',{source:'另一篇'})).matches,false);
  await assert.rejects(act('confirm',{...bound,source:'另一篇'}),/原文或时长/);
  await assert.rejects(act('confirm',{...bound,duration:11}),/原文或时长/);
  await assert.rejects(act('confirm',{...bound,fingerprint:'x'}),/报价已变化/);
  assert.equal((await act('withdraw',bound)).state,'none');
  await assert.rejects(act('confirm',bound),/过期|失效/);
  const q2=await act('quote');
  await assert.rejects(act('confirm',bound),/报价已变化/);
  const fresh={quoteId:q2.quoteId,fingerprint:q2.fingerprint};
  const first=await act('confirm',fresh);
  assert.equal(first.state,'running');assert.ok(first.jobId);
  assert.equal((await act('confirm',fresh)).jobId,first.jobId);
  await assert.rejects(act('quote'),/原任务/);
  const original=store.get<import('../src/commerce/server/jobs').Job>('jobs',first.jobId,owner)!;
  assert.equal(original.status,'queued');assert.equal(original.input.kind,'agent');
  assert.equal(original.input.prompt,spokenCopyPrompt(request));
  assert.equal(store.list('jobs',owner).length,1);
  store.put('jobs',first.jobId,owner,{...original,status:'succeeded',text:compressed});
  const restored=await act('read');
  assert.equal(restored.state,'ready');assert.equal(restored.matches,true);
  assert.equal(restored.script,compressed);
  assert.equal(restored.closeToSource,true);
  assert.equal(restored.previous,undefined);
  const edited=await act('read',{source:'另一个完全不同的文案'});
  assert.equal(edited.matches,false);
  assert.equal(edited.closeToSource,true);
  assert.equal((await act('read',{duration:8})).matches,false);
  const quotedAgain=await act('quote');
  assert.deepEqual(quotedAgain.previous,{script:compressed,closeToSource:true});
  const cancel={quoteId:quotedAgain.quoteId,fingerprint:quotedAgain.fingerprint};
  assert.equal((await act('withdraw',cancel)).previous?.script,compressed);
  assert.equal((await act('read')).previous?.script,compressed);
  assert.equal(store.list('jobs',owner).length,1);
  const sessionB=randomUUID();
  store.put('depth-video-clones',sessionB,owner,{id:sessionB});
  const other=await act('quote',{sessionId:sessionB});
  assert.equal(other.previous,undefined);
  await assert.rejects(reviewSpokenCopy('other',{...request,action:'read'}),/工作区/);
  const otherJob=await act('confirm',{sessionId:sessionB,quoteId:other.quoteId,fingerprint:other.fingerprint});
  assert.ok(otherJob.jobId);
  const foreign=store.get<import('../src/commerce/server/jobs').Job>('jobs',otherJob.jobId,owner)!;
  store.put('jobs',otherJob.jobId,owner,{...foreign,status:'succeeded',text:'其他工作区的私有成稿'});
  const next=await act('quote');
  assert.equal(next.previous?.script,compressed);
  const paid=await act('confirm',{quoteId:next.quoteId,fingerprint:next.fingerprint});
  assert.ok(paid.jobId);
  assert.equal(paid.previous?.script,compressed);
  const job=store.get<import('../src/commerce/server/jobs').Job>('jobs',paid.jobId,owner)!;
  store.put('jobs',paid.jobId,owner,{...job,status:'succeeded',text:rewritten});
  const latest=await act('read');
  assert.equal(latest.script,rewritten);
  assert.equal(latest.closeToSource,false);
  assert.equal(latest.previous?.script,compressed);
  assert.equal((await act('read',{sessionId:sessionB})).previous,undefined);
  assert.equal(store.list('jobs',owner).length,3);
  // Original-script checkout must not replace the spoken-copy order, even for the same video draft.
  const {storeAsset}=await import('../src/commerce/server/assets');
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const img=(await storeAsset(owner,bytes,'image/png','杯子.png')).id;
  const projectId='a'.repeat(64),jobId=randomUUID(),sourceId=randomUUID(),voice=randomUUID();
  const depth={owner,id:sessionId,sourceAssetId:sourceId,sourceSha256:'hash',revision:4,
    config:{remixMethod:'original',duration:10,generateAudio:true,spokenMode:'rewrite',spokenSource:'不允许发送的编辑原稿',
      spokenScript:'按这一句停顿。',spokenConfirmed:true,extraInstruction:'让镜头从门外推进。',mentions:{text:'让镜头从门外推进。',mentions:[]},aspectRatio:'9:16'},
    references:[{id:img,slot:'product'},{id:voice,slot:'voice'}]};
  const assist={owner,id:projectId,analysisJobId:randomUUID(),references:[{id:img}],analysis:{references:[{id:img,description:'杯沿浅棕色'}, {id:randomUUID(),description:'不相关的图像内容'}]},referenceFirst:true,referenceVideo:{assetId:sourceId,sha256:'hash'},breakdownJobId:jobId,
    breakdown:{sourceDurationSeconds:15,script:'只有服务端保存的拆解',uncertainties:['材质未知'],audio:{track:'present'},
      confirmedCues:[{start:0,end:1,source:'effect',text:'原片声音文字不照搬'}],
      semantics:[{shotIndex:0,role:'hook'}],
      shots:[{start:0,end:4,visualText:'',action:'拿起茶杯',camera:'特写',transition:'切镜'},
        {start:4,end:15,visualText:'',action:'转到杯把背面',camera:'俯拍',transition:'停住'}]}};
  store.put('depth-video-clones',sessionId,owner,depth);
  store.put('prompt-assists',projectId,owner,assist);
  store.put('jobs',jobId,owner,{id:jobId,owner,status:'succeeded',input:{purpose:'prompt-assist.breakdown'}});
  const scriptRequest={useImages:true,purpose:'original-plan',projectId,jobId,revision:4,source:'客户端冒充拆解',duration:11};
  const plan=(action:string,extra:Record<string,unknown>={})=>act(action,{...scriptRequest,...extra});
  assert.equal((await plan('read')).state,'none');
  await assert.rejects(plan('quote',{revision:3}),/已更新/);
  await assert.rejects(plan('quote',{projectId:randomUUID()}),/原片分析/);
  await assert.rejects(plan('quote',{jobId:randomUUID()}),/原片分析/);
  await assert.rejects(reviewSpokenCopy('other',{sessionId,...scriptRequest,action:'read'}),/工作区/);
  store.put('prompt-assists',projectId,owner,{...assist,referenceVideo:{assetId:sourceId,sha256:'wrong'}});
  await assert.rejects(plan('quote'),/原片分析/);
  store.put('prompt-assists',projectId,owner,assist);
  store.put('depth-video-clones',sessionId,owner,{...depth,references:[depth.references[1]]});
  await assert.rejects(plan('quote'),/至少一张/);
  store.put('depth-video-clones',sessionId,owner,depth);
  store.put('models',model.id,'system',{...model,capabilities:{...model.capabilities,imageParsing:false}});
  await assert.rejects(plan('quote'),/识图模型/);
  const textQuote=await plan('quote',{useImages:false});
  assert.equal(textQuote.imageCount,0);
  assert.equal((await plan('read')).imageCount,0);
  assert.equal((await plan('withdraw',{quoteId:textQuote.quoteId,fingerprint:textQuote.fingerprint})).state,'none');
  store.put('models',model.id,'system',model);
  const proposal=await plan('quote');
  assert.deepEqual(proposal.imageRoles,['商品']);assert.equal(proposal.imageCount,1);assert.equal((await plan('read')).imageCount,1);
  assert.equal(proposal.state,'quoted');assert.equal(proposal.amount,1.5);
  const key={quoteId:proposal.quoteId,fingerprint:proposal.fingerprint};
  assert.equal((await act('read')).jobId,paid.jobId);
  await assert.rejects(act('confirm',key),/报价已变化/);
  const secondImg=randomUUID();store.put('assets',secondImg,owner,{id:secondImg,type:'image/png'});
  store.put('depth-video-clones',sessionId,owner,{...depth,references:[{id:secondImg,slot:'product'},depth.references[1]]});
  assert.equal((await plan('read')).matches,false);
  await assert.rejects(plan('confirm',key),/素材/);
  store.put('depth-video-clones',sessionId,owner,{...depth,config:{...depth.config,spokenConfirmed:false}});
  await assert.rejects(plan('confirm',key),/素材/);
  store.put('depth-video-clones',sessionId,owner,depth);
  const created=await plan('confirm',key);
  assert.equal(created.state,'running');assert.ok(created.jobId);
  assert.equal((await plan('confirm',key)).jobId,created.jobId);
  await assert.rejects(plan('quote'),/原任务/);
  const generated=store.get<import('../src/commerce/server/jobs').Job>('jobs',created.jobId,owner)!;
  for(const cue of ['只有服务端保存的拆解','音效','开场钩子','杯沿浅棕色','拿起茶杯','转到杯把背面','让镜头从门外推进。','按这一句停顿。','"目标秒数":10','未知','参考音色','商品','回应开场','钩子','证据'])
    assert.ok(generated.input.prompt.includes(cue),cue);
  for(const cue of ['客户端冒充拆解','不允许发送的编辑原稿','不相关的图像内容','原片声音文字不照搬',sourceId,img,voice])
    assert.ok(!generated.input.prompt.includes(cue),cue);
  assert.deepEqual(generated.input.references,[{id:img,slot:'reference'}]);
  store.put('jobs',created.jobId,owner,{...generated,status:'unknown'});
  assert.equal((await plan('read')).state,'unknown');
  await assert.rejects(plan('quote'),/原任务/);
  const newPlan='0–3 秒杯把遮住画面。3–8 秒移开杯把，展示杯沿。8–10 秒回到第一镜。';
  store.put('jobs',created.jobId,owner,{...generated,status:'succeeded',text:newPlan});
  assert.equal((await plan('read')).script,newPlan);
  const another=await plan('quote');
  assert.equal(another.previous?.script,newPlan);
  assert.equal((await plan('withdraw',{quoteId:another.quoteId,fingerprint:another.fingerprint})).previous?.script,newPlan);
  assert.equal((await act('read')).jobId,paid.jobId);
  assert.equal(store.list('jobs',owner).length,5);
  console.log('PASS original plan uses verified breakdown, frozen roles and confirmed spoken copy, isolated quote, replay, retrieval and uncertain order.');
  console.log('PASS rewrite instructions, similarity hint, quote lock, recovery, withdrawal, duplicate confirm, account and project isolation. Isolated SQLite. No providers or payments.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
