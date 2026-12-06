import "server-only";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { VALID_THEMES } from "@/lib/themes";

export const safeId=(id:unknown):id is string=>typeof id==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
export const privateReply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store",Vary:"Cookie, Authorization"}});
export type ManagedSite={partner_id:string;partner_name:string;profile_id:string|null;brand_name:string|null;hostname:string|null};
export async function operatorSites(id:string):Promise<ManagedSite[]>{
  const db=getSupabaseAdminClient(),rows:ManagedSite[]=[];let offset=0;
  for(;;){const {data,error}=await db.rpc("white_label_operator_directory",{p_user:id}).order("partner_id").order("profile_id").range(offset,offset+499);
    if(error || !data)throw Error("代理账号归属暂不可读");if(!data.length)return rows;rows.push(...data);offset+=data.length;}
}
export async function programInfo(site:string) {
  const {data,error}=await getSupabaseAdminClient().from("white_label_site_programs")
    .select("revision,invite_required,theme").eq("profile_id",site).maybeSingle();
  if(error)throw Error("注册设置暂不可读");
  const policy = data ?? { revision: 0, invite_required: true, theme: null };
  return { policy: { ...policy, theme: VALID_THEMES.includes(policy.theme ?? "") ? policy.theme : null } };
}
export async function changeProgram(body:Record<string,unknown>,actor:string,platform:boolean) {
  const keys=["action","site","revision","required","theme"];
  if(Object.keys(body).some(k=>!keys.includes(k)) || body.action!=="save" || !safeId(body.site) ||
    !Number.isSafeInteger(body.revision) || typeof body.required!=="boolean" ||
    (body.theme!==null && (typeof body.theme!=="string" || !VALID_THEMES.includes(body.theme)))) {
    return privateReply({error:"注册或主题设置无效"},400);
  }
  const {data,error}=await getSupabaseAdminClient().rpc("save_white_label_registration_settings",{
    p_site:body.site,p_revision:body.revision,p_actor:actor,p_platform:platform,p_required:body.required,p_theme:body.theme
  });
  if(error?.message.includes("SCOPE_DENIED"))return privateReply({error:"该站点不在你的管理范围"},403);
  if(error?.message.includes("REVISION_CONFLICT"))return privateReply({error:"设置已变更，请刷新后重试。"},409);
  if(error)throw error;
  return privateReply({ok:true,revision:data});
}
