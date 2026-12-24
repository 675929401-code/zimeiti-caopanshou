import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ffmpeg from 'ffmpeg-static';
import {extractSoundSource} from '../src/commerce/server/separate-audio';
import {publicTikTokLink,publicVideoDownload,importTikTok} from '../src/commerce/server/tiktok-import';
import {readAsset,assetBytes} from '../src/commerce/server/assets';
import {VOICE_DUBBING_LANGUAGES} from '../src/lib/vs/advanced-voice-config';
import {builtinSkills} from '../src/features/commerce-studio/member-skills';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'commerce-sound-'));
process.env.COMMERCE_DATA_DIR=temp;
const run=(...args:string[])=>execFileSync(ffmpeg!,['-nostdin','-v','error',...args],{windowsHide:true,timeout:30000});
async function test(){
 const id='7812345678901234567',url='https://www.tiktok.com/@example/video/'+id,link='https://vm.tiktok.com/AbcDefGh/',
   media='https://fixture.tiktokcdn.com/test.mp4',input=path.join(temp,'source.mp4'),track=path.join(temp,'sound.mp3');
 for(const bad of ['http://example.invalid','https://example.invalid/?tiktok.com','https://www.tiktok.com@invalid.test/video/'+id,'https://vm.tiktok.com/','https://tiktok.com/video/1',url+' '+url]){
   assert.throws(()=>publicTikTokLink(bad));
 }
 const page=Buffer.from('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'+JSON.stringify({__DEFAULT_SCOPE__:{
   'webapp.video-detail':{itemInfo:{itemStruct:{id,video:{downloadAddr:media},itemControl:{canDownload:true}}}}
 }})+'</script>');
 assert.throws(()=>publicVideoDownload(page.toString(),id+'0'));
 assert.throws(()=>publicVideoDownload(page.toString().replace('true','false'),id));
 assert.throws(()=>publicVideoDownload(page.toString().replace('downloadAddr','playAddr'),id));
 run('-f','lavfi','-i','color=blue:size=480x640:d=6:r=24','-f','lavfi','-i','sine=f=392:d=6',
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',input);
 const bytes=fs.readFileSync(input);
 const read=async(address:string)=>{
   assert.ok(address===link||address===media);
   return {url:address===media?media:url,status:200,headers:new Headers(),buffer:address===media?bytes:page};
 };
 const asset=await importTikTok('test',link,read);
 assert.equal((await importTikTok('test',link,read)).id,asset.id);
 assert.equal((await assetBytes(readAsset(asset.id,'test')!)).equals(bytes),true);
 assert.ok(!readAsset(asset.id,'other'));
 await assert.rejects(importTikTok('test',link,async address=>({...await read(address),status:206})));
 await assert.rejects(importTikTok('test',link,async address=>({...await read(address),url:'https://unknown.test/'})));
 fs.writeFileSync(track,await extractSoundSource(bytes,'video/mp4'));
 const raw=run('-i',track,'-ac','1','-ar','16000','-f','s16le','pipe:1');
 let changes=0;
 for(let i=2;i<raw.length;i+=2)if(raw.readInt16LE(i-2)<0&&raw.readInt16LE(i)>=0)changes++;
 assert.ok(Math.abs(changes/6-392)<3);
 const ids=builtinSkills.map(s=>s.id);
 assert.equal(new Set(ids).size,ids.length);
 for(const skill of ['audio-separation','video-dub','video-voiceover','tiktok-download'])assert.ok(ids.includes(skill));
 assert.equal(new Set(VOICE_DUBBING_LANGUAGES.map(l=>l[0])).size,30);
 console.log({localMediaVerified:true,decodedSeconds:6,measuredHz:changes/6,memberLanguages:30,networkCalls:0,paidCalls:0});
}
void test();
