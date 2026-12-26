import assert from 'node:assert/strict';
import {changeCanvasImageSkill,groupedCanvasSkills,generalCanvasSkills} from '../src/commerce/components/commerce-agent/canvas-image-skills';
import {IMAGE_SKILLS} from '../src/commerce/components/commerce-agent/catalog';
import {canvasReferenceOptions,insertCanvasReference,canvasReferenceIssue} from '../src/commerce/shared/canvas-reference-options';
import type {CanvasEdit} from '../src/commerce/shared/canvas-history';

const ids=[...generalCanvasSkills,...groupedCanvasSkills.flatMap(g=>g.skills)].map(s=>s.id);
assert.deepEqual(ids.slice().sort(),IMAGE_SKILLS.map(s=>s.id).sort());
assert.equal(new Set(ids).size,16);
assert.deepEqual(groupedCanvasSkills.map(g=>[g.title,g.skills.length]),[['人物',4],['商品',4],['分镜故事版',3],['场景',1],['增强',3]]);
const graph:CanvasEdit={title:'复用验证',viewport:{x:0,y:0,zoom:1},groups:[],nodes:[
 {id:'cup',type:'commerce',position:{x:0,y:0},data:{label:'图',kind:'image',mode:'input',assetIds:['cup-a'],prompt:''}},
 {id:'result',type:'commerce',position:{x:0,y:100},data:{label:'主图',kind:'image',mode:'generate',modelId:'old',prompt:'@'}},
 {id:'third',type:'commerce',position:{x:0,y:300},data:{label:'另一条',kind:'image',mode:'generate',prompt:''}}
],edges:['result','third'].map(id=>({id,source:'cup',target:id,data:{edgeType:'reference',role:'reference'}}))};
const node=graph.nodes[1],choice=canvasReferenceOptions(graph,node)[0];
const mention=insertCanvasReference('@',undefined,0,1,choice);
node.data.prompt=mention.text;node.data.mention_document=mention.document;
const next=changeCanvasImageSkill(graph,'result','product-consistency');
assert.equal(next.edges[0].data?.role,'product');
assert.equal(next.edges[1].data?.role,'reference');
assert.equal(next.nodes[1].data.mention_document?.mentions[0].assetId,'cup-a');
assert.equal(next.nodes[1].data.modelId,undefined);
assert.equal(canvasReferenceIssue(next,next.nodes[1]),'');
assert.equal(graph.edges[0].data?.role,'reference');
assert.equal(graph.nodes[1].data.modelId,'old');
assert.equal(changeCanvasImageSkill(graph,'result','change-face').edges[0].data?.role,'reference');
assert.equal(changeCanvasImageSkill(graph,'result','missing'),graph);
console.log('PASS 16 image skills, source roles, mention binding and isolation');
