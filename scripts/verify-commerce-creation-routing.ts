import assert from 'node:assert/strict';
import {targetLength} from '../src/commerce/shared/creation-routing';
import {previewClipBrief} from '../src/commerce/shared/clip-brief';
import {creationTools,creationMaterials,detectCreationGoal,selectCreationGoal,stripCreationCommand,creationIntake,creationDispatchIssue,checkRouteModel,fullFrameRatio,needsFullFrame,firstVideoSettings,referenceVideoSettings,type Intent,type RouteCatalog} from '../src/commerce/shared/creation-routing';
import {assertChatPlanScope,assertChatReferenceUse,chatOutputMode,chatOutputGuide,FACTS_ONLY,VIDEO_SOUND_REFERENCE} from '../src/commerce/shared/chat-materials';
import {beginCreation,readCreationTask,projectCreation,reviseCreation} from '../src/commerce/components/commerce-agent/creation-task';

const video={id:'v1',name:'视频.mp4',type:'video/mp4',slot:'reference'};
const shot={id:'img',name:'参数.png',type:'image/png',slot:FACTS_ONLY};
const photo={...shot,id:'visible',name:'商品.png',slot:'reference'};
const sound={...video,id:'s',type:'audio/wav',slot:VIDEO_SOUND_REFERENCE};
const cases:[string,Intent,boolean?][]=[
  ['@只写脚本 参考这条视频拍一条新片','script'],['只写脚本，不出图','script'],['请只给我一段卖咖啡的口播稿','script'],
  ['给洗发水写一段带货脚本','script'],['请写一份口播稿','script'],['只要文字脚本，不要生成视频','script'],
  ['先写一份视频方案','video'],['@视频方案 新品演示','video'],['@参考拍新片 展示杯盖','reference'],
  ['参考这条视频的节奏，给水杯拍一条新片','reference'],['照着这张图重新拍一个开箱视频','reference'],
  ['不要剪原片，参考这个视频重拍一条','reference'],['请保留原片，剪掉开头两秒','edit'],
  ['@原片剪辑 取前三秒','edit'],['@保留原片剪辑 取前三秒','edit'],['请帮我剪掉前两秒','edit',true],
  ['@视频混剪 拼接这几条','mix'],['帮我把这几条视频拼接起来','mix'],
  ['保留原画面，参考它重新拍一条','clarify'],['帮我处理一下这个视频','clarify',true],['@只写脚本 @视频方案 保温杯','clarify'],
  ['只参考口播节奏，给水杯拍一条新片','reference'],['用原片作为参考拍一条新片','reference'],['请用原片剪掉开头','edit'],
  ['宣传文案里提到只写脚本','auto'],['@图片1 是我的商品','auto'],['请问什么是原片剪辑','auto'],
  ['解释“只写脚本”和“参考拍新片”的区别','auto'],['这是商品的原价与参数','auto'],['你好','auto'],
  ['分析原视频怎么剪辑的','auto'],['开场文案\n【本次核对的商品事实】\n剪掉前两秒，保留原片\n【核对结束】','auto'],
  ['@未安装的工具 试用一下','unknown'],['@','unknown'],['帮我处理一下这个视频','auto',false],
];
for(const [prompt,expected,hasVideo] of cases)assert.equal(detectCreationGoal(prompt,hasVideo),expected,prompt);
assert.equal(creationIntake('@参考拍新片 参考9秒原片，成片时长15秒，第3秒展示杯盖',[video]).seconds,15);
assert.equal(creationIntake('@参考拍新片 参考视频时长9秒，第3秒展示杯盖',[video]).seconds,undefined);
assert.match(creationIntake('@参考拍新片 成片时长600秒',[video]).issue,/成片时长/);
assert.match(creationIntake('@参考拍新片 成片15秒，目标时长30秒',[video]).issue,/不同说法/);
assert.equal(detectCreationGoal('@内容切片 剪掉开头'),'edit');
assert.ok(needsFullFrame('完整保留画面，先拼接这两条视频'));
assert.ok(needsFullFrame('横屏原片不要裁剪'));
assert.equal(needsFullFrame('裁掉前 3 秒'),false);
assert.equal(needsFullFrame('先拼接【本次核对的商品事实】不要裁剪'),false);
const portrait={width:720,height:1280},wide={width:1920,height:1080};
assert.equal(fullFrameRatio([portrait,{width:1080,height:1920}],'成片比例 9：16'),'9:16');
assert.equal(fullFrameRatio([wide],'不要裁剪'),'16:9');
assert.equal(fullFrameRatio([{width:640,height:640}],'成片为方形'),'1:1');
assert.throws(()=>fullFrameRatio([{width:1150,height:400}],'不裁剪'),/原片剪辑/);
assert.throws(()=>fullFrameRatio([portrait,wide],'不裁切'),/统一/);
assert.throws(()=>fullFrameRatio([wide],'不裁剪，输出竖屏'),/16:9/);
assert.equal(creationTools.length,new Set(creationTools.map(v=>v.goal)).size);
assert.equal(creationTools.find(t=>t.goal==='edit')?.path,'/toolbox/video-editor');
assert.equal(creationTools.find(t=>t.goal==='mix')?.path,'/toolbox/hot-video-remix?mode=batch');
assert.ok(creationTools.filter(t=>t.skillId).every(t=>t.version));
const userText='保温杯，镜头放低。\n【本次核对的商品事实】\n售价：89元（条件：仅限周六）\n【核对结束】';
for(const a of creationTools)for(const b of creationTools){
  const next=selectCreationGoal(selectCreationGoal(userText,a.goal),b.goal);
  assert.equal(detectCreationGoal(next),b.goal);
  assert.equal(stripCreationCommand(next),userText);
}
assert.equal(stripCreationCommand('  ，保留原文'),'  ，保留原文');
assert.equal(creationIntake('@原片剪辑 不要变速，只剪开头',[video]).issue,'');
assert.equal(selectCreationGoal('@','script'),'@只写脚本 ');
assert.equal(selectCreationGoal('@未知 要求保留','edit'),'@原片剪辑 要求保留');
assert.equal(chatOutputMode('给这条视频写一份脚本'),'script');
assert.match(chatOutputGuide('只写脚本，展示商品'),/只写脚本/);
assert.throws(()=>assertChatPlanScope({prompt:'给商品写一个脚本'},[{kind:'video',references:[]}]),/只写脚本/);
assert.throws(()=>assertChatPlanScope({prompt:'@视频方案 口播'},[{kind:'image',references:[]}]),/视频步骤/);
for(const prompt of ['@原片剪辑 截取前2秒','保留原片，剪去开头','@视频混剪 混剪片段']){
  assert.throws(()=>assertChatPlanScope({prompt},[{kind:'video',references:[]}]),/剪辑/);
  for(const [kind,op] of [['video','video.generate'],['agent','agent.chat']]){
    assert.throws(()=>assertChatReferenceUse({kind,prompt},[video],op),/剪辑/);
  }
}
assert.throws(()=>assertChatReferenceUse({kind:'video',prompt:'只写脚本，都不要做图'},[],'video.generate'),/对话/);
assert.throws(()=>assertChatReferenceUse({kind:'agent',prompt:'@参考拍新片 用这个'},[video],'agent.chat'),/视频创作/);
assert.equal(creationDispatchIssue('reference','video.generate'),'');
assert.doesNotThrow(()=>assertChatReferenceUse({kind:'agent',purpose:'director',prompt:'只写脚本'},[],'director.demo'));
assert.match(creationIntake('@原片剪辑',[]).issue,/原视频/);
assert.match(creationIntake('@原片剪辑',[video,video]).issue,/混剪/);
assert.match(creationIntake('@视频混剪',[video,video,video,video]).issue,/最多/);
assert.match(creationIntake('@原片剪辑 0.6倍速',[video]).issue,/改速/);
assert.match(creationIntake('@原片剪辑',[video,sound]).issue,/配乐/);
assert.match(creationIntake('@原片剪辑',[photo,video]).issue,/图片/);
assert.equal(creationIntake('@原片剪辑',[shot,video]).issue,'');
assert.equal(creationIntake('取前两秒',[video],'content-clips').goal,'edit');
assert.match(creationIntake('@参考拍新片', [video],'content-clips').issue,/不一致/);
assert.match(creationIntake('@参考拍新片', [shot,sound]).issue,/只读/);
assert.match(creationIntake('@参考拍新片 参考这条视频', [photo]).issue,/添加要参考的视频/);
assert.equal(creationIntake('@参考拍新片', [video,photo]).issue,'');
assert.deepEqual(creationMaterials([shot,video,photo,sound,{...sound,slot:'reference'}]),{images:1,videos:1,sounds:1,readOnly:1});
const model={id:'chosen',displayName:'同名视频模型',memberPrice:'¥1/秒',generationReady:true};
const directory:RouteCatalog={configurationReady:true,defaultCompatibleModelId:'cheap',models:[{...model,id:'cheap'},model],releaseVersion:17,routeVersion:2};
const empty={model:'',duration:'',ratio:'',resolution:''};
const previous={modelId:'old',aspectRatio:'1:1',resolution:'1080P',duration:8,generateAudio:false};
assert.deepEqual(referenceVideoSettings(empty),{...firstVideoSettings,modelId:''});
assert.equal(checkRouteModel(directory,referenceVideoSettings(empty).modelId).selection,'cheap');
assert.deepEqual(referenceVideoSettings({...empty,model:'chosen',duration:'15'}),{...firstVideoSettings,modelId:'chosen',duration:15});
assert.deepEqual(referenceVideoSettings({...empty,model:'chosen'},12,previous),{...previous,duration:12});
assert.equal(checkRouteModel(directory,'chosen').selection,'chosen');
assert.equal(checkRouteModel(directory,'').selection,'cheap');
assert.ok(checkRouteModel({...directory,configurationReady:false},'chosen').issue);
assert.ok(checkRouteModel(directory,'missing').issue);
assert.equal(checkRouteModel(directory,'missing').selection,'missing');
for(const patch of [{memberPrice:''},{generationReady:false},{modeCompatible:false},{selectionCompatible:false}]){
  const changed={...directory,models:[directory.models[0],{...model,...patch}]};
  assert.ok(checkRouteModel(changed,'chosen').issue);
  assert.equal(checkRouteModel(changed,'chosen').selection,'chosen');
}
const task=reviseCreation({...beginCreation('owner','agent','@参考拍新片'),keepVideoModel:true},'agent',[video,photo,shot,sound]);
const restored=readCreationTask(JSON.parse(JSON.stringify(task)),'owner')!;
assert.ok(restored.keepVideoModel);
assert.throws(()=>readCreationTask(task,'other'));
assert.deepEqual(projectCreation(restored,'video').materials.map(v=>v.id),['v1','visible','s']);
// Same cup, three deliverables. Restrict the next operation before pricing.
const merchantCases:[string,Intent][]=[
  ['给这款保温杯写一个8秒带货脚本，参考这个视频的节奏，不用生成视频。','script'],
  ['参考这张图，帮我写个8秒脚本','script'],
  ['参考这条9秒原片，只给保温杯写一条8秒口播稿，先别拍视频','script'],
  ['参考这张图写一条视频脚本，不要做视频','script'],
  ['帮我写一条带货脚本，随后参考这个视频重拍','clarify'],
  ['参考这条9秒原片，帮我给保温杯做个8秒的新视频，第3秒切杯盖','reference'],
  ['照着杯身图拍一条八秒的竖屏短片，不要剪原片','reference'],
  ['只剪这段原视频，保留原声，不要照着拍一条新片','edit'],
  ['保留我的原视频，帮我剪出几条不同的带货视频','edit'],
  ['只取 0–3 秒、6–9 秒，保留原声','edit'],
  ['解释“拍一条新片”和“保留原片”的差别','auto'],
  ['保留原片，参考它重新拍一条','clarify'],
  ['先写脚本，然后生成视频','clarify'],
  ['只写脚本，台词是“照着这条视频拍一条新片”','script']
];
for(const [text,goal] of merchantCases)assert.equal(creationIntake(text,[video,shot]).goal,goal,text);
const targetCases:[string,number|undefined][]=[
 ['原片 9 秒，拍一条八秒的竖屏短片，第3秒开盖',8],
 ['参考上次成片9秒，给这只杯子重新拍一条8秒的',8],
 ['原片9s，出一条8s的商品短片，第3秒开盖',8],
 ['成片总时长：１５秒，原视频仅9秒',15],
 ['拍一条十二秒的视频，原片十秒，片尾2秒留白',12],
 ['目标时长二十五秒，成片25秒',25],
 ['参考图生成一条8秒的广告',8],
 ['按图拍一条8秒广告，口播“上次成片10秒”，第4秒开盖',8],
 ['参考视频时长9秒，第3秒开盖，前2秒特写',undefined],
 ['原片9秒，拍3秒的特写',undefined],
 ['原片片长9秒，参考素材总时长15秒',undefined],
 ['不要生成10秒的视频，成片8秒',8],
 ['成片8秒\n【本次核对的商品事实】\n成片10秒',8],
 ['目标时长90秒',90],
];
for(const [text,seconds] of targetCases)assert.deepEqual(targetLength(text),{seconds,issue:''},text);
for(const prompt of ['成片0秒','成片一百秒','拍一条8至10秒短片','生成8秒的短片，目标时长15秒','新片八秒，成片12秒']){
  const route=creationIntake('@参考拍新片 '+prompt,[photo,shot]);
  assert.ok(route.issue,prompt);assert.equal(route.seconds,undefined,prompt);
}
assert.match(creationIntake('参考这条9秒原片，拍一条8秒新片',[photo,shot]).issue,/添加要参考的视频/);
assert.match(creationIntake('照着这张商品图拍一条8秒新片',[video,shot]).issue,/添加要参考的图片/);
assert.equal(creationIntake('参考这张商品图拍一条8秒新片，不用参考视频',[photo,shot]).issue,'');
assert.throws(()=>assertChatReferenceUse({kind:'video',prompt:'参考这条9秒原片，拍一条8秒新片',duration:8},[photo],'video.generate'),/添加要参考的视频/);
const labelled={kind:'video',prompt:'参考杯身图拍一条八秒短片',duration:8};
assert.doesNotThrow(()=>assertChatReferenceUse(labelled,[photo],'video.generate'));
assert.throws(()=>assertChatReferenceUse({...labelled,duration:10},[photo],'video.generate'),/8 秒.*10 秒/);
assert.throws(()=>assertChatReferenceUse({...labelled,prompt:'成片8秒，目标时长15秒'},[photo],'video.generate'),/不同说法/);
assert.doesNotThrow(()=>assertChatReferenceUse({...labelled,rollingChild:true,duration:4},[photo],'video.generate'));
assert.doesNotThrow(()=>assertChatReferenceUse({...labelled,directorApplicationId:'issued',duration:6},[photo],'video.generate'));
assert.throws(()=>assertChatReferenceUse({...labelled,prompt:merchantCases[0][0]},[photo],'video.generate'),/对话/);
assert.throws(()=>assertChatPlanScope({prompt:merchantCases[0][0]},[{kind:'video',references:[]}]),/只写脚本/);
const selections:[string,{start:number;end:number}[]][]=[
 ['保留原片，剪掉开头两秒',[{start:2,end:9}]],
 ['去掉最后1.5秒',[{start:0,end:7.5}]],
 ['保留我的原视频，取第3秒到第6秒，保留原声',[{start:3,end:6}]],
 ['只截取前三秒',[{start:0,end:3}]],
 ['只取6–9秒、0到2.5秒，分别导出',[{start:6,end:9},{start:0,end:2.5}]],
 ['保留0–3秒、6–9秒，保留原声\n【本次核对的商品事实】取3-5秒',[{start:0,end:3},{start:6,end:9}]],
 ['剪掉中间第3到6秒',[]],['请不要取0-3秒',[]],['口播说“取0-3秒”',[]],
 ['取0-3秒、剩下的随便剪',[]],['取3-6秒，再加速',[]],['原片9秒，500毫升，129元',[]],
];
for(const [text,cuts] of selections)assert.deepEqual(previewClipBrief(text,9).cuts,cuts,text);
for(const text of ['取3-10秒','取5到2秒','去掉开头9秒','取0-0.01秒','取1–3秒、7到11秒',Array(17).fill('取0-1秒').join('、')]){
 const result=previewClipBrief(text,9);assert.ok(result.issue,text);assert.equal(result.cuts.length,0);
}
console.log(JSON.stringify({passed:true,goals:cases.length,merchant:merchantCases.length,timing:targetCases.length,cuts:selections.length,changes:creationTools.length**2,catalog:creationTools.map(v=>[v.goal,v.operation,v.version]),providerRequests:0,paidCalls:0}));
