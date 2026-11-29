/**
 * 防护日志管理 API — 管理员查看提示词拦截统计
 */
import { NextRequest } from "next/server";
import { appendAdminGovernanceAudit, authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const memberIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
import { AGENT_NAVIGATION_OPTIONS } from "@/lib/agent-category-access";
import {
  maskSecurityUserId,
  normalizeSecurityEventDisplayText,
  redactSecurityListText,
} from "@/lib/security-event-display";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const GUARD_LOG_COLUMNS = "id,user_id,user_display_name,agent_name,agent_source,message_preview,risk_level,reason,matched_patterns,blocked_at,decision,review_status";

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
    const access = await authorizeAdminCapability(request, "security.view", { operation: "prompt_guard_log_list" });
    if (!access.ok) return access.response;

    const url = new URL(request.url);
    const page = boundedInteger(url.searchParams.get("page"), 1, 1, 100_000);
    const pageSize = boundedInteger(url.searchParams.get("pageSize"), 20, 1, 100);
    const source = url.searchParams.get("source"); // llm/coze/coding
    const riskLevel = url.searchParams.get("riskLevel"); // medium/high

    if (source && !new Set(["llm", "coze", "coding"]).has(source)) {
      return jsonResponse({ error: "来源筛选值无效", code: "INVALID_SOURCE" }, 400);
    }
    if (riskLevel && !new Set(["medium", "high"]).has(riskLevel)) {
      return jsonResponse({ error: "风险等级筛选值无效", code: "INVALID_RISK_LEVEL" }, 400);
    }

    const decision = url.searchParams.get("decision");
    const review = url.searchParams.get("review");
    if ((decision && !["block", "observe"].includes(decision))
        || (review && !["pending", "confirmed", "false_positive"].includes(review))) {
      return jsonResponse({ error: "筛选条件无效" }, 400);
    }
    const client = getSupabaseAdminClient();

    // 构建查询
    let query = client
      .from("prompt_guard_logs")
      .select(GUARD_LOG_COLUMNS, { count: "exact" })
      .order("blocked_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (source) query = query.eq("agent_source", source);
    if (riskLevel) query = query.eq("risk_level", riskLevel);

    if (decision) query = query.eq("decision", decision);
    if (review) query = query.eq("review_status", review);

    const { data, count, error } = await query;

    if (error) {
      console.error("[admin/guard-logs] list query failed", error);
      return jsonResponse({ error: "防护日志暂时不可用", code: "GUARD_LOGS_UNAVAILABLE" }, 503);
    }

    // 统计摘要
    const countLogs = () => client.from("prompt_guard_logs").select("id", { count: "exact", head: true });
    const [observed, blocked, pending, falsePositive] = await Promise.all([
      countLogs().eq("decision", "observe"), countLogs().eq("decision", "block"),
      countLogs().eq("review_status", "pending"), countLogs().eq("review_status", "false_positive"),
    ]);
    if ([observed, blocked, pending, falsePositive].some((result) => result.error)) {
      return jsonResponse({ error: "防护日志统计暂时不可用", code: "GUARD_LOGS_SUMMARY_UNAVAILABLE" }, 503);
    }

    // ── 关联用户学院信息 ──
    // 收集所有日志中的 user_id，从 users 表查 allowed_categories，再映射到分类名称
    const userIds = [...new Set<string>((data || []).map((l: { user_id: string }) => l.user_id).filter(Boolean))];
    const userAcademyMap: Record<string, string> = {}; // user_id → 学院名称
    const userDisplayNameMap: Record<string, string> = {}; // user_id / username → 当前权威展示名

    if (userIds.length > 0) {
      try {
        // 按用户ID（可能是UUID）和用户名两种方式查找
        const idValues = userIds.filter((id) => memberIdPattern.test(id));
        const names = userIds.filter((id) => !memberIdPattern.test(id));
        const userColumns = "id, username, display_name, allowed_categories";
        const [byId, byName, categoryList] = await Promise.all([
          idValues.length ? client.from("users").select(userColumns).in("id", idValues) : null,
          names.length ? client.from("users").select(userColumns).in("username", names) : null,
          client.from("categories").select("id, name"),
        ]);

        // 合并去重
        type UserLookup = { display_name: string | null; allowed_categories: string[] | null };
        const userMap = new Map<string, UserLookup>();
        for (const u of (byId?.data || []) as Array<{ id: string; username: string; display_name: string | null; allowed_categories: string[] | null }>) {
          const lookup = { display_name: u.display_name, allowed_categories: u.allowed_categories };
          userMap.set(u.id, lookup);
        }
        for (const u of (byName?.data || []) as Array<{ id: string; username: string; display_name: string | null; allowed_categories: string[] | null }>) {
          const lookup = { display_name: u.display_name, allowed_categories: u.allowed_categories };
          if (u.username && !memberIdPattern.test(u.username)) userMap.set(u.username, lookup);
        }

        const catNameMap: Record<string, string> = {};
        for (const c of (categoryList.data || []) as Array<{ id: string; name: string }>) {
          catNameMap[c.id] = c.name;
        }
        for (const navigation of AGENT_NAVIGATION_OPTIONS) {
          catNameMap[navigation.key] = navigation.label;
        }

        // 为每个 user_id 映射学院名称
        for (const uid of userIds as string[]) {
          const userInfo = userMap.get(uid);
          if (userInfo?.display_name) {
            userDisplayNameMap[uid] = normalizeSecurityEventDisplayText(userInfo.display_name, {
              fallback: "未知用户",
              maxLength: 80,
            });
          }
          if (userInfo?.allowed_categories && Array.isArray(userInfo.allowed_categories) && userInfo.allowed_categories.length > 0) {
            const names = userInfo.allowed_categories
              .map((cid: string) => catNameMap[cid])
              .filter(Boolean);
            userAcademyMap[uid] = names.join("、") || "无智能体权限";
          } else {
            userAcademyMap[uid] = "无智能体权限";
          }
        }
      } catch (e) {
        console.error("[GuardLogs] Failed to fetch user academy info:", e);
      }
    }

    // 为每条日志注入 user_academy 字段
    const logsWithAcademy = (data || []).map((log: Record<string, unknown>) => {
      const rawUserId = String(log.user_id ?? "");
      const matchedPatterns = Array.isArray(log.matched_patterns)
        ? log.matched_patterns
            .map((pattern) => redactSecurityListText(pattern, { fallback: "", maxLength: 60 }))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      return {
        id: String(log.id ?? ""),
        user_id: maskSecurityUserId(rawUserId),
        user_display_name: redactSecurityListText(
          userDisplayNameMap[rawUserId]
            || normalizeSecurityEventDisplayText(log.user_display_name, { fallback: "未知用户", maxLength: 80 }),
          { fallback: "未知用户", maxLength: 80 },
        ),
        user_academy: normalizeSecurityEventDisplayText(userAcademyMap[rawUserId], { fallback: "未配置", maxLength: 120 }),
        agent_name: redactSecurityListText(log.agent_name, { fallback: "未知智能体", maxLength: 120 }),
        agent_source: normalizeSecurityEventDisplayText(log.agent_source, { fallback: "unknown", maxLength: 40 }),
        message_preview: redactSecurityListText(log.message_preview, { fallback: "内容已隐藏", maxLength: 200 }),
        risk_level: normalizeSecurityEventDisplayText(log.risk_level, { fallback: "medium", maxLength: 20 }),
        reason: redactSecurityListText(log.reason, { fallback: "风险规则命中", maxLength: 160 }),
        matched_patterns: matchedPatterns,
        blocked_at: String(log.blocked_at ?? ""),
        decision: log.decision,
        review_status: log.review_status,
      };
    });

    const summary = {
      observed: observed.count || 0, blocked: blocked.count || 0,
      pending: pending.count || 0, falsePositive: falsePositive.count || 0,
    };

    return jsonResponse({
        logs: logsWithAcademy,
        total: count || 0,
        page,
        pageSize,
        summary,
      });
  } catch (error: unknown) {
    console.error("[admin/guard-logs] unexpected failure", error);
    return jsonResponse({ error: "防护日志服务暂时不可用", code: "GUARD_LOGS_INTERNAL_ERROR" }, 500);
  }
}

async function investigation(request: NextRequest, review: boolean) {
  const operation = review ? "prompt_guard_review" : "prompt_guard_investigation";
  const access = await authorizeAdminCapability(request, "security.manage", { operation: operation + "_authority", requireStepUp: true });
  if (!access.ok) return access.response;
  if (Number(request.headers.get("content-length")) > 8192) return jsonResponse({ error: "请求过长" }, 400);
  const raw = await request.text();
  if (raw.length > 8192) return jsonResponse({ error: "请求过长" }, 400);
  let body;
  try { body = JSON.parse(raw); } catch { return jsonResponse({ error: "请求格式无效" }, 400); }
  const id = body?.id;
  const note = redactSecurityListText(body?.reason, { fallback: "", maxLength: 240 }).trim();
  if (typeof id !== "string" || !memberIdPattern.test(id) || note.length < 4) {
    return jsonResponse({ error: "请输入至少 4 个字的复核说明" }, 400);
  }
  const client = getSupabaseAdminClient();
  const { data: row, error } = await client.from("prompt_guard_logs")
    .select("id,user_id,agent_ref,trace_ref,conversation_ref,rule_ids,blocked_at,decision,review_status,review_note,reviewed_at")
    .eq("id", id).maybeSingle();
  if (error) return jsonResponse({ error: "记录暂时无法读取" }, 503);
  if (!row) return jsonResponse({ error: "记录不存在" }, 404);
  const memberId = memberIdPattern.test(row.user_id || "") ? String(row.user_id) : "";
  const audit = {
    actorId: access.actor.userId, actorLevel: access.access.adminLevel,
    permissionKey: "security.manage", action: operation, request,
    targetUserId: memberId || null, resource: "prompt_guard_logs", metadata: { id, reason: note },
  };
  if (review) {
    if (!["confirmed", "false_positive"].includes(body.status)) return jsonResponse({ error: "请选择复核结论" }, 400);
    const { data, error: reviewError } = await client.rpc("review_prompt_guard_log", {
      p_log_id: id, p_status: body.status, p_note: note, p_actor_id: access.actor.userId,
    });
    if (reviewError?.code === "40001") return jsonResponse({ error: "已完成复核，请刷新记录" }, 409);
    if (reviewError || !data) return jsonResponse({ error: "复核未确认，请刷新记录" }, 503);
    await appendAdminGovernanceAudit({ ...audit, result: "success", metadata: { id, status: body.status } });
    return jsonResponse({ review: { ...data, reviewNote: note } });
  }
  if (!await appendAdminGovernanceAudit({ ...audit, result: "allowed" })) {
    return jsonResponse({ error: "调查访问记录暂时无法保存，请稍后再试" }, 503);
  }

  const occurredAt = Date.parse(row.blocked_at);
  const [member, conversation, attempts] = await Promise.all([
    memberId ? client.from("users").select("id,username,display_name").eq("id", memberId).maybeSingle() : null,
    memberId && row.conversation_ref ? client.from("conversations").select("id").eq("user_id", memberId)
      .eq("id", row.conversation_ref).maybeSingle() : null,
    memberId && Number.isFinite(occurredAt) ? client.from("llm_request_attempts")
      .select("client_request_id,state,updated_at")
      .eq("user_id", memberId)
      .gte("updated_at", new Date(occurredAt - 30 * 60 * 1000).toISOString())
      .lte("updated_at", new Date(occurredAt + 30 * 60 * 1000).toISOString())
      .order("updated_at", { ascending: false }).limit(11) : null,
  ]);
  return jsonResponse({ investigation: {
    member: member?.data ? { id: member.data.id, name: redactSecurityListText(member.data.display_name, { fallback: "会员", maxLength: 80 }), username: redactSecurityListText(member.data.username, { fallback: "", maxLength: 80 }) } : null,
    conversationRef: conversation?.data?.id || null,
    traceRef: redactSecurityListText(row.trace_ref, { fallback: "", maxLength: 100 }),
    agentRef: redactSecurityListText(row.agent_ref, { fallback: "", maxLength: 100 }),
    ruleIds: Array.isArray(row.rule_ids) ? row.rule_ids.filter((ruleId: unknown) => typeof ruleId === "string" && memberIdPattern.test(ruleId)).slice(0, 12) : [],
    reviewStatus: row.review_status,
    reviewNote: redactSecurityListText(row.review_note, { fallback: "", maxLength: 240 }),
    reviewedAt: row.reviewed_at,
    operations: [
      { operation: "本次对话", phase: "提示词防护", outcome: row.decision === "observe" ? "仅观察" : "已拦截", sameRequest: true, occurredAt: row.blocked_at },
      ...(attempts?.data || []).map((entry: { client_request_id: string; state: string; updated_at: string }) => {
        const stateLabels: Record<string, string> = {
          running: "处理中", succeeded: "已完成", failed: "失败", failed_unknown: "结果待确认", reconciliation_required: "待核对",
        };
        return {
          operation: "对话请求", phase: "处理记录", outcome: stateLabels[entry.state] || "状态待确认",
          sameRequest: !!row.trace_ref && entry.client_request_id === row.trace_ref,
          occurredAt: entry.updated_at,
        };
      }),
    ].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    partial: Boolean(member?.error || conversation?.error || attempts?.error),
  } });
}

export async function POST(request: NextRequest) { return investigation(request, false); }
export async function PATCH(request: NextRequest) { return investigation(request, true); }

/** Audit evidence is retired only by the separately controlled retention job. */
export async function DELETE() {
  return new Response(JSON.stringify({
    success: false,
    error: "审计证据由受控保留策略管理，不能从该列表直接销毁",
    code: "AUDIT_EVIDENCE_RETENTION_MANAGED",
    managedRetention: true,
  }), {
    status: 405,
    headers: { ...JSON_HEADERS, Allow: "GET, POST, PATCH" },
  });
}
