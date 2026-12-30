import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { visibleAdminAgentRows } from "@/lib/admin-agent-catalog-visibility";
import { displayCategory } from "@/lib/business-ip/catalog";
import { initialSquareLayout, singleLevelSquareLayout, isBusinessEntry, projectSquareLayout, squareCardName, type SquareLayout } from "@/lib/square-agent-catalog";
import { layoutError, layoutSchema, retainUnavailable, type LayoutDirectory, type SquareCard } from "@/lib/square-layout";
import { squareBlurbs } from "@/components/square-card-copy";

export const SQUARE_LAYOUT_KEY = "square_business_layout_v1";
const storedSchema = z.object({
  revision:z.number().int().positive(),layout:layoutSchema,previous:layoutSchema.nullable(),
  changedBy:z.string(),changedAt:z.string(),
}).strict();
export class LayoutFailure extends Error {
  constructor(message:string,readonly status=503){super(message)}
}
export async function readLayoutRow(db:SupabaseClient) {
  const {data,error}=await db.from("platform_settings").select("setting_value,updated_at")
    .eq("setting_key",SQUARE_LAYOUT_KEY).maybeSingle();
  if(error) throw new LayoutFailure("广场配置读取失败，请重试。");
  if(!data) return null;
  try{
    const saved=storedSchema.parse(JSON.parse(data.setting_value));
    if(!Number.isFinite(Date.parse(data.updated_at))) throw Error();
    return {saved,stamp:String(data.updated_at)};
  } catch {throw new LayoutFailure("广场配置校验失败，已阻止覆盖。")}
}
async function readCards(db:SupabaseClient) {
  const [rows,categories]=await Promise.all([
    db.from("agents").select("id,name,description,category,user_access,is_active").is("deleted_at",null)
      .order("sort_order",{ascending:true}).order("id",{ascending:true}),
    db.from("categories").select("name,visibility,is_active,independent_member_access"),
  ]);
  if(rows.error || categories.error || !rows.data || !categories.data) throw new LayoutFailure("读取卡片目录失败。");
  const raw=categories.data.filter(c=>!c.independent_member_access);
  const allowed=visibleAdminAgentRows(rows.data,raw,false).filter(a=>a.id!=="__free_chat__" && isBusinessEntry(displayCategory(a)));
  const entries=allowed.map(a=>({id:a.id,categoryKey:displayCategory(a)}));
  const cards:SquareCard[]=allowed.map(a=>({
    id:a.id,name:squareCardName(a.id,a.name),original:a.name,
    description:squareBlurbs(a.name,a.description||"")[0],active:!!a.is_active,
    preview:a.user_access==="view_only" || raw.some(c=>c.name===a.category && c.visibility==="view_only"),
  }));
  return {cards,entries};
}
export async function readLayoutAdmin(db:SupabaseClient) {
  const [row,{cards,entries}]=await Promise.all([readLayoutRow(db),readCards(db)]);
  const ids=new Set(cards.map(c=>c.id));
  const layout=row?projectSquareLayout(singleLevelSquareLayout(row.saved.layout),ids,true):initialSquareLayout(entries);
  const previous=row?.saved.previous ? projectSquareLayout(singleLevelSquareLayout(row.saved.previous),ids,true) : null;
  const directory:LayoutDirectory={cards,layout,previous,revision:row?.saved.revision??0,changedAt:row?.saved.changedAt??null};
  return {row,directory,ids};
}
export async function publishLayout(db:SupabaseClient, actor:string, expected:number, next:SquareLayout) {
  const {row,directory,ids}=await readLayoutAdmin(db);
  const conflict=()=>new LayoutFailure("其他管理员已保存新版本。草稿已保留，请核对后重新读取。",409);
  if(directory.revision!==expected) throw conflict();
  const problem=layoutError(next,ids);
  if(problem) throw new LayoutFailure(problem,422);
  const timestamp=new Date(Math.max(Date.now(),row ? Date.parse(row.stamp)+1 : 0)).toISOString();
  const record=storedSchema.parse({
    revision:expected+1,changedAt:timestamp,changedBy:actor,
    layout:retainUnavailable(next,row?singleLevelSquareLayout(row.saved.layout):undefined,ids),
    previous:row?.saved.layout??directory.layout,
  });
  const fields={setting_value:JSON.stringify(record),updated_at:timestamp};
  if(Buffer.byteLength(fields.setting_value)>1500000) throw new LayoutFailure("编排内容过多，请减少重复引用。",413);
  const result=row
    ?await db.from("platform_settings").update(fields).eq("setting_key",SQUARE_LAYOUT_KEY).eq("updated_at",row.stamp).select("setting_value").maybeSingle()
    :await db.from("platform_settings").insert({...fields,setting_key:SQUARE_LAYOUT_KEY}).select("setting_value").maybeSingle();
  if(result.error?.code==="23505" || (!result.error&&!result.data)) throw conflict();
  if(result.error || result.data?.setting_value!==fields.setting_value) throw new LayoutFailure("保存结果未确认，请重新读取。");
  const after=await readLayoutRow(db);
  if(!after || JSON.stringify(after.saved)!==fields.setting_value) throw new LayoutFailure("重新读取的布局不一致，请核对当前版本。",409);
  return record.revision;
}
