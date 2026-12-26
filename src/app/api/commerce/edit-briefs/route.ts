import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '../../../../commerce/server/main-account-access';
import {errorResponse,json} from '../../../../commerce/server/http';
import {readEditBrief,recentMixBriefs,saveEditBrief} from '../../../../commerce/server/edit-briefs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 try{
  const user=requireIdentity(request);
  const id=new URL(request.url).searchParams.get('id');
  return json({ownerId:user.id,...(id?{draft:readEditBrief(user.id,id)}:{items:recentMixBriefs(user.id)})});
 }catch(e){return errorResponse(e);}
}
export async function POST(request:Request){
 try{
  sameOrigin(request);
  const user=requireIdentity(request);
  await authorizeCurrentCommerceIdentity(user);
  if(Number(request.headers.get('content-length'))>64000)throw Error('剪辑草稿过大');
  const body=await request.json();
  if(body.ownerKey!=='commerce-agent:owner:'+user.id+':v2')throw Error('FORBIDDEN');
  const draft=saveEditBrief(user.id,body.draft);
  return json({ownerId:user.id,id:draft.id});
 }catch(e){return errorResponse(e);}
}
