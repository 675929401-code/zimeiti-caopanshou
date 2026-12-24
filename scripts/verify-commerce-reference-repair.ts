import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {bindRecoveredMaterials,type MaterialReference} from '../src/commerce/components/commerce-agent/material-recovery';
import {missingReferenceIndexes,replaceMissingReferences} from '../src/commerce/components/commerce-agent/reference-repair';
import {imageEditorReferences,restoreImageEditorDocument} from '../src/commerce/components/commerce-agent/image-reference-editor';
import {createImageReferenceDocument} from '../src/commerce/shared/image-reference-mentions';

const original:MaterialReference[]=[
 {id:'a',serverId:'face',type:'image/jpeg',name:'同名',slot:'character'},
 {id:'b',serverId:'cup',type:'image/jpeg',name:'同名',slot:'product'},
 {id:'c',serverId:'speak',type:'audio/mpeg',name:'人声',slot:'sound',partnerId:'face'},
 {id:'d',type:'video/mp4',name:'同名',slot:'reference'},
];
const available=[original[1],original[2]];
const missing=missingReferenceIndexes(original,available);
assert.deepEqual(missing,[0,3]);
const picks=new Map([[0,{id:'new-face',name:'新头像',type:'image/png'}],[3,{id:'new-video',name:'新视频',type:'video/mp4'}]]);
const next=replaceMissingReferences(original,missing,picks);
assert.deepEqual(next.materials.map(i=>i.serverId),['new-face','cup','speak','new-video']);
assert.deepEqual(next.materials.map(i=>i.id),['a','b','c','d']);
assert.deepEqual(next.materials.map(i=>i.slot),original.map(i=>i.slot));
assert.equal(next.materials[2].partnerId,'new-face');
assert.equal(original[2].partnerId,'face');
assert.equal(next.creation,undefined);assert.equal(next.directorApplication,undefined);assert.equal(next.scriptSourceJobId,'');
assert.throws(()=>replaceMissingReferences(original,missing,new Map([[0,picks.get(0)!]])),/每个缺失位置/);
assert.throws(()=>replaceMissingReferences(original,missing,new Map([[0,picks.get(3)!],[3,picks.get(0)!]])),/类型/);
assert.throws(()=>replaceMissingReferences(original,[1],new Map([[0,picks.get(0)!]])),/每个缺失位置/);
const images=original.slice(0,2),slots=['character','product'];
const doc=createImageReferenceDocument('将@图片1 放在@图片2 旁边',imageEditorReferences(images),slots);
const updated=replaceMissingReferences(images,[0],new Map([[0,picks.get(0)!]]),doc);
const bound=restoreImageEditorDocument(doc.text,updated.imageReferenceDocument,updated.materials,slots);
assert.deepEqual(bound.mentions.map(item=>item.assetId),['new-face','cup']);
assert.equal(bound.text,doc.text);
assert.equal(doc.mentions[0].assetId,'face');
assert.deepEqual(missingReferenceIndexes([original[0]],[{...original[0],serverId:undefined}]),[0]);
assert.equal(bindRecoveredMaterials([original[0]],[],[]).materials.length,0);

// Exercise the actual editor callback without a request, upload or live order.
const workspace=readFileSync('src/commerce/components/commerce-agent/workspace.tsx','utf8');
const body=workspace.slice(workspace.indexOf('async function repairEditorReferences('),workspace.indexOf('function startEditorRecovery('));
const code=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
async function run(mode:'ok'|'changed'|'other-account'|'cancel'|'lost'|'storage'){
 const attempt={snapshot:{materials:original,kind:'video',prompt:'保留',creation:{id:'old'},scriptSourceJobId:'old'},status:'failed',kind:'video',controller:new AbortController()};
 const navigationSequence={current:3},controller=new AbortController(),events:string[]=[];
 const fn=runInNewContext(code+';repairEditorReferences',{
   AbortSignal,replaceMissingReferences,navigationSequence,currentConversation:{current:'1'},currentTab:{current:'video'},
   referenceRecovery:{current:{get:()=>attempt,cancel:()=>events.push('cancelled-old')}},
   recoverMaterials:async(refs:MaterialReference[])=>{
     if(mode==='other-account')throw Error('owner');
     if(mode==='changed')navigationSequence.current++;
     if(mode==='cancel')controller.abort();
     return {materials:refs.map((r,i)=>({...r,url:i?'remote':'blob:old'})),missing:mode==='lost'?['cup']:[]};
   },
   URL:{revokeObjectURL:()=>events.push('released')},materialRecord:(x:MaterialReference)=>x,prepareImageSnapshot:(x:unknown)=>x,
   persistEditor:(s:typeof attempt.snapshot)=>{if(mode==='storage')throw Error('disk');assert.equal(s.prompt,'保留');assert.equal(s.creation,undefined);assert.equal(s.scriptSourceJobId,'');events.push('persisted');},
   assistRestorePending:{current:true},setEstimate:(v:unknown)=>{assert.equal(v,null);events.push('cleared-quote');},
   setReviewSession:()=>{},setSelectedJobId:()=>{},applyEditorSnapshot:()=>events.push('applied'),
   replaceEditorMaterials:()=>events.push('installed'),refreshRecovery:()=>{},showNotice:()=>{},
 });
 const pending=fn(attempt,missing,picks,controller.signal);
 if(mode==='other-account')await assert.rejects(pending,/owner/);
 else if(mode==='storage')await assert.rejects(pending,/disk/);
 else if(mode==='lost')await assert.rejects(pending,/无法读取/);
 else await pending;
 assert.deepEqual(events,mode==='ok'?['persisted','cancelled-old','cleared-quote','applied','installed']:mode==='other-account'?[]:['released']);
}
Promise.all((['ok','changed','other-account','cancel','lost','storage'] as const).map(run)).then(()=>console.log('PASS reference repair, owner, navigation, storage, cancellation and quote reset. Network 0.'));
