import { invalidateBotsCache } from "@/lib/bots-cache";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { GET as readAuthorizedAgents } from "@/app/api/bots/route";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { projectSquareLayout, singleLevelSquareLayout } from "@/lib/square-agent-catalog";
import { readLayoutRow } from "@/lib/server/square-layout-store";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","Vary":"Authorization, Cookie"};
// The newest timestamp alone misses removals and edits to category visibility.
// Coalesce concurrent watches. Only the opaque change token is shared. Layouts
// and each viewer's authorized cards are still resolved for that request.
type Database = ReturnType<typeof getSupabaseAdminClient>;
const watches = new WeakMap<Database, { stamp?: string; until: number; pending?: Promise<string> }>();
async function readSquareStamp(db: Database) {
  const watch = watches.get(db) ?? { until: 0 };
  if (watch.pending) return watch.pending;
  if (watch.stamp && watch.until > Date.now()) return watch.stamp;
  watches.set(db, watch);
  watch.pending = (async () => {
    const [agents, categories] = await Promise.all([
      db.from("agents").select("id,updated_at,is_active,category,sort_order,user_access")
        .is("deleted_at", null).order("id"),
      db.from("categories").select("id,name,visibility,is_active,independent_member_access").order("id"),
    ]);
    if (agents.error || categories.error || !agents.data || !categories.data) throw Error("SQUARE_WATCH_FAILED");
    const stamp = createHash("sha256").update(JSON.stringify([agents.data, categories.data])).digest("base64url");
    if (watch.stamp && watch.stamp !== stamp) invalidateBotsCache();
    watch.stamp = stamp;
    watch.until = Date.now() + 2_000;
    return stamp;
  })();
  try { return await watch.pending; } finally { watch.pending = undefined; }
}
export async function GET(request:NextRequest) {
  try {
    const db=getSupabaseAdminClient();
    const params=request.nextUrl.searchParams;
    const [row,stamp] = await Promise.all([
      readLayoutRow(db), params.has("watch") ? readSquareStamp(db) : undefined,
    ]);
    const revision=row?.saved.revision??0;
    if(params.get("known")===String(revision)&&(!stamp||params.get("stamp")===stamp))return new Response(null,{status:204,headers});
    if(!row)return NextResponse.json({revision,stamp,layout:null},{headers});
    // The live member directory is authoritative. Never send a raw admin layout, audit data or an old snapshot.
    const url=new URL("/api/bots?shape=agents",request.url);
    const forwarded=new Headers(request.headers);
    forwarded.delete("if-none-match");
    const response=await readAuthorizedAgents(new NextRequest(url,{headers:forwarded}));
    if(!response.ok)throw Error();
    const data=await response.json() as {agents:{id:string}[];previews?:{id:string}[]};
    const ids=new Set([...data.agents,...(data.previews??[])].filter(a=>row.saved.layout.order.includes(a.id)).map(a=>a.id));
    const layout=projectSquareLayout(singleLevelSquareLayout(row.saved.layout),ids);
    return NextResponse.json({revision,stamp,layout},{headers});
  }catch {return NextResponse.json({error:"广场布局读取失败"},{status:503,headers})}
}
