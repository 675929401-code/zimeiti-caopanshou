import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { workspaceVideoEnabled } from "@/lib/server/workspace-video-envelope";
import { dispatchSpec } from "@/lib/provider-dispatch-queue";

const channels = new Map([
  ["token.secure-skill.com", "Secure Skill"],
  ["lconai.com", "智创"],
  ["gaorui.cc", "高睿"],
  ["toapis.com", "ToAPIs"],
  ["pro.nat6.net", "算力橙"],
]);
const headers = { "Cache-Control": "private, no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
const defaults = () => dispatchSpec({ memberId: "settings", provider: "relay", channel: "relay", model: "default" });

type Row = { host: string; vendor: number | null; channel: number | null; model: number | null;
  verified: number | null; revision: number; running: number; waiting: number };
async function settings(change: Record<string, unknown> | null) {
  try {
    const { data, error: rpcError } = await getSupabaseAdminClient().rpc(workspaceVideoEnabled() ? "workspace_video_admin_v1" : "provider_dispatch_admin_v1", { p_change: change })
      .abortSignal(AbortSignal.timeout(6000));
    if (data?.error === "STALE") return error("其他管理员已修改配置，请重新读取后再编辑。", 409);
    if (data?.error === "QUOTA") return error("超出了当前账号已核实的并发额度。", 422);
    if (data?.error === "INVALID") return error("并发参数无效。", 400);
    if (rpcError || !Array.isArray(data?.items)) throw new Error();
    const d = defaults();
    const items = (data.items as Row[]).filter(row => channels.has(row.host)).map(row => ({
      ...row, name: channels.get(row.host), vendor: row.vendor ?? d.vendorCap,
      channel: row.channel ?? d.channelCap, model: row.model ?? d.modelCap,
    }));
    return NextResponse.json({ items, global: d.globalCap, member: d.memberCap }, { headers });
  } catch {
    return error("未能确认并发设置，请重新读取并核对结果。", 503);
  }
}

export async function GET(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "models.view", { operation: "provider_concurrency_view" });
  if (!access.ok) return access.response;
  return settings(null);
}

export async function POST(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "models.manage", {
    operation: "provider_concurrency_change", requireStepUp: true,
  });
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null);
  if (!body || !channels.has(body.host) || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    return error("渠道或版本无效，请重新读取。", 400);
  }
  const { host, vendor, channel, model, revision } = body;
  if (![vendor, channel, model].every(n => Number.isSafeInteger(n) && n > 0 && n <= defaults().globalCap)
    || channel > vendor || model > channel) {
    return error("请按单模型、单线路、渠道总量、全站上限的顺序填写递增或相同的正整数。", 400);
  }
  return settings({ host, vendor, channel, model, revision, actor: access.actor.userId });
}
