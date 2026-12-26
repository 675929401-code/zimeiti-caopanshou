import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {scriptAt,patchShot,shotParts,workCost} from '../src/commerce/shared/conversation-works';
import type {Job} from '../src/commerce/server/jobs';

async function main(){
  const fixture=await fs.mkdtemp(path.resolve('.codex-evidence/commerce-works-'));
  process.env.COMMERCE_DATA_DIR=fixture;
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  process.env.NEXT_PUBLIC_SUPABASE_URL='';process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='';process.env.SUPABASE_SERVICE_ROLE_KEY='';
  let network=0;
  let eligible=true,reads=0;
  process.env.COZE_SUPABASE_URL='https://works.invalid';
  process.env.COZE_SUPABASE_SERVICE_ROLE_KEY='isolated-test-key';
  const mainId=crypto.randomUUID();
  globalThis.fetch=async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    if(url.origin==='https://works.invalid'&&url.pathname==='/rest/v1/users'&&
       url.searchParams.get('id')==='eq.'+mainId&&(init?.method||'GET')==='GET'){
      reads++;
      return Response.json([{id:mainId,username:'local-isolated',status:'active',role:'student',is_active:true,
        member_status:eligible?'active':'expired',member_expires_at:eligible?null:'2020-01-01'}]);
    }
    network++;throw Error('WORKS_NETWORK_FORBIDDEN');
  };
  const store=await import('../src/commerce/server/store');
  assert.equal(store.runtimeDir(),fixture);
  const quotes=await import('../src/commerce/server/quotes');
  const checkout=await import('../src/commerce/server/checkout-receipt');
  const {storeAsset}=await import('../src/commerce/server/assets');
  const sharp=(await import('sharp')).default;
  const owner='isolated-works',checks:string[]=[];
  const agentModel={id:'3a998bfc-aab4-4f8f-9128-b27498894a7b',displayName:'后台对话能力',kind:'agent' as const,source:'main' as const,enabled:true,publicPrice:1.5,costPrice:1,billingUnit:'per_use' as const,configHash:'a'.repeat(64),modelName:'claude-sonnet-4-6',protocol:'openai-chat',endpoint:'https://example.invalid',capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,imageParsing:true}};
  store.put('settings','main-model-source','system',{enabled:false});
  store.put('settings','defaults','system',{agent:agentModel.id});
  store.put('models',agentModel.id,'system',agentModel);
  const vm={id:'video-fixture',displayName:'测试视频',kind:'video',source:'main',modelName:'routing-fixture',internalModelId:'test-video-main',enabled:true,publicPrice:0.5,costPrice:0.25,billingUnit:'output_second',configHash:'a'.repeat(64),protocol:'secure-video',endpoint:'https://example.invalid',capabilities:{available:true,executionSupported:true,aspectRatios:['1:1'],resolutionOptions:['720p'],nativeDurations:[5],maxReferenceImages:1}};
  store.put('settings','defaults','system',{agent:agentModel.id,video:vm.id});
  store.put('models',vm.id,'system',vm);
  const {saveShot,conversationWorks}=await import('../src/commerce/server/conversation-works');
  const {deleteMemberConversation}=await import('../src/commerce/server/member-chat-projects');
  const {readAsset,assetBytes}=await import('../src/commerce/server/assets');
  const {createEdit,runEdit,createClipBatch,runFFmpeg}=await import('../src/commerce/server/media-tools');
  const {saveEditBrief}=await import('../src/commerce/server/edit-briefs');
  const mix=await import('../src/commerce/server/hot-video-remix');
  const id=()=>crypto.randomUUID(),thread=id(),other='not-owner';
  const taskId=id(),meta=()=>({taskId,revision:id(),requestId:id()});
  const read=()=>conversationWorks(owner,thread);
  const submit=(q:Awaited<ReturnType<typeof quotes.createCommerceQuote>>)=>quotes.confirmCommerceQuote(owner,
    {quoteId:q.id,clientRequestId:q.checkout!.requestId,inputFingerprint:q.inputFingerprint});
  const text="保温杯 · 办公桌场景（演示稿）\n\n镜头 1｜0–3 秒\n早会前，手放下电脑包，把保温杯放到桌角。\n\n镜头 2｜3–6 秒\n近景看杯盖。口播「开会前，先喝一口水。」\n\n镜头 3｜6–9 秒\n镜头退回桌面，杯子和笔记本同框。字幕「选你喜欢的颜色」。",value="镜头 2｜3–6 秒\n手指转开杯盖，镜头跟到杯口。口播「翻到今天的日程，先喝口水。」";
  const png=await sharp({create:{width:160,height:160,channels:3,background:'#326062'}}).png().toBuffer();
  const ref=await storeAsset(owner,png,'image/png','演示商品.png');
  const price=await quotes.createCommerceQuote(owner,{kind:'agent',purpose:'agent',modelId:agentModel.id,
    prompt:'只写一份保温杯的分镜脚本，不生成视频',conversationId:thread,
    references:[{id:ref.id,slot:'reference',instanceId:id()}]},{checkout:meta()});
  assert.throws(()=>conversationWorks(owner,thread));
  const original=await submit(price);
  const jobId=original.id;
  assert.equal(read()[0]?.id,jobId);
  const chat=store.get<import('../src/commerce/server/jobs').Conversation>('conversations',thread,owner)!;
  chat.messages.push({id:id(),role:'assistant',content:text,jobId});
  store.put('conversations',thread,owner,chat);
  store.put('jobs',jobId,owner,{...original,status:'succeeded',text});
  store.put('billing',jobId,owner,{status:'revenue_recorded',amount:.25});
  assert.equal(workCost(read()[0]),'已扣款 ¥0.25');
  const script=read()[0].script!;
  assert.deepEqual(script.referenceIds,[ref.id]);
  const request={jobId,thread,digest:script.digest,parent:'original',change:{id:id(),value,index:1}};
  assert.throws(()=>saveShot(other,request));
  assert.throws(()=>saveShot(owner,{...request,digest:'stale'}));
  assert.throws(()=>saveShot(owner,{...request,thread:id()}));
  assert.throws(()=>saveShot(owner,{...request,change:{...request.change,index:3}}));
  const auth=await import('../src/commerce/server/auth');
  const api=await import('../src/app/api/commerce/conversation-works/route');
  const assetRoute=await import('../src/app/api/commerce/assets/[id]/route');
  store.put('settings','main-bind-'+owner,'system',{mainUserId:mainId,mainRole:'user'});
  const session=()=>auth.createSession({id:owner,role:'user',name:'隔离会员',mainUserId:mainId});
  const sessionA=session();
  const build=(key:string,post=false,origin='http://localhost')=>new Request('http://localhost/api/commerce/conversation-works?thread='+thread,{
    method:post?'POST':'GET',headers:{origin,cookie:'commerce_session='+key},
    body:post?JSON.stringify({...request,ownerKey:'commerce-agent:owner:'+owner+':v2'}):undefined});
  assert.equal((await api.GET(build(''))).status,401);
  assert.equal((await api.POST(build(sessionA,true,'https://foreign.invalid'))).status,403);
  eligible=false;
  const denied=await api.POST(build(sessionA,true));
  assert.equal(denied.status,403);
  assert.equal(read()[0].script?.changes.length,0);
  eligible=true;
  const saved=await api.POST(build(sessionA,true));
  assert.equal(saved.status,200);
  assert.ok(reads>=2);
  const change=(await saved.json()).change;
  auth.revokeSession(build(sessionA));
  assert.equal((await api.GET(build(sessionA))).status,401);
  const sessionB=session(),reloaded=await api.GET(build(sessionB));
  assert.equal(reloaded.status,200);
  assert.equal((await reloaded.json()).rows[0].script.changes[0].id,change.id);
  checks.push('isolated member HTTP routes, expiry, cross-origin refusal, logout and fresh session');
  assert.deepEqual(saveShot(owner,request),change);
  assert.throws(()=>saveShot(owner,{...request,change:{...request.change,value:'覆盖'}}),/编号/);
  assert.throws(()=>saveShot(owner,{...request,change:{...request.change,id:id()}}),/另一窗口/);
  const current=read()[0].script!;
  assert.equal(current.changes.length,1);
  const revised=scriptAt(current);
  assert.equal(scriptAt(current,0),text);
  assert.equal(revised,text.replace(/镜头 2[^]*?(?=\n\n镜头 3)/,value));
  assert.equal(store.get<Job>('jobs',jobId,owner)!.text,text);
  assert.deepEqual(store.get('conversations',thread,owner),chat);
  assert.equal(store.list('jobs',owner).length,1);
  assert.equal(store.list('billing',owner).length,1);
  assert.equal(patchShot('甲\r\n乙\r\n丙',1,'改'),'甲\r\n改\r\n丙');
  assert.equal(shotParts('|分镜|画面|\n|---|---|\n|1|取杯|\n|2|喝水|').length,2);
  assert.equal(shotParts('0-3秒 取杯\n画面备注\n3-6秒 喝水').length,2);
  await fs.writeFile(path.join(fixture,'原稿.md'),text);
  await fs.writeFile(path.join(fixture,'第二版.md'),revised);
  checks.push('script quote and confirmed task, simulated reply','only shot 2 changed, original, references and bill intact',
    'owner, thread, digest, idempotency and two-tab conflict','CRLF, timed shots and Markdown table');

  const videoInput={kind:'video',modelId:vm.id,prompt:'拍一条全新保温杯视频',duration:5,resolution:'720p',aspectRatio:'1:1',references:[]};
  assert.throws(()=>checkout.readCheckoutRequest({...meta(),thread:'invalid'}));
  const videoQuote=await quotes.createCommerceQuote(owner,videoInput,{checkout:{...meta(),thread}});
  assert.equal(read().length,1);
  const db=store.db();
  db.exec("CREATE TEMP TRIGGER interrupt_media BEFORE INSERT ON records WHEN NEW.bucket='jobs' BEGIN SELECT RAISE(ABORT,'fixture stop'); END;");
  await assert.rejects(()=>submit(videoQuote),/fixture stop/);
  db.exec('DROP TRIGGER temp.interrupt_media');
  assert.equal(read().length,1);
  const video=await submit(videoQuote);
  assert.equal((await submit(videoQuote)).id,video.id);
  assert.equal(read().length,2);
  const media=()=>read().find(r=>r.id===video.id)!;
  assert.equal(media().taskId,taskId);
  assert.equal(media().quoteId,videoQuote.id);
  assert.equal(media().files.length,0);
  assert.equal(workCost(media()),'费用待核对');
  assert.equal(video.input.conversationId,undefined);
  store.put('jobs',video.id,owner,{...video,status:'unknown'});
  assert.equal(media().status,'unknown');
  store.put('jobs',video.id,owner,{...video,status:'failed'});
  store.put('billing',video.id,owner,{status:'refund_pending',amount:2.5});
  assert.equal(workCost(media()),'退款核对中 ¥2.50');
  store.put('billing',video.id,owner,{status:'refunded',amount:2.5});
  assert.equal(workCost(media()),'已退款 ¥2.50');
  checks.push('video quote alone creates nothing, rollback, duplicate confirms and no extra prompt',
    'unknown order, refund pending, refunded, never equate quote to payment');
  const local=path.join(fixture,'合成原片.mp4');
  await runFFmpeg(['-hide_banner','-nostdin','-f','lavfi','-i','testsrc2=size=360x640:rate=24:duration=6',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=6','-shortest','-c:v','libx264',
    '-threads','2','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',local],30000,18000,fixture);
  const source=await storeAsset(owner,await fs.readFile(local),'video/mp4','虚构商品演示原片.mp4');
  const videoSample=await storeAsset(owner,await assetBytes(source),'video/mp4','模拟新片回执.mp4','generated',video.id);
  store.put('jobs',video.id,owner,{...video,status:'succeeded',assetIds:[videoSample.id]});
  store.put('billing',video.id,owner,{status:'revenue_recorded',amount:2.5});
  assert.deepEqual(media().files.map(f=>f.id),[videoSample.id]);
  assert.equal(workCost(media()),'已扣款 ¥2.50');
  assert.equal(store.list('jobs',owner).length,2);
  checks.push('simulated video result and charge linked by task and output id only');
  const draft={id:id(),thread,kind:'clips' as const,note:'取开头 3 秒',sources:[source.id]};
  saveEditBrief(owner,draft);
  const cut={requestId:id(),assetId:source.id,tool:'trim' as const,briefId:draft.id,start:0,end:3};
  assert.throws(()=>createEdit(other,cut));
  assert.throws(()=>createEdit(owner,{...cut,briefId:id()}));
  const clip=createEdit(owner,cut);
  assert.equal(createEdit(owner,cut).id,clip.id);
  await runEdit(clip.id,owner);
  const result=read().find(r=>r.id===clip.id)!;
  assert.equal(result.status,'succeeded');
  assert.equal(result.files.length,1);
  assert.equal(result.taskId,draft.id);
  assert.equal(workCost(result),'本机剪辑 · 免费');
  const asset=readAsset(result.files[0].id,owner)!;
  assert.ok(!readAsset(asset.id,other));
  const download=(key:string)=>assetRoute.GET(new Request('http://localhost/api/commerce/assets/'+asset.id+'?download=1',{
    headers:{cookie:'commerce_session='+key}}),{params:Promise.resolve({id:asset.id})});
  const response=await download(sessionB);
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-disposition')||'',/attachment/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await assetBytes(asset));
  const otherSession=auth.createSession({id:other,role:'user',name:'独立账号',mainUserId:id()});
  assert.equal((await download(otherSession)).status,404);
  assert.equal((await api.GET(build(otherSession))).status,400);
  await fs.writeFile(path.join(fixture,'切片.mp4'),await assetBytes(asset));
  assert.throws(()=>createEdit(owner,{...cut,assetId:asset.id,requestId:id()}),/原剪辑/);
  const mixDraft={...draft,id:id(),kind:'mix' as const,note:'先取 3 到 5 秒，再接开头两秒',sources:[source.id,asset.id]};
  saveEditBrief(owner,mixDraft);
  const plan={requestId:id(),sourceAssetIds:mixDraft.sources,briefId:mixDraft.id,aspectRatio:'9:16' as const,targetDuration:4,
    preserveSourceAudio:true,clips:[{assetId:source.id,start:3,duration:2},{assetId:asset.id,start:0,duration:2}]};
  const pre=await mix.quoteHotVideoRemix(owner,plan);
  assert.equal(pre.execution.networkRequired,false);
  assert.equal(pre.execution.walletRequired,false);
  assert.equal(read().length,3);
  const approved=mix.confirmHotVideoRemix(owner,pre.id);
  assert.equal(mix.confirmHotVideoRemix(owner,pre.id).job.id,approved.job.id);
  const done=await mix.runHotVideoRemix(approved.job.id,owner);
  assert.equal(done.status,'succeeded',done.error);
  assert.ok(done.resultProbe?.hasAudio&&Math.abs(done.resultProbe.duration-4)<.1);
  const output=read().find(r=>r.id===approved.job.id)!;
  assert.equal(output.files[0].id,done.resultAsset?.id);
  await fs.writeFile(path.join(fixture,'混剪.mp4'),await assetBytes(readAsset(output.files[0].id,owner)!));
  const batch={requestId:id(),assetId:source.id,briefId:draft.id,segments:[{start:0,end:1},{start:3,end:4}]};
  const children=createClipBatch(owner,batch);
  assert.deepEqual(createClipBatch(owner,batch),children);
  assert.equal(read().length,6);
  for(const child of children){
    await runEdit(child.id,owner);
    assert.equal(read().find(r=>r.id===child.id)?.files.length,1);
  }
  const thread2=id(),separate={...draft,id:id(),thread:thread2};
  saveEditBrief(owner,separate);
  const another=createEdit(owner,{...cut,requestId:id(),briefId:separate.id});
  assert.deepEqual(conversationWorks(owner,thread2).map(r=>r.id),[another.id]);
  assert.equal(read().length,6);
  assert.equal(store.list('billing',owner).length,2);
  assert.throws(()=>conversationWorks(other,thread));
  assert.deepEqual(store.get<typeof chat>('conversations',thread,owner)?.messages,chat.messages);
  checks.push('actual FFmpeg cut, two batch exports and 4s mix with audio, owner-only bytes',
    'separate conversations for identical source and no new model task or bill');
  deleteMemberConversation(owner,thread);
  assert.throws(read);
  assert.throws(()=>createEdit(owner,{...cut,requestId:id()}),/对话/);
  assert.equal(store.list('conversation-script-changes',owner).length,0);
  assert.equal(conversationWorks(owner,thread2).length,1);
  checks.push('deletion detaches revisions and prevents stale export from reviving conversation');
  assert.equal(network,0);
  console.log(JSON.stringify({passed:checks.length,checks,network,fixture}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
