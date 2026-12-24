import assert from 'node:assert/strict';
import {directorVideoDelivery} from '../src/commerce/server/director-video-delivery';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {roleSystemPrompt} from '../src/commerce/server/commerce-roles';
import {videoTemplate} from '../src/commerce/server/director-prompts';
import type {DirectorReply} from '../src/commerce/server/director-conversation-schema';

const systemPrompt=roleSystemPrompt(videoTemplate.content,{kind:'video',prompt:''});
const spoken='小雨：你看，**这里**有两颗扣子。';
const reply:DirectorReply={schema:'director-script/v2',replyType:'script',skillKey:'test',durationSeconds:12,
 spokenLanguage:'中文',generateAudio:true,questions:[],script:{
  title:'转身',story:'故事',creativeDirection:'连续拍摄',setting:'室内窗边',conversionClose:'结束定格',
  characters:[{id:'小雨',identity:'试穿人',appearance:'短发',wardrobe:'长袖衬衫',relationships:'朋友',continuity:'发色不变'}],
  materials:[{referenceNumber:1,observation:'造型',inherit:['眉眼'],exclude:['背景']},
   {referenceNumber:2,observation:'薄外套@图片1：双扣',inherit:['纽扣'],exclude:['白底']}],
  productContinuity:['薄外套@图片1摆动'],preserve:['袖口'],forbid:['不加字幕','不得变色'],
  shots:[0,3,6,9].map((start,index)=>({id:String(index),start,end:start+3,visual:'对照薄外套@图片1，转身'+index,
    referenceNumbers:[1,2],camera:'侧面跟随'+index,speech:index===2?spoken:'',ambient:'室内底声',foley:'衣料声',music:''}))
 }};
const refs=[{type:'image/png',sceneRole:'character'},{type:'image/jpeg'}];
const project=()=>directorVideoDelivery(reply,refs,systemPrompt);
const input={systemPrompt,materialBindings:'参考1 人物，参考2 衣服',configuredFields:{},knowledge:[],
  userRequest:'长稿'.repeat(1390),shortVideoModel:{maxCharacters:2000,confirmedDirectorScript:true,project}};
let n=0;
const observe=()=>{n++;};
const rendered=compileCommercePrompt({...input,shortVideoModel:{...input.shortVideoModel,onCondense:observe}});
assert.equal(n,1);
const unmodified=compileCommercePrompt({...input,userRequest:'展示颜色🌿',shortVideoModel:{...input.shortVideoModel,onCondense:observe}});
assert(unmodified.includes('展示颜色🌿'));
assert.equal(n,1);
assert(Array.from(rendered).length<=2000);
for(const value of ['@图片1 造型','@图片2 薄外套@图片2','不采用白底','袖口','不加字幕','不得变色','室内窗边','结束定格','发色不变','侧面跟随3','9-12s','室内底声','衣料声',spoken])assert(rendered.includes(value),value);
assert.equal(rendered.split(spoken).length,2);
assert.equal(reply.script?.shots[0].visual,'对照薄外套@图片1，转身0');
assert.throws(()=>compileCommercePrompt({...input,shortVideoModel:{...input.shortVideoModel,confirmedDirectorScript:false}}),/未创建付费任务/);
assert.equal(directorVideoDelivery({...reply,schema:'director-script/v1'},refs,systemPrompt),undefined);
const custom=systemPrompt+'\n保留客户指定标识';
assert.equal(directorVideoDelivery(reply,refs,custom)?.systemPrompt,custom);
const tooLong=structuredClone(reply);
tooLong.script!.shots[0].speech='逐字保留'.repeat(600);
assert.throws(()=>compileCommercePrompt({...input,shortVideoModel:{...input.shortVideoModel,project:()=>directorVideoDelivery(tooLong,refs,systemPrompt)}}),/未创建付费任务/);
console.log('PASS verified director timeline, media order, cast, dialogue, audio, limits and custom instructions');
