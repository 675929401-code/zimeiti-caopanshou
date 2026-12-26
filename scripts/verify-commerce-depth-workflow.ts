import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {sampleReferenceFrames} from '../src/commerce/server/reference-frame-sampling';
import {depthDirection,numberedDepthImages} from '../src/commerce/shared/depth-direction';
import type {DepthConfig,DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';

// Isolated local footage only. Never request a quote or publish a media URL.
async function verify(){
 const parent=path.resolve('scripts/.codex-evidence');
 await fs.mkdir(parent,{recursive:true});
 const dir=await fs.mkdtemp(path.join(parent,'depth-local-'));
 process.env.COMMERCE_DATA_DIR=dir;
 const {db}=await import('../src/commerce/server/store');
 try{
  const {storeAsset}=await import('../src/commerce/server/assets');
  const {runFFmpeg}=await import('../src/commerce/server/media-tools');
  const {prepareDepthVideo,readDepthPrepared}=await import('../src/commerce/server/depth-video-preprocess');
  const {CREATIVE_VIDEO_PROFILES,prepareCreativeVideoEvidence,readCreativeReportFrames}=await import('../src/commerce/server/creative-video-evidence');
  const {defaultDepthConfig,depthQuoteConfig,validateDepthRemix}=await import('../src/commerce/server/depth-video-clone-schema');
  const {compileCommercePrompt}=await import('../src/commerce/server/prompt-compiler');
  const owner='test-owner';
  const src=path.join(dir,'cuts.mp4');
  await runFFmpeg(['-hide_banner','-nostdin','-y',...['white','blue','yellow'].flatMap(c=>['-f','lavfi','-i','color=c='+c+':s=640x360:r=24:d=2']),
    '-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-c:v','libx264','-pix_fmt','yuv420p',src]);
  const a=await storeAsset(owner,await fs.readFile(src),'video/mp4','cuts.mp4');
  const clip=await prepareDepthVideo(owner,a.id,a.sha256,6);
  const short=await prepareDepthVideo(owner,a.id,a.sha256,4);
  assert.deepEqual(clip.facts.timeline?.cuts,[2,4]);
  assert.deepEqual(short.facts.timeline?.cuts,[2]);
  assert.ok(short.facts.timeline?.samples.every(s=>s.at<4));
  assert.deepEqual(await readDepthPrepared(owner,clip.id),clip);
  await assert.rejects(readDepthPrepared('different-owner',clip.id));
  const evidence=await prepareCreativeVideoEvidence(owner,a.id,CREATIVE_VIDEO_PROFILES.longForm80);
  const {frames}=await readCreativeReportFrames(owner,evidence.id);
  assert.equal(new Set(frames.map(f=>f.timeSeconds)).size,frames.length);
  assert.ok(frames.length>=6&&frames.length<=32&&frames.every(f=>f.data[0]===255&&f.data[1]===216));
  for(const t of [2,4]){
    const i=frames.findIndex(f=>Math.abs(f.timeSeconds-t)<.001);
    assert.ok(i>0&&frames[i-1].reasons.includes('before-cut')&&frames[i].reasons.includes('after-cut'));
    assert.notEqual(frames[i-1].sha256,frames[i].sha256);
  }
  const pts=[0,.04,.19,.21,.43,.48,.95,1.51,1.78,1.9];
  const vfr=sampleReferenceFrames(2,[.43,.95],8,pts);
  assert.ok(vfr.every(p=>pts.includes(p.time))&&vfr.some(p=>p.time===.21&&p.reasons.includes('before-cut')));
  const references:DepthSnapshot['references']=(['voice','background','product','person'] as const).map(slot=>({
    id:slot,slot,name:slot+'.private',type:slot==='voice'?'audio/mpeg':'image/png',bytes:100,sha256:'test',
  }));
  assert.deepEqual(numberedDepthImages(references).map(ref=>ref.id),['product','person','background']);
  const modes:Partial<DepthConfig>[]=[{}, {elementMode:true,targets:[{id:'product',scope:'product',source:'桌上的杯子'},{id:'person',scope:'clothes',source:'右边的模特'},{id:'background',scope:'background',source:'后墙'}]},
    {remixMethod:'shots'}, {remixMethod:'original',analysis:{projectId:'project',jobId:'job',plan:'先展示杯中水面，再走到窗边。'}}];
  const final='拿起这只杯子，看看杯口。';
  for(const mode of modes)for(const spokenMode of ['auto','custom','rewrite'] as const){
    const config:DepthConfig={...defaultDepthConfig,...mode,duration:6,spokenMode,spokenScript:final,spokenSource:'改写原稿仅供编辑',spokenConfirmed:true};
    validateDepthRemix(config,references,true);
    const frozen=depthQuoteConfig(config);
    const snapshot={sessionId:'s',revision:1,config:frozen,source:clip.source,prepared:clip,references};
    const text=compileCommercePrompt({depthSnapshot:snapshot,systemPrompt:'',knowledge:[],configuredFields:{},userRequest:'',materialBindings:''});
    assert.ok(text.includes(depthDirection(frozen,clip).direction));
    assert.ok(text.includes('@图片1')&&text.includes('@图片2')&&text.includes('@图片3')&&text.includes('音色'));
    assert.equal(text.includes('2、4 秒有画面变化'),mode.remixMethod!=='original');
    assert.equal(text.includes('自由生成口播'),spokenMode==='auto');
    assert.equal(text.includes(final),spokenMode!=='auto');
    assert.ok(!text.includes('.private')&&!text.includes('改写原稿仅供编辑'));
    if(mode.remixMethod==='original')assert.ok(text.includes(mode.analysis!.plan));
    if(mode.elementMode)assert.ok(text.includes('只替换该人物的服装'));
  }
  console.log('PASS 4 modes × 3 speech choices, ordered references, original/trimmed cuts, real JPEG frames',frames.map(f=>f.timeSeconds),'and owner isolation');
 }finally{
  db().close();
  if(path.dirname(dir)===parent&&path.basename(dir).startsWith('depth-local-'))await fs.rm(dir,{recursive:true,force:true});
 }
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
