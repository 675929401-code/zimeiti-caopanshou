import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '../../../../commerce/server/main-account-access';
import {conversationWorks,saveShot} from '../../../../commerce/server/conversation-works';
import {json,errorResponse} from '../../../../commerce/server/http';
import {workspaceOwnerKey} from '../../../../commerce/components/commerce-agent/workspace-storage';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
  try{
    const user=requireIdentity(request);
    const thread=new URL(request.url).searchParams.get('thread')||'';
    return json({ownerId:user.id,thread,rows:conversationWorks(user.id,thread)});
  }catch(e){return errorResponse(e);}
}
export async function POST(request:Request){
  try{
    sameOrigin(request);
    const user=requireIdentity(request);
    if(Number(request.headers.get('content-length'))>64000)throw Error('请仅提交要修改的镜头。');
    const data=await request.json();
    if(data?.ownerKey!==workspaceOwnerKey(user.id))throw Error('FORBIDDEN');
    await authorizeCurrentCommerceIdentity(user);
    return json({ownerId:user.id,change:saveShot(user.id,data)});
  }catch(e){return errorResponse(e);}
}
