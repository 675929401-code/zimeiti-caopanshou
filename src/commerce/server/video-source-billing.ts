import path from 'node:path';
import {runtimeDir} from './store';
import {isSecureSkillWan3Dashscope} from '../../lib/video-secure-skill-wan3-dashscope';
import type {DepthSnapshot} from './depth-video-clone-schema';
import type {Asset} from './assets';

type WanPricingModel={
  internalModelId?: string;
  modelName?: string;
  protocol?: string;
  capabilities?: Record<string,unknown>;
  billingUnit?: string;
};
type SourceInput={
  kind?: string;
  duration?: number;
  rollingPlan?: {segments: readonly unknown[]};
  depthSnapshot?: DepthSnapshot;
  sourceBillingSeconds?: number;
};
type SourceAsset=Pick<Asset,'id'|'type'>&Partial<Pick<Asset,'sha256'|'owner'|'size'>>;

type SecureWanConfig=Parameters<typeof isSecureSkillWan3Dashscope>[0];

/** Derive this flag only from an authenticated pool row. Never trust a model name alone. */
export function secureWanSourceBillingEnabled(config:SecureWanConfig){
  return isSecureSkillWan3Dashscope(config)
    && (config.api_protocol_config as {bills_input_video_seconds?:unknown}).bills_input_video_seconds===true;
}

/** Recheck the frozen, server-measured quantity before the provider dispatch.
 * The adapter continues to receive the requested output duration only. */
export function secureWanBillingSeconds(config:SecureWanConfig,output:number,hasSource:boolean,source:unknown){
  if(!secureWanSourceBillingEnabled(config)){
    if(source!==undefined)throw Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
    return output;
  }
  if(!Number.isInteger(output)||output<2||output>30)throw Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
  if(!hasSource&&source===undefined)return output;
  if(!hasSource||typeof source!=='number'||!Number.isInteger(source)||source<1||source>15||source+output>30)
    throw Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
  return output+source;
}

export function isWanInputMetered(model:WanPricingModel){
  if(model.billingUnit!=='output_second')return false;
  return model.capabilities?.billsInputVideoSeconds===true
    || model.protocol==='toapis_video'&&['wan3.0-video','wan3.0-video-prime'].includes(model.modelName||'')
    || ['toapis-wan3-0-video','toapis-wan3-0-video-prime'].includes(model.internalModelId||'');
}

// Read only packet timestamps from the video track. Container duration often
// includes a trailing AAC packet, which must not create an extra billable second.
export function packetDuration(text:string){
  const tb=text.match(/^#tb\s+0:\s*(\d+)\/(\d+)/m);
  if(!tb)throw Error('未取得原片视频时间基准，无法计费');
  let from=Infinity,to=-Infinity;
  for(const row of text.split(/\r?\n/)){
    if(!/^\s*0\s*,/.test(row))continue;
    const p=row.split(','),pts=Number(p[2]),length=Number(p[3]);
    if(!Number.isSafeInteger(pts)||!Number.isSafeInteger(length)||length<=0)throw Error('原片视频时间戳无效');
    from=Math.min(from,pts);
    to=Math.max(to,pts+length);
  }
  const duration=(to-from)*Number(tb[1])/Number(tb[2]);
  if(!Number.isFinite(duration)||duration<=0)throw Error('无法确定参考视频时长，请重新选择原片');
  return duration;
}

async function measureVideo(asset:SourceAsset){
  if(!asset.owner||!asset.sha256)throw Error('参考视频未就绪，完成上传或上一步生成后再报价');
  if(Number(asset.size)>100*1024*1024)throw Error('当前模型要求原片不超过 100 MB');
  const {depthOwnedBytes}=await import('./depth-video-preprocess');
  const {asset:checked}=await depthOwnedBytes(asset.owner,asset.id,asset.sha256);
  if(!['video/mp4','video/quicktime'].includes(checked.type)||checked.size>100*1024*1024)
    throw Error('当前模型需要 100 MB 以内的 MP4 或 MOV 原片');
  const {runFFmpeg}=await import('./media-tools');
  const binary={chunks:[] as Buffer[],limit:2*1024*1024};
  await runFFmpeg(['-hide_banner','-nostdin','-copyts','-protocol_whitelist','file,pipe','-i',
    path.join(runtimeDir(),'assets',checked.id),'-map','0:v:0','-an','-c:v','copy','-f','framecrc','pipe:1'],
    20000,4096,undefined,binary);
  return packetDuration(Buffer.concat(binary.chunks).toString('utf8'));
}

export function checkedVideoSeconds(seconds:number,output:number,happyWan=false){
  // A 24 fps source with an extra terminal frame (193 frames, 8.04167 s)
  // was settled as 8 input seconds by the provider. Do not bill a ninth second.
  const nearest=Math.round(seconds);
  const normalized=Math.abs(seconds-nearest)<=1/24+1e-6?nearest:seconds;
  if(happyWan){
    if(!Number.isFinite(normalized)||normalized<2||normalized>45||!Number.isInteger(output)||output<2||output>45)
      throw Error('HappyWan 原片与输出分别须为 2–45 秒，请检查原片或输出时长');
    return Math.ceil(normalized);
  }
  if(!Number.isFinite(normalized)||normalized<1||normalized>15)
    throw Error('当前模型要求参考视频为 1–15 秒，请先裁剪原片');
  const billed=Math.ceil(normalized);
  if(!Number.isInteger(output)||output<2||output+billed>30)
    throw Error('当前模型的原片与输出合计不能超过 30 秒，输出至少 2 秒');
  return billed;
}

async function checkHappyWanAudio(references:readonly SourceAsset[]){
  const audios=references.filter(asset=>asset.type.startsWith('audio/'));
  if(!audios.length)return;
  if(audios.length>3)throw Error('当前带货视频最多使用 3 段参考音频');
  let samples=0;
  for(const audio of audios){
    if(!['audio/mpeg','audio/wav','audio/x-wav'].includes(audio.type)||Number(audio.size)>15*1024*1024)
      throw Error('HappyWan 参考音频仅支持 15 MB 以内的 MP3 或 WAV');
    if(!audio.owner||!audio.sha256)throw Error('参考音频未就绪，请先完成上传或生成');
    const {depthOwnedBytes}=await import('./depth-video-preprocess');
    const {asset}=await depthOwnedBytes(audio.owner,audio.id,audio.sha256);
    if(asset.type!==audio.type||asset.size>15*1024*1024)throw Error('参考音频已变化或超过 15 MB，请重新选择');
    // Count decoded mono PCM samples, avoiding MP3 container padding and forged duration tags.
    // Decode up to one second past the maximum so a longer clip cannot look valid.
    const {runFFmpeg}=await import('./media-tools');
    const pcm={chunks:[] as Buffer[],limit:800_000};
    try{
      await runFFmpeg(['-hide_banner','-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe',
        '-f',audio.type==='audio/mpeg'?'mp3':'wav','-i',path.join(runtimeDir(),'assets',asset.id),
        '-map','0:a:0','-vn','-t','46','-ac','1','-ar','8000','-f','s16le','pipe:1'],15000,4096,undefined,pcm);
    }catch{throw Error('无法读取 HappyWan 参考音频，请确认是可播放的 MP3 或 WAV 文件');}
    const count=pcm.chunks.reduce((n,chunk)=>n+chunk.length,0)/2;
    samples+=count;
    if(count<2*8000||count>45*8000||samples>45*8000)
      throw Error('HappyWan 参考音频每段须为 2–45 秒，合计不能超过 45 秒');
  }
}

/** Only call with server-owned material or a verified prepared depth clip. */
export async function withVerifiedSourceSeconds<T extends SourceInput>(
  input:T,model:WanPricingModel,referenceAssets?:readonly SourceAsset[],depthOwner?:string,
):Promise<T & {sourceBillingSeconds?:number}>{
  if(input.sourceBillingSeconds!==undefined)throw Error('原片计费时长只能由服务端计算');
  if(input.kind!=='video'||!isWanInputMetered(model))return input;
  if(model.capabilities?.happyWanReference===true){
    const references=referenceAssets??input.depthSnapshot?.references?.map(ref=>({
      id:ref.id,type:ref.type,size:ref.bytes,sha256:ref.sha256,owner:depthOwner,
    }))??[];
    await checkHappyWanAudio(references);
  }
  const prepared=referenceAssets===undefined?input.depthSnapshot?.prepared:undefined;
  const sources=referenceAssets?.filter(a=>a.type.startsWith('video/'))||[];
  if(!prepared&&!sources.length)return input;
  if(sources.length>1||input.rollingPlan&&input.rollingPlan.segments.length>1)
    throw Error('当前渠道只支持一份原片和一段成片，请分开报价');
  let raw:number;
  if(prepared){
    const {range,clip}=prepared;
    if(range.start!==0||range.end!==input.duration||!Number.isInteger(range.end)
      ||!Number.isFinite(clip.durationSeconds)||Math.abs(clip.durationSeconds-range.end)>.12||clip.bytes>100*1024*1024)
      throw Error('原片片段和报价时长不一致，或已超过 100 MB，请重新准备原片');
    raw=range.end;
  }else raw=await measureVideo(sources[0]);
  return {...input,sourceBillingSeconds:checkedVideoSeconds(raw,Number(input.duration),model.capabilities?.happyWanReference===true)};
}
