import { NextRequest, NextResponse } from "next/server";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { activeUpgradeTemplates, readUpgradeSettings } from "@/lib/server/member-upgrade-offer";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { effectiveMemberStatus, type CurrentMembership } from "@/lib/member-package-delivery";
import { PRIMARY_NAVIGATION } from "@/lib/marketplace-navigation";
import { normalizeFeatureNavigationKeys } from "@/lib/member-permissions";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
  const token = getTokenFromHeaders(request.headers);
  if (!token) return NextResponse.json({ offer: null }, { status: 401, headers });
  const auth = await authorizeToken(token);
  if (!auth.ok) return NextResponse.json({ offer: null }, { status: 401, headers });
  const popup = request.nextUrl.searchParams.get("trigger") === "trial_exhausted";
  const db = getSupabaseAdminClient();
  const [settingsResult, member] = await Promise.all([
    readUpgradeSettings(db),
    db.from("users").select("member_status,member_expires_at,credits").eq("id", auth.actor.userId).single(),
  ]);
  const { data: settings, error } = settingsResult;
  if (error) return NextResponse.json({ error: "会员套餐暂时无法读取" }, { status: 503, headers });
  if (member.error) return NextResponse.json({ error: "会员状态暂时无法读取" }, { status: 503, headers });
  const user = member.data;
  const staff = auth.actor.role === "admin";
  const effectiveStatus = effectiveMemberStatus(user.member_status, user.member_expires_at);
  if (popup && (!settings.show_on_trial_exhaustion || staff || effectiveStatus !== "trial"
    || user.credits == null || Number(user.credits) > 0)) {
    return NextResponse.json({ offer: null }, { headers });
  }
  let membership: CurrentMembership | null = null;
  if (!popup && !staff) {
    const entitled = user.member_status === "trial" || user.member_status === "active";
    const expiresAt = (entitled || user.member_status === "expired") ? user.member_expires_at : null;
    const currentPackage = effectiveStatus === "trial" || effectiveStatus === "active"
      ? await db.from("member_package_assignments").select("profile_key,package_name")
        .eq("user_id", auth.actor.userId).eq("membership_status", user.member_status)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle()
      : null;
    if (currentPackage?.error) return NextResponse.json({ error: "当前套餐暂时无法读取" }, { status: 503, headers });
    const packageRow = currentPackage?.data;
    let status: CurrentMembership["status"] = "registered";
    if (effectiveStatus === "expired") status = "expired";
    else if (effectiveStatus === "trial") status = "trial";
    else if (effectiveStatus === "active") status = packageRow?.profile_key === "super_vip" ? "vip" : "formal";
    membership = { status, profileKey: packageRow?.profile_key ?? null, packageName: packageRow?.package_name ?? null, expiresAt };
  }
  const candidates = popup
    ? [{key: settings.popup_profile_key, price: settings.popup_price_cents, enabled: settings.popup_online_checkout}]
    : settings.show_in_profile ? [
        {key: settings.profile_key, price: settings.price_cents, enabled: settings.profile_online_checkout},
        ...(settings.additional_profile_key ? [{key: settings.additional_profile_key, price: settings.additional_price_cents, enabled: settings.additional_online_checkout}] : []),
      ] : [];
  const [templates, methods, pending] = await Promise.all([
    candidates.length ? activeUpgradeTemplates(db).in("profile_key", candidates.map(candidate => candidate.key))
      .order("version", { ascending: false }) : null,
    candidates.length ? db.from("payment_methods").select("id").eq("is_active", true)
      .in("code", ["wechat", "wxpay", "wechat_epay"]).in("provider", ["xunhupay", "epay"]).limit(1) : null,
    !staff ? db.from("payment_orders").select("trade_order_id,amount,membership_snapshot,membership_review_code").eq("user_id", auth.actor.userId)
      .eq("type", "membership").or("status.eq.pending,membership_review_code.not.is.null")
      .order("created_at", { ascending: false }).limit(1).maybeSingle() : null,
  ]);
  if (templates?.error) return NextResponse.json({ error: "会员套餐暂时无法读取" }, { status: 503, headers });
  const wechatAvailable = Boolean(!methods?.error && methods?.data?.length);
  const pendingOrder = pending?.data;
  const orderSnapshot = pendingOrder?.membership_snapshot;
  const pendingCheckout = pendingOrder ? {
    id: String(orderSnapshot?.profile_key || "pending"),
    version: Number(orderSnapshot?.profile_version || 0),
    revision: Number(orderSnapshot?.offer_revision || 0),
    surface: "profile" as const,
    name: String(orderSnapshot?.name || "会员套餐"),
    priceCents: Math.round(Number(pendingOrder.amount) * 100),
    pendingOrderId: pendingOrder.trade_order_id,
    needsReview: Boolean(pendingOrder.membership_review_code),
  } : null;
  const active = candidates.flatMap(candidate => {
    const template = templates?.data?.find((row: { profile_key: string }) => row.profile_key === candidate.key);
    return template ? [{ ...candidate, template }] : [];
  });
  const offers = await Promise.all(active.map(async ({key, price, enabled, template}) => {
    const eligible = !staff ? await db.rpc("can_purchase_member_package", {
      p_user_id: auth.actor.userId, p_profile_key: key,
    }) : null;
    const pendingOrderId = popup && pendingCheckout && key === pendingCheckout.id ? pendingCheckout.pendingOrderId : null;
    const online = enabled && typeof price === "number" && price > 0 && price <= 5000000 && wechatAvailable;
    const canPurchase = eligible?.data === true && !eligible.error && online && !pending?.error && !pendingOrder;
    const opened = membership?.profileKey === key
      || (key === "formal_member" && membership?.status === "formal" && !membership.profileKey);
    const covered = effectiveStatus === "active" && !eligible?.error && eligible?.data === false;
    const featureKeys = normalizeFeatureNavigationKeys(template.feature_navigation_keys);
    return {
      id: key,
      version: Number(template.version),
      revision: Number(settings.revision),
      name: template.name,
      description: template.description,
      priceCents: pendingOrderId ? pendingCheckout?.priceCents ?? price : price,
      canPurchase,
      checkoutState: staff ? "staff" : opened ? "opened" : covered ? "covered" : canPurchase ? "available" : "unavailable",
      paymentMethod: online || pendingOrderId ? "wechat" : null,
      pendingOrderId,
      blockedByPendingOrder: Boolean(pendingOrder && !pendingOrderId),
      surface: popup ? "trial_exhausted" : "profile",
      headline: popup ? settings.popup_headline : settings.profile_headline,
      blurb: popup ? settings.popup_blurb : settings.profile_blurb,
      days: Number(template.duration_days),
      points: Number(template.credits),
      walletCash: Number(template.cash_amount),
      features: PRIMARY_NAVIGATION.filter(item => featureKeys.includes(item.key)).map(item => item.label),
    };
  }));
  return NextResponse.json({ offer: offers[0] || null, ...(popup ? {} : { offers, membership, pendingOrder: pendingCheckout }) }, { headers });
}
