import { NextRequest, NextResponse } from "next/server";
import { normalizeAllowedAgentNavigationKeys } from "@/lib/agent-category-access";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { readAgentPermissionLabels } from "@/lib/server/member-entitlement-resource-catalog";

const CLIENT_REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;

function errorCopy(code: string) {
  const messages: Record<string, string> = {
    CAMI_REDEEM_CARD_NOT_FOUND: "卡密无效",
    CAMI_REDEEM_CARD_USED: "卡密已被其他学员使用",
    CAMI_REDEEM_NOT_ASSIGNED_TO_USER: "该卡密已绑定其他学员，无法兑换",
    CAMI_REDEEM_CARD_EXPIRED: "卡密已过期",
    CAMI_REDEEM_USER_INVALID: "当前账号不可兑换卡密",
    CAMI_REDEEM_DURATION_INVALID: "卡密会员期限配置无效",
    CAMI_REDEEM_CODE_INVALID: "卡密格式不正确",
    CAMI_REDEEM_KEY_INVALID: "兑换操作编号无效",
    CAMI_REDEEM_PROFILE_SNAPSHOT_INVALID: "激活卡套餐快照不完整，请联系管理员核对",
    CAMI_REDEEM_PROFILE_SNAPSHOT_MISMATCH: "激活卡套餐快照校验失败，本次未改变账号",
    CAMI_REDEEM_ACTOR_INVALID: "激活卡签发管理员状态无效，请联系平台处理",
    CAMI_REDEEM_PACKAGE_ALREADY_ACTIVE: "当前账号已经开通同一套餐，无需重复兑换",
    CAMI_REDEEM_ADMIN_WALLET_ONLY: "管理员可兑换钱包充值卡。会员激活卡用于学员首次开通。",
    CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED: "此账号已开通过正式会员。充值请使用钱包充值卡，升级请联系管理员。",
  };
  return messages[code] || "卡密兑换未通过业务校验";
}

// Redeem a wallet recharge or first-time membership activation against the card's frozen terms.
export async function POST(request: NextRequest) {
  try {
    const token = getTokenFromHeaders(request.headers);
    if (!token) return NextResponse.json({ error: "请先登录" }, { status: 401 });
    const auth = await authorizeToken(token);
    if (!auth.ok) return NextResponse.json({ error: auth.error, code: auth.code }, { status: auth.status });
    const { userId } = auth.actor;

    const body = await request.json() as Record<string, unknown>;
    const headerKey = request.headers.get("idempotency-key")?.trim() || "";
    const bodyKey = typeof body.client_request_id === "string" ? body.client_request_id.trim() : "";
    if (headerKey && bodyKey && headerKey !== bodyKey) {
      return NextResponse.json({ error: "幂等请求标识冲突" }, { status: 409 });
    }
    const clientRequestId = headerKey || bodyKey;
    if (!CLIENT_REQUEST_ID_PATTERN.test(clientRequestId)) {
      return NextResponse.json({ error: "缺少有效的 client_request_id 或 Idempotency-Key，本次未兑换" }, { status: 400 });
    }
    const database = getSupabaseAdminClient();
    const notificationId = typeof body.notificationId === "string" ? body.notificationId.trim() : "";
    let code = typeof body.code === "string" ? body.code.trim() : "";
    if (!code && notificationId) {
      const { data: notification, error: notificationError } = await database
        .from("user_notifications")
        .select("id,user_id,type,cami_code")
        .eq("id", notificationId)
        .eq("user_id", userId)
        .eq("type", "membership_card")
        .maybeSingle();
      if (notificationError) {
        return NextResponse.json({ error: "激活凭证状态暂时无法确认" }, { status: 503 });
      }
      code = typeof notification?.cami_code === "string" ? notification.cami_code.trim() : "";
      if (!code) {
        return NextResponse.json({ error: "该通知没有可用的激活凭证" }, { status: 404 });
      }
    }
    if (!code) return NextResponse.json({ error: "请输入卡密或从账号通知一键激活" }, { status: 400 });

    const { data, error } = await database.rpc("redeem_cami_membership_atomic", {
      p_user_id: userId,
      p_code: code,
      p_idempotency_key: clientRequestId,
    });
    if (error) {
      const missing = ["PGRST202", "42883", "42P01", "42703"].includes(String(error.code || ""));
      return NextResponse.json({
        error: missing ? "卡密原子兑换迁移尚未就绪，本次未兑换" : "兑换结果尚未确认，请使用同一卡密核对，系统不会重复入账",
        code: missing ? "CAMI_REDEEM_MIGRATION_NOT_READY" : "CAMI_REDEEM_OUTCOME_UNKNOWN",
      }, { status: 503 });
    }
    const receipt = data as Record<string, unknown> | null;
    if (receipt?.success !== true) {
      const codeValue = typeof receipt?.code === "string" ? receipt.code : "CAMI_REDEEM_FAILED";
      const status = codeValue === "CAMI_REDEEM_ADMIN_WALLET_ONLY" ? 403
        : codeValue.includes("USED") || codeValue.includes("ASSIGNED") || codeValue === "CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED" ? 409 : 400;
      return NextResponse.json({ error: errorCopy(codeValue), code: codeValue }, { status });
    }

    const kind = receipt.card_kind === "recharge" ? "recharge" : "membership";
    const alreadyRedeemed = receipt.already_redeemed === true;
    const navigationKeys = kind === "membership" ? normalizeAllowedAgentNavigationKeys(receipt.allowed_categories) : [];
    const nameMap = await readAgentPermissionLabels(navigationKeys);
    return NextResponse.json({
      success: true,
      kind,
      alreadyRedeemed,
      message: alreadyRedeemed ? "这张卡密已兑换，入账记录可在钱包查看" : kind === "recharge" ? "充值已到账" : "会员激活成功",
      credits: Number(receipt.credits || 0),
      cash_balance: Number(receipt.cash_balance || 0),
      duration_days: kind === "membership" ? Number(receipt.duration_days || 0) : null,
      plan_name: typeof receipt.plan_name === "string" ? receipt.plan_name : "",
      allowed_categories: navigationKeys,
      allowed_category_names: navigationKeys.map((key) => nameMap.get(key)).filter(Boolean),
      feature_navigation_keys: kind === "membership" && Array.isArray(receipt.feature_navigation_keys) ? receipt.feature_navigation_keys : [],
      profile_key: typeof receipt.profile_key === "string" ? receipt.profile_key : null,
      profile_version: Number(receipt.profile_version || 0) || null,
      package_assignment_id: typeof receipt.package_assignment_id === "string" ? receipt.package_assignment_id : null,
      invitationActivationReady: typeof receipt.invitation_record_id === "string",
      client_request_id: clientRequestId,
    });
  } catch (error) {
    console.error("[CAMI] Atomic redeem error:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "兑换失败，请使用同一卡密核对后重试" }, { status: 500 });
  }
}
