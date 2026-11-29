import {NextRequest} from "next/server";
import {authorizeAdminCapability,appendAdminGovernanceAudit} from "@/lib/server/admin-governance-authority";
import {getSupabaseAdminClient} from "@/storage/database/supabase-client";
import {privateReply,programInfo,changeProgram,safeId} from "@/lib/server/white-label-program";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
  const auth=await authorizeAdminCapability(req,"white_label.manage",{operation:"white_label_policy_read"});
  if(!auth.ok)return auth.response;const q=req.nextUrl.searchParams;
  try{
    if(q.has("partner")){
      const memberAccess=await authorizeAdminCapability(req,"members.view",{operation:"partner_operators_read"});if(!memberAccess.ok)return memberAccess.response;
      const {data,error}=await getSupabaseAdminClient().from("white_label_partner_operators").select("user_id,users(display_name,username)").eq("partner_id",q.get("partner"));
      if(error)throw error;return privateReply({operators:data});
    }
    const site=q.get("site");if(!safeId(site))return privateReply({error:"请选择站点"},400);
    return privateReply(await programInfo(site));
  }catch{return privateReply({error:"暂时无法读取活动或账号资料"},503);}
}
export async function POST(req:NextRequest){
  const auth=await authorizeAdminCapability(req,"white_label.manage",{requireStepUp:true,operation:"white_label_policy_write"});if(!auth.ok)return auth.response;
  try{
    const b=await req.json();let response;
    if(b.action==="revoke"){
      const access=await authorizeAdminCapability(req,"members.view",{requireStepUp:true,operation:"partner_operator_revoke"});if(!access.ok)return access.response;
      if(!safeId(b.partner) || !safeId(b.user))return privateReply({error:"账号无效"},400);
      const {error}=await getSupabaseAdminClient().from("white_label_partner_operators").delete().eq("partner_id",b.partner).eq("user_id",b.user);if(error)throw error;
      response=privateReply({ok:true});
    }else{

      response=await changeProgram(b,auth.actor.userId,true);
    }
    if(response.ok)await appendAdminGovernanceAudit({actorId:auth.actor.userId,actorLevel:auth.access.adminLevel,permissionKey:"white_label.manage",action:"white_label_program_"+b.action,
      resource:"white_label_program",request:req,result:"success",reasonCode:"WHITE_LABEL_PROGRAM_CHANGED",metadata:{profileId:b.site,partnerId:b.partner,userId:b.user}});
    return response;
  }catch{return privateReply({error:"操作失败，请刷新确认。"},503);}
}
