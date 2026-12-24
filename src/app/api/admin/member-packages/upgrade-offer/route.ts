import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { activeUpgradeTemplates, readUpgradeSettings, upgradeSettingsColumns } from "@/lib/server/member-upgrade-offer";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage");
  if (!auth.ok) return auth.response;
  const db = getSupabaseAdminClient();
  const [settings, templates] = await Promise.all([readUpgradeSettings(db), activeUpgradeTemplates(db).order("name")]);
  if (settings.error || templates.error) return NextResponse.json({ error: "会员升级设置暂时无法读取" }, { status: 503 });
  return NextResponse.json({ settings: settings.data, templates: templates.data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "packages.manage", { requireStepUp: true, operation: "member_upgrade_offer", auditAllowed: true });
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  const text = (value: unknown, max: number, required = false): value is string =>
    typeof value === "string" && value.trim().length <= max && (!required || value.trim().length > 0);
  const validPrice = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100000000;
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 1 || body.revision >= 2147483647
    || typeof body.showInProfile !== "boolean" || typeof body.showOnTrialExhaustion !== "boolean"
    || typeof body.profileCheckout !== "boolean" || typeof body.popupCheckout !== "boolean"
    || typeof body.profileKey !== "string" || typeof body.popupProfileKey !== "string"
    || !/^[a-z0-9_-]{1,80}$/u.test(body.profileKey) || !/^[a-z0-9_-]{1,80}$/u.test(body.popupProfileKey)
    || !validPrice(body.priceCents) || !(validPrice(body.popupPriceCents) || (body.popupPriceCents === null && !body.popupCheckout))
    || (body.profileCheckout && body.priceCents > 5000000) || (body.popupCheckout && body.popupPriceCents > 5000000)
    || !text(body.profileHeadline, 60, true) || !text(body.popupHeadline, 60, true)
    || !text(body.profileBlurb, 240) || !text(body.popupBlurb, 240)) {
    return NextResponse.json({ error: "请选择套餐并填写有效价格" }, { status: 400 });
  }
  const hasAdditional = "additionalProfileKey" in body || "additionalPriceCents" in body || "additionalCheckout" in body;
  if (hasAdditional && !(
    (body.additionalProfileKey === null && body.additionalPriceCents === null && body.additionalCheckout === false)
    || (typeof body.additionalProfileKey === "string" && /^[a-z0-9_-]{1,80}$/u.test(body.additionalProfileKey)
      && body.additionalProfileKey !== body.profileKey && validPrice(body.additionalPriceCents)
      && typeof body.additionalCheckout === "boolean" && (!body.additionalCheckout || body.additionalPriceCents <= 5000000))
  )) {
    return NextResponse.json({ error: "第二档套餐应与主推套餐不同，请填写有效价格" }, { status: 400 });
  }
  const db = getSupabaseAdminClient();
  // Older clients omit the second slot. Validate the actual pair at this revision.
  const existing = hasAdditional ? null : await readUpgradeSettings(db);
  if (existing?.error) return NextResponse.json({ error: "会员升级设置暂时无法读取" }, { status: 503 });
  const secondKey = hasAdditional ? body.additionalProfileKey : existing?.data?.additional_profile_key;
  const secondPrice = hasAdditional ? body.additionalPriceCents : existing?.data?.additional_price_cents;
  if (secondKey) {
    if (secondKey === body.profileKey) return NextResponse.json({ error: "请为两档选择不同套餐" }, { status: 400 });
    const prices = new Map<string, number>([
      [body.profileKey, body.priceCents], [secondKey, secondPrice],
    ]);
    const formal = prices.get("formal_member");
    const premium = prices.get("super_vip");
    if (formal !== undefined && premium !== undefined && premium <= formal) {
      return NextResponse.json({ error: "超级 VIP 售价须高于正式会员售价，请核对两档金额" }, { status: 400 });
    }
  }
  const keys = [body.profileKey, body.popupProfileKey, ...(hasAdditional && body.additionalProfileKey ? [body.additionalProfileKey] : [])];
  const templates = await activeUpgradeTemplates(db).in("profile_key", keys);
  if (templates.error) return NextResponse.json({ error: "套餐暂时无法读取" }, { status: 503 });
  if (!keys.every(key => templates.data.some((row: { profile_key: string }) => row.profile_key === key))) {
    return NextResponse.json({ error: "请选择当前可用的会员套餐" }, { status: 400 });
  }
  const { data, error } = await db.from("member_upgrade_offer_settings").update({
    profile_key: body.profileKey,
    price_cents: body.priceCents,
    show_in_profile: body.showInProfile,
    popup_profile_key: body.popupProfileKey,
    popup_price_cents: body.popupPriceCents,
    profile_headline: body.profileHeadline.trim(),
    profile_blurb: body.profileBlurb.trim(),
    popup_headline: body.popupHeadline.trim(),
    popup_blurb: body.popupBlurb.trim(),
    show_on_trial_exhaustion: body.showOnTrialExhaustion,
    profile_online_checkout: body.profileCheckout,
    ...(hasAdditional ? {
      additional_profile_key: body.additionalProfileKey,
      additional_price_cents: body.additionalPriceCents,
      additional_online_checkout: body.additionalCheckout,
    } : {}),
    popup_online_checkout: body.popupCheckout,
    updated_by: auth.actor.userId,
    updated_at: new Date().toISOString(),
    revision: body.revision + 1,
  }).eq("singleton", true).eq("revision", body.revision).select(upgradeSettingsColumns).maybeSingle();
  if (error) return NextResponse.json({ error: "会员升级设置保存失败" }, { status: 503 });
  if (!data) return NextResponse.json({ error: "设置已更新，请重新读取后再保存" }, { status: 409 });
  return NextResponse.json({ settings: data });
}
