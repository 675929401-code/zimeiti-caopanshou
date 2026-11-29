import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {draftAudioCues, parseCopyCues, validateSemanticBeats} from '../src/commerce/shared/reference-copy';
import {parseReferenceBreakdown,parseRemixScript,renderRemixScript} from '../src/commerce/server/reference-video-schema';
import {transferableStaging} from '../src/commerce/server/reference-staging';
import {findReferenceDissolves} from '../src/commerce/server/reference-transition-evidence';
import {openReferenceProject, referenceProjects} from '../src/commerce-v2/server/reference-projects';
import {readAssist, editAssist} from '../src/commerce/server/prompt-assist';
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
const scoredDraft={...draft,shots:[{...draft.shots[0],audioDesign:'收束时加入轻快器乐'}]};
assert.match(renderRemixScript(parseRemixScript(JSON.stringify(scoredDraft),exampleRefs,clipSettings,draftRhythm),exampleRefs),/声音设计：收束时加入轻快器乐/u);
assert.throws(()=>parseRemixScript(JSON.stringify({...scoredDraft,shots:[{...scoredDraft.shots[0],sound:'none',voiceover:''}]}),
 exampleRefs,{...clipSettings,generateAudio:false},draftRhythm),/静音视频/u);
assert.throws(()=>parseRemixScript(JSON.stringify({...draft,shots:[{...draft.shots[0],voiceover:'一二三四五六七八九十'.repeat(3)}]}),exampleRefs,clipSettings,draftRhythm),/台词超过镜头时长/u);
const referenceVideo={assetId:'source',sha256:'hash',fileName:'test.mp4',profile:'component60' as const};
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
put('prompt-assists',launched.id,owner,{...launched,breakdownJobId:'fixture-breakdown'});
const firstProduct=editAssist(owner,launched.id,launched.revision,{productAssetIds:['fixture-product-first']});
assert.equal(firstProduct.config.extraInstruction,launched.config.extraInstruction);
const newProduct=editAssist(owner,launched.id,firstProduct.revision,{productAssetIds:['fixture-product-replacement']});
assert.equal(newProduct.config.extraInstruction,'');
assert.equal(newProduct.breakdownJobId,'fixture-breakdown');
assert.equal(newProduct.analysisJobId,undefined);
console.log('Reference-first workflow passed: owner isolation, idempotent projects, source timing, semantic evidence, stale revisions, legacy results and script invalidation.');
