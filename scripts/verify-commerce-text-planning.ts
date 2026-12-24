import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {directorInputRequirement,directorReferenceLayout} from '../src/commerce/shared/director-reference-layout';
import {referenceNames,referenceProblem,remapReferenceText,insertReference,directorBindingText,videoReferencePlan} from '../src/commerce/shared/director-reference-names';
import {hasMerchantBrief} from '../src/commerce/shared/merchant-brief';
import {dialogueIntent} from '../src/commerce/components/commerce-agent/reference-dialogue';
import {directorScenes} from '../src/commerce/shared/director-scenarios';
import {merchantDirection} from '../src/commerce/server/creative-direction';

async function run(){
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 process.env.COMMERCE_DATA_DIR=fs.mkdtempSync(path.resolve('.codex-evidence/merchant-plan-'));
 const fetchBefore=globalThis.fetch;
 let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('No provider in a planning test')};
 try{
  const {baselineDirectorCatalog}=await import('../src/commerce/server/director-catalog');
  const {prepareDirectorScene,openDirector}=await import('../src/commerce/server/director-conversation');
  const {validateDirector}=await import('../src/commerce/server/operation-routing');
  const {validateDirectorReferences}=await import('../src/commerce/server/director-turn-claim');
  const owner=randomUUID(),cards=baselineDirectorCatalog();
  const scenarios=Object.keys(directorScenes) as Array<keyof typeof directorScenes>;
  const prompts=['我开童装店','这是洗发水的直播稿：看一下瓶口按压泵的用法。','我做汽修，想讲清进店报价流程。','这是通勤外套，袖口可调。','我有家旧书店，想把这个误会故事放到店里。'];
  for(const text of ['','生成脚本','请帮我写一条视频脚本！','反转短剧','商品：\n动作：','   ','我'.repeat(8001)])assert.equal(hasMerchantBrief(text),false,text.slice(0,12));
  for(const text of prompts)assert.ok(hasMerchantBrief(text));
  const specs=[...cards.map(c=>({skillKey:c.key,sceneTask:undefined})),...scenarios.map(sceneTask=>({skillKey:'default-director',sceneTask}))];
  for(const [i,c] of specs.entries()){
   const id=randomUUID(),settings={...c,spokenLanguage:'中文',generateAudio:true,durationSeconds:15,selections:{}};
   openDirector(owner,id,settings);
   const message=prompts[i%prompts.length];
   const card=cards.find(row=>row.key===c.skillKey)!;
   const input={purpose:'director',director:card.key,prompt:message,references:[],directorTurn:{settings}};
   const required=directorInputRequirement(directorReferenceLayout(card,c.sceneTask),0,0);
   for(const prompt of prompts){
     if(required)assert.throws(()=>validateDirector({...input,prompt},[]),new RegExp(required));
     else validateDirector({...input,prompt},[]);
   }
   if(card.slots.some(slot=>slot.min>0)){
     assert.throws(()=>validateDirector({...input,prompt:'生成脚本'},[]));
     assert.throws(()=>validateDirector({...input,directorTurn:undefined},[]));
     assert.throws(()=>validateDirector(input,[{id:'a',type:'audio/mpeg'}]));
   }
   const prepare=()=>prepareDirectorScene(owner,{id,settings,references:[],expectedScriptMessageId:null,message});
   if(required)assert.throws(prepare,new RegExp(required));
   else {const prep=prepare(); assert.equal(prep.references.length,0);assert.equal(prep.duration,15);}
   const rules=merchantDirection({conversationId:id,operationId:randomUUID(),expectedScriptMessageId:null,settings,references:[]},message);
   const withImage=merchantDirection({conversationId:id,operationId:randomUUID(),expectedScriptMessageId:null,settings,references:[{id:randomUUID(),name:'详情.jpg',type:'image/jpeg',slot:'reference_1',instanceId:randomUUID()}]},message);
   assert.match(withImage,/保留规格、数值、单位和条件/);assert.doesNotMatch(withImage,/本轮为纯文字策划/);
   if(c.sceneTask==='turn-proof')assert.match(withImage,/不能单独充当证据/);
   assert.match(rules,/纯文字策划/);assert.match(rules,/参考故事/);assert.match(rules,/直播稿/);
   assert.throws(()=>validateDirectorReferences(owner,settings,[{id:randomUUID(),slot:'bad'}],message));
   assert.throws(()=>prepareDirectorScene('another-owner',{id,settings,references:[],expectedScriptMessageId:null,message}));
  }
  for(const [value,index] of [['第二镜多拍领口',1],['第2个镜头给近景',1],['镜头3更亮一些',2],['最后一镜拍细节',2],['开场先推近',0],['第十二镜保持不动',11]] as const){
    assert.deepEqual(dialogueIntent(value,index===11?12:3),{kind:'shot',index});
  }
  for(const text of ['第三镜和第一镜改一下','第1、2镜改一下','给我多拍领口','第9镜改成俯视','第二镜','第一镜改商品'])assert.equal(dialogueIntent(text,3,text==='第一镜改商品'?1:undefined).kind,'clarify',text);
  assert.equal(dialogueIntent('对比一下',3).kind,'compare');
  assert.equal(dialogueIntent('选第二版',3).kind,'version');
  assert.equal(dialogueIntent('整版换成夏天',3).kind,'brief');
  const refs=['character','character','character','product','audio'].map((slot,i)=>({id:String(i),name:'clipboard.png',slot,type:slot==='audio'?'audio/mpeg':'image/png'}));
  assert.deepEqual(referenceNames(refs),['@角色1','@角色2','@角色3','@图片1','@声音1']);
  assert.equal(directorBindingText(refs),'@角色1 = 参考1，@角色2 = 参考2，@角色3 = 参考3，@图片1 = 参考4，@声音1 = 参考5');
  assert.equal(directorInputRequirement({productMinimum:1,requiresMaterial:true},0,3),'请先添加图片');
  assert.equal(directorInputRequirement({productMinimum:0,requiresMaterial:true},0,0),'请先添加素材');
  assert.equal(directorInputRequirement({productMinimum:0,requiresMaterial:true},0,1),'');
  const brief='@角色1 递给 @角色2，再交 @角色3，拿 @图片1';
  const swapped=[refs[1],refs[0],...refs.slice(2)];
  assert.equal(remapReferenceText(brief,refs,swapped),'@角色2 递给 @角色1，再交 @角色3，拿 @图片1');
  const removed=remapReferenceText(brief,refs,refs.slice(1));
  assert.match(removed,/【待补引用：角色1】 递给 @角色1/);
  assert.ok(referenceProblem(removed,referenceNames(refs.slice(1))));
  assert.ok(referenceProblem('@角色4',referenceNames(refs)));
  assert.equal(referenceProblem(insertReference(removed,'@角色3'),referenceNames(refs)),'');
  const mixed=[refs[0],refs[1],refs[3],refs[4],refs[2]];
  const video=videoReferencePlan(mixed,'@角色2 转动 @图片1，角色1 看向 @角色3。@声音1');
  assert.deepEqual(video.native,['@图片1','@图片2','@图片3','@音频1','@图片4']);
  assert.equal(video.prompt,'@图片2 转动 @图片3，@图片1 看向 @图片4。@音频1');
  assert.equal(remapReferenceText('角色2 拿图片1',refs,swapped),'角色1 拿图片1');
  assert.ok(referenceProblem(insertReference(removed,'@图片1'),referenceNames(refs.slice(1))));
  assert.equal(calls,0);
  console.log(JSON.stringify({baselineDirectorCards:cards.length,sceneTasks:scenarios.length,checks:specs.length,inputs:prompts.length,dispatchChecks:prompts.length*specs.length,network:calls,scope:'isolated prepare and dialogue, no model or payment'}));
 }finally{globalThis.fetch=fetchBefore}
}
void run().catch(e=>{console.error(e);process.exitCode=1});
