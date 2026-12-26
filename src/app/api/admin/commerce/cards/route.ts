import { NextRequest, NextResponse } from 'next/server';
import {saveCardDirectory} from '@/commerce/server/card-directory';
import { requireCommerceAdmin } from '@/lib/commerce-admin-auth';
import { bindDirectorPromptDraft, commerceAdminOverview, runCardContractTests, saveCardDraft } from '@/commerce/server/configuration-admin';
export const runtime='nodejs'; export const dynamic='force-dynamic';
export async function GET(request:NextRequest){const auth=await requireCommerceAdmin(request,{requiredPermissions:['agents.view'],operation:'commerce_card_view'});if('response'in auth)return auth.response;try{const data=await commerceAdminOverview();return NextResponse.json({ok:true,cards:data.cards,versions:data.cardVersions},{headers:{'Cache-Control':'no-store'}});}catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:'读取失败'},{status:503});}}
export async function POST(request:NextRequest){const auth=await requireCommerceAdmin(request,{mutation:true,requiredPermissions:['agents.manage'],stepUpPermissions:['agents.manage'],operation:'commerce_card_manage'});if('response'in auth)return auth.response;try{const body=await request.json();
if(body.action==='save-directory'){
  const directory=await saveCardDirectory(body,await commerceAdminOverview(),auth.actor.userId);
  return NextResponse.json({ok:true,directory},{headers:{'Cache-Control':'no-store'}});
}
if(body.action==='contract-test')return NextResponse.json({ok:true,...await runCardContractTests(auth.actor.userId,String(body.versionId||''),body.fillEmpty===true)});const version=body.action==='bind-director-prompt'?await bindDirectorPromptDraft(auth.actor.userId,String(body.cardVersionId||''),String(body.promptVersionId||'')):await saveCardDraft(auth.actor.userId,body.card||body);return NextResponse.json({ok:true,version},{status:201});}catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:'保存失败'},{status:400});}}
