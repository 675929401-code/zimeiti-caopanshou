import assert from 'node:assert/strict';
import {canvasReferenceOptions,insertCanvasReference,canvasReferenceIssue} from '../src/commerce/shared/canvas-reference-options';
import {editCanvasMentionText} from '../src/commerce/shared/canvas-mentions';
import {reconcileGraphMentions} from '../src/commerce/shared/canvas-graph-operations';
import {normalizeCanvasGraph,type CanvasGraph,type CanvasNode} from '../src/commerce/shared/canvas-schema';
import {approveCanvasAudioTransfer,canvasVideoTransfer,checkStudio} from '../src/commerce/shared/canvas-studio';
import {compileImageReferenceDocument} from '../src/commerce/shared/image-reference-mentions';
import {workflowInput} from '../src/commerce/server/workflow-inputs';

function source(id:string,kind:'audio'|'image'|'text',assetIds:string[],prompt=''):CanvasNode{
 return {id,type:'commerce',position:{x:1,y:2},data:{kind,mode:'input',assetIds,prompt,label:id}};
}
const target:CanvasNode={id:'out',type:'commerce',position:{x:1,y:3},data:{kind:'image',mode:'generate',label:'主图',skillId:'default',prompt:'保留外观'}};
const graph:CanvasGraph={
 nodes:[source('a','image',['a1']),source('b','image',['b1']),source('copy','text',[],'🪴 背景'),target],
 edges:['b','copy','a'].map(id=>({id,source:id,target:'out',data:{edgeType:id==='copy'?'instruction':'reference'}})),
 groups:[],viewport:{x:0,y:0,zoom:1}
};
const steps=Object.fromEntries(graph.nodes.map(node=>[node.id,{output:{text:node.data.prompt,assets:(node.data.assetIds||[]).map(id=>({id,slot:'reference'}))}}]));
const submit=(g:CanvasGraph)=>workflowInput('owner',g.nodes[3],g.nodes,g.edges,steps,undefined,id=>({id,type:'image/png'}));
const baseline=submit(graph);
assert.equal(baseline.imageReferenceDocument,undefined);
assert.equal(baseline.references.some(r=>r.instanceId),false);
const choices=canvasReferenceOptions(graph,target);
assert.deepEqual(choices.map(c=>[c.label,c.assetId]),[['图片1','b1'],['图片2','a1']]);
function append(index:number){
 const d=target.data;
 const text=d.prompt+' 🧁@';
 const doc=d.mention_document?editCanvasMentionText(d.mention_document,text):undefined;
 const result=insertCanvasReference(text,doc,text.length-1,text.length,choices[index]);
 d.prompt=result.text;d.mention_document=result.document;
}
append(1);append(1);
assert.equal(target.data.mention_document?.mentions[0].instanceId,target.data.mention_document?.mentions[1].instanceId);
function checkBinding(g:CanvasGraph){
 const sent=submit(g);
 const result=compileImageReferenceDocument({text:sent.prompt,document:sent.imageReferenceDocument,owner:'owner',
  references:sent.references.map(r=>({instanceId:r.instanceId!,assetId:r.id,slot:r.slot,name:r.id})),slotOrder:['reference'],
  ownedAssets:sent.references.map(r=>({id:r.id,owner:'owner',sha256:'a'.repeat(64),type:'image/png'}))});
 assert.equal(result.references.length,2);assert.equal(result.document.mentions.length,2);
 for(const m of result.document.mentions){assert.equal(m.assetId,'a1');assert.equal(result.document.text.slice(m.start,m.end),m.label);}
}
const reopened=normalizeCanvasGraph(JSON.parse(JSON.stringify(graph)));
checkBinding(reopened);
const reordered=reconcileGraphMentions({...reopened,edges:[...reopened.edges].reverse()});
assert.equal(reordered.nodes[3].data.prompt,'保留外观 🧁@图片1 🧁@图片1');
checkBinding(reordered);
const removed={...graph,edges:graph.edges.filter(e=>e.source!=='a')};
assert.throws(()=>submit(removed),/连接已变化/);
const disconnected=reconcileGraphMentions(removed);
assert.equal(disconnected.nodes[3].data.mention_document?.mentions[0].status,'missing');
assert.match(checkStudio(disconnected).issues[0].reason,/连接已变化/);
assert.throws(()=>submit(disconnected),/连接已变化/);
assert.equal(disconnected.nodes[3].data.prompt,'保留外观 🧁@图片？ 🧁@图片？');
// Different references must not look identical after the first wire is cut.
const distinct=structuredClone(graph);
const pair=distinct.nodes[3].data;
const first=pair.mention_document!.mentions[0];
first.assetId='b1';first.sourceNodeId='b';first.instanceId='b-instance';first.label='图片1';
pair.prompt=pair.prompt.replace('@图片2','@图片1');
pair.mention_document!.text=pair.prompt;
const cut=reconcileGraphMentions({...distinct,edges:distinct.edges.filter(e=>e.source!=='b')});
assert.equal(cut.nodes[3].data.prompt,'保留外观 🧁@图片？ 🧁@图片1');
assert.equal(cut.nodes[3].data.mention_document!.mentions[1].assetId,'a1');
const restoredCut=normalizeCanvasGraph(JSON.parse(JSON.stringify(cut)));
assert.throws(()=>submit(restoredCut),/@图片？/);
assert.equal(reconcileGraphMentions(restoredCut).nodes[3].data.prompt,cut.nodes[3].data.prompt);
const rebind=restoredCut.nodes[3].data;
const typed=rebind.prompt.replace('@图片？','@');
const cursor=typed.indexOf('@');
const fixed=insertCanvasReference(typed,editCanvasMentionText(rebind.mention_document!,typed),cursor,cursor+1,canvasReferenceOptions(restoredCut,restoredCut.nodes[3])[0]);
rebind.mention_document=fixed.document;rebind.prompt=fixed.text;
assert.equal(canvasReferenceIssue(restoredCut,restoredCut.nodes[3]),'');
assert.equal(submit(restoredCut).imageReferenceDocument!.mentions.length,2);
const changed=structuredClone(graph);
changed.nodes[0].data.assetIds=['new'];
assert.ok(canvasReferenceIssue(changed,changed.nodes[3]));
const withAudio:CanvasGraph={...graph,nodes:[source('voice','audio',['sound']),{...target,data:{...target.data,prompt:'原声',mention_document:undefined,kind:'video',modelId:'test'}}],
 edges:[{id:'v',source:'voice',target:'out',data:{edgeType:'reference',role:'sound'}}]};
assert.deepEqual(canvasReferenceOptions(withAudio,withAudio.nodes[1]).map(c=>c.label),['音频1']);
const catalog={models:[{id:'test',displayName:'测试',memberBilling:{unit:'output_second'},generationReady:true,capabilities:{supportsAudioInput:true}}]};
withAudio.nodes[0].data.assetIds=[];
assert.throws(()=>canvasVideoTransfer(withAudio,'out',catalog),/请先完成/);
async function verifyAudio(){
 let asks=0;
 assert.equal(await approveCanvasAudioTransfer([],async()=>assert.fail('无音频不得弹窗')),true);
 assert.equal(await approveCanvasAudioTransfer(['sound'],async value=>{asks++;assert.deepEqual(value,{kind:'audio-transfer',count:1});return null;}),false);
 assert.equal(await approveCanvasAudioTransfer(['sound'],async()=>{asks++;return {accepted:true};}),true);
 assert.equal(asks,2);
 console.log('PASS canvas @ selection, persistent IDs, offsets, reordering, removed connections, audio approval and cancellation');
}
void verifyAudio().catch(e=>{console.error(e);process.exitCode=1;});
