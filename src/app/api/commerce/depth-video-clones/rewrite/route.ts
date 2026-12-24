import {requireIdentity,sameOrigin} from '@/commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '@/commerce/server/main-account-access';
import {json,errorResponse} from '@/commerce/server/http';
import {reviewSpokenCopy} from '@/commerce/server/commerce-spoken-copy';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){
  try{
    sameOrigin(request);
    const user=requireIdentity(request);
    if(Number(request.headers.get('content-length'))>32000)throw Error('请输入不超过 2000 字的口播。');
    const body=await request.json();
    if(body.action==='confirm'||body.action==='quote')await authorizeCurrentCommerceIdentity(user);
    return json({result:await reviewSpokenCopy(user.id,body)});
  }catch(error){return errorResponse(error);}
}
