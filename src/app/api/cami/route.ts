import { NextRequest, NextResponse } from "next/server";
import { rechargeTimes } from "@/lib/server/recharge-receipts";
import { randomUUID } from "node:crypto";
import { createOperationPerformanceTrace } from "@/lib/operation-performance-trace";
import { faultTraceId, recordServerOperationPerformanceEventBestEffort } from "@/lib/operation-flight-recorder";
import { normalizeAllowedAgentNavigationKeys } from "@/lib/agent-category-access";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { hasAdminPermissionRequirement } from "@/lib/admin-governance";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { readAgentPermissionLabels } from "@/lib/server/member-entitlement-resource-catalog";

const CLIENT_REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;

function errorCopy(code: string) {
  const messages: Record<string, string> = {
    CAMI_REDEEM_CARD_NOT_FOUND: "卡密无效",
    CAMI_REDEEM_CARD_USED: "卡密已被其他账号使用",
    CAMI_REDEEM_NOT_ASSIGNED_TO_USER: "该卡密已绑定其他账号，无法兑换",
    CAMI_REDEEM_CARD_EXPIRED: "卡密已过期",
    CAMI_REDEEM_USER_INVALID: "当前账号不可兑换卡密",
    CAMI_REDEEM_DURATION_INVALID: "卡密会员期限配置无效",
    CAMI_REDEEM_CODE_INVALID: "卡密格式不正确",
    CAMI_REDEEM_KEY_INVALID: "兑换操作编号无效",
    CAMI_REDEEM_PROFILE_SNAPSHOT_INVALID: "激活卡套餐快照不完整，请联系管理员核对",
    CAMI_REDEEM_PROFILE_SNAPSHOT_MISMATCH: "激活卡套餐快照校验失败，本次未改变账号",
    CAMI_REDEEM_ACTOR_INVALID: "激活卡签发管理员状态无效，请联系平台处理",
    CAMI_REDEEM_PACKAGE_ALREADY_ACTIVE: "当前账号已经开通同一套餐，无需重复兑换",
    CAMI_REDEEM_ADMIN_WALLET_ONLY: "当前数据库尚未启用管理员自兑激活卡，本次未兑换。",
    CAMI_REDEEM_ADMIN_SNAPSHOT_REQUIRED: "历史激活卡缺少权益版本，请使用带权益版本的会员激活卡。",
    CAMI_REDEEM_PERMISSION_INVALID: "账号权限校验失败，本次未兑换。",
    CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED: "此账号已开通过正式会员。充值请使用钱包充值卡，升级请联系管理员。",
  };
  return messages[code] || "卡密兑换未通过业务校验";
}

// Redemption always credits the authenticated account. Never accept a recipient from the client.
export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  const traceId = faultTraceId(request.headers.get("x-client-trace-id") || requestId);
  const started = performance.now();
  let admin = false;
  let phase: "auth.permission" | "database.read" | "response.settlement" | "response.terminal" = "auth.permission";
  function failure(code: string, message: string, status = 503) {
    // Only the server-generated reference and closed-set fields enter diagnostics.
    const trace = createOperationPerformanceTrace({
      domain: admin ? "admin" : "payment", operation: admin ? "cami.admin_redeem" : "cami.redeem",
      route: "/api/cami", requestId, traceId,
    }, async event => {
      const elapsed = Math.round(performance.now() - started);
      const saved = await recordServerOperationPerformanceEventBestEffort({ ...event, elapsed_ms: elapsed, duration_ms: elapsed });
      if (!saved) console.warn("[CAMI] fault", { requestId, code, phase });
    });
    trace.checkpoint(phase, { outcome: "error", httpStatus: status, errorCode: code });
    return NextResponse.json({ error: message + "（故障号 " + requestId + "）", code, requestId }, { status, headers: { "x-fault-id": requestId } });
  }
  try {
    const token = getTokenFromHeaders(request.headers);
    if (!token) return NextResponse.json({ error: "请先登录" }, { status: 401 });
    const auth = await authorizeToken(token);
    if (!auth.ok) return NextResponse.json({ error: auth.error, code: auth.code }, { status: auth.status });
    const { userId } = auth.actor;
    admin = auth.actor.role === "admin";

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "兑换参数无效" }, { status: 400 });
    }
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
    if (body.selfCardId !== undefined) {
      const cardId = body.selfCardId;
      if (auth.actor.role !== "admin") return NextResponse.json({ error: "无权使用库存卡密" }, { status: 403 });
      if (typeof cardId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(cardId)
        || clientRequestId !== "cami-admin:" + cardId || code || notificationId) {
        return NextResponse.json({ error: "请重新选择一张库存卡密" }, { status: 400 });
      }
      const access = await authorizeAdminCapability(request, "wallet.adjust", {
        operation: "cami_self_redeem", requireStepUp: true,
      });
      if (!access.ok) return access.response;
      if (access.actor.userId !== userId || !hasAdminPermissionRequirement(access.access.permissionKeys, ["cards.manage", "packages.manage"])) {
        return NextResponse.json({ error: "当前账号无权使用库存卡密" }, { status: 403 });
      }
      // The RPC locks the row and rechecks the ID, owner, expiry and usage.
      phase = "database.read";
      const stock = await database.from("cami_codes").select("code").eq("id", cardId).maybeSingle();
      if (stock.error) return failure("CAMI_STOCK_UNAVAILABLE", "库存暂时无法读取，本次未兑换");
      if (!stock.data?.code) return NextResponse.json({ error: "这张卡已不在库存中" }, { status: 404 });
      code = stock.data.code;
    } else if (clientRequestId.startsWith("cami-admin:")) {
      return NextResponse.json({ error: "兑换操作编号无效" }, { status: 400 });
    }
    if (!code && notificationId) {
      phase = "database.read";
      const { data: notification, error: notificationError } = await database
        .from("user_notifications")
        .select("id,user_id,type,cami_code")
        .eq("id", notificationId)
        .eq("user_id", userId)
        .eq("type", "membership_card")
        .maybeSingle();
      if (notificationError) {
        return failure("CAMI_NOTIFICATION_UNAVAILABLE", "激活凭证状态暂时无法确认");
      }
      code = typeof notification?.cami_code === "string" ? notification.cami_code.trim() : "";
      if (!code) {
        return NextResponse.json({ error: "该通知没有可用的激活凭证" }, { status: 404 });
      }
    }
    if (!code) return NextResponse.json({ error: "请输入卡密或从账号通知一键激活" }, { status: 400 });

    phase = "response.settlement";
    const { data, error } = await database.rpc("redeem_cami_membership_atomic", {
      p_user_id: userId,
      p_code: code,
      p_idempotency_key: clientRequestId,
    });
    if (error) {
      const missing = ["PGRST202", "42883", "42P01", "42703"].includes(String(error.code || ""));
      return missing ? failure("CAMI_REDEEM_MIGRATION_NOT_READY", "卡密原子兑换迁移尚未就绪，本次未兑换")
        : failure("CAMI_REDEEM_OUTCOME_UNKNOWN", "兑换结果尚未确认，请使用同一卡密核对，系统不会重复入账");
    }
    const receipt = data as Record<string, unknown> | null;
    if (!receipt || typeof receipt.success !== "boolean") {
      return failure("CAMI_REDEEM_RECEIPT_INVALID", "兑换结果尚未确认，请使用同一卡密核对");
    }
    if (receipt.success !== true) {
      const codeValue = typeof receipt?.code === "string" ? receipt.code : "CAMI_REDEEM_FAILED";
      const status = codeValue === "CAMI_REDEEM_ADMIN_WALLET_ONLY" ? 403
        : codeValue.includes("USED") || codeValue.includes("ASSIGNED") || codeValue === "CAMI_REDEEM_MEMBER_ALREADY_ACTIVATED" ? 409 : 400;
      return NextResponse.json({ error: errorCopy(codeValue), code: codeValue }, { status });
    }

    phase = "response.terminal";
    const kind = receipt.card_kind === "recharge" ? "recharge" : "membership";
    const alreadyRedeemed = receipt.already_redeemed === true;
    const creditedAt = kind === "recharge" && !alreadyRedeemed
      ? (await rechargeTimes(database, userId, [{
          id: receipt.card_id, type: "wallet_recharge", metadata: {source: "cami_recharge", card_id: receipt.card_id},
        }])).get(String(receipt.card_id)) ?? null
      : null;
    const navigationKeys = kind === "membership" ? normalizeAllowedAgentNavigationKeys(receipt.allowed_categories) : [];
    const nameMap = await readAgentPermissionLabels(navigationKeys);
    return NextResponse.json({
      success: true,
      kind,
      alreadyRedeemed,
      ...(kind === "recharge" ? { credited_at: creditedAt } : {}),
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
  } catch {
    return failure("CAMI_REDEEM_UNAVAILABLE", "兑换失败，请使用同一卡密核对后重试", 500);
  }
}
