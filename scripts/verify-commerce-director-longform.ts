// Offline delivery test. Only synthetic segments and a private copy of the
// commerce store. Uses the same mux, validation and asset recovery as the job.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolveCommerceVideoDurationPlan as resolve, videoSegmentSummary} from '../src/commerce/shared/video-generation-capabilities';
import {directorTimingGuide,normalizeDirectorSegments} from '../src/commerce/shared/director-duration-guide';
import type {Job} from '../src/commerce/server/jobs';

async function main(){
 const dir=path.resolve('.codex-evidence','commerce-longform');
 await fs.mkdir(dir,{recursive:true});
 const run=await fs.mkdtemp(path.join(dir,'test-'));
 process.env.COMMERCE_DATA_DIR=run;
 process.env.SHARED_CONFIGURATION_ENABLED='0';
 globalThis.fetch=async()=>{throw Error('Network disabled for local film verification')};
 const caps=(nativeDurations:number[])=>({nativeDurations,maxReferenceImages:2,supportsImageInput:true});
 const fixtures=[
  {available:[10],seconds:60,expected:[10,10,10,10,10,10]},
  {available:[20],seconds:60,expected:[20,20,20]},
  {available:[30],seconds:90,expected:[30,30,30]},
  {available:[15],seconds:90,expected:[15,15,15,15,15,15]},
  {available:[10,20],seconds:90,expected:[20,20,20,20,10]},
  {available:[20,30],seconds:30,expected:[30]},
 ];
 for(const sample of fixtures){
  const plan=resolve(caps(sample.available),sample.seconds);
  assert.deepEqual(plan.segments,sample.expected);
  assert.equal(plan.native,sample.expected.length===1);
  assert.ok(videoSegmentSummary(plan.segments).includes('秒'));
 }
 assert.throws(()=>resolve(caps([20]),90));
 assert.throws(()=>resolve(caps([30]),60,{allowRolling:false}));
 assert.throws(()=>resolve(caps([10]),91));
 assert.equal(normalizeDirectorSegments([20,20],60),undefined);
 assert.equal(normalizeDirectorSegments([30,0,30],60),undefined);
 assert.equal(normalizeDirectorSegments([30,'30'],60),undefined);
 assert.equal(normalizeDirectorSegments([45,45],90),undefined);
 const {directorSettings}=await import('../src/commerce/server/director-conversation');
 const {creativeDirection}=await import('../src/commerce/server/creative-direction');
 const {db,put}=await import('../src/commerce/server/store');
 const {storeAsset,readAsset,assetBytes}=await import('../src/commerce/server/assets');
 const {jobs}=await import('../src/commerce/server/jobs');
 const {preflightRollingJob,restitchRollingJob}=await import('../src/commerce/server/rolling-video');
 const {resolveFfmpegExecutable}=await import('../src/lib/video-postprocess');
 const ffmpeg=resolveFfmpegExecutable(),owner='director-local-acceptance';
 const cases=[];
 try{
  for(const [seconds,step,audio] of [[60,20,true],[90,30,false]] as const){
   const segments=resolve(caps([step]),seconds).segments;
   const settings=directorSettings({skillKey:'default-director',sceneTask:'turn-proof',spokenLanguage:'中文',selections:{},durationSeconds:seconds,scriptSegments:segments,generateAudio:audio});
   assert.deepEqual(settings.scriptSegments,segments);
   assert.throws(()=>directorSettings({...settings,scriptSegments:[10,10]}));
   const timing=directorTimingGuide(seconds,segments);
   const instruction=creativeDirection({settings,references:[],outputProtocol:'director-script-v2'} as unknown as Parameters<typeof creativeDirection>[0],'借用十秒参考片里的误会，改写为买外套的故事。');
   assert.ok(instruction.includes(timing)&&timing.includes('不得每段从 0')&&timing.includes('严禁循环'));
   const markers=['发现衣袖偏长','对准袖口调节','抬臂检查结果'];
   const prompt=['## 剧情梗概','试穿外套','## 素材与职责','同款外套','## 主体与全片设定','试衣镜前。','## 镜头 / 时间轴',
    ...markers.map((m,i)=>'**[镜头'+(i+1)+'：'+i*step+'-'+(i+1)*step+'s｜动作]**\n\n"'+m+'"'),'## 始终禁止','不得改变商品'].join('\n\n');
   const id=randomUUID(),now=Date.now();
   const model={id:'fixture',kind:'video',source:'custom',capabilities:caps([step]),publicPrice:0,costPrice:0,billingUnit:'per_use'};
   const parent={id,owner,model,createdAt:now,updatedAt:now,status:'save_failed',assetIds:[],input:{requestId:randomUUID(),kind:'video',modelId:'fixture',prompt,duration:seconds,generateAudio:audio,rollingPlan:{segments}}} as unknown as Job;
   const prompts=preflightRollingJob(parent);
   assert.equal(prompts.length,3);
   prompts.forEach((p,i)=>{
    assert.ok(p.includes('0-'+step+'s')&&p.includes(markers[i]));
    assert.ok(markers.every((m,k)=>i===k||!p.includes(m)));
    assert.equal(p.includes('last-frame'),i>0);
   });
   const childIds:string[]=[],segmentAssetIds:string[]=[];
   for(const [i,color] of ['red','lime','blue'].entries()){
    const file=path.join(run,seconds+'-'+i+'.mp4');
    const args=['-hide_banner','-loglevel','error','-nostdin','-f','lavfi','-i','color=c='+color+':s=180x320:r=24:d='+step,
     ...(audio?['-f','lavfi','-i','sine=frequency='+(260+i*150)+':sample_rate=48000:duration='+step,'-c:a','aac','-af','volume=0.1']:['-an']),
     '-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast',file];
    const gen=spawnSync(ffmpeg,args,{encoding:'utf8',timeout:60000});
    assert.equal(gen.status,0,gen.stderr);
    const childId=randomUUID(),asset=await storeAsset(owner,await fs.readFile(file),'video/mp4','part-'+i+'.mp4','generated',childId);
    put('jobs',childId,owner,{id:childId,owner,model,status:'succeeded',assetIds:[asset.id],createdAt:now,updatedAt:now,input:{kind:'video',duration:step,rollingParentJobId:id,rollingSegmentIndex:i,rollingChild:true}});
    childIds.push(childId);segmentAssetIds.push(asset.id);
   }
   parent.rollingState={childIds,segmentIndex:segments.length,segmentAssetIds,tailFrameAssetIds:[],restitchAttempts:0};
   put('jobs',id,owner,parent);
   const count=jobs(owner).length;
   const restored=await restitchRollingJob(parent,owner);
   assert.equal(restored?.status,'succeeded',restored?.error);
   const evidence=restored!.rollingState!.finalEvidence!;
   assert.equal(evidence.hasAudio,audio);
   assert.ok(Math.abs(evidence.durationSeconds-seconds)<0.2&&evidence.fps===24);
   assert.deepEqual(evidence.segmentOrder,segmentAssetIds);
   const output=path.join(dir,'test-'+seconds+'.mp4');
   await fs.writeFile(output,await assetBytes(readAsset(restored!.assetIds[0],owner)!));
   for(let i=0;i<3;i++){
    const decoded=spawnSync(ffmpeg,['-loglevel','error','-nostdin','-ss',String(i*step+step/2),'-i',output,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{timeout:20000});
    assert.equal(decoded.status,0);
    assert.ok(decoded.stdout[i]>210&&decoded.stdout[(i+1)%3]<30&&decoded.stdout[(i+2)%3]<30);
   }
   assert.deepEqual((await restitchRollingJob(parent,owner))?.assetIds,restored!.assetIds);
   assert.equal(jobs(owner).length,count);
   cases.push({seconds,segments,decodedOrder:['red','green','blue'],duration:evidence.durationSeconds,fps:evidence.fps,audio,scriptRanges:true,restoreIdempotent:true});
  }
  const result={cases,plans:fixtures.length,network:0,orders:0,scope:'local synthetic clips only'};
  await fs.writeFile(path.join(dir,'proof.json'),JSON.stringify(result,null,2));
  console.log(result);
 }finally{(db() as unknown as {close:()=>void}).close()}
}
void main().catch(e=>{console.error(e);process.exitCode=1});
