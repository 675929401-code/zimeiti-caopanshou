import "server-only";
import {NextResponse} from "next/server";
import { getAccountGovernanceInfo } from "@/lib/account-governance";
import { validDashboardRange } from "@/lib/operating-dashboard";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (data:unknown, status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store",Vary:"Cookie, Authorization"}});
type Row = {id:string;display_name:string;username:string;phone:string;email:string;member_status:string;created_at:string;profile_id:string;source_host:string};
const masked = (s:string) => (s || "").replace(/(1\d{2})\d{4}(\d{4})/g,"$1****$2");
export async function scopedReport(q:URLSearchParams,mode:"members"|"dashboard",partner:string|null,site:string|null,finance:boolean){
    const search=(q.get("q") || "").trim();
    const page = Number(q.get("page") || 1);
    if ((partner !== null && !uuid.test(partner)) || (site !== null && !uuid.test(site)) || search.length>100 ||
        !Number.isSafeInteger(page) || page<1 || page>1000000) return reply({error:"筛选条件无效"},400);
    const start=q.get("start") || "", end=q.get("end") || "";
    const hasRange=Boolean(start || end);
    if ((mode==="dashboard" || hasRange) && !validDashboardRange(start,end)) return reply({error:"请选择有效日期范围（最多 366 天）"},400);
    const db=getSupabaseAdminClient();
    const ids:string[]=[];
    const rows=[];
    let count=0, offset=0;
    for (;;) {
      let query=db.rpc("white_label_member_roster",{p_partner:partner,p_site:site,p_search:mode==="members" ? search : ""});
      if (mode==="members" && hasRange) {
        query=query.gte("created_at",start+"T00:00:00+08:00").lt("created_at",new Date(Date.parse(end+"T00:00:00+08:00")+86400000).toISOString());
      }
      const {data,error}=await query.order("created_at",{ascending:false}).order("id").range(offset,offset+499);
      if (error || !data) throw Error("roster");
      if (!data.length) break;
      offset += data.length;
      for (const row of data as Row[]) {
        if (getAccountGovernanceInfo(row).isFixture) continue;
        if (mode==="dashboard") ids.push(row.id);
        if (mode==="members" && count >= (page-1)*10 && count<page*10) rows.push({
          id:row.id,name:masked(row.display_name || row.username),phone:masked(row.phone),status:row.member_status,
          createdAt:row.created_at,site:row.profile_id,hostname:row.source_host,
        });
        count++;
      }
    }
    if (mode==="members") return reply({rows,total:count,page});
    const {data,error}=await db.rpc("admin_operating_dashboard",{p_members:ids,p_start:start,p_end:end,p_finance:finance});
    if (error || !data) throw Error("dashboard");
    return reply(data);
}
