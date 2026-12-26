import type {Asset} from './assets';
import type {Job} from './jobs';

type VideoRecord = Pick<Asset,'id'|'owner'|'source'|'jobId'|'type'|'temporary'>;
type OutputReceipt = Pick<Job,'id'|'owner'|'assetIds'|'status'> & {input:{depthSnapshot?:unknown}};

export function lipVoiceArgs(source:string){
  return ['-nostdin','-hide_banner','-protocol_whitelist','file,pipe','-i',source,
    '-map','0:a:0','-vn','-ac','1','-ar','24000','-c:a','pcm_s16le','-bitexact','-f','wav','pipe:1'];
}

export function isOwnedLipSource(owner:string, asset:VideoRecord|undefined, receipt:OutputReceipt|undefined){
  return !!owner && !!asset && asset.owner===owner && asset.source==='generated' && !asset.temporary &&
    !!receipt && receipt.owner===owner && receipt.id===asset.jobId && receipt.status==='succeeded' &&
    !!receipt.input.depthSnapshot && receipt.assetIds.includes(asset.id);
}

// FFmpeg cannot seek back to fill in RIFF lengths on stdout. The bitexact PCM
// writer emits the canonical 44-byte header, which we verify before fixing it.
export function finalizeLipWav(bytes:Buffer){
  if(bytes.length<=44 || bytes.toString('ascii',0,4)!=='RIFF' || bytes.toString('ascii',8,16)!=='WAVEfmt ' ||
      bytes.readUInt32LE(16)!==16 || bytes.readUInt16LE(20)!==1 || bytes.readUInt16LE(22)!==1 ||
      bytes.readUInt32LE(24)!==24000 || bytes.readUInt16LE(34)!==16 || bytes.toString('ascii',36,40)!=='data'){
    throw Error('成片原声无法读取');
  }
  if(!bytes.subarray(44).some(value=>value!==0))throw Error('原声音轨为空');
  bytes.writeUInt32LE(bytes.length-8,4);
  bytes.writeUInt32LE(bytes.length-44,40);
  return bytes;
}
