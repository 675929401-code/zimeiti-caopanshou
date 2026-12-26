import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {creativeDirection} from '../src/commerce/server/creative-direction';
import {soundCue} from '../src/commerce/server/director-sound';
import {directorDisplayText,directorGenerationText} from '../src/commerce/server/director-output';
import type {DirectorReply,DirectorSettings,DirectorTurnContext} from '../src/commerce/server/director-conversation-schema';
import {roleFromEntry,readRole,directorRoleFocus} from '../src/commerce/shared/commerce-roles';
import {composeShotBrief} from '../src/commerce/shared/direct-video-brief';
import {videoConstraints} from '../src/commerce/shared/product-direction';
import {isDirectorScene} from '../src/commerce/shared/director-scenarios';

const keys=[
  'turn-product','turn-store','turn-proof','thai-heart','thai-comedy','thai-visual','art-form','art-motion','lux-form','lux-motion',
  'ecommerce-spoken-selling','ecommerce-promotion-conversion','ecommerce-scene-seeding','ecommerce-pain-point-solution','ecommerce-function-demo',
  'local-store-discovery','local-store-visit-record','local-store-signature-experience','local-store-group-buy-conversion',
];
const turn=(key:string,generateAudio=true):DirectorTurnContext=>({
  conversationId:'fixture',operationId:'fixture',expectedScriptMessageId:null,outputProtocol:'director-script/v2',references:[],
  settings:{...(isDirectorScene(key)?{skillKey:'default-director',sceneTask:key}:{skillKey:key}),
    generateAudio,durationSeconds:15,spokenLanguage:'中文',selections:{}},
});
const only=(key:string,prompt:string,field:string)=>{
  const direction=creativeDirection(turn(key),prompt);
  assert.ok(direction.includes('只允许 '+field),prompt);
  assert.ok(!direction.includes(soundCue(turn(key).settings)));
};
async function verify(){
  process.env.COMMERCE_DATA_DIR=mkdtempSync(path.join(tmpdir(),'director-sound-'));
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  let network=0;
  globalThis.fetch=async()=>{network++;throw Error('No network in director sound test');};
  const {roleEntries,roleSystemPrompt}=await import('../src/commerce/server/commerce-roles');
  const {buildProviderRequest}=await import('../src/commerce/server/providers');
  const entries=roleEntries();
  const cues=keys.map(key=>soundCue(turn(key).settings));
  assert.ok(cues.every(Boolean));assert.equal(new Set(cues).size,19);
  const assignment=keys.map(key=>(isDirectorScene(key)?'scene.':'director.')+key);
  for(const [i,key] of keys.entries()){
    const entry=entries.find(e=>e.key===assignment[i]);
    assert.ok(entry,key);
    const role=readRole(roleFromEntry(entry));
    assert.ok(role.method.includes(cues[i])&&role.review.includes(directorRoleFocus(entry.key)!.review),key);
    const input={kind:'agent',purpose:'director',directorTurn:turn(key),prompt:'按参考案例节奏，为本行业做一条视频。'};
    const prompt=roleSystemPrompt('fixture',input);
    assert.deepEqual(cues.filter(c=>prompt.includes(c)),[cues[i]],key);
    assert.ok(prompt.includes(role.review),key);
    for(const other of [creativeDirection(turn(key,false),'全片静音'),creativeDirection(turn(key),'只保留环境声'),
      creativeDirection({...turn(key),expectedScriptMessageId:'a'},'只改第2镜的台词'),creativeDirection(turn(key),'改写案例',true)]){
      assert.ok(!cues.some(c=>other.includes(c)),key);
    }
  }
  const affected=entries.filter(entry=>cues.some(c=>entry.baseline.includes(c)));
  assert.deepEqual(affected.map(e=>e.key).sort(),[...assignment].sort());
  assert.equal(soundCue({skillKey:'custom'}),'');
  assert.equal(soundCue({skillKey:'default-director'}),'');
  assert.ok(!creativeDirection(undefined,'做一张白底图').length);
  assert.doesNotMatch(creativeDirection(turn('art-form'),'静物'),/试读人物对白|开场的疑问必须/);
  for(const [text,field] of [['只保留环境声','ambient'],['只要音乐','music'],['仅保留BGM','music'],['只留音效','foley'],['只要人声','speech']]){
    only('ecommerce-function-demo',text,field);
  }
  for(const text of [
    '只用一句短画外音交代剩余次数，其他只用现场声，无字幕无配乐。',
    '只有一句旁白，其余镜头只留现场声。',
    '保留她说的话，剩下的地方只留环境声。',
    '一句对白其它时间仅用音乐。',
    '工人说完一句话，其他部分就只留音效。',
  ]){
    const choice=videoConstraints(text);
    assert.equal(choice.onlySound,'',text);
    assert.equal(choice.noVoice,false,text);
    assert.equal(choice.silent,false,text);
    assert.doesNotMatch(creativeDirection(turn('short-drama-dialogue'),text,true),/本轮只允许|speech 全程为空/);
  }
  assert.equal(videoConstraints('一句画外音，其他只用现场声，无配乐。').noMusic,true);
  only('ecommerce-function-demo','不要其他声音，全片只用现场声。','ambient');
  only('ecommerce-function-demo','其余镜头另剪，全片只留音乐。','music');
  assert.equal(videoConstraints('其他素材另用，全片静音。').silent,true);
  for(const text of ['无旁白，保留两人对白','第一镜不要人声，第二镜有人物对白','0-3s 没有任何人声台词，3-7s 英文口播','不要全程静音，保留环境声']){
    assert.equal(videoConstraints(text).noVoice,false,text);
  }
  for(const text of ['两位合伙人关店。谁都不想先说舍不得。不用旁白。','不加解说，要求人物对话','无旁白','去掉画外音']){
    const rule=creativeDirection(turn('short-drama-dialogue'),text,true);
    assert.equal(videoConstraints(text).noVoice,false,text);
    assert.match(rule,/现场对白/);
    assert.doesNotMatch(rule,/speech 全程为空/);
  }
  for(const text of ['无旁白，禁止对白','不用旁白，只留环境声','全程不要人声','30秒全静音，不能有字幕']){
    assert.equal(videoConstraints(text).noVoice,true,text);
    assert.doesNotMatch(creativeDirection(turn('short-drama-dialogue'),text,true),/现场对白/);
  }
  assert.equal(videoConstraints('第1镜不用旁白，第2镜旁白介绍').noNarration,false);
  for(const text of ['撕裂声之后突然静音，随后响起脚步声','第2镜，静音，最后一镜有配乐','3–7s，静音，后段恢复对白']){
    assert.equal(videoConstraints(text).silent,false,text);
  }
  for(const text of ['全片无声','全程静音，外套试穿','静音，演示手机支架','不要任何声音']){
    assert.equal(videoConstraints(text).silent,true,text);
  }
  const request='拍15秒外套演示，不要人声，保留配乐和拉链声';
  const brief=composeShotBrief({prompt:request,duration:15,generateAudio:true,references:[]});
  assert.match(brief,/不加人声/);assert.doesNotMatch(brief,/只保留现场环境声|画外音/);
  assert.doesNotMatch(composeShotBrief({prompt:'米白色马克杯，不要旁白，保留两人对白',duration:15,generateAudio:true,references:[]}),/画外音|不加人声/);
  assert.match(creativeDirection(turn('turn-proof'),request),/speech 全程为空/);
  assert.match(creativeDirection(turn('thai-heart'),'关掉配乐，保留台词'),/music 全程为空/);
  const settings:DirectorSettings=turn('turn-proof').settings;
  const shot={id:'镜头1｜拉开',start:0,end:4,visual:'拉开拉链',camera:'近景',referenceNumbers:[],ambient:'室内底噪',foley:'拉链声',speech:'',music:''};
  const reply:DirectorReply={schema:'director-script/v2',skillKey:settings.skillKey,replyType:'script',generateAudio:true,questions:[],durationSeconds:15,
    spokenLanguage:'中文',script:{title:'拉链',creativeDirection:'对比',story:'试穿',setting:'室内',materials:[],preserve:[],forbid:[],shots:[
      shot,{...shot,start:4,end:7,id:'镜头2｜停顿',visual:'停一拍',ambient:'',foley:''},
      {...shot,start:7,end:15,id:'镜头3｜看清',visual:'露出标识',speech:'顾客：原来如此。',ambient:'',foley:'',music:'末尾淡出'}]}};
  const display=directorDisplayText(reply,[],true);
  for(const part of ['本镜静音','环境声 · 室内底噪','动作音效 · 拉链声','配乐 · 末尾淡出','台词 · 顾客：原来如此。'])assert.ok(display.includes(part));
  const prompt=directorGenerationText(reply);
  const previous=prompt.replace('只生成各镜标明的声音。未标明的镜头静音。','按逐镜头标注同步生成人声、环境声、拟音与音乐。');
  assert.notEqual(prompt,previous);
  assert.equal(directorGenerationText(reply,[],previous),previous);
  assert.equal(directorGenerationText(reply,[],previous+'篡改'),prompt);
  const model={protocol:'volc-video',modelName:'fixture',endpoint:'https://fixture.invalid'} as Parameters<typeof buildProviderRequest>[0];
  const ref='https://fixture.invalid/reference.wav';
  for(const generateAudio of [true,false]){
    const {body}=buildProviderRequest(model,{id:'fixture',images:[],prompt:generateAudio?prompt:'全片静音',duration:15,generateAudio,audios:generateAudio?[ref]:[]});
    assert.equal(body.generate_audio,generateAudio);
    assert.deepEqual(body.content,generateAudio?[{type:'text',text:prompt},{type:'audio_url',audio_url:{url:ref},role:'reference_audio'}]:[{type:'text',text:'全片静音'}]);
  }
  assert.equal(network,0);
  console.log(JSON.stringify({directors:affected.length,excluded:entries.length-affected.length,assignment,passed:true,legacy:true,network}));
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
