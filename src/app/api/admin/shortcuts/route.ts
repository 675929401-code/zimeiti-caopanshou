import { NextRequest, NextResponse } from "next/server";
import { hasValidShortcutDestination, isListedShortcut, projectShortcutLayout, safeShortcutSvg, type ShortcutLayoutRow } from "@/lib/shortcut-layout";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const headers = { "Cache-Control": "private, no-store" };
const fields = "id,title,icon_svg,icon_color,link_type,link_value,sort_order,is_active";
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
type Client = ReturnType<typeof getSupabaseAdminClient>;

async function getList(client: Client) {
  const { data, error } = await client.from("shortcut_icons").select(fields);
  if (error) throw error;
  return projectShortcutLayout((data || []) as ShortcutLayoutRow[]);
}

function input(value: Record<string, unknown>, current?: ShortcutLayoutRow) {
  const title = typeof value.title === "string" ? value.title.trim() : current?.title;
  const svg = typeof value.icon_svg === "string" ? safeShortcutSvg(value.icon_svg) : current?.icon_svg;
  const color = typeof value.icon_color === "string" ? value.icon_color : current?.icon_color || "#7C5CFF";
  const mode = typeof value.link_type === "string" ? value.link_type : current?.link_type || "internal";
  const link = typeof value.link_value === "string" ? value.link_value.trim() : current?.link_value;
  if (!title || title.length > 50 || !svg || !/^#[0-9a-f]{6}$/iu.test(color) || !link || link.length > 500) return null;
  if (!hasValidShortcutDestination(mode, link) || !isListedShortcut({ title, link_value: link })) return null;
  return { title, icon_svg: svg, icon_color: color, link_type: mode, link_value: link,
    is_active: typeof value.is_active === "boolean" ? value.is_active : current?.is_active ?? true };
}

export async function GET(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "brand.settings.manage", { requireStepUp: true, operation: "brand_shortcuts_read" });
  if (!access.ok) return access.response;
  try {
    return NextResponse.json({ shortcuts: await getList(getSupabaseAdminClient()) }, { headers });
  } catch { return fail("快捷入口暂不可读取", 503); }
}

async function write(request: NextRequest, action: "create" | "update" | "delete" | "reorder") {
  const access = await authorizeAdminCapability(request, "brand.settings.manage", { requireStepUp: true, operation: "brand_shortcuts_" + action });
  if (!access.ok) return access.response;
  const body = action === "delete" ? { id: request.nextUrl.searchParams.get("id") } : await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("快捷入口请求无效", 400);
  try {
    const client = getSupabaseAdminClient();
    const current = await getList(client);
    const index = action === "create" ? -1 : current.findIndex(item => item.id === body.id);
    const item = current[index];
    if (action !== "create" && !item) return fail("快捷入口刚刚已变化，请重新读取", 409);
    let savedId: string | null = null;
    if (action === "reorder") {
      const target = body.direction === "up" ? index - 1 : body.direction === "down" ? index + 1 : -1;
      if (target < 0 || target >= current.length || current[target].id !== body.neighborId) return fail("快捷入口顺序已变化，请重新读取", 409);
      const ordered = [...current];
      [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
      const updatedAt = new Date().toISOString();
      const changed = ordered.map(({ builtIn: _builtIn, ...row }, position) =>
        ({ ...row, sort_order: position + 1, updated_at: updatedAt }));
      const { error } = await client.from("shortcut_icons").upsert(changed, { onConflict: "id" });
      if (error) throw error;
    } else if (action === "delete" && !item.builtIn) {
      const { error } = await client.from("shortcut_icons").delete().eq("id", item.id);
      if (error) throw error;
    } else {
      const config = input(action === "delete" ? { is_active: false } : body, item);
      if (!config) return fail("请核对标题、图标格式和链接", 400);
      if (item?.builtIn && (config.link_value !== item.link_value || config.link_type !== item.link_type)) {
        return fail("默认功能的目标地址固定，显示、图标和顺序可以修改", 400);
      }
      const row = { ...config, sort_order: item?.sort_order ?? (current.at(-1)?.sort_order || 0) + 1,
        updated_at: new Date().toISOString() };
      const result = item
        ? await client.from("shortcut_icons").upsert({ ...row, id: item.id }, { onConflict: "id" }).select("id").single()
        : await client.from("shortcut_icons").insert(row).select("id").single();
      if (result.error) throw result.error;
      savedId = result.data?.id || null;
    }
    return NextResponse.json({ success: true, savedId, shortcuts: await getList(client) }, { headers });
  } catch { return fail("操作结果暂不可确认，请重新读取快捷入口", 503); }
}

export const POST = (request: NextRequest) => write(request, "create");
export const PUT = (request: NextRequest) => write(request, "update");
export const DELETE = (request: NextRequest) => write(request, "delete");
export const PATCH = (request: NextRequest) => write(request, "reorder");
