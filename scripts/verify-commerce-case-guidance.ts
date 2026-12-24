import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {creativeDirection} from '../src/commerce/server/creative-direction';
import {roleExpertise} from '../src/commerce/server/director-expertise';
import {commercialInstruction} from '../src/commerce/server/commercial-instruction';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {IMAGE_SKILLS} from '../src/commerce/components/commerce-agent/catalog';
import {directorScenes} from '../src/commerce/shared/director-scenarios';
import {directorBeats} from '../src/commerce/shared/director-beats';
import {caseGoal,composeCase,type CaseGoal,type CaseMode} from '../src/commerce/components/commerce-agent/case-brief';

async function run(){
 const folder=path.join('.codex-evidence','case-guidance-'+Date.now());
 mkdirSync(folder,{recursive:true});
 process.env.COMMERCE_DATA_DIR=path.resolve(folder);
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 let calls=0;
 const original=globalThis.fetch;
 globalThis.fetch=async()=>{calls++;throw Error('No network allowed')};
 try{
   const {baselineDirectorCatalog}=await import('../src/commerce/server/director-catalog');
   const {baselineOperations}=await import('../src/commerce/server/operation-routing');
   const catalog=baselineDirectorCatalog();
   const rows:Array<{key:string;name:string;kind:string;goal:string;modes:string[];state:string}>=[];
   const story='顾客担心店员要多推销，最后却看到他把不需要的项目划掉了。';
   const business='我卖童装，外套的袖口可调。';
   const direction='只保留反转逻辑。';
   const runCase=(key:string,goal:CaseGoal,modes:CaseMode[])=>{
     for(const mode of modes){
       const input={business,source:story,direction,mode,hasProduct:false};
       const {error,text,limit}=composeCase(goal,input);
       assert.equal(error,'');assert.ok(text.length<=limit);
       for(const part of [business,story,direction,goal.name,caseGoal(goal)])assert.ok(text.includes(part),key);
       if(mode==='adapt'){
         assert.match(text,/跨行业原创/);
         assert.ok(composeCase(goal,{...input,business:''}).error);
         assert.equal(composeCase(goal,{...input,business:'',hasProduct:true}).error,'');
       }
       if(mode==='story')assert.equal(composeCase(goal,{...input,business:''}).error,'');
       assert.ok(composeCase(goal,{...input,business:'',source:''}).error);
       assert.match(composeCase(goal,{...input,source:story.repeat(600)}).error,/精简/);
     }
     rows.push({key,name:goal.name,kind:goal.kind,goal:caseGoal(goal),modes,state:'输入适配通过，未逐卡实付'});
   };
   const video:CaseMode[]=['adapt','story','copy'];
   for(const card of catalog)runCase(card.key,{kind:'director',name:card.name,beats:directorBeats(card.key)},video);
   for(const [key,value] of Object.entries(directorScenes))runCase('scene.'+key,{kind:'director',name:value.name,beats:value.fields},video);
   for(const skill of IMAGE_SKILLS)runCase('image.'+skill.id,{kind:'image',name:skill.name,purpose:skill.description,skill:skill.id},['layout','facts']);
   runCase('detail-set.analyze',{kind:'detail',name:'商详套图'},['layout','facts']);
   const experts=new Set<string>();
   const compile=(systemPrompt:string)=>compileCommercePrompt({systemPrompt,knowledge:[],configuredFields:{},materialBindings:'',userRequest:business});
   for(const row of rows){
     if(row.kind==='director'){
       const scene=row.key.startsWith('scene.')?row.key.slice(6):undefined;
       const settings={skillKey:scene?'default-director':row.key,sceneTask:scene as keyof typeof directorScenes|undefined,selections:{},durationSeconds:15,generateAudio:true,spokenLanguage:'中文'};
       const role=roleExpertise(settings);
       assert.ok(role&&!experts.has(role),row.key);experts.add(role);
       const assembled=compile(creativeDirection({conversationId:'fixture',operationId:'fixture',expectedScriptMessageId:null,settings,references:[],outputProtocol:'director-script/v2'},business));
       for(const item of [role,business,'同一线索','不虚构参考来源','纯文字策划'])assert.ok(assembled.includes(item),row.key+' '+item);
       if(row.key!=='default-director')assert.ok(!row.goal.startsWith('开头交代'),row.key);
     }else if(row.kind==='image'){
       const text=compile(commercialInstruction({kind:'image',skillId:row.key.slice(6)}));
       assert.ok(text.includes(row.goal)&&text.includes('不可串款'),row.key);
     }
   }
   const skills=['video-dub','voice-localize','speech-correction','subtitle-translate','titles','douyin-stream','site-design','sheet-analysis'];
   const stages=['prompt-assist.breakdown','prompt-assist.analyze','prompt-assist.script','prompt-assist.remix-script','detail-set.analyze'];
   const extras=[...skills.map(skillId=>commercialInstruction({kind:'agent',purpose:'agent',skillId})),...stages.map(purpose=>commercialInstruction({kind:'agent',purpose})),commercialInstruction({kind:'agent',purpose:'agent'})];
   assert.equal(new Set(extras).size,extras.length);assert.ok(extras.every(text=>text.length>20&&compile(text).includes(text)));
   assert.equal(commercialInstruction({kind:'video'}),'');
   const operations=baselineOperations().map(row=>({id:row.id,kind:row.kind,name:row.label,stages:row.stages}));
   for(const card of catalog) assert.ok(operations.some(row=>row.id==='director.'+card.key));
   for(const skill of IMAGE_SKILLS)assert.ok(operations.some(row=>row.id==='image.'+skill.id));
   assert.equal(calls,0);
   const result={directors:catalog.length,additionalScenes:Object.keys(directorScenes).length,imageCards:IMAGE_SKILLS.length,details:1,checks:rows.reduce((sum,row)=>sum+row.modes.length,0),baselineOperations:operations.length,roleInstructions:experts.size,otherInstructions:extras.length,network:calls};
   const report=path.resolve(process.env.COMMERCE_CASE_REPORT||folder);
   if(!report.startsWith(path.resolve('.codex-evidence')+path.sep))throw Error('Report must stay in the evidence folder');
   writeFileSync(path.join(report,'case-coverage.json'),JSON.stringify({result,operations,rows},null,2));
   writeFileSync(path.join(report,'任务卡编排检查.md'),['# 带货创作任务卡编排检查','','按源码基础目录核验。每种输入已查资料保留、必填提示、场景顺序与长度保护。实际发布卡片按当前账号权限展示。下表不代表逐卡模型生成或商业成片验收。','','| 入口 | 允许的案例方式 | 编排重点 |','| --- | --- | --- |',...rows.map(row=>'| '+row.name+' | '+(row.kind==='director'?'案例改编、拆故事、改文案':'借用构图、整理资料')+' | '+row.goal.replaceAll('|','／')+' |'),'','## 基础执行入口','','| 操作 | 处理类型 | 实际阶段 |','| --- | --- | --- |',...operations.map(row=>'| '+row.name+' | '+row.kind+' | '+row.stages.join(' → ')+' |')].join('\n'));
   console.log(JSON.stringify(result));
 }finally{globalThis.fetch=original}
}
void run().catch(e=>{console.error(e);process.exitCode=1});
