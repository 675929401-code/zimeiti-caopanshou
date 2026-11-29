import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { scopedReport } from "@/lib/server/white-label-report";
import { canViewAdminMemberBilling } from "@/lib/admin-member-data-boundary";
import { authorizeAdminCapability, appendAdminGovernanceAudit, readAdminStepUpSnapshot } from "@/lib/server/admin-governance-authority";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (data:unknown, status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store",Vary:"Cookie, Authorization"}});
async function directory() {
  const db = getSupabaseAdminClient();
  const partners: Record<string,unknown>[] = [], links: Record<string,unknown>[] = [];
  for (const table of ["white_label_partners","white_label_partner_sites"]) {
    const isPartner = table === "white_label_partners";
    const key = isPartner ? "id" : "profile_id";
    let cursor = "";
    for (;;) {
      let q = db.from(table).select(isPartner ? "id,name,contact,phone,note,revision" : "profile_id,partner_id").order(key).limit(500);
      if (cursor) q = q.gt(key,cursor);
      const {data,error} = await q;
      if (error || !data) throw Error("directory");
      if (!data.length) break;
      (isPartner ? partners : links).push(...data);
      cursor = data[data.length-1][key];
    }
  }
  return {partners,links};
}

export async function GET(request:NextRequest) {
  const auth = await authorizeAdminCapability(request,"white_label.manage",{operation:"white_label_operations_read"});
  if (!auth.ok) return auth.response;
  const q = request.nextUrl.searchParams;
  const mode = q.get("mode") || "directory";
  try {
    if (mode === "directory") return reply(await directory());
    if (mode !== "members" && mode !== "dashboard") return reply({error:"无效的页面"},400);
    const members = await authorizeAdminCapability(request,"members.view",{operation:"white_label_member_read"});
    if (!members.ok) return members.response;
    const finance=mode==="dashboard" && q.get("finance")==="1" && canViewAdminMemberBilling(members.access) &&
      (await readAdminStepUpSnapshot(request,members.actor.userId,"billing.view")).status==="ready";
    return await scopedReport(q,mode,q.get("partner"),q.get("site"),finance);
  } catch { return reply({error:"暂时无法读取贴牌数据，请重新读取。"},503); }
}

export async function POST(request:NextRequest) {
  const auth=await authorizeAdminCapability(request,"white_label.manage",{requireStepUp:true,operation:"white_label_partner_write"});
  if (!auth.ok) return auth.response;
  const db=getSupabaseAdminClient();
  try {
    const body=await request.json();
    const id=body.id;
    if (!uuid.test(id || "")) return reply({error:"代理商编号无效"},400);
    if (body.action==="link") {
      for(const capability of ["members.view","billing.view"] as const){const access=await authorizeAdminCapability(request,capability,{requireStepUp:true,operation:"partner_site_report_grant"});if(!access.ok)return access.response;}
      if (!uuid.test(body.site || "")) return reply({error:"请选择客户站点"},400);
      const {error}=await db.from("white_label_partner_sites").insert({partner_id:id,profile_id:body.site});
      if (error) {
        if (error.code==="23505") return reply({error:"该站点已有归属，请刷新后确认。"},409);
        throw error;
      }
    } else if (body.action==="save") {
      const fields={name:body.name,contact:body.contact,phone:body.phone,note:body.note};
      if (Object.entries(fields).some(([k,v])=>typeof v!=="string" || v.length>({name:120,contact:80,phone:60,note:500}[k] ?? 0)) ||
          !fields.name.trim() || !Number.isSafeInteger(body.revision) || body.revision<0) return reply({error:"请检查代理商名称和资料长度"},400);
      fields.name=fields.name.trim();
      if (body.account || body.revision===0) {
        const access=await authorizeAdminCapability(request,"members.view",{requireStepUp:true,operation:"bind_partner_member"});
        if(!access.ok)return access.response;
        const billing=await authorizeAdminCapability(request,"billing.view",{requireStepUp:true,operation:"delegate_partner_financial_reports"});
        if(!billing.ok)return billing.response;
      }
      const {error}=await db.rpc("white_label_save_bound_partner",{p_id:id,p_revision:body.revision,p_name:fields.name,p_contact:fields.contact,p_phone:fields.phone,p_note:fields.note,p_account:String(body.account || "").trim()});
      if(error){if(error.code==="23505" || error.message.includes("REVISION_CONFLICT"))return reply({error:"名称重复或档案已更新，请刷新后核对。"},409);
        if(error.message.includes("MEMBER_ACCOUNT"))return reply({error:"请输入唯一匹配的已注册学员账号、手机号或邮箱。"},400);throw error;}
    } else return reply({error:"不支持的操作"},400);
    await appendAdminGovernanceAudit({actorId:auth.actor.userId,actorLevel:auth.access.adminLevel,permissionKey:"white_label.manage",
      action:"white_label_partner_"+body.action,result:"success",reasonCode:"WHITE_LABEL_PARTNER_SAVED",resource:"white_label_partner",request,
      requestKey:randomUUID(),metadata:{partnerId:id,profileId:body.action==="link"?body.site:null}});
    return reply({ok:true,id});
  } catch {return reply({error:"保存失败，请重新读取代理商档案后再试。"},503);}
}
