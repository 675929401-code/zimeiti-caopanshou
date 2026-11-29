/**
 * 登录日志管理 API — 管理员查看登录日志
 */
import { NextRequest } from "next/server";
import { isIP } from "node:net";
import { appendAdminGovernanceAudit, authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { beijingCalendarDayWindowStart } from "@/lib/beijing-history-window";
import {
  maskSecurityIp,
  maskSecurityUserId,
  normalizeSecurityEventDisplayText,
  redactSecurityListText,
} from "@/lib/security-event-display";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const LOGIN_LOG_COLUMNS = "id,user_id,username,display_name,ip_address,network_source,user_agent,login_method,status,fail_reason,created_at";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function boundedInteger(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export async function GET(request: NextRequest) {
  try {
    const access = await authorizeAdminCapability(request, "security.view", { operation: "security_login_log_list" });
    if (!access.ok) return access.response;

    const url = new URL(request.url);
    const page = boundedInteger(url.searchParams.get("page"), 1, 1, 100_000);
    const pageSize = boundedInteger(url.searchParams.get("pageSize"), 20, 1, 100);
    const userId = url.searchParams.get("userId");
    const status = url.searchParams.get("status"); // success/failed
    const startDate = url.searchParams.get("startDate");
    const endDate = url.searchParams.get("endDate");

    if (status && !new Set(["success", "failed"]).has(status)) {
      return jsonResponse({ error: "登录状态筛选值无效", code: "INVALID_STATUS" }, 400);
    }

    const client = getSupabaseClient();

    // 构建查询
    let query = client
      .from("login_logs")
      .select(LOGIN_LOG_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (userId) query = query.eq("user_id", userId);
    if (status) query = query.eq("status", status);
    if (startDate) query = query.gte("created_at", startDate);
    if (endDate) query = query.lte("created_at", endDate);

    const { data, count, error } = await query;

    if (error) {
      console.error("[admin/login-logs] list query failed", error);
      return jsonResponse({ error: "登录日志暂时不可用", code: "LOGIN_LOGS_UNAVAILABLE" }, 503);
    }

    // 统计摘要
    const countLogs = () => {
      const q = client.from("login_logs").select("id", { count: "exact", head: true });
      return userId ? q.eq("user_id", userId) : q;
    };
    const [totalLogs, succeeded, failed] = await Promise.all([
      countLogs(), countLogs().eq("status", "success"), countLogs().eq("status", "failed"),
    ]);
    if ([totalLogs, succeeded, failed].some((result) => result.error)) {
      return jsonResponse({ error: "登录日志统计暂时不可用", code: "LOGIN_LOGS_SUMMARY_UNAVAILABLE" }, 503);
    }

    const summary = {
      total: totalLogs.count || 0,
      success: succeeded.count || 0,
      failed: failed.count || 0,
      today: 0,
    };

    // 今日统计
    const todayStart = beijingCalendarDayWindowStart(new Date(), 1);
    let todayQuery = client
      .from("login_logs")
      .select("id", { count: "exact", head: true })
      .gte("created_at", todayStart)
      .eq("status", "success");
    if (userId) todayQuery = todayQuery.eq("user_id", userId);
    const { count: todayCount, error: todayError } = await todayQuery;
    if (todayError) {
      console.error("[admin/login-logs] today query failed", todayError);
      return jsonResponse({ error: "今日登录统计暂时不可用", code: "LOGIN_LOGS_TODAY_UNAVAILABLE" }, 503);
    }
    summary.today = todayCount || 0;

    const logs = (data || []).map((row: Record<string, unknown>) => ({
      id: String(row.id ?? ""),
      user_id: maskSecurityUserId(row.user_id),
      username: maskSecurityUserId(row.username),
      display_name: redactSecurityListText(
        normalizeSecurityEventDisplayText(row.display_name, { fallback: "未知用户", maxLength: 80 }),
        { fallback: "未知用户", maxLength: 80 },
      ),
      ip_address: typeof row.ip_address === "string" && isIP(row.ip_address) ? maskSecurityIp(row.ip_address) : "",
      network_source: row.network_source ?? null,
      user_agent: redactSecurityListText(row.user_agent, { fallback: "unknown", maxLength: 240 }),
      login_method: normalizeSecurityEventDisplayText(row.login_method, { fallback: "unknown", maxLength: 40 }),
      status: normalizeSecurityEventDisplayText(row.status, { fallback: "unknown", maxLength: 20 }),
      fail_reason: row.fail_reason
        ? redactSecurityListText(row.fail_reason, { fallback: "失败原因无法识别", maxLength: 160 })
        : "",
      created_at: String(row.created_at ?? ""),
    }));

    return jsonResponse({
        logs,
        total: count || 0,
        page,
        pageSize,
        summary,
      });
  } catch (error: unknown) {
    console.error("[admin/login-logs] unexpected failure", error);
    return jsonResponse({ error: "登录日志服务暂时不可用", code: "LOGIN_LOGS_INTERNAL_ERROR" }, 500);
  }
}

/** A single sensitive read requires the same permission and audit as a security investigation. */
export async function POST(request: NextRequest) {
  const access = await authorizeAdminCapability(request,"security.manage",{operation:"login_ip_reveal",requireStepUp:true});
  const headers = {...JSON_HEADERS,"Cache-Control":"private, no-store, max-age=0",Vary:"Authorization, Cookie"};
  if (!access.ok) {
    Object.entries(headers).forEach(([k,v])=>access.response.headers.set(k,v));
    return access.response;
  }
  const reply = (body:unknown,status:number) => Response.json(body,{status,headers});
  const body = await request.json().catch(()=>null);
  if (typeof body?.id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.id) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 240)
    return reply({error:"请选择一条登录记录，并填写 8 到 240 字的查看原因。"},400);
  const row = await getSupabaseClient().from("login_logs").select("ip_address").eq("id",body.id).maybeSingle();
  if (row.error) return reply({error:"暂时无法读取这条记录。"},503);
  const address = row.data?.ip_address;
  if (typeof address !== "string" || !isIP(address)) return reply({error:"这条记录没有可查看的完整 IP。"},404);
  const audited = await appendAdminGovernanceAudit({
    actorId:access.actor.userId,actorLevel:access.access.adminLevel,permissionKey:"security.manage",
    resource:"login_log",action:"login_ip_reveal",result:"success",reasonCode:"LOGIN_IP_REVEALED",request,
    metadata:{loginLogId:body.id,investigationReason:body.reason.trim(),revealedFields:["raw_ip"]},
  });
  return audited ? reply({address},200) : reply({error:"查看操作暂时无法记入审计，请重试。"},503);
}

/** Audit evidence is retired only by the separately controlled retention job. */
export async function DELETE() {
  return new Response(JSON.stringify({
    success: false,
    error: "审计证据由受控保留策略管理，不能从该列表直接销毁",
    code: "AUDIT_EVIDENCE_RETENTION_MANAGED",
    managedRetention: true,
  }), {
    status: 405,
    headers: { ...JSON_HEADERS, Allow: "GET" },
  });
}
