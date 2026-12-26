import assert from 'node:assert/strict';
import {captureCanvasPrompt,applyCanvasPrompt} from '../src/commerce/components/commerce-agent/canvas-node-prompt-data';
import {canvasReferenceOptions,canvasReferenceIssue,insertCanvasReference} from '../src/commerce/shared/canvas-reference-options';
import type {CanvasEdit} from '../src/commerce/shared/canvas-history';
import type {CanvasNode} from '../src/commerce/shared/canvas-schema';
import type {UserPrompt} from '../src/commerce/server/user-prompts';

function graph(kind:'image'|'video'|'text',ids:string[]=[]):CanvasEdit{
 const node:CanvasNode={id:'out',type:'commerce',position:{x:500,y:0},data:{kind,label:'目标',mode:kind==='text'?'input':'generate',prompt:'画面'}};
 return {title:'画布',viewport:{x:0,y:0,zoom:1},groups:[],nodes:[node,...ids.map((id,i):CanvasNode=>({
  id,type:'commerce',position:{x:0,y:i*300},data:{kind:id==='sound'?'audio':'image',mode:'input',label:'同名素材',assetIds:[id],prompt:''}
 }))],edges:ids.map(id=>({id,source:id,target:'out',data:{edgeType:'reference',role:id==='sound'?'sound':'reference'}}))};
}
function saved(g:CanvasEdit,withRefs=true):UserPrompt{
 const value=captureCanvasPrompt(g,'out',withRefs);
 const {prompt_text,context_type,metadata_json}=value;
 return {id:'entry',title:'模板',revision:1,created_at:1,updated_at:1,prompt_text,context_type,source_type:'canvas',metadata_json,
  reference_elements_json:withRefs?value.reference_elements_json.map(r=>({...r,sha256:'a'.repeat(64),available:true})):[]};
}
function tag(g:CanvasEdit,index:number){
 const n=g.nodes[0],text=n.data.prompt+'@';
 const inserted=insertCanvasReference(text,undefined,text.length-1,text.length,canvasReferenceOptions(g,n)[index]);
 n.data.prompt=inserted.text;n.data.mention_document=inserted.document;
}
const g=graph('image',['cart','tent']);tag(g,1);
const preview=captureCanvasPrompt(g,'out',false),attached=captureCanvasPrompt(g,'out',true);
assert.equal(preview.capture_signature,attached.capture_signature);
assert.deepEqual(preview.reference_elements_json.map(r=>r.assetId),['cart','tent']);
assert.equal(attached.metadata_json.imageReferenceDocument?.mentions[0].assetId,'tent');
const record=saved(g),before=graph('image',['tent','cart']);
const used=applyCanvasPrompt(before,'out',record);
assert.equal(used.nodes[0].data.prompt,'画面@图片1');
assert.equal(used.nodes[0].data.mention_document?.mentions[0].assetId,'tent');
assert.deepEqual(used.edges,before.edges);
assert.equal(before.nodes[0].data.prompt,'画面');
const withExtra=applyCanvasPrompt(graph('image',['existing']),'out',record);
assert.equal(withExtra.nodes[0].data.prompt,'画面@图片3');
assert.deepEqual(canvasReferenceOptions(withExtra,withExtra.nodes[0]).map(c=>c.assetId),['existing','cart','tent']);
assert.equal(canvasReferenceIssue(withExtra,withExtra.nodes[0]),'');
assert.equal(applyCanvasPrompt(withExtra,'out',record).edges.length,3);
const textOnly=applyCanvasPrompt(before,'out',saved(g,false));
assert.equal(textOnly.nodes[0].data.mention_document?.mentions[0].status,'missing');
assert.ok(canvasReferenceIssue(textOnly,textOnly.nodes[0]));
assert.equal(textOnly.edges.length,before.edges.length);
assert.throws(()=>applyCanvasPrompt(graph('image',Array.from({length:8},(_,i)=>'old-'+i)),'out',record),/参考素材总数/);
const gone=structuredClone(record);gone.reference_elements_json[0].available=false;
assert.throws(()=>applyCanvasPrompt(before,'out',gone),/失效/);
assert.throws(()=>applyCanvasPrompt(graph('text'),'out',record),/相同类型/);
const clip=graph('video',['cart','sound']);tag(clip,1);
const applied=applyCanvasPrompt(graph('video'),'out',saved(clip));
assert.equal(applied.nodes[0].data.mention_document?.mentions[0].assetId,'sound');
assert.equal(applied.edges[1].data?.role,'sound');
assert.equal(applied.nodes[0].data.prompt,'画面@音频1');
assert.equal(saved(clip).context_type,'canvas-video');
assert.equal(saved(g).context_type,'canvas-image');
const plain=graph('text');plain.nodes[0].data.prompt='🎞️ 先展示车轮';
assert.equal(saved(plain,false).context_type,'canvas-text');
assert.equal(applyCanvasPrompt(graph('text'),'out',saved(plain,false)).nodes[0].data.prompt,'🎞️ 先展示车轮');
console.log('PASS canvas prompt capture, optional references, exact restoration, reordering, no overwrite, audio, expired references, and text');
