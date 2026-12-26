import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {depthMedia} from '../src/commerce/shared/remix-handoff';
import * as schema from '../src/commerce/server/depth-video-clone-schema';
import type {DepthConfig,DepthSession,DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';
import * as mentions from '../src/commerce/server/depth-reference-mentions';
import {compileDepthInput} from '../src/commerce/server/depth-video-clone-claim';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {commerceVideoParameters} from '../src/commerce/server/video-media-parameters';
import {submitVideoTask,type VideoModelConfig} from '../src/lib/video-adapter';
import type {Model} from '../src/commerce/server/models';

const {depthConfig,defaultDepthConfig,validateDepthModel,validateDepthRemix}=schema;
const plan={projectId:'a'.repeat(64),jobId:randomUUID(),plan:'先给出结果，倒叙意外，结尾由主人自己揭晓。'};
const video=randomUUID(),p1=randomUUID(),p2=randomUUID(),person=randomUUID(),tone=randomUUID();
const src={assetId:video,sha256:video,name:'private.mp4',type:'video/mp4',bytes:1000,durationSeconds:10,
 startTimestampSeconds:0,width:720,height:1280,fps:30,frameCount:300,hasAudioTrack:true};
const shots={...defaultDepthConfig,remixMethod:'shots' as const,extraInstruction:'改为暖色夜景'};
const original={...defaultDepthConfig,remixMethod:'original' as const,analysis:plan};
const elements:DepthConfig={...defaultDepthConfig,elementMode:true,targets:[
 {id:person,source:'画面左边的短发女子',scope:'clothes'},{id:p1,source:'她手里的红色杯子',scope:'product'}]};
const refs=[{id:p1,slot:'product' as const},{id:person,slot:'person' as const}];
for(const bad of [{elementMode:true,remixMethod:'shots'},{remixMethod:'bad'},{analysis:plan},{targets:[]},
 {...original,analysis:{...plan,plan:'长'.repeat(1201)}},{...elements,targets:[{id:p1,scope:'unknown',source:'x'}]},
 {...elements,targets:[{id:p1,scope:'product',source:'长'.repeat(97)}]},{...elements,targets:[elements.targets![0],elements.targets![0]]}]){
 assert.throws(()=>depthConfig({...defaultDepthConfig,...bad}));
}
for(const config of [defaultDepthConfig,{...defaultDepthConfig,remixMethod:'shots' as const}]){
 assert.throws(()=>validateDepthRemix(config,[],true),/改造要求/);
 assert.throws(()=>validateDepthRemix(config,[{id:tone,slot:'voice'}],true),/改造要求/);
 validateDepthRemix({...config,spokenMode:'custom',spokenScript:'只说这句'},[],true);
}
assert.throws(()=>validateDepthRemix({...original,analysis:undefined},refs,true),/原片分析/);
assert.throws(()=>validateDepthRemix({...original,analysis:{...plan,plan:' '}},refs,true),/方案/);
assert.throws(()=>validateDepthRemix({...elements,targets:[]},[],true),/替换图/);
assert.throws(()=>validateDepthRemix({...elements,targets:elements.targets!.slice(1)},refs,true),/@图片2/);
assert.throws(()=>validateDepthRemix({...elements,targets:[{id:p1,scope:'face',source:'A'}]},refs,true),/类别/);
const incomplete={...elements,targets:[{id:p1,scope:'product' as const,source:''}]};
validateDepthRemix(incomplete,refs,false);
assert.throws(()=>validateDepthRemix(incomplete,refs,true),/@图片1/);
function snapshot(config:DepthConfig,voice=false):DepthSnapshot{
 const references=(config.elementMode?refs.map(r=>({...r,name:'private.jpg',type:'image/jpeg',bytes:8,sha256:r.id})):[]) as DepthSnapshot['references'];
 if(voice)references.push({slot:'voice',id:tone,name:'tone.mp3',type:'audio/mpeg',bytes:8,sha256:tone});
 return {sessionId:randomUUID(),revision:2,source:src,config,prepared:{id:randomUUID(),version:'1',source:src,createdAt:1,
  clip:{sha256:'sha',bytes:10,durationSeconds:10,hasAudioTrack:true},range:{mode:'leading',start:0,end:10},
  facts:{audioUnderstanding:'unknown',sourceBlackSegments:[],clipBlackTail:false}},references};
}
function render(snapshot:DepthSnapshot){
 return compileCommercePrompt({systemPrompt:'',knowledge:[],configuredFields:{},materialBindings:'PRIVATE',
   depthSnapshot:snapshot,userRequest:compileDepthInput(snapshot),shortVideoModel:{maxCharacters:2000,confirmedDirectorScript:false}});
}
const prompt=render(snapshot(elements));
assert.match(prompt,/她手里的红色杯子」对应 @图片1/);
assert.match(prompt,/画面左边的短发女子」对应 @图片2，.*只替换该人物的服装，保留原脸/);
assert.doesNotMatch(prompt,/替换人物，面貌|private|PRIVATE/);
assert.match(render(snapshot({...elements,targets:elements.targets!.map(t=>t.id===person?{...t,scope:'face'}:t)})),/只替换该人物面部身份，保留原发型、服装/);
assert.match(render(snapshot(shots)),/镜头顺序、切点、景别/);
const creative=render(snapshot(original));
assert.ok(creative.includes(plan.plan)&&creative.includes('重构首镜'));
for(const id of [plan.projectId,plan.jobId,video,p1,person])assert.ok(!creative.includes(id)&&!prompt.includes(id));
assert.doesNotThrow(()=>compileDepthInput(snapshot({...defaultDepthConfig,elementMode:true})));
const capabilities={supportsImageInput:true,supportsSourceVideoInput:true,supportsAudioInput:true,maxReferenceAudios:1,
 maxReferenceImages:9,supportsGenerateAudioToggle:true,nativeDurations:[10],audioRequiresVisualReference:true};
const model={kind:'video',capabilities} as unknown as Model;
validateDepthModel(model,snapshot(shots));
validateDepthModel(model,snapshot(shots,true));
for(const extra of [{requiresImage:true},{minReferenceImages:1}])
 assert.throws(()=>validateDepthModel({...model,capabilities:{...capabilities,...extra}},snapshot(shots)),/图片|参考/);
assert.throws(()=>validateDepthModel({...model,capabilities:{...capabilities,supportsAudioInput:false}},snapshot(shots,true)),/音频/);

// Load just the real transaction functions, with owner-scoped records in memory.
type Server=typeof import('../src/commerce/server/depth-video-clones');
const read=(f:string)=>readFileSync('src/commerce/server/'+f+'.ts','utf8');
const clones=read('depth-video-clones'),claim=read('depth-video-clone-claim');
const definitions=[claim.slice(claim.indexOf('export function assertDepthAnalysis'),claim.indexOf('/** Bind only')),
 clones.slice(clones.indexOf('const uuid='),clones.indexOf('export function publicDepthClone')),
 clones.slice(clones.indexOf('export function listDepthClones'),clones.indexOf('export function startDepthPreparation')),
 '({openDepthClone,editDepthClone,listDepthClones});'].join('\n').replace(/^export /gm,'');
const sessions=new Map<string,DepthSession>();
const active={id:plan.projectId,owner:'user',referenceVideo:{assetId:video,sha256:video},breakdownJobId:plan.jobId,breakdown:{shots:[{}]}};
const {openDepthClone:open,editDepthClone:edit,listDepthClones:list}=runInNewContext(
 ts.transpileModule(definitions,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,
 {...schema,...mentions,structuredClone,crypto:{randomUUID},transaction:(fn:()=>unknown)=>fn(),
  get:(bucket:string,id:string,owner:string)=>{const row=bucket==='prompt-assists'?active:sessions.get(id);return row?.owner===owner&&row.id===id?structuredClone(row):undefined;},
  list:(_:string,owner:string)=>[...sessions.values()].filter(s=>s.owner===owner),
  put:(_:string,id:string,owner:string,s:DepthSession)=>{assert.equal(s.owner,owner);sessions.set(id,structuredClone(s));},
  readAsset:(id:string)=>({id,sha256:id,type:id===p1||id===p2||id===person?'image/jpeg':'video/mp4'}),
 }) as Pick<Server,'openDepthClone'|'editDepthClone'|'listDepthClones'>;
const initial={videoAssetId:video,references:[],instruction:''};
const ready=open('user',randomUUID(),false,initial);
const clip=snapshot(shots).prepared;
ready.config.duration=clip.range.end;
ready.sourceSnapshot=src;
ready.preparation={id:randomUUID(),status:'succeeded',sourceAssetId:video,sourceSha256:video,
 targetDuration:10,result:clip,startedAt:1};
sessions.set(ready.id,structuredClone(ready));
const reused=open('user',randomUUID(),false,depthMedia(ready),'shots');
assert.equal(reused.preparation?.result?.id,clip.id);
assert.equal(reused.sourceSnapshot?.sha256,src.sha256);
assert.notEqual(reused.preparation?.id,ready.preparation.id);
assert.ok(clones.includes('await readDepthPrepared(owner,s.preparation.result.id)'));
assert.throws(()=>open('other',randomUUID(),false,depthMedia(ready),'shots'),/不存在/);
const untrusted={...initial,preparation:ready.preparation,sourceSnapshot:src};
assert.equal(open('user',randomUUID(),false,untrusted,'shots').preparation,undefined);
for(const mismatch of [{range:{...clip.range,end:9}},{source:{...src,sha256:'different'}},{source:{...src,assetId:randomUUID()}}]){
 const stale=structuredClone(ready);
 stale.preparation!.result={...clip,...mismatch};
 sessions.set(ready.id,stale);
 const fresh=open('user',randomUUID(),false,depthMedia(ready),'shots');
 assert.equal(fresh.preparation,undefined);assert.equal(fresh.sourceSnapshot,undefined);
}
const session=open('user',randomUUID(),false,initial,'original');
const other=open('other',randomUUID(),false,initial,'original');
assert.throws(()=>edit('other',other.id,1,{config:original}),/不匹配/);
assert.throws(()=>edit('user',session.id,1,{config:shots}),/切换/);
assert.throws(()=>open('user',session.contextId,false,initial,'shots'),/其他复刻方式/);
assert.throws(()=>open('user',randomUUID(),true,initial,'shots'),/方式无效/);
for(const invalid of [{breakdownJobId:'different'},{referenceVideo:{assetId:'other',sha256:video}},
 {referenceVideo:{assetId:video,sha256:'other'}},{breakdown:undefined}]){
 const previous=structuredClone(active);Object.assign(active,invalid);
 assert.throws(()=>edit('user',session.id,1,{config:original}),/不匹配/);Object.assign(active,previous);
}
const bound=edit('user',session.id,1,{config:original});
assert.equal(bound.config.analysis?.jobId,plan.jobId);
assert.equal(bound.config.analysis?.reviewRequired,true,'saving a plan is not explicit approval');
assert.throws(()=>validateDepthRemix(bound.config,bound.references,true),/重新确认/);
const extra={id:p2,slot:'product' as const};
const confirmed=(d:DepthSession)=>edit('user',d.id,d.revision,{config:{...d.config,analysis:plan},confirmAnalysis:true});
let originalDraft=confirmed(open('user',randomUUID(),false,{...initial,references:[refs[0],extra]},'original'));
assert.equal(originalDraft.config.analysis?.reviewRequired,undefined);
assert.doesNotThrow(()=>validateDepthRemix(originalDraft.config,originalDraft.references,true));
assert.throws(()=>edit('user',originalDraft.id,originalDraft.revision,
 {references:[extra,refs[0]],config:originalDraft.config,confirmAnalysis:true}),/先保存/);
for(const updated of [[extra,refs[0]],[extra],[refs[0]],[{id:p1,slot:'person' as const}],[]]){
 const stale=edit('user',originalDraft.id,originalDraft.revision,{references:updated});
 assert.equal(stale.config.analysis?.plan,plan.plan);
 assert.equal(stale.config.analysis?.reviewRequired,true);
 assert.throws(()=>validateDepthRemix(stale.config,stale.references,true),/重新确认/);
 const forged=edit('user',stale.id,stale.revision,{config:{...stale.config,analysis:{...plan,reviewRequired:false}}});
 assert.equal(forged.config.analysis?.reviewRequired,true);
 assert.throws(()=>validateDepthRemix(forged.config,forged.references,true),/重新确认/);
 assert.throws(()=>edit('user',forged.id,stale.revision,{config:forged.config,confirmAnalysis:true}),/更新/);
 originalDraft=confirmed(forged);
 assert.doesNotThrow(()=>validateDepthRemix(originalDraft.config,originalDraft.references,true));
}
assert.throws(()=>edit('user',originalDraft.id,originalDraft.revision,
 {config:{...originalDraft.config,analysis:{...plan,plan:'请用 @图片1'}},confirmAnalysis:true}),/已失效/);
const changedTime=edit('user',originalDraft.id,originalDraft.revision,{config:{...originalDraft.config,duration:5}});
assert.equal(changedTime.config.analysis?.reviewRequired,true);
const oldClient=edit('user',changedTime.id,changedTime.revision,{config:{...changedTime.config,analysis:undefined}});
assert.equal(oldClient.config.analysis?.plan,plan.plan);
assert.throws(()=>validateDepthRemix(oldClient.config,oldClient.references,true),/重新确认/);
const timed=confirmed(oldClient);
const harmless=edit('user',timed.id,timed.revision,{config:{...timed.config,resolution:'1080p'}});
assert.equal(harmless.config.analysis?.reviewRequired,undefined);
assert.doesNotThrow(()=>validateDepthRemix(harmless.config,harmless.references,true));
const changedPlan=edit('user',harmless.id,harmless.revision,{config:{...harmless.config,analysis:{...plan,plan:'换成另一版'}}});
assert.equal(changedPlan.config.analysis?.reviewRequired,true);
assert.throws(()=>depthConfig({...original,analysis:{...plan,reviewRequired:'false'}}),/超越复刻/);

assert.equal(edit('user',session.id,bound.revision,{sourceAssetId:randomUUID()}).config.analysis,undefined);
const elem=open('user',randomUUID(),true,{...initial,references:refs});
assert.ok(list('user').some(r=>r.elementMode)&&list('user').some(r=>r.remixMethod==='original'));
const scoped=edit('user',elem.id,1,{config:elements});
const fewer=edit('user',elem.id,scoped.revision,{references:[refs[1]]});
assert.equal(fewer.config.targets?.length,1);assert.equal(fewer.config.targets?.[0].id,person);
assert.equal(edit('user',elem.id,fewer.revision,{sourceAssetId:randomUUID()}).config.targets,undefined);
const first=open('user',randomUUID(),false,{...initial,instruction:'保留 @图片1',references:[refs[0],{id:p2,slot:'product'}]});
const removed=edit('user',first.id,1,{references:[{id:p2,slot:'product'}]});
assert.equal(removed.config.mentions.mentions[0].status,'missing');
assert.throws(()=>open('user',randomUUID(),true,depthMedia(removed)),/失效/);
assert.ok(claim.includes('if(!q.jobId){validateDepthRemix('));
assert.ok(clones.indexOf('if(q.jobId){const existing=job')<clones.indexOf('validateDepthRemix(current.config'));
// Exercise the real quote's material projection, stopping before model lookup or external I/O.
async function verifySilentQuote(){
 const quotePart=clones.slice(clones.indexOf('export async function quoteDepthClone'),clones.indexOf(' const published=currentPublishedCommerceConfiguration(),scene='));
 const code=quotePart.replace(/^export /,'')+'\nreturn snapshot;}\nquoteDepthClone;';
 const workspace={...ready,config:{...shots,duration:10,generateAudio:false,mentions:mentions.depthMentions(shots.extraInstruction,[p1])},
  references:[refs[0],{id:tone,slot:'voice' as const}]};
 const readRefs:string[]=[],checked:string[]=[];
 const quote=runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,
  {...schema,...mentions,process:{env:{}},structuredClone,primePublishedCommerceConfiguration:async()=>{},
   assertPublishedCommercePaidJobsReady:()=>{},readDepthClone:()=>workspace,preparing:()=>false,
   refs:(_:string,items:DepthSession['references'])=>checked.push(...items.map(r=>r.id)),
   assertDepthAnalysis:()=>{},readDepthPrepared:async()=>clip,
   depthOwnedBytes:async(_:string,id:string)=>{readRefs.push(id);return {asset:{id,name:'private',type:id===tone?'audio/wav':'image/png',sha256:id,size:1}};}
  }) as (owner:string,id:string,revision:number)=>Promise<DepthSnapshot>;
 const muted=await quote('user',workspace.id,workspace.revision);
 assert.deepEqual(readRefs,[p1]);assert.deepEqual(checked,[p1]);
 assert.equal(muted.references.length,1);
 assert.equal(workspace.references.length,2);
 const noAudio={...model,capabilities:{...capabilities,supportsAudioInput:false}};
 assert.doesNotThrow(()=>validateDepthModel(noAudio,{...muted,references:[...muted.references,snapshot(shots,true).references[0]]}));
 workspace.config.generateAudio=true;
 const sound=await quote('user',workspace.id,workspace.revision);
 assert.equal(sound.references[1].id,tone);
 assert.deepEqual(readRefs,[p1,p1,tone]);assert.deepEqual(checked,[p1,p1,tone]);
}


// Intercept actual adapter submissions to inspect the source-only and reference-audio bodies.
async function verifyWire(){
 const config:VideoModelConfig={id:'fixture',name:'H3',model_name:'minimax-h3',protocol_type:'secure_skill_video',
   provider:'secure_skill_video',api_endpoint:'https://token.secure-skill.com/v1',api_key:'offline-only',price_per_use:0.1,
   duration_seconds:10,supports_image_input:true,api_protocol_config:{adapter_contract:'secure_skill_h3_reference_v1',provider_group_id:36,
    required_reference_images:0,supports_source_video_input:true,supports_audio_input:true,max_reference_audios:1}};
 const requests:Record<string,unknown>[]=[];
 const originalFetch=globalThis.fetch;
 try{
  globalThis.fetch=async(_,init)=>{assert.equal(init?.method,'POST');requests.push(JSON.parse(String(init?.body)));return Response.json({id:'offline-job'});};
  for(const c of [shots,original,{...defaultDepthConfig,spokenMode:'custom' as const,spokenScript:'保留我的全部台词。'}]){
   for(const voice of [false,true]){
    const s=snapshot(c,voice);
    validateDepthRemix(c,s.references,true);validateDepthModel(model,s);
    const media={images:[],videos:['https://media.invalid/source.mp4'],audios:voice?['https://media.invalid/tone.mp3']:[]};
    const prompt=render(s);
    const params=commerceVideoParameters(config,{prompt,duration:10,resolution:'720p',aspectRatio:'9:16',generateAudio:true},media,false);
    const result=await submitVideoTask(config,params);
    assert.equal(result.taskId,'offline-job',result.error);
    const body=requests.at(-1)!;
    assert.deepEqual(body.video_urls,media.videos);assert.equal(body.image_urls,undefined);
    assert.deepEqual(body.audio_urls,voice?media.audios:undefined);assert.equal(body.prompt,prompt);
   }
  }
  assert.equal(requests.length,6);
 }finally{globalThis.fetch=originalFetch;}
 console.log('PASS four remix modes, target bindings, analysis reconfirmation, muted references, legacy drafts and 6 offline adapter submissions');
}
verifySilentQuote().then(verifyWire).catch(error=>{console.error(error);process.exitCode=1;});
