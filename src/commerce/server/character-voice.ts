import path from 'node:path';
import {characterVoiceLimits} from '../shared/character-profile';
import {assertAssetIntegrity,readAsset,storeAsset} from './assets';
import {runFFmpeg} from './media-tools';
import {runtimeDir} from './store';

const rate=24000;
const bytesPerSecond=rate*2;
const {minSeconds,maxSeconds}=characterVoiceLimits;

function monoWave(samples:Buffer){
  const header=Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(36+samples.length,4);
  header.write('WAVEfmt ',8); header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20); header.writeUInt16LE(1,22);
  header.writeUInt32LE(rate,24); header.writeUInt32LE(bytesPerSecond,28);
  header.writeUInt16LE(2,32); header.writeUInt16LE(16,34);
  header.write('data',36); header.writeUInt32LE(samples.length,40);
  return Buffer.concat([header,samples]);
}

// Count decoded samples, not container timestamps. Some MediaRecorder files
// have no duration. Bound decoding and keep the member's original intact.
export async function characterVoice(owner:string,id:string,fromVideo=false){
  const source=readAsset(id,owner);
  if(!source?.type.startsWith(fromVideo?'video/':'audio/'))throw Error('请重新选择当前账号的声音素材');
  await assertAssetIntegrity(source);
  const output={limit:bytesPerSecond*(maxSeconds+1),chunks:[] as Buffer[]};
  try{
    await runFFmpeg(['-nostdin','-hide_banner','-n','-protocol_whitelist','file,pipe',
      '-i',path.join(runtimeDir(),'assets',source.id),'-map','0:a:0','-vn','-ac','1','-ar',String(rate),
      '-t',String(maxSeconds+0.25),'-f','s16le','pipe:1'],30000,16000,undefined,output);
  }catch{throw Error('无法读取有效角色声音，请选择可播放的音频或重新录制');}
  const pcm=Buffer.concat(output.chunks);
  if(pcm.length<minSeconds*bytesPerSecond)throw Error('角色声音不能少于 '+minSeconds+' 秒，请重新选择或录制');
  if(!fromVideo&&pcm.length<=maxSeconds*bytesPerSecond)return source;
  const wav=monoWave(pcm.subarray(0,maxSeconds*bytesPerSecond));
  const key='character-voice:v1:'+source.id+':'+source.sha256+':'+maxSeconds;
  return storeAsset(owner,wav,'audio/wav',source.name.replace(/\.[^.]+$/,'')+'-角色声音.wav','upload',undefined,undefined,key);
}
