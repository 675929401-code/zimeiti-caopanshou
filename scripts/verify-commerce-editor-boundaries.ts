import assert from 'node:assert/strict';
import {normalizeReferenceText,referenceMentions,referenceProblem,remapReferenceText,videoReferencePlan} from '../src/commerce/shared/director-reference-names';
import {outputLength} from '../src/commerce/shared/creation-brief';
import {scanFacts} from '../src/commerce/shared/product-facts';
import {clipSourceEnd} from '../src/features/commerce-studio/clip-sequence';
import {clockParts,makeTrack} from '../src/features/commerce-studio/clip-transport';
import {memberCanvasGraph} from '../src/commerce/server/canvas-storage';
import {canvasJobInput} from '../src/commerce/server/workflow-inputs';
import type {CanvasNode} from '../src/commerce/shared/canvas-schema';

const sounds=['cast','beat'].map(id=>({id,type:'audio/wav',name:'节奏.wav'}));
for(const alias of ['@音频1','@声音 1','＠音频 １','@ 声音　1','＠ 音频 １']){
 const text=alias+' 和 @声音2';
 assert.equal([...referenceMentions(text)][0].end,alias.length);
 assert.equal(remapReferenceText(text,sounds,[...sounds].reverse()),'@声音2 和 @声音1');
 assert.equal(videoReferencePlan(sounds,text).prompt,'@音频1 和 @音频2');
 assert.equal(remapReferenceText(text,sounds,[sounds[1]]),'【待补引用：声音1】 和 @声音1');
}
for(const invalid of ['@声音 9','＠音频 ９','@音频 10','＠ 音频　0','@ 声音 01','@图片 ３','@角色 4']){
 assert.ok(referenceProblem(invalid,['@声音1','@声音2','@图片1','@角色1']));
}
for(const plain of ['图片1张、视频3秒','音频1条','音频1','图片 1 张','【待补引用：声音1】'])assert.equal(normalizeReferenceText(plain),plain);
for(const tail of ['9:16竖屏','9：16竖屏','720P','3个镜头','三个镜头','3段','1K','16:9、10个镜头','1080p，五个场景']){
 assert.equal(outputLength('全片15秒、'+tail).seconds,15,tail);
}
for(const brief of ['成片15秒或30秒','全片15秒、30秒','全片15秒至30秒','全片15-30秒','全片15秒/30s','新片15秒或三十秒','全片15秒、1分钟']){
 assert.ok(outputLength(brief).issue,brief);
}
for(const [text,field] of [
 ['三块布样',''],['这是 3 块布样，不是商品。',''],['这是3块蓝色布样',''],['一支短片',''],
 ['售价三块','price'],['今天三块钱','price'],['单价为3块','price'],['拍一支短片，售价三块钱。','price'],
 ['库存为3件','stock'],['净含量为30ml','volume'],['一支口红','quantity']
])assert.deepEqual(scanFacts(text).map(x=>x.field),field?[field]:[],text);
const imageId='pm_'+'a'.repeat(24);
for(const [kind,mode,modelId,keep] of [
 ['image','generate',imageId,true],['image','input',imageId,false],['image','generate','hidden-internal',false],
 ['text','generate','hidden-text',false],['video','generate','video-default',true]
] as const){
 const node:CanvasNode={id:'subject',position:{x:0,y:0},data:{label:kind,prompt:'',kind,mode,modelId}};
 const saved=memberCanvasGraph({nodes:[node]}).nodes[0];
 assert.equal(!!saved.data.modelId,keep);
 if(keep)assert.equal(canvasJobInput(saved,{references:[],prompt:''}).modelId,modelId);
}
const end=clipSourceEnd(4.087);
assert.equal(end,4.087);
assert.deepEqual(clockParts(makeTrack([{start:0,end},{start:0,end}]).total),['00','08','05']);
assert.equal(clipSourceEnd(Infinity),0);
assert.equal(clipSourceEnd(300.2),300);
console.log('PASS · 声音别名、越界与重排，时长和数量，画布会员选择与片尾精度。');
