import {rebateStatement} from '@/lib/server/white-label-rebates';
import {NextRequest} from "next/server";
import {authorizeToken,getTokenFromHeaders} from "@/lib/auth";
import {changeProgram,operatorSites,privateReply,programInfo,safeId} from "@/lib/server/white-label-program";
import {scopedReport} from "@/lib/server/white-label-report";
import {getSupabaseAdminClient} from "@/storage/database/supabase-client";
import {appendAdminGovernanceAudit} from "@/lib/server/admin-governance-authority";
export const dynamic="force-dynamic";
async function account(req:NextRequest){
  const token=getTokenFromHeaders(req.headers);
  if(!token)return null;
  const a=await authorizeToken(token);
  return a.ok && a.actor.role==="student"?a.actor.userId:null;
}
export async function GET(req:NextRequest){
  try{
    const id=await account(req);if(!id)return req.nextUrl.searchParams.get("mode")==="entry"?privateReply({enabled:false}):privateReply({error:"请使用已绑定的会员账号登录"},403);
    const rows=await operatorSites(id),q=req.nextUrl.searchParams,mode=q.get("mode") || "directory";
    if(mode==="entry")return privateReply({enabled:rows.length>0});
    if(!rows.length)return privateReply({error:"此账号未获代理工作台权限"},403);
    if(mode==="directory")return privateReply({rows});
    const partner=q.get("partner"),site=q.get("site");
    if(!safeId(partner) || !rows.some(r=>r.partner_id===partner && (site===null || r.profile_id===site)))return privateReply({error:"不在当前账号的管理范围"},403);
    if(mode==="rebates")return await rebateStatement(q);
    if(mode==="program" && site)return privateReply(await programInfo(site));
    if(mode==="members" || mode==="dashboard")return await scopedReport(q,mode,partner,site,mode==="dashboard");
    return privateReply({error:"无效的页面"},400);
  }catch{return privateReply({error:"代理数据暂不可读取，请重试。"},503);}
}
export async function POST(req:NextRequest){
  try{
    const id=await account(req);if(!id)return privateReply({error:"请先登录"},403);
    const b=await req.json();const binding=(await operatorSites(id)).find(s=>s.profile_id===b.site);
    if(!safeId(b.site) || !binding)return privateReply({error:"没有该站点的管理权限"},403);
    if(b.action==="invitation"){
      const db=getSupabaseAdminClient();const host=binding.hostname;
      const published=host && await db.rpc("read_published_white_label_site",{p_hostname:host});
      if(!host || !published || published.error || !published.data)return privateReply({error:"请平台先发布并启用该域名。"},409);
      const issue=await db.rpc("create_one_time_invitation_code",{p_user_id:id});if(issue.error)throw issue.error;
      if(!issue.data?.ok)return privateReply({error:"当前会员资格或本月邀请额度不允许生成新码。"},409);
      const code=issue.data.code?.code;if(!/^[A-Z0-9]{8}$/.test(code || ""))throw Error("邀请码读回失败");
      return privateReply({ok:true,link:"https://"+host+"/?invite="+encodeURIComponent(code)});
    }
    const result=await changeProgram(b,id,false);
    if(result.ok)await appendAdminGovernanceAudit({actorId:id,action:"partner_site_"+b.action,result:"success",reasonCode:"PARTNER_SITE_PROGRAM_CHANGE",resource:"white_label_program",request:req,metadata:{profileId:b.site}});
    return result;
  }catch{return privateReply({error:"未能保存，请刷新确认。"},503);}
}
