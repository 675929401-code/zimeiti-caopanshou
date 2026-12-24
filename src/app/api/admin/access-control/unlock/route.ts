import crypto from "node:crypto";
import {CARD_EDIT_COOKIE,CARD_EDIT_SECONDS,cardEditProof} from '@/lib/server/commerce-edit-session';
import { engineeringSessionToken, localSuperAdmin } from "@/lib/server/local-admin-engineering";
import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminToken } from "@/lib/admin-auth";
import { getTokenFromHeaders, verifyPassword } from "@/lib/auth";
import {
  ADMIN_STEP_UP_COOKIE,
} from "@/lib/admin-governance";
import {
  ADMIN_STEP_UP_RATE_LIMIT,
  LOCAL_STEP_UP_PACING,
  LOCAL_ENGINEERING_MINUTES,
  normalizeAdminStepUpDurationMinutes,
} from "@/lib/admin-step-up-contract";
import {
  appendAdminGovernanceAudit,
  getAdminStepUpToken,
  hashAdminStepUpToken,
  readAdminAccessSnapshot,
} from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

function responseWithClearedCookie(payload: Record<string, unknown>, status = 200) {
  const response = NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
  response.cookies.set(CARD_EDIT_COOKIE, "", {httpOnly:true,path:'/api/admin',sameSite:'strict',maxAge:0});
  response.cookies.set(ADMIN_STEP_UP_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}

// At most one pending local verification per administrator, even on double submit.
const pendingLocalChecks = new Set<string>();

export async function POST(request: NextRequest) {
  const authorization = await authorizeAdminToken(getTokenFromHeaders(request.headers));
  if (!authorization.ok) {
    return NextResponse.json({ error: authorization.error, code: authorization.code }, { status: authorization.status });
  }
  const access = await readAdminAccessSnapshot(authorization.actor.userId);
  if (access.authorityStatus !== "ready" || !access.integrityValid) {
    return NextResponse.json({ error: "后台授权档案不可用", code: "ADMIN_AUTHORITY_NOT_READY" }, { status: 503 });
  }

  const body = await request.json().catch(() => ({})) as { password?: string; mode?: "auto" | "login" | "management"; durationMinutes?: number };
  const password = String(body.password || "");
  const mode = body.mode === "login" || body.mode === "management" ? body.mode : "auto";
  const localAdmin = localSuperAdmin(request, access);
  const login = getTokenFromHeaders(request.headers);
  const engineering = body.durationMinutes === LOCAL_ENGINEERING_MINUTES;
  if (engineering && (!localAdmin || !login || request.headers.get("origin") !== "http://127.0.0.1:5000")) {
    return NextResponse.json({ error: "工程模式仅限本机预览的超级管理员", code: "LOCAL_ENGINEERING_FORBIDDEN" }, { status: 403 });
  }
  const durationMinutes = normalizeAdminStepUpDurationMinutes(body.durationMinutes, localAdmin);
  const ttlSeconds = durationMinutes * 60;
  const managementPasswordAllowed = access.adminLevel === "super_admin";
  if (!password) return NextResponse.json({ error: "请输入管理员密码" }, { status: 400 });
  if (mode === "management" && !managementPasswordAllowed) {
    await appendAdminGovernanceAudit({
      actorId: authorization.actor.userId,
      actorLevel: access.adminLevel,
      action: "admin_step_up_unlock",
      result: "denied",
      reasonCode: "ADMIN_STEP_UP_METHOD_FORBIDDEN",
      resource: "admin_console",
      request,
      metadata: { requestedMode: "management" },
    });
    return NextResponse.json({
      error: "当前管理员不能使用此验证方式",
      code: "ADMIN_STEP_UP_METHOD_FORBIDDEN",
    }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const client = getSupabaseAdminClient();
  const rateLimitScope = crypto.createHash("sha256")
    .update(`admin-step-up:${authorization.actor.userId}`)
    .digest("hex");
  const pacedLocal = localAdmin && Boolean(login) && request.headers.get("origin") === "http://127.0.0.1:5000";
  const policy = pacedLocal ? LOCAL_STEP_UP_PACING : ADMIN_STEP_UP_RATE_LIMIT;
  const consume = () => client.rpc("consume_security_rate_limit_atomic", {
    p_scope_hash: rateLimitScope,
    p_route_key: policy.routeKey,
    p_window_seconds: policy.windowSeconds,
    p_request_limit: policy.attemptLimit,
    p_cost: 1,
  });
  let reservation = await consume();
  // Serialize quick corrections inside this request. A fresh atomic slot is mandatory.
  if (pacedLocal && !reservation.error && reservation.data?.success === true
    && reservation.data.allowed === false && !pendingLocalChecks.has(rateLimitScope)) {
    const wait = Date.parse(String(reservation.data.resetAt)) - Date.now();
    if (Number.isFinite(wait) && wait <= policy.windowSeconds * 1000 + 150) {
      pendingLocalChecks.add(rateLimitScope);
      try {
        await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, wait) + 25));
        if (!request.signal.aborted) reservation = await consume();
      } finally {
        pendingLocalChecks.delete(rateLimitScope);
      }
    }
  }
  const { data: atomicRateLimit, error: atomicRateLimitError } = reservation;
  if (atomicRateLimitError || atomicRateLimit?.success !== true || typeof atomicRateLimit.allowed !== "boolean") {
    console.error("[admin-governance] atomic step-up rate limit unavailable", {
      code: atomicRateLimitError?.code || atomicRateLimit?.code || "INVALID_RESULT",
    });
    return NextResponse.json({
      error: "敏感操作验证暂不可用，请稍后重试",
      code: "ADMIN_STEP_UP_RATE_LIMIT_UNAVAILABLE",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!atomicRateLimit.allowed) {
    await appendAdminGovernanceAudit({
      actorId: authorization.actor.userId,
      actorLevel: access.adminLevel,
      action: "admin_step_up_unlock",
      result: "denied",
      reasonCode: "ADMIN_STEP_UP_RATE_LIMITED",
      resource: "admin_console",
      request,
      metadata: { limiter: pacedLocal ? "local_pacing" : "atomic_fixed_window" },
    });
    if (pacedLocal) return NextResponse.json({ error: "正在处理另一次验证，请勿重复提交", code: "ADMIN_STEP_UP_BUSY" }, { status: 409, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "密码验证尝试次数过多，请 15 分钟后再试", code: "ADMIN_STEP_UP_RATE_LIMITED" }, { status: 429 });
  }

  if (!pacedLocal) {
    const failureWindow = new Date(Date.now() - ADMIN_STEP_UP_RATE_LIMIT.windowSeconds * 1000).toISOString();
    const { count: recentFailures, error: recentFailuresError } = await client
      .from("admin_governance_audit")
      .select("id", { count: "exact", head: true })
      .eq("actor_id", authorization.actor.userId)
      .eq("action", "admin_step_up_unlock")
      .eq("result", "failure")
      .gte("created_at", failureWindow);
    if (recentFailuresError) {
      console.error("[admin-governance] step-up failure count unavailable", {
        code: recentFailuresError.code || "UNKNOWN",
      });
      return NextResponse.json({
        error: "敏感操作验证暂不可用，请稍后重试",
        code: "ADMIN_STEP_UP_RATE_LIMIT_UNAVAILABLE",
      }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (Number(recentFailures || 0) >= ADMIN_STEP_UP_RATE_LIMIT.attemptLimit) {
      await appendAdminGovernanceAudit({
        actorId: authorization.actor.userId,
        actorLevel: access.adminLevel,
        action: "admin_step_up_unlock",
        result: "denied",
        reasonCode: "ADMIN_STEP_UP_RATE_LIMITED",
        resource: "admin_console",
        request,
      });
      return NextResponse.json({ error: "密码验证失败次数过多，请 15 分钟后再试", code: "ADMIN_STEP_UP_RATE_LIMITED" }, { status: 429 });
    }
  }

  const { data: user, error: userError } = await client.from("users").select("password_hash").eq("id", authorization.actor.userId).maybeSingle();
  let operationRows: Array<{ setting_key: string; setting_value: string | null }> = [];
  let managementReadFailed = false;
  if (managementPasswordAllowed && mode !== "login") {
    const { data, error: managementError } = await client
      .from("platform_settings")
      .select("setting_key,setting_value")
      .in("setting_key", ["operation_password", "operation_password_hash"]);
    managementReadFailed = Boolean(managementError);
    operationRows = (data || []) as Array<{ setting_key: string; setting_value: string | null }>;
  }
  const operationHash = (operationRows || []).find((row: { setting_key: string; setting_value: string | null }) => row.setting_key === "operation_password" && row.setting_value)?.setting_value
    || (operationRows || []).find((row: { setting_key: string; setting_value: string | null }) => row.setting_key === "operation_password_hash" && row.setting_value)?.setting_value
    || "";

  let authMethod: "login_password" | "management_password" | null = null;
  if (managementPasswordAllowed && mode !== "login" && operationHash && await verifyPassword(password, operationHash)) authMethod = "management_password";
  if (!authMethod && mode !== "management" && user?.password_hash && await verifyPassword(password, user.password_hash)) authMethod = "login_password";

  if (!authMethod && ((mode !== "management" && (userError || !user?.password_hash)) || managementReadFailed)) {
    return NextResponse.json({ error: "暂时无法读取验证信息，请稍后重试", code: "ADMIN_STEP_UP_CREDENTIAL_READ_FAILED" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!authMethod) {
    await appendAdminGovernanceAudit({
      actorId: authorization.actor.userId,
      actorLevel: access.adminLevel,
      action: "admin_step_up_unlock",
      result: "failure",
      reasonCode: "ADMIN_PASSWORD_INVALID",
      resource: "admin_console",
      request,
      metadata: { mode },
    });
    return NextResponse.json({ error: mode === "management" ? "管理密码错误" : "管理员密码错误", code: "ADMIN_PASSWORD_INVALID" }, { status: 401 });
  }

  const nonce = crypto.randomBytes(32).toString("base64url");
  const rawToken = engineering && login ? engineeringSessionToken(nonce, login) : nonce;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const { data, error } = await client.rpc("create_admin_step_up_session", {
    p_actor_id: authorization.actor.userId,
    p_token_hash: hashAdminStepUpToken(rawToken),
    p_scope_keys: access.permissionKeys,
    p_profile_revision: access.revision,
    p_auth_method: authMethod,
    p_request_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown",
    p_user_agent: request.headers.get("user-agent") || "",
    p_expires_at: expiresAt,
  });
  if (error || !data?.success) {
    return NextResponse.json({ error: "敏感操作解锁失败", code: data?.code || "ADMIN_STEP_UP_CREATE_FAILED" }, { status: 503 });
  }

  await appendAdminGovernanceAudit({
    actorId: authorization.actor.userId,
    actorLevel: access.adminLevel,
    action: "admin_step_up_unlock",
    result: "success",
    reasonCode: authMethod,
    resource: "admin_console",
    request,
    metadata: { expiresAt, durationMinutes, localEngineering: engineering, scopeCount: access.permissionKeys.length },
  });

  const response = NextResponse.json({ success: true, expiresAt, authMethod, durationMinutes }, { headers: { "Cache-Control": "no-store" } });
  if (engineering) {
    response.cookies.set(CARD_EDIT_COOKIE, "", { httpOnly: true, path: "/api/admin", sameSite: "strict", maxAge: 0 });
  } else if(login&&data.session_id&&localAdmin){
    response.cookies.set(CARD_EDIT_COOKIE,cardEditProof(String(data.session_id),hashAdminStepUpToken(rawToken),login),
      {httpOnly:true,sameSite:'strict',secure:request.nextUrl.protocol==='https:',path:'/api/admin',maxAge:CARD_EDIT_SECONDS});
  }
  response.cookies.set(ADMIN_STEP_UP_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production" && (!localAdmin || request.nextUrl.protocol === "https:"),
    path: "/",
    maxAge: ttlSeconds,
  });
  return response;
}

export async function DELETE(request: NextRequest) {
  const authorization = await authorizeAdminToken(getTokenFromHeaders(request.headers));
  if (!authorization.ok) return responseWithClearedCookie({ success: true });
  const rawToken = getAdminStepUpToken(request);
  const { data: revokedCount, error: revokeError } = await getSupabaseAdminClient().rpc("revoke_admin_step_up_sessions", {
    p_actor_id: authorization.actor.userId,
    p_token_hash: rawToken ? hashAdminStepUpToken(rawToken) : null,
  });
  if (revokeError) {
    await appendAdminGovernanceAudit({
      actorId: authorization.actor.userId,
      action: "admin_step_up_lock",
      result: "failure",
      reasonCode: "ADMIN_STEP_UP_REVOKE_FAILED",
      resource: "admin_console",
      request,
    });
    return responseWithClearedCookie({
      success: false,
      error: "浏览器令牌已清除，但服务端解锁会话撤销未完成，请勿继续敏感操作并联系平台所有者",
      code: "ADMIN_STEP_UP_REVOKE_FAILED",
    }, 503);
  }
  await appendAdminGovernanceAudit({
    actorId: authorization.actor.userId,
    action: "admin_step_up_lock",
    result: "success",
    resource: "admin_console",
    request,
  });
  return responseWithClearedCookie({ success: true, revokedCount: Number(revokedCount || 0) });
}
