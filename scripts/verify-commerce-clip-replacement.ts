import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ffmpeg from 'ffmpeg-static';
import {createEdit,edits,runEdit} from '../src/commerce/server/media-tools';
import {storeAsset} from '../src/commerce/server/assets';
import {runtimeDir} from '../src/commerce/server/store';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clip-replacement-'));
process.env.COMMERCE_DATA_DIR=dir;
const run=(...args:string[])=>execFileSync(ffmpeg!,['-hide_banner','-nostdin','-loglevel','error',...args],{windowsHide:true,timeout:20000,maxBuffer:12*1024*1024});
async function verify(){
 assert.equal(runtimeDir(),dir);
 const owner='fixture-owner';
 async function testVideo(color:string,seconds:number,shape:string,tone:number,user=owner){
   const file=path.join(dir,crypto.randomUUID()+'.mp4');
   run('-f','lavfi','-i','color=c='+color+':r=24:size='+shape+':d='+seconds,'-f','lavfi','-i','sine=frequency='+tone+':duration='+seconds,'-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac',file);
   return storeAsset(user,fs.readFileSync(file),'video/mp4',color+'.mp4');
 }
 const orig=await testVideo('red',6,'320x240',440);
 const blue=await testVideo('blue',2,'128x256',900);
 const other=await testVideo('green',2,'128x128',600,'different');
 const base={tool:'trim' as const,requestId:crypto.randomUUID(),assetId:orig.id,replacementId:blue.id,start:2,end:4};
 assert.throws(()=>createEdit(owner,{...base,replacementId:other.id}));
 assert.throws(()=>createEdit(owner,{...base,replacementId:orig.id}));
 assert.throws(()=>createEdit(owner,{...base,segments:[{start:0,end:2}]}));
 const task=createEdit(owner,base);
 assert.equal(createEdit(owner,base).id,task.id);
 await runEdit(task.id,owner);
 const saved=edits(owner).find(e=>e.id===task.id)!;
 assert.equal(saved.status,'succeeded',saved.error);
 const output=path.join(dir,'assets',saved.assetId!);
 const pixels=run('-i',output,'-an','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-');
 assert.equal(pixels.length,144*3);
 for(let i=0;i<144;i++){
   assert.ok(pixels[3*i+(i>=48&&i<96?2:0)]>200,'unexpected frame '+i);
 }
 const audio=run('-i',output,'-map','0:a:0','-ar','16000','-ac','1','-f','s16le','-');
 assert.ok(Math.abs(audio.length/32000-6)<.06);
 let crossings=0;
 for(let i=16000*2.5;i<16000*3.5;i++)if(audio.readInt16LE(i*2)<0&&audio.readInt16LE(i*2+2)>=0)crossings++;
 assert.ok(Math.abs(crossings-440)<4);
 const short=createEdit(owner,{...base,requestId:crypto.randomUUID(),end:4.9});
 await runEdit(short.id,owner);
 const failed=edits(owner).find(e=>e.id===short.id)!;
 assert.equal(failed.status,'failed');assert.ok(!failed.assetId);
 assert.ok(fs.existsSync(path.join(dir,'assets',orig.id)));
 console.log(JSON.stringify({frames:pixels.length/3,originalAudioHz:crossings,replacedFrames:48,unchangedOutside:96,shortRejected:true,ownerIsolated:true,idempotent:true}));
}
void verify();
