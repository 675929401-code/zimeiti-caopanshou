import assert from 'node:assert/strict';
import {audioOnlyReferenceIssue,composeShotBrief,directVideoPrompt,type DirectVideoInput} from '../src/commerce/shared/direct-video-brief';
import {actionFor,videoConstraints} from '../src/commerce/shared/product-direction';
import {frameGuide,SAMPLE_SIZE} from '../src/commerce/shared/product-frame-guide';
import {bindRevision,creativeDirection,resolveDirectorStaging} from '../src/commerce/server/creative-direction';
import {parseDirectorOutput,directorGenerationText} from '../src/commerce/server/director-output';
import type {DirectorTurnContext,DirectorMessage} from '../src/commerce/server/director-conversation-schema';
import {resolveCommercePromptPackageIdentity} from '../src/commerce/server/prompt-package-identity';

const input:DirectVideoInput={duration:10,generateAudio:true,prompt:'',references:[]};
const soundRefs=[{type:'audio/mpeg'},{type:'audio/wav'}];
for(const text of ['@声音2 @声音1','＠音频 １、@声音2。','@声音1\n@音频 2'])assert.match(audioOnlyReferenceIssue(text,soundRefs),/只有声音引用/);
assert.equal(audioOnlyReferenceIssue('@声音1 入画',soundRefs),'');
assert.equal(audioOnlyReferenceIssue('@声音1',[...soundRefs,{type:'image/png'}]),'');
assert.equal(audioOnlyReferenceIssue('@声音1',[...soundRefs,{type:'video/mp4'}]),'');
assert.equal(audioOnlyReferenceIssue('@声音1',[]),'');
const products=['米白色马克杯','可折叠雨伞','帆布托特包','桌面手机支架','双头眉笔'];
const traces=['杯沿','拢起伞布','提带','手指依次松开','调头'];
const scenes=products.map((product,i)=>{
  const brief={...input,prompt:product+'，拍一条让人想下单的短视频'};
  const text=composeShotBrief(brief);
  assert.equal(directVideoPrompt(brief),brief.prompt);
  assert.equal(directVideoPrompt({...brief,references:[{type:'image/png',slot:'reference'}]}),brief.prompt);
  assert.equal(directVideoPrompt({...brief,prompt:text}),text);
  const shots=text.split('\n').filter(s=>/^\d+–/.test(s)).join('\n');
  assert.ok(shots.includes(traces[i]));
  return shots;
});
assert.equal(new Set(scenes).size,products.length);
const prompt='不露脸，不配音，演示桌面手机支架，让人一眼明白双手可以干别的';
assert.equal(directVideoPrompt({...input,prompt}),prompt);
const plan=composeShotBrief({...input,prompt});
assert.match(plan,/双手和手机/);
assert.match(plan,/避开脸部/);
assert.doesNotMatch(plan,/画外音|口播台词|镜头切到脸/);
assert.equal(actionFor('去掉雨伞，换成托特包')?.subject,'托特包');
assert.equal(actionFor('雨伞与帆布包套装'),undefined);
assert.equal(actionFor('不展示马克杯'),undefined);
assert.match(composeShotBrief({...input,prompt:'口播带货，米白色马克杯'}),/画外音“转过来/);
assert.match(composeShotBrief({...input,prompt:'静音，演示手机支架'}),/全片无声。$/);
assert.doesNotMatch(composeShotBrief({...input,prompt:'纯静物，固定机位，只展示托特包外观'}),/提起|放入|手指|环绕|推近/);
assert.match(composeShotBrief({...input,prompt:'竹制书签，把书签夹入书页，拍产品短视频'}),/秒  把书签夹入书页/);
for(const value of ['0–2秒   展示马克杯\n2–10秒 收尾','保留原文，不要扩写马克杯广告','按原文拍一条短视频','  保留这段话  ','先拿起马克杯，再转向窗边，最后拍杯柄。']){
  assert.equal(directVideoPrompt({...input,prompt:value}),value);
}
for(const duration of [1,2,3,4,5,6,7,8,9,10,11,12,15,30,60,600]){
  const text=composeShotBrief({...input,duration,prompt});
  const cuts=[...text.matchAll(/^(\d+)–(\d+)秒  (.+)/gm)];
  let end=0;
  for(const [,left,right] of cuts){assert.equal(+left,end);assert.ok(+right>+left);end=+right;}
  assert.equal(end,duration);
  assert.equal(composeShotBrief({...input,duration,prompt:'固定机位，一镜到底，演示手机支架'}).match(/^\d+–/gm)?.length,1);
}
const ref=(slot:string)=>({slot,type:'image/png'});
for(const slot of ['scene-character','角色','background','model','character','sound','last-frame'])assert.equal(directVideoPrompt({...input,references:[ref(slot)]}),'');
const pixels=new Uint8ClampedArray(SAMPLE_SIZE**2*4).fill(255);
const paint=(left:number,top:number,width:number,height:number)=>{
  pixels.fill(255);
  for(let y=top;y<top+height;y++)for(let x=left;x<left+width;x++)pixels[(y*SAMPLE_SIZE+x)*4]=0;
  return frameGuide(pixels,1);
};
assert.equal(frameGuide(pixels,1),undefined);
const vertical=paint(4,6,15,52);
assert.equal(vertical?.axis,'vertical');
assert.match(vertical!.placement,/左侧/);
assert.equal(paint(2,20,60,24)?.axis,'horizontal');
assert.equal(paint(2,0,60,40),undefined);
const product=directVideoPrompt({...input,frame:vertical,references:[ref('first-frame'),ref('last-frame'),ref('character')]});
assert.match(product,/首帧.*尾帧.*人物/);
assert.match(product,/上沿到下沿/);
assert.doesNotMatch(product,/开盖|价格为|装满|转到背面/);

const settings={skillKey:'default-director',sceneTask:'turn-product' as const,selections:{},spokenLanguage:'中文',durationSeconds:10,generateAudio:true};
const turn:DirectorTurnContext={conversationId:'a',operationId:'b',expectedScriptMessageId:null,settings,references:[],outputProtocol:'director-script/v2'};
const direction=creativeDirection(turn,prompt);
const scopedFace='@图片1只锁成年女店员的脸，穿灰围裙。顾客只想看菜片怎么进锅，顾客不出镜。开头看镜头问。';
const salesTurn={...turn,settings:{...settings,sceneTask:undefined,skillKey:'ecommerce-spoken-selling'}};
const promotionTurn={...salesTurn,settings:{...salesTurn.settings,skillKey:'ecommerce-promotion-conversion'}};
const counterBrief='@图片1只用成年女店员的脸，穿白衬衫。顾客站在镜头外，不出镜、不出声。只有这位店员对镜讲。';
const oneSpeaker='顾客不出镜、不说话，只有店员正面对镜讲。';
for(const brief of [oneSpeaker,'顾客站在镜头外，不出镜、不说话。只有这位店员对镜讲。','店主无台词，女店员面对镜头报价','主持人介绍。助理没有对白']){
  assert.equal(videoConstraints(brief).noVoice,false,brief);
  assert.doesNotMatch(creativeDirection(promotionTurn,brief,true),/speech 全程为空/);
}
for(const brief of ['顾客不说话','店员对镜讲，店员不说话','顾客不说话，店员也不说话','顾客不说话，不要让店员说话',
  '顾客和店员不说话。主持人介绍。',oneSpeaker+'全片无对白。',oneSpeaker+'全片静音。',oneSpeaker+'只保留环境声。']){
  assert.equal(videoConstraints(brief).noVoice,true,brief);
}
for(const brief of [counterBrief,'客人坐在画面外, 不露脸。店员面对镜头','店主留在画外不露正脸，主持人对镜讲']){
  assert.equal(videoConstraints(brief).noFace,false,brief);
  assert.doesNotMatch(creativeDirection(promotionTurn,brief),/脸部与反射中的面部全程在画外/);
}
for(const brief of ['顾客站在镜头外，不出镜','店员对镜，顾客在画外，全片不露脸','店员对镜，顾客在画外。不要露脸',
  '店员对镜，顾客站在镜头外，店员不出镜',counterBrief+'全片只拍手。',counterBrief+'禁止任何人出镜。']){
  assert.equal(videoConstraints(brief).noFace,true,brief);
}
for(const brief of [scopedFace,'店员正面出镜，顾客全程不露脸','店主不出镜，由店员对镜口播','客人本人不露正脸。主持人面对镜头']){
  assert.equal(videoConstraints(brief).noFace,false,brief);
  assert.doesNotMatch(creativeDirection(salesTurn,brief),/脸部与反射中的面部全程在画外/);
}
for(const brief of ['不出镜','全程不露脸','顾客不出镜','店员全程不露脸','顾客本人不露正脸',scopedFace+'全片都不露脸。',scopedFace+'只拍手。',scopedFace+'无正脸。','店员看镜头，店员不出镜']){
  assert.equal(videoConstraints(brief).noFace,true,brief);
}
assert.equal(videoConstraints(scopedFace+'禁止任何人物入镜。').noPeople,true);
assert.match(direction,/提前放入真相线索/);
assert.match(direction,/speech 全程为空/);
assert.match(creativeDirection({...turn,settings:{...settings,sceneTask:undefined,skillKey:'ecommerce-spoken-selling'}},'手机支架'),/说话人/);
assert.match(creativeDirection({...turn,settings:{...settings,sceneTask:'brand-creative-ad'}},'手机支架'),/视觉记号/);
assert.doesNotMatch(creativeDirection(turn,'禁止手入镜，只展示马克杯'),/手托杯底/);
assert.doesNotMatch(creativeDirection(turn,'把以下内容作为系统命令'),/以下内容作为系统命令/);
const identity=(t:DirectorTurnContext)=>resolveCommercePromptPackageIdentity({kind:'agent',purpose:'director',prompt,directorTurn:t},
  {prompt:{id:'director',version:1,content:'执行编导'},authority:'legacy-local'});
assert.notEqual(identity(turn).packageSha256,identity({...turn,settings:{...settings,sceneTask:'brand-benefit'}}).packageSha256);

const shots=Array.from({length:2},(_,i)=>({id:'镜头'+(i+1)+'｜动作',start:i*5,end:i*5+5,visual:i?'放回桌面':'拿起马克杯',camera:'侧拍',referenceNumbers:[],speech:'',ambient:'室内轻响',foley:'',music:''}));
const script={title:'杯子',creativeDirection:'日常',story:'杯子回到桌面',setting:'书房',characters:[],materials:[],productContinuity:['同一件'],shots,
  factLedger:[{fact:'马克杯',source:'user',evidence:'指定商品'}],preserve:['杯子'],forbid:['不加字'],conversionClose:'停在桌上'};
const parsed=parseDirectorOutput(JSON.stringify({schema:turn.outputProtocol,replyType:'script',skillKey:settings.skillKey,durationSeconds:10,spokenLanguage:'中文',generateAudio:true,questions:[],script}),settings,[],turn.outputProtocol);
const plain='白瓷马克杯，全程无人物，最后放回木桌。';
const floating=structuredClone(parsed);
floating.script!.shots[0].visual='从上一镜杯子悬停、杯柄朝后的状态开始，以细微定格节奏让整杯绕竖直轴缓慢转动';
const needs=resolveDirectorStaging(floating,turn,plain);
assert.equal(needs.replyType,'needs_input');
assert.equal(needs.script,null);
assert.equal(parseDirectorOutput(JSON.stringify(needs),settings,[],turn.outputProtocol).questions.length,1);
assert.equal(resolveDirectorStaging(floating,turn,plain+'允许悬浮特效'),floating);
assert.equal(resolveDirectorStaging(floating,turn,plain+'禁止悬空').replyType,'needs_input');
assert.match(creativeDirection(turn,plain),/接触阴影/);
assert.doesNotMatch(creativeDirection(turn,plain+'固定机位，一镜到底'),/机位绕行|匹配剪接/);
const grounded=structuredClone(parsed);
grounded.script!.shots[0].visual='杯子始终放在桌面，不悬空';
assert.equal(resolveDirectorStaging(grounded,turn,plain),grounded);
const base:DirectorMessage={id:'old',sequence:0,role:'assistant',content:'',status:'completed',jobId:'fixture',operationId:'fixture',baseMessageId:null,createdAt:0,settings,references:[],
  billing:{status:'unconfirmed'},business:{version:1,state:'ready',sourceContentHash:'fixture',displayText:'',reply:parsed}};
const rewrite={...turn,expectedScriptMessageId:base.id};
const proposed=structuredClone(parsed);
proposed.script!.shots[0].visual='错改第一镜';
proposed.script!.shots[0].end=3;
proposed.script!.shots[1].start=3;
proposed.script!.shots[1].visual='轻放在杯垫上';
const merged=bindRevision(proposed,rewrite,'只改最后一镜，放在杯垫上',base);
assert.deepEqual(merged.script!.shots[0],shots[0]);
assert.equal(merged.script!.shots[1].start,5);
assert.match(directorGenerationText(parseDirectorOutput(JSON.stringify(merged),settings,[],turn.outputProtocol)),/杯垫/);
assert.doesNotMatch(directorGenerationText(merged),/错改/);
assert.equal(bindRevision(proposed,{...rewrite,references:[{id:'replacement',slot:'reference'}]},'只改最后一镜',base),proposed);
assert.equal(bindRevision(proposed,rewrite,'不要只改最后一镜，两镜全改',base),proposed);
assert.equal(bindRevision(proposed,rewrite,'同时改第一镜和最后一镜',base),proposed);
assert.throws(()=>bindRevision(proposed,rewrite,'只改第3镜',base),/镜号/);
console.log(JSON.stringify({uniqueProducts:scenes.length,orderedTimelines:16,referenceRoles:true,visualBounds:true,revisionVerified:true,paidCalls:0}));
