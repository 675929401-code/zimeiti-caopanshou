import {requireIdentity,sameOrigin} from '@/commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '@/commerce/server/main-account-access';
import {errorResponse,json} from '@/commerce/server/http';
import {captionVersions,restoreCaptions,saveCaptions} from '@/commerce/server/caption-drafts';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
  try{
    const {id:ownerId}=requireIdentity(request);
    const query=new URL(request.url).searchParams;
    const id=query.get('id'),asset=query.get('assetId')||'';
    if(asset.length>80)throw Error('请核对音视频编号');
    return json({ownerId,...(id?restoreCaptions(ownerId,id,asset):{items:captionVersions(ownerId,asset)})});
  }catch(e){return errorResponse(e);}
}
export async function POST(request:Request){
  try{
    sameOrigin(request);
    const user=requireIdentity(request);
    await authorizeCurrentCommerceIdentity(user);
    if(Number(request.headers.get('content-length'))>2200000)throw Error('字幕文件过大');
    const body=await request.json();
    if(body.action!=='save'||body.ownerId!==user.id)throw Error('FORBIDDEN');
    return json({ownerId:user.id,...saveCaptions(user.id,body.draft)});
  }catch(e){return errorResponse(e);}
}
