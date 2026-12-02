import { NextRequest, NextResponse } from "next/server";

import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage");
  if (!auth.ok) return auth.response;

  try {
    const database = getSupabaseAdminClient();
    const [settings, recentRuns, duplicates, unverified] = await Promise.all([
      database.from("member_package_automation_settings")
        .select("enabled,profile_key,revision").eq("automation_key", "invited_registration_welcome").maybeSingle(),
      database.from("member_package_automation_runs")
        .select("status", { count: "exact" }).order("created_at", { ascending: false }).limit(20),
      database.from("registration_reward_outcomes").select("user_id", { count: "exact", head: true }).eq("state", "same_ip"),
      database.from("registration_reward_outcomes").select("user_id", { count: "exact", head: true }).eq("state", "unverified_ip"),
    ]);
    if (settings.error || !settings.data || recentRuns.error) throw new Error("PACKAGE_AUTOMATION_UNAVAILABLE");

    const setting = settings.data;
    const { data: template, error } = await database.from("member_permission_profiles")
      .select("version,name,duration_days,credits,cash_amount")
      .eq("profile_key", setting.profile_key)
      .eq("is_active", true).eq("is_selectable", true)
      .eq("membership_status", "trial").gt("duration_days", 0)
      .order("version", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;

    const runs = (recentRuns.data || []) as Array<{ status: string }>;
    return NextResponse.json({
      automation: {
        enabled: setting.enabled === true,
        revision: setting.revision,
        profileKey: setting.profile_key,
        profileVersion: template?.version ?? null,
        packageName: template?.name ?? "",
        durationDays: Number(template?.duration_days || 0),
        credits: Number(template?.credits || 0),
        cashAmount: Number(template?.cash_amount || 0),
      },
      recentRuns: {
        duplicateIP: duplicates.error ? null : duplicates.count,
        unverifiedIP: unverified.error ? null : unverified.count,
        total: recentRuns.count ?? 0,
        sampleSize: runs.length,
        sent: runs.filter(item => item.status === "sent").length,
        failed: runs.filter(item => item.status === "failed").length,
      },
    }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    console.error("Member package automation read failed:", error);
    return NextResponse.json({ error: "暂时无法读取新人体验包发放设置，请重试。" }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage", {
    requireStepUp: true, operation: "registration_welcome_automation", auditAllowed: true,
  });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const positiveInteger = (value: unknown) => typeof value === "number" && Number.isInteger(value)
    && value > 0 && value < 2147483647;
  const requestKey = String(request.headers.get("idempotency-key") || "").trim();
  if (!body || typeof body.enabled !== "boolean" || typeof body.profileKey !== "string"
    || !/^[a-z][a-z0-9_]{2,63}$/u.test(body.profileKey)
    || !positiveInteger(body.revision) || !positiveInteger(body.profileVersion)
    || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,179}$/u.test(requestKey)) {
    return NextResponse.json({ error: "请选择已保存的体验包模板。" }, { status: 400 });
  }

  try {
    const database = getSupabaseAdminClient();
    const { data, error } = await database.rpc("configure_invited_registration_welcome_atomic", {
      p_admin_id: auth.actor.userId,
      p_enabled: body.enabled,
      p_profile_key: body.profileKey,
      p_expected_revision: body.revision,
      p_expected_profile_version: body.profileVersion,
      p_request_key: requestKey,
    });
    if (error) throw error;
    if (data?.success === true) return NextResponse.json({ success: true, receipt: data });

    switch (data?.code) {
      case "PACKAGE_AUTOMATION_STALE":
      case "PACKAGE_AUTOMATION_REQUEST_CONFLICT":
        return NextResponse.json({ error: "设置或模板版本已更新，请重新读取后保存。", code: data.code }, { status: 409 });
      case "PACKAGE_AUTOMATION_TRIAL_TEMPLATE_INVALID":
        return NextResponse.json({ error: "请选择有效期大于 0 天的试用套餐。", code: data.code }, { status: 400 });
      default:
        return NextResponse.json({ error: "发放设置保存失败，请重试。", code: data?.code }, { status: 400 });
    }
  } catch (error) {
    console.error("Member package automation save failed:", error);
    return NextResponse.json({ error: "暂时无法保存新人体验包发放设置，请重试。" }, { status: 503 });
  }
}
