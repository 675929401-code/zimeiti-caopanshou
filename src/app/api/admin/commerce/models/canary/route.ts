import { NextRequest, NextResponse } from 'next/server';
import { requireCommerceAdmin } from '@/lib/commerce-admin-auth';
import { ensureSessionForMainUser } from '@/commerce/server/auth';
import { createModelCanaryQuote, confirmModelCanaryQuote, invalidateModelCanaryEvidence, registerModelCanaryEvidence } from '@/commerce/server/model-canary';
import { job, publicJob, refreshJob } from '@/commerce/server/jobs';
import { originalCanary, recentDepthCanary } from '@/commerce/server/model-canary-recovery';

export const runtime='nodejs';export const dynamic='force-dynamic';
async function context(request:NextRequest,mutation=false){const auth=await requireCommerceAdmin(request,{mutation,requiredPermissions:['models.manage'],stepUpPermissions:['models.manage'],operation:'commerce_model_canary'});if('response'in auth)return auth;const owner=await ensureSessionForMainUser({userId:auth.actor.userId,username:String(auth.actor.username||'主站管理员'),role:'admin'});return {auth,owner};}
export async function GET(request:NextRequest){
  const ctx=await context(request);
  if('response' in ctx)return ctx.response;
  const params=request.nextUrl.searchParams;
  const headers={'Cache-Control':'no-store'};
  try{
    if(params.has('quoteId') || params.get('recover')==='depth'){
      const value=params.has('quoteId')
        ? originalCanary(ctx.auth.actor.userId,ctx.owner.id,params.get('quoteId')||'')
        : recentDepthCanary(ctx.auth.actor.userId,ctx.owner.id);
      return NextResponse.json({ok:true,job:value?publicJob(value):null},{headers});
    }
    const id=params.get('jobId')||'';
    const original=job(id,ctx.owner.id);
    if(!original || original.input.purpose!=='commerce-canary' ||
       originalCanary(ctx.auth.actor.userId,ctx.owner.id,original.input.requestId)?.id!==id)
      throw Error('找不到本账号的验收任务');
    await refreshJob(id,ctx.owner.id);
    const value=job(id,ctx.owner.id);
    if(!value)throw Error('验收任务不存在');
    return NextResponse.json({ok:true,job:publicJob(value)},{headers});
  }catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:'读取验收任务失败'},{status:404,headers});}
}
export async function POST(request:NextRequest){const ctx=await context(request,true);if('response'in ctx)return ctx.response;try{const body=await request.json();const action=String(body.action||'');if(action==='quote')return NextResponse.json({ok:true,quote:await createModelCanaryQuote(ctx.auth.actor.userId,ctx.owner.id,body)},{status:201});if(action==='confirm'){const value=await confirmModelCanaryQuote(ctx.auth.actor.userId,ctx.owner.id,String(body.quoteId||''),String(body.inputFingerprint||''));return NextResponse.json({ok:true,quote:value.quote,job:publicJob(value.job)});}if(action==='register')return NextResponse.json({ok:true,evidence:await registerModelCanaryEvidence(ctx.auth.actor.userId,ctx.owner.id,String(body.jobId||''))});if(action==='invalidate')return NextResponse.json({ok:true,evidence:await invalidateModelCanaryEvidence(ctx.auth.actor.userId,ctx.owner.id,String(body.jobId||''),String(body.reason||''))});throw Error('canary 操作无效');}catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:'canary 操作失败'},{status:409});}}
