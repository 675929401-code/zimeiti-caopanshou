import { requireIdentity, sameOrigin } from '../../../../commerce/server/auth';
import { authorizeCurrentCommerceIdentity } from '../../../../commerce/server/main-account-access';
import {workspaceOwnerKey} from '../../../../commerce/components/commerce-agent/workspace-storage';
import {readCheckoutRequest,recoverCheckout} from '../../../../commerce/server/checkout-receipt';
import {publicJob} from '../../../../commerce/server/jobs';
import { createCommerceQuote, readCommerceQuote } from '../../../../commerce/server/quotes';
import { errorResponse, json } from '../../../../commerce/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function readOriginal(request:Request,owner:string,id:string,close=false){
  if(request.headers.get('x-commerce-owner-key')!==workspaceOwnerKey(owner))return json({error:'账号已变化，请先返回原账号核对。'},403);
  const record=recoverCheckout(owner,id,request.headers.get('x-commerce-request-id')||'',close);
  return json(record.state==='submitted'?{...record,job:publicJob(record.job)}:record);
}

export async function GET(request: Request) {
  try {
    const user = requireIdentity(request);
    const id = new URL(request.url).searchParams.get('id') || '';
    if(new URL(request.url).searchParams.get('recovery')==='1')return readOriginal(request,user.id,id);
    const quote = await readCommerceQuote(user.id, id);
    if (!quote) return json({ error: '报价不存在' }, 404);
    return json({ quote });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = requireIdentity(request);
    const params=new URL(request.url).searchParams;
    if(params.get('action')==='withdraw')return readOriginal(request,user.id,params.get('id')||'',true);
    const header=request.headers.get('x-commerce-checkout');
    if(header!==null&&request.headers.get('x-commerce-owner-key')!==workspaceOwnerKey(user.id))
      return json({error:'登录账号已变化，已停止报价。'},403);
    const checkout=header!==null?readCheckoutRequest(JSON.parse(header)):undefined;
    await authorizeCurrentCommerceIdentity(user);
    const estimateOnly = new URL(request.url).searchParams.get('estimate') === '1';
    const quote = await createCommerceQuote(user.id, await request.json(), {checkout}, { persist: !estimateOnly });
    return json({ quote }, estimateOnly ? 200 : 201);
  } catch (error) {
    return errorResponse(error);
  }
}
