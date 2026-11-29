import { NextRequest, NextResponse } from "next/server";
import { appendAdminGovernanceAudit, authorizeAdminCapability, type AdminCapabilityResult } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { checkPromptInjectionAsync, clearRulesCache, evaluatePromptGuardRules } from "@/lib/prompt-guard";
import {
  canBlockWithRule, GUARD_RULE_COLUMNS, GUARD_TEXT_BYTES, normalizeGuardText,
  parseGuardImport, parseGuardKeyword, type PromptGuardRule,
} from "@/lib/prompt-guard-policy";
import { redactSecurityListText } from "@/lib/security-event-display";

export const dynamic = "force-dynamic";
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
type Authority = Extract<AdminCapabilityResult, { ok: true }>;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function requestBody(request: NextRequest): Promise<Record<string, unknown>> {
  const limit = GUARD_TEXT_BYTES + 4096;
  if (Number(request.headers.get("content-length")) > limit) throw new Error("提交内容过长");
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > limit) throw new Error("提交内容过长");
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("规则格式无效");
  return parsed;
}

function newRule(body: Record<string, unknown>) {
  const keyword = parseGuardKeyword(body.keyword);
  const decision = body.decision_mode ?? "observe";
  const match = body.match_mode ?? "contains";
  if (decision !== "observe" && decision !== "block") throw new Error("请选择观察或拦截");
  if (match !== "exact" && match !== "contains") throw new Error("请选择匹配方式");
  if (decision === "block" && !canBlockWithRule(keyword, match)) throw new Error("少于 4 个字的词条请用整条匹配，或保持观察");
  if (body.is_enabled !== undefined && typeof body.is_enabled !== "boolean") throw new Error("启用状态无效");
  return {
    keyword, decision_mode: decision, match_mode: match, risk_level: decision === "block" ? "high" : "medium",
    is_enabled: body.is_enabled !== false,
    description: redactSecurityListText(body.description, { fallback: "", maxLength: 160 }) || null,
  };
}

async function audit(request: NextRequest, authorization: Authority, action: string, metadata: Record<string, unknown>) {
  await appendAdminGovernanceAudit({
    actorId: authorization.actor.userId, actorLevel: authorization.access.adminLevel,
    permissionKey: "security.manage", action, result: "success", resource: "prompt_guard_rules", request, metadata,
  });
}

export async function GET(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "security.view", { operation: "prompt_guard_rules_read" });
  if (!access.ok) return access.response;
  const page = Math.max(1, Math.min(5000, Number.parseInt(request.nextUrl.searchParams.get("page") || "1", 10) || 1));
  const keyword = (request.nextUrl.searchParams.get("keyword") || "").trim().slice(0, 80);
  let query = getSupabaseAdminClient().from("prompt_guard_rules").select(GUARD_RULE_COLUMNS, { count: "exact" })
    .order("updated_at", { ascending: false, nullsFirst: false }).order("id").range((page - 1) * 25, page * 25 - 1);
  if (keyword) query = query.ilike("keyword", "%" + keyword + "%");
  const { data, error, count } = await query;
  return error ? json({ error: "词库暂时不可读取" }, 503) : json({ rules: data || [], total: count || 0 });
}

export async function POST(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "security.manage", { operation: "prompt_guard_rules_write", requireStepUp: true });
  if (!access.ok) return access.response;
  let body: Record<string, unknown>;
  try { body = await requestBody(request); }
  catch { return json({ error: "提交内容格式无效或超出大小限制" }, 400); }

  const client = getSupabaseAdminClient();
  try {
    if (body.operation === "preview") {
      if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 4000) throw new Error("请输入最多 4000 字的待测内容");
      const guard = body.rule && typeof body.rule === "object"
        ? evaluatePromptGuardRules(body.text, [{ id: "draft", category: "custom", updated_at: "", ...newRule(body.rule as Record<string, unknown>) } as PromptGuardRule])
        : await checkPromptInjectionAsync(body.text);
      return json({
        preview: {
          decision: guard.blocked ? "block" : guard.riskLevel === "safe" ? "pass" : "observe",
          reason: guard.reason || "未命中规则", matchedPatterns: guard.matchedPatterns || [],
        },
      });
    }
    if (body.operation === "import") {
      const batch = parseGuardImport(body.text);
      if (batch.invalidLines.length) return json({ error: "请修正无效行后再提交", invalidLines: batch.invalidLines }, 400);
      if (!batch.keywords.length) throw new Error("没有可导入的词条");
      const { data, error } = await client.rpc("import_prompt_guard_terms", { p_keywords: batch.keywords });
      if (error) return json({ error: "导入未确认，请重新读取词库" }, 503);
      clearRulesCache();
      const summary = { added: Number(data?.added || 0), skipped: Number(data?.skipped || 0) + batch.duplicates };
      await audit(request, access, "prompt_guard_rule_import", summary);
      return json({ summary }, 201);
    }
    const draft = newRule(body);
    const { data: existing, error: readError } = await client.from("prompt_guard_rules").select("keyword").ilike("keyword", draft.keyword);
    if (readError) return json({ error: "无法确认是否已有同名词条" }, 503);
    if (existing?.some((rule: { keyword: string }) => normalizeGuardText(rule.keyword) === normalizeGuardText(draft.keyword))) {
      return json({ error: "该词条已存在，请在原规则上修改" }, 409);
    }
    const { data, error } = await client.from("prompt_guard_rules").insert({ ...draft, category: "custom" }).select(GUARD_RULE_COLUMNS).single();
    if (error?.code === "23505") return json({ error: "该词条已存在，请重新读取" }, 409);
    if (error || !data) return json({ error: "保存未确认，请重新读取词库" }, 503);
    clearRulesCache();
    await audit(request, access, "prompt_guard_rule_create", { id: data.id, decision: data.decision_mode, match: data.match_mode });
    return json({ rule: data }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "提交规则失败" }, 400);
  }
}

export async function PUT(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "security.manage", { operation: "prompt_guard_rules_update", requireStepUp: true });
  if (!access.ok) return access.response;
  try {
    const body = await requestBody(request);
    if (typeof body.id !== "string" || !idPattern.test(body.id)) throw new Error("规则编号无效");
    const client = getSupabaseAdminClient();
    const { data: current, error: readError } = await client.from("prompt_guard_rules").select(GUARD_RULE_COLUMNS).eq("id", body.id).maybeSingle();
    if (readError) return json({ error: "规则暂不可读取" }, 503);
    if (!current) return json({ error: "规则不存在" }, 404);
    if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== current.updated_at) return json({ error: "规则已修改，请刷新" }, 409);
    const inherited = current.decision_mode === "legacy" && body.decision_mode === undefined;
    const draft = newRule({ ...current, ...body, decision_mode: inherited ? "observe" : body.decision_mode ?? current.decision_mode });
    const saved = { ...draft, decision_mode: inherited ? "legacy" : draft.decision_mode,
      risk_level: inherited ? current.risk_level : draft.risk_level, updated_at: new Date().toISOString() };
    let query = client.from("prompt_guard_rules").update(saved).eq("id", body.id);
    query = current.updated_at ? query.eq("updated_at", current.updated_at) : query.is("updated_at", null);
    const { data, error } = await query.select(GUARD_RULE_COLUMNS).maybeSingle();
    if (error?.code === "23505") return json({ error: "该词条已存在" }, 409);
    if (error) return json({ error: "保存未确认，请重新读取词库" }, 503);
    if (!data) return json({ error: "词条已被其他管理员修改" }, 409);
    clearRulesCache();
    await audit(request, access, "prompt_guard_rule_update", { id: data.id, decision: data.decision_mode, enabled: data.is_enabled });
    return json({ rule: data });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "更新失败" }, 400);
  }
}

export async function DELETE() {
  return json({ error: "请停用规则，保留复核所需的历史依据" }, 405);
}
