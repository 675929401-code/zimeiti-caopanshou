import {importTikTok} from '@/commerce/server/tiktok-import';
import {sameOrigin,requireIdentity} from '@/commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '@/commerce/server/main-account-access';
import {advanceSocialVideo,quoteSocialVideo,socialHistory,socialCover,readSocialVideo} from '@/commerce/server/social-video';
import {errorResponse,json} from '@/commerce/server/http';
export const runtime='nodejs';
export const maxDuration=150;
export async function GET(req:Request){
 try{
  const user=requireIdentity(req);
  await authorizeCurrentCommerceIdentity(user);
  const id=new URL(req.url).searchParams.get('id');
  if(id===null)return json({jobs:socialHistory(user.id)});
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))return json({error:'作品解析单号无效'},400);
  const job=readSocialVideo(user.id,id);
  return job?json({job}):json({error:'未找到这条作品解析记录'},404);
 }catch(e){return errorResponse(e);}
}
export async function POST(req:Request){try{sameOrigin(req);const user=requireIdentity(req),account=await authorizeCurrentCommerceIdentity(user);const data=await req.json();
 if(data.action==='import-tiktok'){
  if(data.authorized!==true||typeof data.source!=='string'||!data.source.trim()||data.source.length>6500)
    return json({error:'请确认有权使用该视频并提供一个链接。'},400);
  try{return json({asset:await importTikTok(user.id,data.source)});}
  catch(e){
    const detail=e instanceof Error?e.message:'';
    return json({error:/^(请|分享链接|作品没有|该作品|每次请|未获取完整|无法识别此页面|视频没有)/u.test(detail)&&detail.length<100?
      detail:'未能读取可公开下载的完整视频，请检查链接或上传原片。'},422);
  }
 }
 if(data.action==='quote'&&typeof data.source==='string'&&data.source.length<=1500)return json({job:await quoteSocialVideo(user.id,data.source,data.skill==='multi-download')});
 if(data.action==='cover'&&typeof data.id==='string'&&/^[\da-f-]{36}$/.test(data.id))return json({asset:await socialCover(user.id,data.id)});
 if(['confirm','refresh'].includes(data.action)&&typeof data.id==='string'&&/^[\da-f-]{36}$/.test(data.id))return json({job:await advanceSocialVideo(user.id,account,data.id,data.action==='confirm')});
 return json({error:'作品解析操作无效'},400);
}catch(e){return errorResponse(e);}}
