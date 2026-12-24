import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {splitAtPauses} from '../src/features/commerce-studio/clip-sequence';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {db,get,put} from '../src/commerce/server/store';
import {createClipBatch,edits} from '../src/commerce/server/media-tools';
import {deleteAsset} from '../src/commerce/server/assets';
import {saveEditBrief,readEditBrief,recentMixBriefs,type EditBrief} from '../src/commerce/server/edit-briefs';
import {confirmRemixPair,listHotVideoRemixes} from '../src/commerce/server/hot-video-remix';
import {openDepthClone,readDepthClone,listDepthClones} from '../src/commerce/server/depth-video-clones';
import {readMediaToolDraft,saveMediaToolDraft,MediaDraftConflict} from '../src/commerce/server/media-tool-drafts';

async function verify(){
 process.env.COMMERCE_DATA_DIR=mkdtempSync(path.join(tmpdir(),'commerce-edit-delivery-'));
 const speech=[{start:.2,end:1},{start:.9,end:1.4},{start:1.5,end:2},{start:3,end:3.6}];
 assert.deepEqual(splitAtPauses(speech,4,2),[{start:0,end:2.5},{start:2.5,end:4}]);
 assert.throws(()=>splitAtPauses(speech,4,4));
 assert.throws(()=>splitAtPauses(speech,3,2));
 const a='one',b='two',video=randomUUID(),other=randomUUID(),music=randomUUID();
 for(const [id,type,owner] of [[video,'video/mp4',a],[other,'video/mp4',b],[music,'audio/wav',a]]){
  put('assets',id,owner,{id,type,owner,name:id,size:20,source:'upload',createdAt:Date.now()});
 }
 const brief:EditBrief={id:randomUUID(),kind:'mix',note:'原声开场',sources:[video],music,settings:{
  clipMode:'manual',targetDuration:2,aspectRatio:'1:1',preserveSourceAudio:true,bgmVolume:.2,
  clipDrafts:[{assetId:video,start:'1',duration:'2'}]
 }};
 const saved=saveEditBrief(a,brief);
 assert.deepEqual(saveEditBrief(a,brief),saved);
 assert.throws(()=>saveEditBrief(a,{...brief,note:'替换'}));
 assert.equal(readEditBrief(a,brief.id).bgm?.id,music);
 assert.throws(()=>readEditBrief(b,brief.id));
 assert.equal(recentMixBriefs(b).length,0);
 for(const change of [{sources:[video,video]},{music:video},{sources:[other]},{kind:'clips' as const},{note:'字'.repeat(12001)}]){
  assert.throws(()=>saveEditBrief(a,{...brief,...change,id:randomUUID()}));
 }
 const draft={tool:'trim',assetId:video,range:{start:0,end:4},regions:[],selected:0,resolution:1080,note:'保留原声',
  segments:[{start:0,end:2},{start:2,end:4}],lastJobId:'',clientId:randomUUID(),expectedRevision:0,sequence:1};
 saveMediaToolDraft(a,draft);
 assert.equal(readMediaToolDraft(a,'trim').draft?.note,draft.note);
 assert.throws(()=>saveMediaToolDraft(a,{...draft,clientId:randomUUID()}),MediaDraftConflict);
 const input={requestId:randomUUID(),assetId:video,segments:draft.segments};
 assert.throws(()=>createClipBatch(b,input));
 assert.throws(()=>createClipBatch(a,{...input,segments:Array(17).fill({start:0,end:1})}));
 assert.throws(()=>createClipBatch(a,{...input,segments:[{start:0,end:.03}]}));
 const jobs=createClipBatch(a,input);
 assert.deepEqual(jobs.map(j=>j.batch?.index),[0,1]);
 assert.deepEqual(createClipBatch(a,input),jobs);
 assert.throws(()=>createClipBatch(a,{...input,segments:input.segments.slice(1)}));
 assert.throws(()=>createClipBatch(a,{...input,requestId:randomUUID()}));
 await assert.rejects(deleteAsset(a,video),/正在被/);
 assert.equal(edits(a).length,2);
 assert.equal(edits(b).length,0);
 const ids=[randomUUID(),randomUUID()];
 const bucket='hot-video-remix-quotes';
 ids.forEach((id,index)=>put(bucket,id,a,{id,requestId:randomUUID(),owner:a,expiresAt:Date.now()+60000,sourceAssetIds:[video],sourceSnapshots:[],
  clipPlan:[{assetId:video,start:index,duration:2,order:0}],settings:{targetDuration:2}}));
 assert.throws(()=>confirmRemixPair(b,ids));
 assert.throws(()=>confirmRemixPair(a,[ids[0],randomUUID()]));
 assert.equal(listHotVideoRemixes(a).length,0);
 assert.equal(get<{jobId?:string}>(bucket,ids[0],a)?.jobId,undefined);
 const result=confirmRemixPair(a,ids);
 assert.equal(result.length,2);
 assert.deepEqual(confirmRemixPair(a,ids).map(v=>v.job.id),result.map(v=>v.job.id));
 assert.equal(listHotVideoRemixes(a).length,2);
 const image=randomUUID();
 put('assets',image,a,{id:image,type:'image/png',owner:a,name:'商品',size:40,source:'upload',createdAt:Date.now()});
 const initial={videoAssetId:video,instruction:'保留镜头，替换成@图片1',references:[{id:image,slot:'product' as const},{id:music,slot:'voice' as const}]};
 for(const elementMode of [false,true]){
  const context=randomUUID(),s=openDepthClone(a,context,elementMode,initial);
  assert.equal(openDepthClone(a,context,elementMode,initial).id,s.id);
  assert.equal(s.sourceAssetId,video);
  assert.deepEqual(s.references,initial.references);
  assert.equal(s.config.mentions.mentions[0]?.assetId,image);
  assert.equal(Boolean(s.config.elementMode),elementMode);
  assert.throws(()=>readDepthClone(b,s.id));
  assert.equal(s.activeJobId,undefined);
 }
 assert.throws(()=>openDepthClone(a,randomUUID(),true,{...initial,videoAssetId:other}));
 assert.throws(()=>openDepthClone(a,randomUUID(),true,{...initial,videoAssetId:music}));
 assert.throws(()=>openDepthClone(a,randomUUID(),true,{...initial,instruction:'替换@图片2'}));
 assert.throws(()=>openDepthClone(b,randomUUID(),true,{...initial,videoAssetId:other}));
 assert.equal(listDepthClones(a).length,2);
 assert.equal(listDepthClones(b).length,0);
 console.log('PASS depth and element drafts: source, roles, mentions, idempotency, ownership, no partial drafts or jobs');
 db().close();
 console.log('PASS edit delivery: scoped briefs, clip limits, ownership, draft conflict, duplicate requests, atomic pair rollback and replay');
}
void verify().catch(e=>{console.error(e);process.exitCode=1;});
