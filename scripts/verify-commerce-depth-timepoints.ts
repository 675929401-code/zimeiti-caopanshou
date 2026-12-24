import assert from 'node:assert/strict';
import {buildShotTiming} from '../src/commerce/shared/depth-shot-timing';
import type {ReferenceBreakdown,ReferenceEvidenceSummary} from '../src/commerce/server/reference-video-schema';

const ev={durationSeconds:10,frames:[{id:'a',timeSeconds:3.33333},{id:'b',timeSeconds:4.43333},{id:'c',timeSeconds:7.76666},{id:'d',timeSeconds:8.86666}]} as ReferenceEvidenceSummary;
const shot={start:0,end:10,frameIds:ev.frames.map(f=>f.id),visualText:'禁止复用广告',camera:'中近景',action:'不要继承这段话',transition:'',staging:{camera:'fixed' as const,beats:[
  {frameId:'a',action:'grasp' as const},{frameId:'b',action:'lift' as const},{frameId:'c',action:'place' as const},{frameId:'d',action:'release' as const}]}};
const b:ReferenceBreakdown={shots:[shot],shootingMethod:null,contentType:null,sourceDurationSeconds:10,script:'旧台词',uncertainties:[],audio:{track:'present',speech:'unknown',music:'unknown'}};
const t=buildShotTiming(b,ev,10);
const angle=buildShotTiming({...b,shots:[{...shot,camera:'接近人物视线高度的中近景，未见手部俯拍等独立机位，无法确认仰拍。'}]},ev,10);
assert.match(angle,/平视，中近景/);
assert.doesNotMatch(angle,/俯拍|仰拍/);
assert.match(t,/中近景，固定机位.*3.33秒握住.*4.43秒举起.*7.77秒放回原位.*8.87秒松手/);
assert.doesNotMatch(t,/旧台词|禁止复用|继承|frame/);
assert.doesNotMatch(buildShotTiming(b,ev,6),/放回原位|松手|10秒/);
assert.equal(buildShotTiming(b,ev,12),'');
assert.equal(buildShotTiming(b,{...ev,frames:ev.frames.slice(1)},10),'');
assert.equal(buildShotTiming(b,undefined,10),'');
const cut={...b,shots:[{...shot,start:0,end:5,staging:undefined},{...shot,start:5,end:10,staging:undefined}]};
assert.match(buildShotTiming(cut,ev,8),/镜头1（0秒至5秒）.*\n镜头2（5秒至8秒）/);
assert.doesNotMatch(buildShotTiming(cut,ev,5),/镜头2/);
assert.equal(buildShotTiming(cut,{...ev,frames:[]},5),'');
assert.equal(buildShotTiming(cut,{...ev,frames:ev.frames.slice(1)},5),'');
assert.equal(buildShotTiming(cut,{...ev,frames:[...ev.frames,ev.frames[0]]},5),'');
console.log('depth shot timing passed');
