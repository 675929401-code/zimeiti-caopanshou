import {NextRequest} from 'next/server';
import {authorizeAdminCapability} from '@/lib/server/admin-governance-authority';
import {privateReply,safeId} from '@/lib/server/white-label-program';
import {rebateStatement} from '@/lib/server/white-label-rebates';
import {getSupabaseAdminClient} from '@/storage/database/supabase-client';

export const dynamic='force-dynamic';

async function access(request:NextRequest,write:boolean) {
  const branding=await authorizeAdminCapability(request,'white_label.manage',{operation:'partner_rebates'});
  if(!branding.ok)return branding;
  return authorizeAdminCapability(request,write?'wallet.adjust':'billing.view',{requireStepUp:true,operation:write?'partner_rebate_change':'partner_rebate_read'});
}

export async function GET(request:NextRequest) {
  const auth=await access(request,false);
  if(!auth.ok)return auth.response;
  try{return await rebateStatement(request.nextUrl.searchParams);}
  catch{return privateReply({error:'返点账单读取失败，请重试。'},503);}
}

export async function POST(request:NextRequest) {
  const auth=await access(request,true);
  if(!auth.ok)return auth.response;
  const b=await request.json().catch(()=>null);
  if(!b || !safeId(b.partner))return privateReply({error:'请选择代理商。'},400);
  const db=getSupabaseAdminClient();
  const args={p_partner:b.partner,p_actor:auth.actor.userId};
  let result;
  if(b.action==='rate' && Number.isSafeInteger(b.version) && b.version>=0 && Number.isSafeInteger(b.rateBps) && b.rateBps>=0 && b.rateBps<=10000) {
    result=await db.rpc('white_label_rebate_rate',{...args,p_version:b.version,p_bps:b.rateBps});
  } else if(b.action==='settle' && typeof b.amount==='string' && /^\d{1,12}(?:\.\d{1,2})?$/.test(b.amount) && Number(b.amount)>0
    && typeof b.receipt==='string' && b.receipt.trim().length>=4 && b.receipt.trim().length<=100) {
    result=await db.rpc('white_label_settle_rebate',{...args,p_amount:b.amount,p_receipt:b.receipt.trim()});
  } else return privateReply({error:'请核对比例、金额或付款流水号。'},400);
  if(result.error) {
    const message=result.error.message;
    if(message.includes('INSUFFICIENT_REBATE'))return privateReply({error:'登记金额超过当前待结算余额。'},409);
    if(message.includes('RATE_CHANGED'))return privateReply({error:'比例已被修改，请刷新账单后再保存。'},409);
    if(message.includes('RECEIPT_TAKEN') || result.error.code==='23505')return privateReply({error:'该付款流水号已用于其他结算。'},409);
    if(message.includes('PARTNER_MISSING'))return privateReply({error:'代理商不存在。'},404);
    return privateReply({error:'操作失败，请重新读取账单。'},503);
  }
  return privateReply({ok:true});
}
