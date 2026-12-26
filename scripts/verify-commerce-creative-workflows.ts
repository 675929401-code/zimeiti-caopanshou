import assert from 'node:assert/strict';
import {activeWorkflow,projectPackInputs,composeReferencePack,referenceTurnDisplay,creativeEntries,creativeFirstTurn,creativeProductRequirement,creativeWorkflows,packDraft} from '../src/features/commerce-studio/creative-workflows';
import {directorCardPath,resolveDirectorRoute,videoDraftRoute,visibleSceneCards} from '../src/features/commerce-studio/scene-storyboards';
import {directorDisplayText,directorGenerationText} from '../src/commerce/server/director-output';
import type {DirectorReply} from '../src/commerce/server/director-conversation-schema';
import type {ReferenceBreakdown} from '../src/commerce/server/reference-video-schema';

const cards=[{key:'default-director',default:true,name:'默认',category:'编导',description:'默认编导'},
 {key:'turn-product',name:'反转带货3.0',category:'反转编导',description:'反转带货'}];
const [replay,remake,comedy]=creativeWorkflows;
assert.equal(creativeEntries([]).length,0);
assert.equal(creativeEntries(cards).length,3);
assert.equal(creativeEntries([cards[1]]).length,1);
assert.equal(creativeEntries([{...cards[0],pendingActivation:true}]).length,0);
assert.equal(creativeEntries([...cards,{...cards[1],name:comedy.name}]).length,2);
for(const flow of creativeWorkflows){
 const url=new URL(directorCardPath(flow.key),'https://example.invalid');
 assert.equal(url.searchParams.get('mode'),'director');
 const scene=url.searchParams.get('scene')!;
 const target=resolveDirectorRoute(scene,cards)!;
 assert.equal(target.selection,flow.key);
 assert.equal(target.card.key,flow.director);
 assert.equal(videoDraftRoute(target.selection,true).path,url.pathname+url.search);
 assert(!visibleSceneCards(cards).find(item=>item.key===flow.key));
 assert(!activeWorkflow(flow.key,[{...cards[0],pendingActivation:true}]));
 assert(!resolveDirectorRoute(scene,[]));
}
assert.equal(resolveDirectorRoute('turn-product',cards)?.selection,'turn-product');
assert.equal(resolveDirectorRoute('default-director',cards)?.selection,'default-director');
const source:ReferenceBreakdown={sourceDurationSeconds:8,shootingMethod:null,contentType:null,script:'角色1拿起@图片1',
 shots:[{start:0,end:8,frameIds:['private-id'],action:'放上桌',visualText:'杯子',camera:'推近',transition:'硬切'}],
 audio:{track:'present',speech:'unknown',music:'unknown'},uncertainties:['杯子容量不明']};
const pack=composeReferencePack('source-replay',source,'台词 我带来了');
assert.equal(replay.category,'复刻与超越');
assert.equal(remake.category,replay.category);
assert.equal(comedy.category,'自然流反转');
const verifiedSource:ReferenceBreakdown={...source,semantics:[{shotIndex:0,role:'hook',explanation:'用举杯动作开场',frameIds:['private-id'],cueIds:['c1']}]};
const spokenCue='0-4 | 口播 | 今天先看杯柄。';
const inOrder=[replay,remake].map(flow=>composeReferencePack(flow.key,verifiedSource,spokenCue));
for(const result of inOrder){
 assert.ok(result.includes('开场钩子 · 用举杯动作开场'));
 assert.ok(result.includes(spokenCue));
 assert.doesNotMatch(result,/private-id|\bc1\b/);
}
assert.equal(inOrder[0].slice(5),inOrder[1].slice(5));
const linked=composeReferencePack('source-replay',{...verifiedSource,
  shots:[{...source.shots[0],action:'frame-2 拿起杯子'}],
  confirmedCues:[{id:'c1',start:0,end:4,text:'今天先看杯柄。',source:'spoken'}]
},spokenCue);
assert.match(linked,/开场钩子 · 0–4秒/);
assert.match(linked,/第 2 帧 拿起杯子/);
assert.equal(linked.split('今天先看杯柄。').length,2);
assert.match(pack,/0–8秒 · 杯子 · 放上桌 · 推近 · 硬切/);
assert.match(pack,/我带来了/);
assert.match(pack,/待核对 杯子容量不明/);
const evidenceNotes=[
 '口播仅引用c1、c2、c4，不补写其他台词；音效仅引用c3，声源未知。',
 '素材时长为8秒；videoSettings中的15秒属于生成设置，不用于延长原片分析时间轴。',
 'frame-2 的杯柄被挡住，型号 c1 待核对。',
];
const spoken='台词 我用的是 c1 和 C2，请保留 videoSettings 原文。';
for(const flow of [replay,remake]){
 const fresh=composeReferencePack(flow.key,{...source,uncertainties:evidenceNotes},spoken);
 assert.ok(fresh.includes(spoken));
 assert.match(fresh,/口播仅使用已核对的内容，不补写其他台词；音效仅使用已核对的内容，声源未知。/);
 assert.match(fresh,/素材时长为8秒；目标时长为15秒，拆解仍按原片时长/);
 assert.match(fresh,/第 2 帧 的杯柄被挡住，型号 c1 待核对/);
 const old=composeReferencePack(flow.key,{...source,uncertainties:[]},spoken)+'\n'+evidenceNotes.map(n=>'待核对 '+n).join('\n');
 const userNote='\n\n替换与创作要求\n待核对 口播仅引用c1，@图片1 上保留 videoSettings 字样';
 const turn=(brief:string)=>creativeFirstTurn(flow,brief+userNote,['@图片1']).message!;
 assert.equal(referenceTurnDisplay(turn(old)),turn(fresh));
 assert.equal(referenceTurnDisplay(turn(fresh)),turn(fresh));
 assert.equal(referenceTurnDisplay(old+userNote),old+userNote);
 assert.equal(referenceTurnDisplay(turn('请保留素材上的原文\n待核对 口播仅引用c1')),turn('请保留素材上的原文\n待核对 口播仅引用c1'));
}
const reply:DirectorReply={schema:'director-script/v2',replyType:'script',skillKey:'default-director',durationSeconds:8,
 spokenLanguage:'中文',generateAudio:true,questions:[],script:{title:'蓝杯',story:'演示杯柄',setting:'桌前',creativeDirection:'近景',
 materials:[{referenceNumber:1,observation:'蓝色杯子',inherit:['杯柄形状'],exclude:['白底']}],
 shots:[{id:'1',start:0,end:8,visual:'拿起参考1',camera:'推近',referenceNumbers:[1],speech:spoken,ambient:'',foley:'',music:''}],
 preserve:['杯柄形状'],forbid:['改色']}};
const assets=[{id:'cup',slot:'reference',type:'image/png'}];
const display=directorDisplayText(reply,assets,true);
assert.match(display,/## 素材与主体\n\n- @图片1：蓝色杯子。采用 杯柄形状。不采用 白底/u);
assert.doesNotMatch(display,/\*\*素材与职责\*\*/u);
assert.ok(display.includes(spoken));
assert.match(directorGenerationText(reply,assets),/## 素材与职责\n\n- @图片1/u);

assert.doesNotMatch(pack,/@图片1|角色1|private-id/);
assert.match(composeReferencePack('creative-remake',source),/未提供已确认原话/);
assert.throws(()=>composeReferencePack('source-replay',{...source,shots:[]}));
assert.throws(()=>composeReferencePack('source-replay',source,'字'.repeat(7501)));
const draft={sameWorkflow:true,hasTurn:false,isBound:false,text:'只换杯子',materials:[{id:'a'},{id:'b'}]};
const handoff={products:[{id:'cup',name:'杯.jpg',type:'image/jpeg',url:'/private-media'}],sourceSeconds:10,targetSeconds:15,generateAudio:true,aspectRatio:'9:16',resolution:'720p'};
const mediaSlot={key:'reference_1',max:9};
const owned=projectPackInputs('source-replay',handoff,mediaSlot,[]);
assert.equal(owned.scriptDuration,10);
assert.equal(owned.matches,false);
assert.deepEqual(owned.materials,[{serverId:'cup',name:'杯.jpg',type:'image/jpeg',slot:'reference_1'}]);
assert.equal(projectPackInputs('creative-remake',handoff,mediaSlot,owned.materials).scriptDuration,15);
assert(projectPackInputs('source-replay',handoff,mediaSlot,owned.materials).matches);
assert(!projectPackInputs('source-replay',{...handoff,products:[]},mediaSlot,owned.materials).matches);
assert(!projectPackInputs('source-replay',handoff,mediaSlot,[{...owned.materials[0],serverId:'other'}]).matches);
assert.throws(()=>projectPackInputs('source-replay',handoff,undefined,[]));
assert.throws(()=>projectPackInputs('source-replay',{...handoff,products:[{...handoff.products[0],type:''}]},mediaSlot,[]));
const prepared=packDraft(pack,draft);
assert.deepEqual(prepared.materials,draft.materials);
assert.match(prepared.helperPrompt,/只换杯子$/);
assert.deepEqual(packDraft(pack,{...draft,text:prepared.helperPrompt}),prepared);
const oldSource=composeReferencePack('source-replay',{...source,script:'另一条原片'},'不是本次台词');
for(const text of [oldSource,pack+'变过的原文',oldSource+'\n旧稿要求']){
  const incoming=packDraft(pack,{...draft,text,materials:['旧角色','旧声音']});
  assert.equal(incoming.helperPrompt,pack);
  assert.deepEqual(incoming.materials,[]);
}
for(const patch of [{sameWorkflow:false},{hasTurn:true},{isBound:true}]){
 const next=packDraft(pack,{...draft,...patch});
 assert.equal(next.helperPrompt,pack);
 assert.deepEqual(next.materials,[]);
}
const roles=['@角色1','@角色2','@声音1','@声音2'];
assert(creativeFirstTurn(replay,'',roles).issue);
for(const flow of [replay,remake]){
 const opening='开场方式：直击产品核心痛点';
 assert(creativeFirstTurn(flow,opening,[]).issue);
 assert(creativeFirstTurn(flow,'商品\n'+opening,['@图片1']).issue);
 assert.match(creativeFirstTurn(flow,'举杯对镜头展示杯身\n'+opening,[]).message!,/开场方式：直击产品核心痛点/);
}
assert.match(creativeFirstTurn(replay,pack+'\n爸爸@角色1配@声音2',roles).issue!,/@角色2、@声音1/);
assert.match(creativeFirstTurn(replay,pack+'\n爸爸@角色1配@声音2，妈妈@角色2配@音频1',roles).message!,/已确认台词/);
assert.match(creativeFirstTurn(remake,'两个人争一把伞，雨其实已经停了',[]).message!,/不加品牌/);
assert(creativeFirstTurn(remake,'字'.repeat(7999),[]).issue);
for(const tags of [[],['@角色1'],['@声音1'],['@角色1','@声音1']]){
 assert.equal(creativeFirstTurn(comedy,'给饭盒盖上盖子',tags).issue,'请先添加商品图');
}
assert.deepEqual(creativeProductRequirement(comedy,0,0),{required:true,issue:'请先添加商品图'});
assert.deepEqual(creativeProductRequirement(comedy,0,1),{required:true,issue:''});
assert.equal(creativeProductRequirement(comedy,2,1).issue,'请至少添加 2 张商品图');
for(const flow of [replay,remake,undefined]){
 assert.deepEqual(creativeProductRequirement(flow,0,0),{required:false,issue:''});
}
assert.equal(creativeFirstTurn(replay,'杯子放上桌，镜头推近手柄',[]).issue,'');
assert.match(creativeFirstTurn(replay,'',['@图片1']).issue!,/原片分镜/);
assert.match(creativeFirstTurn(remake,'',['@图片1']).issue!,/参考创意/);
assert.match(creativeFirstTurn(comedy,'给饭盒盖上盖子',['@图片1']).message!,/实际操作|真实操作/);
console.log('PASS creative workflow routing, source transfer, reference binding, draft and thread isolation');
