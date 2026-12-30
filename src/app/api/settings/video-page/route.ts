import { memberDirectoryResponse } from "@/lib/server/member-directory-response";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { readVideoPageAppearance } from "@/lib/video-page-appearance";

export const dynamic = "force-dynamic";
const key = "video_page_config";
const headers = { "Cache-Control": "no-store" };

function snapshot(raw: string | null) {
  let stored: unknown = null;
  if (raw !== null) {
    try { stored = JSON.parse(raw); } catch { /* Legacy invalid values use page defaults. */ }
  }
  const revision = raw === null ? "default" : createHash("sha256").update(raw).digest("hex");
  return { stored, revision, config: readVideoPageAppearance(stored) };
}

export async function GET(request: NextRequest) {
  const { data, error } = await getSupabaseAdminClient().from("platform_settings")
    .select("setting_value").eq("setting_key", key).maybeSingle();
  if (error) return NextResponse.json({ error: "视频页面设置暂时无法读取" }, { status: 503, headers });
  const { config, revision } = snapshot(data?.setting_value ?? null);
  return memberDirectoryResponse(request, { config, revision });
}

export async function PUT(request: NextRequest) {
  const authorization = await authorizeAdminCapability(request, "brand.settings.manage", {
    operation: "brand_video_page_settings_write", requireStepUp: true,
  });
  if (!authorization.ok) return authorization.response;
  const input = await request.json().catch(() => null);
  if (typeof input?.expectedRevision !== "string") {
    return NextResponse.json({ error: "请先读取当前页面设置" }, { status: 400, headers });
  }
  let config;
  try { config = readVideoPageAppearance(input.config, true); }
  catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : "无效的页面配置" }, { status: 400, headers });
  }
  const table = () => getSupabaseAdminClient().from("platform_settings");
  const { data, error } = await table().select("setting_value").eq("setting_key", key).maybeSingle();
  if (error) return NextResponse.json({ error: "无法读取当前页面设置" }, { status: 503, headers });
  const current = snapshot(data?.setting_value ?? null);
  const conflict = () => NextResponse.json({ error: "另一处已修改页面设置，请重新读取后再保存" }, { status: 409, headers });
  if (input.expectedRevision !== current.revision) return conflict();
  const legacy = current.stored && typeof current.stored === "object" && !Array.isArray(current.stored) ? current.stored : {};
  const values = { setting_value: JSON.stringify({ ...legacy, ...config }), updated_at: new Date().toISOString() };
  const result = data
    ? await (data.setting_value === null
      ? table().update(values).eq("setting_key", key).is("setting_value", null)
      : table().update(values).eq("setting_key", key).eq("setting_value", data.setting_value)).select("setting_value").maybeSingle()
    : await table().insert({ setting_key: key, ...values }).select("setting_value").single();
  if (result.error?.code === "23505" || (!result.error && !result.data)) return conflict();
  if (result.error) return NextResponse.json({ error: "视频页面设置暂时无法保存" }, { status: 503, headers });
  const saved = snapshot(result.data.setting_value);
  return NextResponse.json({ success: true, config: saved.config, revision: saved.revision }, { headers });
}
