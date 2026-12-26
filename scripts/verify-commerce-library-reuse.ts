import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {beginCreation,projectCreation,reviseCreation} from '../src/commerce/components/commerce-agent/creation-task';
import {IMAGE_SKILLS} from '../src/commerce/components/commerce-agent/catalog';
import {referenceKind,type Replacement} from '../src/commerce/components/commerce-agent/reference-repair';
import {FACTS_ONLY} from '../src/commerce/shared/chat-materials';
import type {MaterialReference} from '../src/commerce/components/commerce-agent/material-recovery';

const workspace=readFileSync('src/commerce/components/commerce-agent/workspace.tsx','utf8');
const section=(start:string,end:string)=>{
 const from=workspace.indexOf(start),to=workspace.indexOf(end,from);
 assert.ok(from!==-1&&to>from);
 return workspace.slice(from,to);
};
const input=section('async function applyAsset(','const videoTransfer=')+
 section('async function protectDestination(','function currentChatTask(')+
 section('async function reuseJob(','async function remixCanvasProduct(');
const js=ts.transpileModule(input,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const imagePath='/toolbox/image-generation',videoPath='/toolbox/video-generation';
const ownerKey='commerce-agent:owner:sample:v2';
type Editor={kind:string;prompt:string;skillId:string;materials:MaterialReference[];scriptSourceJobId?:string};
function setup(mode='ok'){
 const currentTab={current:'assets'},navigationSequence={current:3},notes:string[]=[],events:string[]=[];
 const archived:Editor[]=[],opened:Editor[]=[],destinations:string[]=[];
 const existing=(kind:string)=>({kind,skillId:'default',prompt:'原稿，不能丢',materials:[{id:'old',serverId:'old',name:'旧图',type:'image/png',slot:'reference'}]});
 const noop=()=>{};
 const context={
   currentTab,navigationSequence,ownerKey,crypto,transferring:{current:false},editorRestored:true,runtime:{sending:false,assets:[]},
   fileKind:(type:string)=>/^(image|video|audio)\//.test(type),beginCreation,projectCreation,reviseCreation,
   imagePromptLimit:4000,materialRef:{current:{image:[],video:[],assets:[]}},promptValues:{current:{image:'',video:'',assets:''}},
   imageSkillRef:{current:mode==='other-tool'?'face-turnaround':'default'},imagePath,videoPath,FACTS_ONLY,
   setTransferBusy:noop,moveFactSheet:noop,prepareImageSnapshot:(s:Editor)=>s,
   showNotice:(v:string)=>notes.push(v),blockPendingReferences:()=>mode==='pending',
   imageToolDraft:()=>existing('image'),linkedEditor:existing,editorSnapshot:existing,replaceableImageHistory:()=>true,
   updateDrafts:async(fn:(items:Editor[])=>Editor[])=>{
     if(mode==='full')return false;
     archived.push(...fn([]));events.push('saved');
     if(mode==='left')navigationSequence.current++;
     return true;
   },
   startEditorRecovery:(s:Editor)=>{opened.push(s);events.push('open');return true;},
   navigatePath:async(path:string)=>{destinations.push(path);events.push('navigate');return true;},
   setSelectedJobId:noop,setSelectedDraft:noop,setPreviewTab:noop,setEstimate:noop,workspaceInputs:new Map(),
   setShowImageExample:noop,isDetailImageQuality:()=>false,
 };
 const actions=runInNewContext(js+';({applyAsset,reuseJob})',context);
 return {...actions,notes,events,opened,archived,destinations,currentTab} as {
   applyAsset:(asset:Replacement,target:string)=>Promise<void>;
   reuseJob:(job:unknown,inPlace:boolean)=>Promise<boolean>;
   notes:string[];events:string[];opened:Editor[];archived:Editor[];destinations:string[];currentTab:{current:string};
 };
}
async function verify(){
 const ordinary=IMAGE_SKILLS.filter(s=>!s.canvasOnly),canvas=IMAGE_SKILLS.filter(s=>s.canvasOnly);
 assert.equal(ordinary.length,12);assert.equal(canvas.length,4);
 for(const tool of ordinary){
  for(const slot of tool.slots){
   const env=setup();env.currentTab.current='image';
   const ok=await env.reuseJob({id:'history',input:{kind:'image',skillId:tool.id,prompt:'原图',references:[{id:'removed',instanceId:'preserved',slot:slot.id}]}},true);
   assert.equal(ok,true);const ref=env.opened[0].materials[0];
   assert.equal(ref.id,'preserved');assert.equal(ref.slot,slot.id);assert.equal(referenceKind(ref),'image');assert.equal(ref.name,'图片 1');
  }
 }
 for(const skill of [...ordinary,...canvas]){
  for(const kind of ['image','video']){
   const env=setup(skill.canvasOnly?'other-tool':'ok');
   const asset={id:'result-'+skill.id,name:'图片',type:'image/png',jobId:skill.id,source:'generated',skillId:skill.id};
   await env.applyAsset(asset,kind);
   assert.deepEqual(env.events,['saved','open','navigate'],env.notes.join(' '));
   assert.equal(env.archived[0].prompt,'原稿，不能丢');assert.equal(env.archived[0].materials[0].serverId,'old');
   assert.equal(env.opened[0].skillId,'default');assert.equal(env.opened[0].materials[0].serverId,asset.id);
   assert.equal(env.opened[0].materials[0].slot,'reference');assert.equal(env.opened[0].scriptSourceJobId,'');
   assert.equal(env.destinations[0],kind==='image'?imagePath:videoPath+'?mode=direct');
  }
 }
 for(const type of ['audio/mpeg','video/mp4']){
  const env=setup();await env.applyAsset({type,name:'文件',id:'clip'},'video');
  assert.deepEqual(env.events,['saved','open','navigate'],env.notes.join(' '));
  assert.equal(env.opened[0].materials[0].slot,type.startsWith('audio/')?'sound':'reference');
 }
 for(const mode of ['pending','full','left']){
  const env=setup(mode);await env.applyAsset({type:'image/png',name:'图片',id:'example'},'image');
  assert.equal(env.opened.length,0);assert.equal(env.destinations.length,0);
 }
 console.log('PASS library reuse: 11 image tools plus default, 4 canvas outputs, audio/video, draft retention, interrupted navigation. No requests.');
}
void verify();
