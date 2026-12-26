import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {draftAudioCues, parseCopyCues, validateSemanticBeats} from '../src/commerce/shared/reference-copy';
import {parseReferenceBreakdown,parseRemixScript,renderRemixScript,validateEditedScript} from '../src/commerce/server/reference-video-schema';
import {transferableStaging} from '../src/commerce/server/reference-staging';
import {referenceScriptInput,referenceBatchInput} from '../src/commerce/server/reference-script-context';
import {assembleReferenceCandidates} from '../src/commerce/server/reference-remix';
import {consumeReferenceResult} from '../src/commerce/server/prompt-assist-reference';
import type {Job} from '../src/commerce/server/jobs';
import {findReferenceDissolves} from '../src/commerce/server/reference-transition-evidence';
import {openReferenceProject, referenceProjects} from '../src/commerce-v2/server/reference-projects';
import {readAssist, editAssist} from '../src/commerce/server/prompt-assist';
import {referenceRevisionInput,assembleReferenceScript} from '../src/commerce/server/reference-remix';
import {recordAssistVersion,applyAssist} from '../src/commerce/server/prompt-assist-reference';
import {verifyAssistApplication} from '../src/commerce/server/prompt-assist-claim';
import type {AssistSession} from '../src/commerce/server/prompt-assist';
import {put} from '../src/commerce/server/store';

process.env.COMMERCE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'commerce-reference-project-'));
const owner='sample-owner', other='other-owner';
const first=openReferenceProject(owner);
assert.equal(openReferenceProject(owner).id,first.id);
const request=crypto.randomUUID();
const next=openReferenceProject(owner,undefined,request);
assert.equal(openReferenceProject(owner,undefined,request).id,next.id);
assert.equal(referenceProjects(owner).length,2);
assert.equal(referenceProjects(other).length,0);
{
 const visitor='reopen-fixture',open=(mode:'shots'|'original',hint?:string,copy?:string,account=visitor)=>
   openReferenceProject(account,undefined,crypto.randomUUID(),mode,copy,undefined,hint);
 const blank=open('shots');
 assert.equal(open('shots',blank.id).id,blank.id);
 assert.equal(referenceProjects(visitor).length,1);
 assert.notEqual(open('original',blank.id).id,blank.id);
 assert.notEqual(open('shots',blank.id,undefined,'separate-account').id,blank.id);
 assert.notEqual(open('shots').id,blank.id);
 const written=open('shots',blank.id,'用我给的口播');
 assert.notEqual(written.id,blank.id);
 assert.notEqual(open('shots',written.id).id,written.id);
 assert.equal(referenceProjects(visitor).find(p=>p.id===written.id)?.untouched,false);
}
assert.throws(()=>openReferenceProject(other,first.id));
assert.throws(()=>readAssist(other,first.id));
assert.equal(openReferenceProject(owner,first.id).id,first.id);
assert.throws(()=>editAssist(owner,first.id,first.revision,{productAssetIds:['missing']}));
assert.throws(()=>editAssist(owner,first.id,first.revision,{confirmedCopy:'1-2 | 字幕 | 一句'}));
const duration=8;
const evidence={id:'frames',version:'test',assetId:'source',sha256:'hash',durationSeconds:duration,fps:2,hasAudioTrack:true,blackTail:false,frames:[{id:'f1',timeSeconds:0},{id:'f2',timeSeconds:4}]};
const copy='0-3 | 口播 | 抽屉打不开？\n4-8 | 字幕 | 看右边的卡扣';
const cues=parseCopyCues(copy,duration);
assert.equal(cues[1].source,'subtitle');
assert.throws(()=>parseCopyCues('0-9 | 口播 | 越界',duration));
assert.throws(()=>parseCopyCues('一句没有来源的台词',duration));
const autoDraft=draftAudioCues({sourceAssetId:'source',
 speech:{status:'suggested',rows:[{start:1.001,end:2.5,text:'起手\n展示'}]},
 music:{status:'suggested',ranges:[{start:0,end:8.103}]}},duration);
assert.equal(autoDraft,'0-8 | 配乐 | 此段有配乐\n1.001-2.5 | 口播 | 起手 展示');
assert.deepEqual(parseCopyCues(autoDraft+'\n7-8 | 音效 | 合盖轻响',duration).map(cue=>cue.source),['music','spoken','effect']);
const shots=[{start:0,end:4,frameIds:['f1']},{start:4,end:8,frameIds:['f2']}].map(s=>({...s,visualText:'',action:'展示抽屉',camera:'固定',transition:''}));
const base={sourceDurationSeconds:8,shootingMethod:null,contentType:null,script:'先提问，然后展示卡扣',shots,audio:{track:'present',speech:'unknown',music:'unknown'},uncertainties:[]};
const beat={shotIndex:0,role:'hook',explanation:'用提问引出卡住的抽屉',cueIds:['c1'],frameIds:['f1']};
assert.deepEqual(parseReferenceBreakdown(JSON.stringify({...base,semantics:[beat]}),evidence,cues).semantics,[beat]);
assert.equal(parseReferenceBreakdown(JSON.stringify(base),evidence).semantics,undefined);
assert.throws(()=>parseReferenceBreakdown(JSON.stringify(base),evidence,cues));
assert.throws(()=>validateSemanticBeats([{...beat,cueIds:['c2']}],shots,cues));
assert.throws(()=>validateSemanticBeats([{...beat,frameIds:['f2']}],shots,cues));
assert.throws(()=>validateSemanticBeats([{...beat,frameIds:[],cueIds:[]}],shots,cues));
assert.throws(()=>validateSemanticBeats([{...beat,role:'missing'}],shots,cues));
const singleShot={...shots[0],end:duration,frameIds:['f1','f2']};
const collapsed={...singleShot,transition:'硬切',action:'先正面展示，随后切换为俯视近景，最后切回正面。'};
assert.throws(()=>parseReferenceBreakdown(JSON.stringify({...base,shots:[collapsed]}),evidence),/时间轴却只有一个镜头/u);
assert.equal(parseReferenceBreakdown(JSON.stringify({...base,shots:[{...singleShot,action:'同机位变焦，接着拉远'}]}),evidence).shots.length,1);
const staging=transferableStaging({...shots[0],staging:{camera:'fixed',beats:[{frameId:'f1',action:'lift'},{frameId:'f2',action:'press'}]}},evidence.frames,2);
assert.deepEqual(staging.beats,[{action:'lift',targetAt:0},{action:'demonstrate_current_product',targetAt:8}]);
assert.deepEqual(transferableStaging({...shots[0],action:'捏住后打开至一半'},evidence.frames,1).beats,
 [{action:'grasp'},{action:'demonstrate_current_product'}]);
const cutEvidence={...evidence,boundaryPolicy:'between-evidence-frames' as const,fps:24,
 frames:[{id:'f1',timeSeconds:0},{id:'f2',timeSeconds:3},{id:'f3',timeSeconds:5},{id:'f4',timeSeconds:7}]};
const estimatedShots=[{...shots[0],end:5.6,frameIds:['f1','f2']},{...shots[1],start:5.6,frameIds:['f3','f4']}];
const shiftedCue=parseCopyCues('5.1-5.5 | 口播 | 第二镜的说明',duration);
const misplacedBeat={...beat,cueIds:['c1']};
const aligned=parseReferenceBreakdown(JSON.stringify({...base,shots:estimatedShots,semantics:[misplacedBeat]}),cutEvidence,shiftedCue);
assert.deepEqual(aligned.shots.map(shot=>[shot.start,shot.end]),[[0,4],[4,8]]);
assert.deepEqual(aligned.semantics,[]);
assert.deepEqual(aligned.confirmedCues,shiftedCue);
assert.match(aligned.uncertainties.join(' '),/4\.00 秒/u);
assert.equal(parseReferenceBreakdown(JSON.stringify({...base,shots:estimatedShots}),{...cutEvidence,detectedCutTimes:[4.3]}).shots[0].end,4.3);
assert.throws(()=>parseReferenceBreakdown(JSON.stringify({...base,shots:[
 estimatedShots[0],{...estimatedShots[1],frameIds:['f2','f4']}
]}),cutEvidence),/证据帧重复或顺序冲突/u);
const makeTransition=(blend:boolean)=>Buffer.concat(Array.from({length:32},(_,i)=>{
 const fraction=blend?Math.min(1,Math.max(0,(i-10)/7)):Number(i>=14);
 const frame=Buffer.alloc(24*24*3);
 for(let x=0;x<frame.length;x++)frame[x]=Math.round((Math.floor(x/3)%24<12?25+180*fraction:205-180*fraction));
 return frame;
}));
assert.equal(findReferenceDissolves(makeTransition(true)).length,1);
assert.equal(findReferenceDissolves(makeTransition(false)).length,0);
const blend= parseReferenceBreakdown(JSON.stringify({...base,shots:estimatedShots}),
 {...cutEvidence,transitionWindows:[{kind:'dissolve',start:3.7,end:4.35}]});
assert.equal(blend.shots[0].exitTransition?.kind,'dissolve');
const closeUp=transferableStaging({...shots[0],camera:'固定机位，俯拍手部特写'},evidence.frames,1);
assert.equal(closeUp.angle,'俯拍');
assert.equal(closeUp.framing,'特写');
const exampleRefs=[{id:'fixture-product',slot:'reference'}];
const clipSettings={duration:4,generateAudio:true,aspectRatio:'9:16',resolution:'720p'};
const draft={style:'演示',targetDurationSeconds:4,shots:[{start:0,end:4,prompt:'展示新商品',referenceAssetIds:['fixture-product'],sound:'planned',voiceover:'看这层渐变'}]};
const draftRhythm=[{targetStart:0,targetEnd:4,maxSpokenUnits:20,staging:closeUp}];
assert.match(renderRemixScript(parseRemixScript(JSON.stringify(draft),exampleRefs,clipSettings,draftRhythm),exampleRefs),/景别与角度：俯拍，特写/u);
const editable=renderRemixScript(parseRemixScript(JSON.stringify(draft),exampleRefs,clipSettings,draftRhythm),exampleRefs);
assert.equal(validateEditedScript(editable,exampleRefs,clipSettings),editable);
assert.throws(()=>validateEditedScript(editable.replace('看这层渐变','多'.repeat(21)),exampleRefs,clipSettings),/台词超过/);
assert.throws(()=>validateEditedScript(editable.replace('按本镜声音设计执行','静音'),exampleRefs,clipSettings),/静音/);
assert.throws(()=>validateEditedScript(editable.replace('参考：@图片1','参考：@图片2'),exampleRefs,clipSettings),/图片|素材/);
const scoredDraft={...draft,shots:[{...draft.shots[0],audioDesign:'收束时加入轻快器乐'}]};
assert.match(renderRemixScript(parseRemixScript(JSON.stringify(scoredDraft),exampleRefs,clipSettings,draftRhythm),exampleRefs),/声音设计：收束时加入轻快器乐/u);
assert.throws(()=>parseRemixScript(JSON.stringify({...scoredDraft,shots:[{...scoredDraft.shots[0],sound:'none',voiceover:''}]}),
 exampleRefs,{...clipSettings,generateAudio:false},draftRhythm),/静音视频/u);
assert.throws(()=>parseRemixScript(JSON.stringify({...draft,shots:[{...draft.shots[0],voiceover:'一二三四五六七八九十'.repeat(3)}]}),exampleRefs,clipSettings,draftRhythm),/台词超过镜头时长/u);
const referenceVideo={assetId:'source',sha256:'hash',fileName:'test.mp4',profile:'component60' as const};
const currentProduct={
  ...first,referenceVideo,references:exampleRefs,videoSettings:clipSettings,
  analysis:{product:'双头眉笔',category:'彩妆',productFeatures:['两端形状不同'],sellingPoints:[],audience:[],scenes:[],uncertainties:['两端具体功能'],references:[{id:exampleRefs[0].id,description:'两端可见'}]},
  breakdown:parseReferenceBreakdown(JSON.stringify({...base,semantics:[beat]}),evidence,cues),
  config:{...first.config,extraInstruction:'不要口播'},
};
const studio:AssistSession={...currentProduct,id:crypto.randomUUID(),analysisJobId:'product-ok',breakdownJobId:'source-ok',scriptJobId:'script-ok',
  videoSettings:{...clipSettings,generateAudio:false},script:renderRemixScript({
    style:'白色桌面',targetDurationSeconds:4,
    shots:['顶光落在笔身','收束到笔尖'].map((prompt,i)=>({start:i*2,end:i*2+2,prompt,referenceAssetIds:['fixture-product'],sound:'none',voiceover:''})),
  },exampleRefs)};
recordAssistVersion(studio,'generated');
assert.equal(studio.versions?.[0].validated,true);
const one={index:1,instruction:'只改画面为暖光',versionId:studio.currentVersionId!};
const single=referenceRevisionInput(studio,one);
const originalText=studio.script!;
const changed=assembleReferenceScript(JSON.stringify({index:1,picture:'暖光落在笔尖'}),exampleRefs,single);
assert.equal(changed,originalText.replace('收束到笔尖','暖光落在笔尖'));
for(const invalid of [
  {index:0,picture:'动错了镜头'},{index:1,picture:'收束到笔尖'},{index:1,picture:'看 @图片2'},
  {index:1,picture:'一行\n## 5–8 秒'},{index:1,picture:'全新画面',voiceover:'不许换台词'},
])assert.throws(()=>assembleReferenceScript(JSON.stringify(invalid),exampleRefs,single));
assert.throws(()=>referenceRevisionInput(studio,{...one,index:2}));
assert.throws(()=>referenceRevisionInput(studio,{...one,versionId:'stale'}));
assert.throws(()=>referenceRevisionInput(studio,{...one,instruction:'  '}));
put('prompt-assists',studio.id,owner,studio);
const applied=applyAssist(owner,studio.id,studio.revision);
const quoteInput={assistApplicationId:applied.id,kind:'video' as const,prompt:applied.script,
  parentJobId:applied.scriptJobId,references:studio.references,...studio.videoSettings};
verifyAssistApplication(owner,quoteInput);
assert.throws(()=>verifyAssistApplication(other,quoteInput));
assert.throws(()=>verifyAssistApplication(owner,{...quoteInput,duration:8}));
assert.throws(()=>editAssist(owner,studio.id,studio.revision,{targetVideo:{...clipSettings,duration:80}}));
const switched=editAssist(owner,studio.id,studio.revision,{approach:'original',targetVideo:{...clipSettings,duration:8}});
assert.equal(switched.script,undefined);
assert.equal(switched.breakdownJobId,'source-ok');
assert.equal(switched.analysisJobId,'product-ok');
assert.equal(referenceScriptInput(switched).previousScript,undefined);
assert.equal(referenceScriptInput(switched).rhythm[0].staging,undefined);
assert.throws(()=>verifyAssistApplication(owner,quoteInput));
const recovered=editAssist(owner,studio.id,switched.revision,{restoreVersionId:one.versionId});
assert.equal(recovered.script,originalText);
assert.deepEqual(recovered.videoSettings,studio.videoSettings);
assert.equal(recovered.originalApproach,false);
verifyAssistApplication(owner,quoteInput);
const storyboard=referenceScriptInput(currentProduct);
assert.deepEqual(storyboard.rhythm.map(r=>[r.targetStart,r.targetEnd,r.maxSpokenUnits]),[[0,2,0],[2,4,0]]);
assert.match(storyboard.rhythm[0].objective,/悬念/);
assert.match(storyboard.rhythm[1].objective,/眉笔两端/);
assert.doesNotMatch(JSON.stringify(storyboard),/原来卡住|抽屉|卡扣/);
assert.equal(storyboard.rhythm[0].staging?.camera,'fixed');
const originalPlan=referenceScriptInput({...currentProduct,originalApproach:true,rewriteAngle:'demonstration'});
assert.equal(originalPlan.rhythm[0].staging,undefined);
assert.match(originalPlan.rhythm[0].objective,/起手/);
assert.doesNotMatch(renderRemixScript(parseRemixScript(JSON.stringify(draft),exampleRefs,clipSettings,draftRhythm),exampleRefs),/fixture-product/);
assert.throws(()=>parseRemixScript(JSON.stringify({...draft,shots:[{...draft.shots[0],prompt:'按@图片2展示'}]}),exampleRefs,clipSettings,draftRhythm),/图片编号/);
assert.throws(()=>parseRemixScript(JSON.stringify({...draft,shots:[{...draft.shots[0],sound:'none'}]}),exampleRefs,clipSettings,draftRhythm),/静音镜头/);
put('prompt-assists',first.id,owner,{...first,referenceVideo,preparation:{id:'p',referenceRevision:0,status:'succeeded',evidence},script:'旧脚本',breakdownJobId:'old-job'});
const edited=editAssist(owner,first.id,first.revision,{confirmedCopy:copy});
assert.equal(edited.confirmedCopy,copy);
assert.equal(edited.breakdownJobId,undefined);
assert.equal(edited.script,undefined);
assert.equal(edited.preparation?.evidence?.id,'frames');
assert.throws(()=>editAssist(owner,first.id,first.revision,{confirmedCopy:''}));
assert.equal(readAssist(owner,first.id).confirmedCopy,copy);
const angle=editAssist(owner,first.id,edited.revision,{rewriteAngle:'demonstration'});
assert.equal(angle.rewriteAngle,'demonstration');
assert.equal(readAssist(owner,next.id).confirmedCopy,undefined);
assert.equal(referenceProjects(owner).find(p=>p.id===first.id)?.title,'test.mp4');
const launchRequest=crypto.randomUUID();
const launched=openReferenceProject(owner,undefined,launchRequest,'shots','保留商品外形，只沿用原片的镜头节奏');
assert.equal(launched.config.extraInstruction,'保留商品外形，只沿用原片的镜头节奏');
assert.equal(openReferenceProject(owner,undefined,launchRequest,'shots','重复提交不会改写已存在项目').id,launched.id);
assert.equal(readAssist(owner,launched.id).config.extraInstruction,launched.config.extraInstruction);
assert.equal(readAssist(owner,first.id).config.extraInstruction,'');
assert.throws(()=>openReferenceProject(owner,first.id,undefined,'shots','不可回写已有项目'),/仅可在新建/u);
for(const id of ['fixture-product-first','fixture-product-replacement']) {
  put('assets',id,owner,{id,owner,type:'image/png'});
}
const silent=openReferenceProject(owner,undefined,crypto.randomUUID(),'original','全程静音，只看画面');
assert.equal(silent.videoSettings.generateAudio,false);
const sourceId='home-source';
put('assets',sourceId,owner,{id:sourceId,owner,type:'video/mp4',name:'本地原片.mp4',sha256:'demo-hash'});
const media={videoAssetId:sourceId,productAssetIds:['fixture-product-replacement','fixture-product-first']};
const homeId=crypto.randomUUID();
const home=openReferenceProject(owner,undefined,homeId,'shots','第一张是商品，第二张只作场景参考',media);
const reloaded=readAssist(owner,home.id);
assert.equal(reloaded.referenceVideo?.assetId,sourceId);
assert.equal(reloaded.referenceVideo?.sha256,'demo-hash');
assert.equal(reloaded.referenceVideo?.profile,'component60');
assert.equal(reloaded.referenceRevision,1);
assert.equal(reloaded.config.extraInstruction,'第一张是商品，第二张只作场景参考');
assert.deepEqual(reloaded.references.map(r=>r.id),media.productAssetIds);
assert.equal(reloaded.preparation,undefined);
assert.equal(reloaded.activeJobId,undefined);
assert.equal(reloaded.analysisJobId,undefined);
assert.equal(openReferenceProject(owner,undefined,homeId,'shots','重复点击',media).id,home.id);
assert.equal(openReferenceProject(owner,home.id).config.extraInstruction,reloaded.config.extraInstruction);
const beforeInvalid=referenceProjects(owner).length;
for(const invalid of [{videoAssetId:'fixture-product-first'},{videoAssetId:' '},{productAssetIds:[sourceId]},
 {productAssetIds:['missing']},{productAssetIds:['fixture-product-first','fixture-product-first']},
 {productAssetIds:Array.from({length:10},(_,n)=>'image-'+n)},{videoAssetId:sourceId,productAssetIds:['missing']}]){
 assert.throws(()=>openReferenceProject(owner,undefined,crypto.randomUUID(),'shots','',invalid));
}
assert.throws(()=>openReferenceProject(owner,home.id,undefined,'shots',undefined,media));
assert.throws(()=>openReferenceProject(other,undefined,crypto.randomUUID(),'shots','',media));
assert.throws(()=>openReferenceProject(other,undefined,crypto.randomUUID(),'shots','',{productAssetIds:media.productAssetIds}));
assert.equal(referenceProjects(other).length,0);
assert.equal(referenceProjects(owner).length,beforeInvalid);
assert.equal(openReferenceProject(owner).id,home.id);
const imagesOnly=openReferenceProject(owner,undefined,crypto.randomUUID(),'shots','',{productAssetIds:media.productAssetIds});
assert.equal(imagesOnly.referenceVideo,undefined);
const attached=editAssist(owner,imagesOnly.id,imagesOnly.revision,{referenceVideoAssetId:sourceId});
assert.deepEqual(attached.references,reloaded.references);
assert.equal(openReferenceProject(owner,undefined,crypto.randomUUID(),'shots','',{videoAssetId:sourceId}).references.length,0);
put('prompt-assists',launched.id,owner,{...launched,breakdownJobId:'fixture-breakdown'});
const firstProduct=editAssist(owner,launched.id,launched.revision,{productAssetIds:['fixture-product-first']});
assert.equal(firstProduct.config.extraInstruction,launched.config.extraInstruction);
const newProduct=editAssist(owner,launched.id,firstProduct.revision,{productAssetIds:['fixture-product-replacement']});
assert.equal(newProduct.config.extraInstruction,'');
assert.equal(newProduct.breakdownJobId,'fixture-breakdown');
assert.equal(newProduct.analysisJobId,undefined);

// One confirmed script job yields independent versions. No external dispatch.
const multi:AssistSession={...studio,id:crypto.randomUUID(),versions:[],currentVersionId:undefined,script:undefined,scriptJobId:undefined};
const directions=['problem','demonstration','scene'];
const requestSet=referenceBatchInput(multi,directions);
assert.equal(requestSet.candidateCount,3);
assert.equal('previousScript' in requestSet,false);
assert.equal(new Set(requestSet.directions.map(d=>d.objectives[0])).size,3);
assert.doesNotMatch(JSON.stringify(requestSet),/原来卡住|抽屉|卡扣/);
for(const bad of [[],['problem'],['problem','problem'],['scene','other'],['problem',{}],null,'scene'])
  assert.throws(()=>referenceBatchInput(multi,bad),/创作角度/);
const candidates=requestSet.outputSchema.candidates.map((draft,i)=>({...draft,style:'柔和自然光',
 shots:draft.shots.map((shot,k)=>({...shot,prompt:[
   ['指尖在两端之间停顿','将不同形状的两端并列呈现'],
   ['手握中部轻转笔身','沿轮廓呈现端部'],
   ['梳妆镜前放下化妆包','从包旁拿起眉笔对着光'],
 ][i][k]}))}));
const asJson=(rows:unknown[])=>JSON.stringify({candidates:rows});
const assemble=(rows:unknown[])=>assembleReferenceCandidates(asJson(rows),multi.references,requestSet);
assert.deepEqual(assemble([...candidates].reverse()).map(x=>x.angle),directions);
assert.throws(()=>assemble(candidates.slice(1)),/数量/);
assert.throws(()=>assemble([candidates[0],candidates[1],candidates[0]]),/角度/);
const changeOpening=(patch:object)=>[...candidates.slice(0,2),{...candidates[2],shots:[
  {...candidates[2].shots[0],...patch},candidates[2].shots[1],
]}];
assert.throws(()=>assemble(changeOpening({prompt:'指尖在两端之间 停顿！'})),/相同开场/);
assert.throws(()=>assemble(changeOpening({start:1})));
assert.throws(()=>assemble(changeOpening({referenceAssetIds:['wrong']})),/商品/);
assert.throws(()=>assemble(changeOpening({voiceover:'台词'})),/静音/);
const fakeJob=(rows:unknown[])=>({id:'group-one',input:{purpose:'prompt-assist.remix-script',prompt:JSON.stringify(requestSet)},text:asJson(rows)}) as Job;
assert.throws(()=>consumeReferenceResult(multi,fakeJob(changeOpening({end:0}))));
assert.equal(multi.versions?.length,0);
consumeReferenceResult(multi,fakeJob(candidates));
put('prompt-assists',multi.id,owner,multi);
const reopened=readAssist(owner,multi.id);
assert.equal(reopened.versions?.length,3);
assert.equal(new Set(reopened.versions!.map(v=>v.id)).size,3);
assert.equal(new Set(reopened.versions!.map(v=>v.scriptJobId)).size,1);
assert.equal(reopened.currentVersionId,reopened.versions![0].id);
assert.throws(()=>readAssist(other,multi.id));
const second=editAssist(owner,multi.id,reopened.revision,{restoreVersionId:reopened.versions![1].id});
assert.equal(second.rewriteAngle,'demonstration');
assert.match(second.script!,/轻转笔身/);
assert.throws(()=>editAssist(owner,multi.id,reopened.revision,{restoreVersionId:reopened.versions![2].id}),/其他窗口/);
const selected=applyAssist(owner,multi.id,second.revision);
assert.equal(selected.versionId,second.currentVersionId);
assert.equal(selected.script,second.script);
const scene=editAssist(owner,multi.id,second.revision,{restoreVersionId:reopened.versions![2].id});
assert.equal(scene.rewriteAngle,'scene');
assert.match(scene.script!,/梳妆镜/);
assert.notEqual(applyAssist(owner,multi.id,scene.revision).id,selected.id);
assert.equal(readAssist(owner,multi.id).versions!.length,3);
console.log('Multi-direction scripts passed: set validation, timing, material and sound, atomic save, restore, account isolation and distinct applications.');
console.log('Reference-first workflow passed: owner isolation, idempotent projects, source timing, semantic evidence, stale revisions, legacy results and script invalidation.');
