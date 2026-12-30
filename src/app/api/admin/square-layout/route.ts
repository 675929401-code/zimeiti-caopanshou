import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { LayoutFailure, publishLayout, readLayoutAdmin } from "@/lib/server/square-layout-store";
import { layoutWriteSchema } from "@/lib/square-layout";

export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","Vary":"Authorization, Cookie"}});
function failed(e:unknown) {
  return e instanceof LayoutFailure?reply({error:e.message},e.status):reply({error:"无法核对广场配置，请重新读取。"},503);
}
export async function GET(request:NextRequest){
  const access=await authorizeAdminCapability(request,"agents.view",{operation:"square_layout_view",requireStepUp:false});
  if(!access.ok)return access.response;
  try { return reply((await readLayoutAdmin(getSupabaseAdminClient())).directory) }catch(e){return failed(e)}
}
export async function PUT(request:NextRequest){
  const access=await authorizeAdminCapability(request,"agents.manage",{operation:"square_layout_publish",requireStepUp:true});
  if(!access.ok)return access.response;
  try {
    const origin=request.headers.get("origin");
    if(request.headers.get("sec-fetch-site")==="cross-site" || (origin&&new URL(origin).host!==(request.headers.get("host")||request.nextUrl.host)))
      return reply({error:"请求来源无效。"},403);
    if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply({error:"请发送完整布局。"},415);
    const raw=await request.text();
    if(Buffer.byteLength(raw)>750000)return reply({error:"编排数据过大。"},413);
    let json:unknown;
    try{json=JSON.parse(raw)}catch{return reply({error:"无法解析布局。"},400)}
    const body=layoutWriteSchema.safeParse(json);
    if(!body.success)return reply({error:"布局无效，请检查名称和分组。"},400);
    const revision=await publishLayout(getSupabaseAdminClient(),access.actor.userId,body.data.expectedRevision,body.data.layout);
    return reply({revision});
  }catch(e){return failed(e)}
}
