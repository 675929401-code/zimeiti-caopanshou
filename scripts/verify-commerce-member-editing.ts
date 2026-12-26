import assert from 'node:assert/strict';
import {chooseOpening,selectedOpening,spokenOpenings} from '../src/commerce/shared/director-openings';
import {drawEraseRegion,moveEraseRegion,validateEraseDuration,validateEraseRegions} from '../src/commerce/media-edit-regions';
import {parseLocalMediaDraft} from '../src/commerce/media-tool-local-drafts';
import {storyboardVideoSource} from '../src/lib/storyboard-video-source';

let brief='保留原文\n';
for (const opening of spokenOpenings) {
  brief=chooseOpening(brief,opening);
  assert.equal(brief,'保留原文\n\n开场方式：'+opening);
  assert.equal(selectedOpening(brief),opening);
}
assert.equal(chooseOpening(brief,spokenOpenings[5]),'保留原文\n');
assert.ok(chooseOpening(brief+'，自定义',spokenOpenings[0]).includes('，自定义'));
const box=drawEraseRegion(.7,.7,-.2,-.3);
assert.deepEqual(box,{x:.5,y:.4,width:.2,height:.3});
for (const corner of ['nw','ne','sw','se','move'] as const) {
  for (const delta of [-2,-.2,.01,.15,2]) {
    const r=moveEraseRegion(box,corner,delta,delta);
    assert.ok(r.x>=0 && r.y>=0 && r.width>=.03 && r.height>=.03 && r.x+r.width<=1.000001 && r.y+r.height<=1.000001);
    if (corner==='move') assert.deepEqual([r.width,r.height],[box.width,box.height]);
    if (corner.endsWith('w')) assert.ok(Math.abs(r.x+r.width-.7)<.0001);
    if (corner.startsWith('n')) assert.ok(Math.abs(r.y+r.height-.7)<.0001);
  }
}
const boxes=Array.from({length:4},()=>box);
for (const kind of ['subtitle','watermark','mosaic'] as const) {
  assert.equal(validateEraseRegions(kind,boxes).length,4);
  assert.throws(()=>validateEraseRegions(kind,[...boxes,box]),/4/);
  assert.throws(()=>validateEraseRegions(kind,[drawEraseRegion(0,0,1,1)]),/50%/);
}
assert.throws(()=>validateEraseDuration(31),/30/);
validateEraseDuration(180,'subtitle');
assert.throws(()=>validateEraseDuration(180.001,'subtitle'),/180/);
for(const tool of ['watermark','mosaic'] as const)assert.throws(()=>validateEraseDuration(30.001,tool),/30/);
const raw=JSON.stringify({ownerId:'A',tool:'subtitle',baseRevision:0,version:1,updatedAt:1,state:{
  tool:'subtitle',assetId:'a',regions:boxes,selected:3,timedErase:true,range:{start:1,end:2},resolution:720,lastJobId:''}});
assert.equal(parseLocalMediaDraft(raw,'A','subtitle').state.regions.length,4);
assert.throws(()=>parseLocalMediaDraft(raw,'B','subtitle'));
const src={projectId:'p',cardId:'c',modelId:'m',modelName:'视频',ratio:'9:16',duration:8,resolution:'720p'};
assert.deepEqual(storyboardVideoSource({...src,price:1,token:'invalid'}),src);
assert.equal(storyboardVideoSource({...src,duration:Infinity}),undefined);
console.log('PASS opening selection, four-corner drag, bounds, multiple regions, account isolation and storyboard source projection.');
