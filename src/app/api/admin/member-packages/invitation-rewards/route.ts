import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const columns = "revision,direct_registration_points,registration_points,activation_points";
export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage");
  if (!auth.ok) return auth.response;
  const { data, error } = await getSupabaseAdminClient().from("invitation_milestone_settings")
    .select(columns).eq("singleton", true).single();
  if (error) return NextResponse.json({ error: "邀请奖励设置暂时无法读取" }, { status: 503 });
  return NextResponse.json({ settings: data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage", { requireStepUp: true, operation: "invitation_milestone_rewards", auditAllowed: true });
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  const validPoints = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10000000;
  if (!body || !Number.isInteger(body.revision) || body.revision < 1 || body.revision >= 2147483647
    || !validPoints(body.registrationPoints) || !validPoints(body.activationPoints)
    || (body.directRegistrationPoints !== undefined && (!validPoints(body.directRegistrationPoints) || body.directRegistrationPoints === 0))) {
    return NextResponse.json({ error: "请填写有效的积分数" }, { status: 400 });
  }
  const { data, error } = await getSupabaseAdminClient().from("invitation_milestone_settings").update({
    registration_points: body.registrationPoints,
    activation_points: body.activationPoints,
    ...(body.directRegistrationPoints === undefined ? {} : { direct_registration_points: body.directRegistrationPoints }),
    revision: body.revision + 1,
    updated_by: auth.actor.userId,
    updated_at: new Date().toISOString(),
  }).eq("singleton", true).eq("revision", body.revision).select(columns).maybeSingle();
  if (error) return NextResponse.json({ error: "邀请奖励设置保存失败" }, { status: 503 });
  if (!data) return NextResponse.json({ error: "设置已更新，请重新读取后再保存" }, { status: 409 });
  return NextResponse.json({ settings: data });
}
