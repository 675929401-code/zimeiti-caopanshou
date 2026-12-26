import path from 'node:path';
import type {NextRequest} from 'next/server';
import {authorizeCurrentApiUser} from '@/lib/current-api-user';
import {DIGITAL_HUMAN_UPLOAD_LIMITS} from '@/lib/digital-human-direct-upload';
import {requireIdentity,sameOrigin} from '@/commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '@/commerce/server/main-account-access';
import {assertAssetIntegrity,readAsset} from '@/commerce/server/assets';
import {get,runtimeDir} from '@/commerce/server/store';
import type {Job} from '@/commerce/server/jobs';
import {runFFmpeg} from '@/commerce/server/media-tools';
import {errorResponse,json} from '@/commerce/server/http';
import {finalizeLipWav,isOwnedLipSource,lipVoiceArgs} from '@/commerce/server/lip-source';

export const runtime='nodejs';
const extracting=new Set<string>();

export async function POST(request:NextRequest){
  const auth=await authorizeCurrentApiUser(request);
  if(!auth.ok)return auth.response;
  try{
    sameOrigin(request);
    const identity=requireIdentity(request);
    if(identity.mainUserId!==auth.user.userId)throw Error('FORBIDDEN');
    await authorizeCurrentCommerceIdentity(identity);
    const id=request.nextUrl.searchParams.get('assetId')||'';
    const missing=()=>json({error:'未找到可用的复刻成片，请从当前账号的已完成任务重新打开。'},404);
    if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(id))return missing();
    const asset=readAsset(id,identity.id);
    const receipt=asset?.jobId?get<Job>('jobs',asset.jobId,identity.id):undefined;
    if(!asset || asset.id!==id || !isOwnedLipSource(identity.id,asset,receipt))return missing();
    if(asset.type!=='video/mp4'||!asset.size||asset.size>DIGITAL_HUMAN_UPLOAD_LIMITS.video){
      return json({error:'请先在剪辑台导出不超过 100 MB 的 MP4，再上传到视频改口型。'},422);
    }
    if(extracting.has(identity.id))return json({error:'正在准备成片，请稍后重试。'},429);
    extracting.add(identity.id);
    try{
      const bytes=await assertAssetIntegrity(asset);
      const result=new FormData();
      result.append('video',new Blob([new Uint8Array(bytes)],{type:asset.type}),'复刻成片.mp4');
      result.append('sha256',asset.sha256);
      const output={limit:DIGITAL_HUMAN_UPLOAD_LIMITS.audio,chunks:[] as Buffer[]};
      try{
        await runFFmpeg(lipVoiceArgs(path.join(runtimeDir(),'assets',asset.id)),30000,16000,undefined,output);
        const wav=finalizeLipWav(Buffer.concat(output.chunks));
        result.append('audio',new Blob([new Uint8Array(wav)],{type:'audio/wav'}),'复刻原声.wav');
      }catch{
        // Muted clips and failed decodes can still be used with replacement audio.
        result.append('audioStatus','unavailable');
      }
      return new Response(result,{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
    }catch{return json({error:'成片文件无法读取，请从复刻任务重新打开。'},422);}
    finally{extracting.delete(identity.id);}
  }catch(error){
    if(error instanceof Error && (['UNAUTHORIZED','FORBIDDEN'].includes(error.message)||'code' in error && 'status' in error))return errorResponse(error);
    return json({error:'成片暂时无法读取，请稍后重试。'},503);
  }
}
