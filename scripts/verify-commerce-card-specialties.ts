import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {roleEntries,roleSystemPrompt,roleTarget} from '../src/commerce/server/commerce-roles';
import {directorScenes,isDirectorScene} from '../src/commerce/shared/director-scenarios';
import {roleExpertise} from '../src/commerce/server/director-expertise';
import {commercialInstruction,videoDeliveryInstruction} from '../src/commerce/server/commercial-instruction';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {resolveCommercePromptPackageIdentity} from '../src/commerce/server/prompt-package-identity';
import type {DirectorTurnContext} from '../src/commerce/server/director-conversation-schema';

const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id));');
const state=globalThis as typeof globalThis&{commerceDatabase?:DatabaseSync};
assert.ok(!state.commerceDatabase);
state.commerceDatabase=db;
const previous=globalThis.fetch;
let network=0;
globalThis.fetch=async()=>{network++;throw Error('offline test only')};
try{
 const cases=[
   '我做童装，按这段直播稿改成顾客选尺码的故事。只说标签上看清的尺码，不加音乐。',
   '我是汽修店。借用咖啡馆先误解再揭晓的节奏，改写成进店后核对服务项目，不能继承套餐价格。',
   '只编排两个朋友在车站互相找人的故事，不需要商品或卖点。'
 ];
 const entries=roleEntries();
 const methods=new Map<string,string>();
 const families:Record<string,number>={};
 let checked=0;
 for(const entry of entries){
   const key=entry.key;
   const scene=key.startsWith('scene.')?key.slice(6):undefined;
   if(scene)assert.ok(isDirectorScene(scene));
   const isDirector=!!scene||key.startsWith('director.');
   const chat=key.startsWith('agent.');
   const image=key.startsWith('image.');
   const video=entry.group==='视频制作';
   const family=scene?'scene':isDirector?'director':chat?'chat':image?'image':video?'video':'assist';
   families[family]=(families[family]||0)+1;
   const kind=video?'video':image||key==='detail-set.generate'?'image':'agent';
   const operation=scene?'director.default-director':chat?'agent.chat':key;
   const skillId=image||chat&&key!=='agent.chat'?key.slice(6):undefined;
   const purpose=chat?'agent':isDirector?'director':operation;
   const settings={skillKey:operation.slice(9),sceneTask:isDirectorScene(scene)?scene:undefined,selections:{},durationSeconds:15,spokenLanguage:'中文',generateAudio:true};
   const turn:DirectorTurnContext|undefined=isDirector?{settings,conversationId:'fixture',operationId:'fixture',expectedScriptMessageId:null,outputProtocol:'director-script/v2',references:[]}:undefined;
   assert.equal(roleTarget(operation,{skillId,directorTurn:turn}),key);
   const method=turn?roleExpertise(settings):video?videoDeliveryInstruction(purpose):commercialInstruction({kind,purpose,skillId});
   assert.ok(method.length>28,key);
   assert.ok(entry.baseline.startsWith(method),key);
   assert.ok(!methods.has(method),key+' repeats '+methods.get(method));
   methods.set(method,key);
   for(const prompt of cases){
     const instruction=roleSystemPrompt('原有输出协议',{kind,purpose,skillId,prompt,directorTurn:turn});
     const compiled=compileCommercePrompt({systemPrompt:instruction+(video?'\n'+videoDeliveryInstruction(purpose):''),knowledge:[],configuredFields:{},materialBindings:'',userRequest:prompt});
     assert.ok(compiled.includes(method)&&compiled.includes(prompt),key);
     if(isDirector){
       if(scene?.startsWith('art-')||scene?.startsWith('lux-')){
         assert.doesNotMatch(instruction,/若拿掉商品|给观众一个具体问题|不硬加商品/);
       }else assert.match(instruction,/不硬加商品/);
       if(scene==='turn-proof')assert.match(instruction,/原判断具体错在哪/);
       else assert.doesNotMatch(instruction,/原判断具体错在哪/);
       if(scene==='art-motion')assert.match(instruction,/只拍正面时/);
     }
     if(key==='image.change-cloth')assert.match(compiled,/扣子数量/);
     if(key==='agent.titles')assert.doesNotMatch(instruction,/原始起止时间|Excel 公式/);
     if(key==='agent.douyin-stream')assert.match(instruction,/点赞不能代替成交/);
     checked++;
   }
 }
 assert.equal(families.scene,Object.keys(directorScenes).length);
 assert.equal(families.image,16);
 assert.equal(families.director,28);
 assert.equal(families.chat,9);
 assert.equal(families.assist,6);
 assert.equal(families.video,2);
 const options={authority:'legacy-local' as const,prompt:{id:'same',version:1,content:'原有协议'}};
 const identity=(purpose:string)=>resolveCommercePromptPackageIdentity({kind:'video',purpose},options).packageSha256;
 assert.notEqual(identity('video.generate'),identity('depth-video-clone.generate'));
 assert.equal(commercialInstruction({kind:'image',skillId:'unknown'}),'');
 assert.equal(network,0);
 console.log(JSON.stringify({passed:true,entries:entries.length,families,unique:methods.size,checked,network,paid:0}));
}finally{globalThis.fetch=previous;delete state.commerceDatabase;db.close();}
