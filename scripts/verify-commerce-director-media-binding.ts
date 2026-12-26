import assert from 'node:assert/strict';
import {bindDirectorImages,assertDirectorScriptBindings} from '../src/commerce/server/director-media-binding';
import {gatewayMessageWindow} from '../src/commerce/server/conversation-context';
import {parseDirectorOutput} from '../src/commerce/server/director-output';
import {creativeDirection} from '../src/commerce/server/creative-direction';
import {referenceNames} from '../src/commerce/shared/director-reference-names';
import type {DirectorReference, DirectorScript} from '../src/commerce/server/director-conversation-schema';

const photo=(id:string,actor=false):DirectorReference=>({id,type:'image/png',name:'clipboard.png',slot:'reference_1',...(actor?{sceneRole:'character'}:{})});
const audio={id:'sound',type:'audio/wav',slot:'reference_2'};
const refs=[photo('son',true),photo('lead',true),photo('friend',true),photo('cart'),photo('scene'),audio];
const brief='@角色2 阿兰是主角，@角色1 阿华是儿子，@角色3 方姐是朋友。@图片1 是商品，@图片2 只取环境，@声音1 只取节奏。';
function checkOrder(input:DirectorReference[]){
  const views=input.map(r=>({id:r.id,slot:r.slot,type:r.type!,views:r.type==='audio/wav'?0:r.type==='video/mp4'?2:1}));
  const images=views.flatMap(v=>Array.from({length:v.views},(_,n)=>({type:'image_url',image_url:{url:v.id+'-'+n}})));
  type Part={type:string; text?:string; image_url?:{url:string}};
  const user=():{role:string;content:Part[]}=>({role:'user',content:[{type:'text',text:brief},...images]});
  const last=user();
  bindDirectorImages([last],input,views,input);
  assert.equal(last.content[0].text,brief);
  const labels=referenceNames(input);
  let part=1;
  for(const [i,v] of views.entries()){
    for(let n=0;n<v.views;n++){
      assert.ok(last.content[part++].text?.startsWith('【参考'+(i+1)+' = '+labels[i]));
      assert.equal(last.content[part++].image_url?.url,v.id+'-'+n);
    }
  }
  assert.equal(last.content.length,part);
  assert.throws(()=>bindDirectorImages([user()],input,[...views].reverse(),input),/顺序/);
  assert.throws(()=>bindDirectorImages([user()],input,views,[...input].reverse()),/顺序/);
  const missing=user();missing.content.pop();
  assert.throws(()=>bindDirectorImages([missing],input,views),/顺序/);
}
checkOrder(refs);
checkOrder([refs[3],audio,refs[4],...refs.slice(0,3)]);
checkOrder([audio,{id:'clip',type:'video/mp4',slot:'clip'},refs[1],refs[4]]);
const history=[{role:'system',content:'人物和素材对应表'},...Array.from({length:34},(_,i)=>({role:i%2?'assistant':'user',content:String(i)})),{role:'user',content:brief}];
const windowed=gatewayMessageWindow([null,...history]);
assert.equal(windowed.length,24);
assert.equal(windowed[0],history[0]);
assert.deepEqual(windowed.slice(1),history.slice(-23));
assert.deepEqual(gatewayMessageWindow(history.slice(1)),history.slice(-24));

const settings={skillKey:'short-drama-dialogue',durationSeconds:15,spokenLanguage:'中文',generateAudio:true,selections:{}};
const script:DirectorScript={
  title:'合影',creativeDirection:'动作',factLedger:[{source:'user',fact:'阿兰是主角',evidence:'用户指定'}],
  story:'参考30秒的片子，压到15秒。',setting:'草地',productContinuity:['同一辆车'],conversionClose:'合影',
  characters:[{id:'阿兰',identity:'@角色2 主角',appearance:'卷发',wardrobe:'外套',relationships:'母亲',continuity:'左侧'}],
  materials:refs.map((_,i)=>({referenceNumber:i+1,observation:referenceNames(refs)[i]+'：外观',inherit:['参考'],exclude:[]})),
  shots:[{id:'镜头1｜合影',start:0,end:15,visual:'阿兰 @角色2 推动推车 @图片1',camera:'中景',referenceNumbers:[2,4],speech:'阿兰：来！',ambient:'',foley:'',music:''}],
  preserve:['场景'],forbid:['加人'],
};
function read(s:DirectorScript){
  const raw=JSON.stringify({schema:'director-script/v2',replyType:'script',skillKey:settings.skillKey,durationSeconds:15,spokenLanguage:'中文',generateAudio:true,questions:[],script:s});
  const reply=parseDirectorOutput(raw,settings,refs,'director-script/v2');
  assertDirectorScriptBindings(reply.script!,refs,brief);
  return reply.script!;
}
read(script);
// A role in the story does not imply a portrait was supplied.
const productOnly=[photo('glass')];
const direction=creativeDirection({references:productOnly,settings,expectedScriptMessageId:null,outputProtocol:'director-script/v2'},'掌柜向书吏递杯。');
assert.match(direction,/@图片1 = 参考1/);
assert.doesNotMatch(direction,/@角色/);
assert.match(direction,/只由文字设定/);
const withoutPortrait:DirectorScript={
  ...script,characters:[{...script.characters![0],id:'掌柜',identity:'掌柜（@角色1）是店主'}],
  materials:[{referenceNumber:1,observation:'玻璃杯 @图片1',inherit:['杯口'],exclude:[]}],
  shots:[{...script.shots[0],visual:'掌柜 ＠角色１ 举杯 @图片1',camera:'推近掌柜(@角色1)',referenceNumbers:[1],speech:'',foley:'杯底轻碰案面'}],
};
const productScript=(patch:Partial<DirectorScript>={})=>{
  const raw=JSON.stringify({schema:'director-script/v2',replyType:'script',skillKey:settings.skillKey,durationSeconds:15,spokenLanguage:'中文',generateAudio:true,questions:[],script:{...withoutPortrait,...patch}});
  const result=parseDirectorOutput(raw,settings,productOnly,'director-script/v2').script!;
  assertDirectorScriptBindings(result,productOnly,'茶铺卖杯。');
  return result;
};
const corrected=productScript();
assert.equal(corrected.characters![0].identity,'掌柜是店主');
assert.equal(corrected.shots[0].visual,'掌柜 举杯 @图片1');
assert.equal(corrected.shots[0].camera,'推近掌柜');
assert.deepEqual(corrected.shots[0].referenceNumbers,[1]);
assert.deepEqual(productScript(corrected),corrected);
for(const setting of ['@角色1 站立','顾客@角色1','掌柜@角色2','掌柜@图片2','掌柜@声音1','掌柜@视频1']){
  assert.throws(()=>productScript({setting}),/不存在的素材/);
}
assert.throws(()=>productScript({shots:[{...withoutPortrait.shots[0],speech:'掌柜@角色1'}]}),/不存在的素材/);
assert.throws(()=>productScript({shots:[{...withoutPortrait.shots[0],referenceNumbers:[]}]}),/本镜素材/);
assert.throws(()=>productScript({shots:[{...withoutPortrait.shots[0],referenceNumbers:[2]}]}),/不存在的素材编号/);
assert.throws(()=>productScript({factLedger:[{source:'reference',fact:'掌柜@角色1',evidence:'人物照'}]}),/不存在的素材/);
assert.throws(()=>read({...script,setting:'阿兰@角色4'}),/不存在的素材/);
for(const tag of ['@音频1','＠音频 1','@声音1','@ 声音 １','＠ 音频　１']){
  const actual=read({...script,shots:[{...script.shots[0],referenceNumbers:[2,4,6],music:tag+' 只取节奏'}]});
  assert.equal(actual.shots[0].music,'@声音1 只取节奏');
  assert.throws(()=>read({...script,shots:[{...script.shots[0],music:tag}]}),/本镜素材/);
}
for(const tag of ['@音频2','＠音频 0','@声音 9','＠音频 ９','@ 音频10','@角色4','＠角色4','@图片3','@声音2','@视频1','参考7','参考1至7']){
  assert.throws(()=>read({...script,setting:tag}),/素材|编号/);
}
assert.throws(()=>read({...script,characters:[{...script.characters![0],identity:'@角色1 主角'}]}),/角色编号/);
assert.throws(()=>read({...script,shots:[{...script.shots[0],referenceNumbers:[2,5]}]}),/本镜素材/);
assert.throws(()=>read({...script,shots:[{...script.shots[0],referenceNumbers:[1,2],visual:'阿兰 @角色1'}]}),/角色编号/);
assert.throws(()=>read({...script,materials:script.materials.map((m,i)=>i?m:{...m,observation:'@角色2：外观'})}),/素材观察/);
console.log('通过：同名图、音频插队、视频抽帧、文件/快照错位、长对话、分类越界、角色错配与分镜引用。');
