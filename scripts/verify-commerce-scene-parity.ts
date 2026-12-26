import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {additionalScenes,additionalSceneKeys} from '../src/commerce/shared/additional-director-scenes';
import {directorScenes,type DirectorScene} from '../src/commerce/shared/director-scenarios';
import {directorInputRequirement,directorReferenceLayout} from '../src/commerce/shared/director-reference-layout';
import {composeShotBrief,directVideoPrompt,PRODUCT_VIDEO_DEFAULT} from '../src/commerce/shared/direct-video-brief';
import {directorBeats} from '../src/commerce/shared/director-beats';
import {videoConstraints} from '../src/commerce/shared/product-direction';
import {sceneBriefContent,sceneBriefKey,sceneDirection} from '../src/commerce/server/director-scene-brief';
import {sceneKeys} from '../src/features/commerce-studio/routes';
import {storyboardShots} from '../src/features/commerce-studio/storyboard-plan';
import {visibleSceneCards} from '../src/features/commerce-studio/scene-storyboards';

const baseline:[string,boolean][]=[["反转带货3.0",false],["反转到店3.0",false],["反转打脸3.0",false],["泰式扎心温情带货",false],["泰式荒诞爆笑带货",false],["泰式视觉脑洞反转",false],["审美艺术",false],["审美艺术【运镜版】",false],["奢品艺术",false],["奢品艺术【运镜版】",false],["口播带货",true],["促销转化",true],["场景种草",true],["痛点解决",true],["功能演示",true],["门店发现",true],["到店实录",true],["招牌体验",true],["同城团购",true],["商品展示",true],["卖点广告",true],["创意广告",true],["创意概念",true],["反转打脸",true],["对话短剧",true],["悬念短剧",true],["情绪短片",true],["个人故事",true],["日常记录",true],["经验分享",true],["观点表达",true],["女性复仇成长剧",false],["豪门逆袭爽剧",false],["仙侠重生复仇剧",false],["职场商战逆袭剧",false],["校园青春热血剧",false],["年代乡村逆袭剧",false],["古装权谋宅斗剧",false],["家庭伦理情感剧",false],["悬疑反转烧脑剧",false],["婚恋虐恋爽剧",false],["都市强者归来剧",false],["神医异能奇幻剧",false],["萌宝团宠轻喜剧",false],["银发温情逆袭剧",false],["系统脑洞穿越剧",false],["都市甜宠轻喜剧",false],["外星人科普与教学带货",false]];

async function main(){
 const fixture=path.resolve('.codex-evidence/commerce-scenes-'+Date.now());
 await fs.mkdir(fixture,{recursive:true});
 process.env.COMMERCE_DATA_DIR=fixture;
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 const {directorCatalog}=await import('../src/commerce/server/director-catalog');
 const {scenePromptWorkbench}=await import('../src/commerce/server/scene-prompt-workbench');
 const {directorSettings,openDirector,prepareDirectorScene}=await import('../src/commerce/server/director-conversation');
 const store=await import('../src/commerce/server/store');
 const owner='scene-parity-test',imageId=randomUUID();
 store.put('assets',imageId,owner,{id:imageId,owner,type:'image/png',name:'样品.png',size:1024,createdAt:Date.now(),source:'upload'});
 const voiceId=randomUUID();
 store.put('assets',voiceId,owner,{id:voiceId,owner,type:'audio/wav',name:'独立节拍.wav',size:4096,createdAt:Date.now(),source:'upload'});
 const cards=directorCatalog().filter(c=>!c.key.startsWith('test-'));
 const menu=visibleSceneCards(cards);
 const workbench=scenePromptWorkbench();
 const verified=[];
 assert.equal(videoConstraints('全程静音，不露脸').silent,true);
 assert.equal(videoConstraints('不要全程静音，保留环境声').silent,false);
 const stepsSeen=new Set<string>();
 for(const card of cards.filter(row=>menu.some(m=>m.key===row.key)&&directorBeats(row.key).length)){
   const settings=directorSettings({skillKey:card.key,selections:{},spokenLanguage:'中文',durationSeconds:15,generateAudio:false});
   const layout=directorReferenceLayout(card);
   const id=randomUUID();
   openDirector(owner,id,settings);
   const plan=prepareDirectorScene(owner,{id,settings,expectedScriptMessageId:null,message:'',references:[{slot:layout.product!.key,id:imageId}]});
   assert.deepEqual(plan.stages,directorBeats(card.key));
   assert.ok(plan.stages.length>=3);
   assert.equal(plan.references[0]?.role,'@图片1');
   stepsSeen.add(plan.stages.join('→'));
 }
 assert.ok(stepsSeen.size>=15);
 assert.deepEqual(directorBeats('__proto__'),[]);
 for(const scene of Object.keys(directorScenes) as DirectorScene[]){
   const spec=directorScenes[scene],brief=sceneBriefContent(scene);
   assert.equal(sceneKeys[spec.cardKey],scene);
   assert.ok(menu.some(c=>c.key===spec.cardKey),scene);
   assert.ok(brief.trim()&&sceneDirection(scene,[]).includes(brief),scene);
   assert.ok(sceneDirection(scene,[],[{promptKey:sceneBriefKey(scene),content:'自定义测试'}]).includes('自定义测试'));
   const steps=storyboardShots(scene,['第一','第二','第三','第四'],13);
   assert.equal(steps.length,4);
   assert.equal(steps.at(-1)?.end,13);
   assert.ok(steps.every((s,i)=>s.camera&&s.start===(i?steps[i-1].end:0)&&s.end>s.start));
   const settings=directorSettings({skillKey:'default-director',sceneTask:scene,selections:{},spokenLanguage:'中文',durationSeconds:13,generateAudio:false});
   const id=randomUUID();
   openDirector(owner,id,settings);
   const raw={id,settings,expectedScriptMessageId:null,message:'用一只白瓷杯演示，保留杯身原样。',references:[]};
   // Empty media is blocked even for a written brief. The published scene decides
   // whether an independent sound is sufficient or an image must accompany it.
   const required=spec.productImage?/请先添加图片/:/请先添加素材/;
   assert.throws(()=>prepareDirectorScene(owner,raw),required);
   assert.throws(()=>prepareDirectorScene(owner,{...raw,message:'生成脚本'}),required);
   const common=cards.find(c=>c.default)!;
   const audioSlot=common.slots.find(s=>s.kinds.includes('audio'))!;
   const voiceOnly={...raw,references:[{slot:audioSlot.key,id:voiceId}]};
   if(spec.productImage)assert.throws(()=>prepareDirectorScene(owner,voiceOnly),/请先添加图片/);
   else assert.deepEqual(prepareDirectorScene(owner,voiceOnly).references.map(r=>r.role),['@声音1']);
   const preparation=prepareDirectorScene(owner,{...raw,references:[{slot:'reference_1',id:imageId}]});
   assert.deepEqual(preparation.stages,spec.fields);
   assert.equal(preparation.scene,spec.name);
   assert.equal(preparation.duration,13);
   assert.throws(()=>prepareDirectorScene(owner,{...raw,settings:{...settings,sceneTask:undefined},references:[{slot:'reference_1',id:imageId}]}));
   if(scene in additionalScenes){
     const layout=directorReferenceLayout(cards.find(c=>c.default)!,scene);
     assert.equal(layout.offerActor,true);
     const directed=prepareDirectorScene(owner,{...raw,references:[{slot:layout.product!.key,id:imageId},{slot:layout.actor!.key,id:imageId,sceneRole:'character'}]});
     assert.deepEqual(directed.references.map(item=>item.role),['@图片1','@角色1']);
     assert.ok(layout.actor,'已附加角色应继续可读');
     const row=workbench.find(w=>w.id==='video/'+spec.cardKey);
     assert.equal(row?.operation,'director.default-director');
     assert.equal(row?.effective,brief);
     assert.equal(row?.key,sceneBriefKey(scene));
     assert.equal(prepareDirectorScene(owner,{...raw,references:[{slot:'reference_1',id:imageId}]}).references[0].role,'@图片1');
   }
   verified.push(spec.name);
 }
 assert.equal(new Set(additionalSceneKeys.map(s=>sceneBriefContent(s))).size,27);
 for(const [title,mandatory] of baseline){
   const matching=menu.filter(c=>c.name===title);
   assert.ok(matching.length,title+' missing');
   assert.ok(matching.some(c=>{
     const selected=cards.find(row=>row.key===c.key);
     const scene=!selected?Object.keys(directorScenes).find(s=>directorScenes[s as DirectorScene].cardKey===c.key) as DirectorScene:undefined;
     const card=selected||cards.find(row=>row.default)!;
     return Boolean(directorReferenceLayout(card,scene).productMinimum)===mandatory;
   }),title+' reference policy');
 }
 const published={key:'independent-scene',slots:[{key:'reference_1',label:'图片',kinds:['image'],min:0,max:9},{key:'reference_2',label:'声音',kinds:['audio'],min:0,max:3}]};
 const independent=directorReferenceLayout(published);
 assert.equal(directorInputRequirement(independent,0,0),'请先添加素材');
 assert.equal(directorInputRequirement(independent,0,1),'');
 const enforced=directorReferenceLayout({...published,slots:[{...published.slots[0],min:2},published.slots[1]]});
 assert.equal(directorInputRequirement(enforced,1,2),'请至少添加 2 张图片');
 assert.equal(directorInputRequirement(enforced,2,2),'');
 const pure={prompt:'',references:[],generateAudio:false,duration:13};
 assert.equal(directVideoPrompt(pure),'');
 assert.equal(directVideoPrompt({...pure,prompt:'原文不自动扩写'}),'原文不自动扩写');
 for(const slot of ['character','last-frame','sound','scene-character'])assert.equal(directVideoPrompt({...pure,references:[{slot,type:'image/png'}]}),'');
 const product={...pure,references:[{slot:'reference',type:'image/png'}]};
 assert.ok(directVideoPrompt(product).startsWith(PRODUCT_VIDEO_DEFAULT));
 assert.equal(directVideoPrompt({...product,duration:0}),'');
 for(const duration of [1,3,4,5,6,7,9,11,12,13,15,30,60]){
   const text=composeShotBrief({...product,duration,prompt:'先展示盒盖，再打开包装。最后展示杯底'});
   const timeline=[...text.matchAll(/^(\d+)–(\d+)秒 +(.+)/gm)];
   assert.equal(Number(timeline.at(-1)?.[2]),duration);
   assert.ok(timeline.every((m,i)=>Number(m[1])===(i?Number(timeline[i-1][2]):0)&&Number(m[1])<Number(m[2])));
   assert.match(timeline[0][3],/盒盖/);assert.match(timeline.at(-1)![3],/杯底/);
   assert.ok(text.endsWith('全片无声。'));
 }
 assert.match(composeShotBrief({...product,prompt:'一镜到底，不切镜'}),/0–13秒/);
 console.log(JSON.stringify({requiredEntries:baseline.length,added:additionalSceneKeys.length,verified,fixture,paidCalls:0}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
