import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/lib/api-middleware";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import {
  asPreferencesClient,
  expectedScopeForKey,
  isSupportedPreferenceKey,
  resetStoredPreference,
  resolveAgentBooleanPreference,
  validatePreferenceValue,
  writeStoredPreference,
  PreferenceValidationError,
  type PreferenceScope,
} from "@/lib/server/user-preferences";

const RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Cookie",
};

const GLOBAL_DEEP_THINKING_DEFAULT = false;

type TargetValidation =
  | { ok: true; agentDefault: boolean }
  | { ok: false; status: number; error: string };

async function validateAgentTarget(supabase: ReturnType<typeof asPreferencesClient>, agentId: string): Promise<TargetValidation> {
  const { data, error } = await supabase
    .from("agents" as never)
    .select("id,is_active,deleted_at,deep_thinking_type" as never)
    .eq("id" as never, agentId as never)
    .is("deleted_at" as never, null)
    .maybeSingle();
  if (error) return { ok: false, status: 503, error: "智能体配置暂时无法确认，请稍后重试" };
  if (!data) return { ok: false, status: 404, error: "智能体不存在或已下线" };
  const row = data as unknown as { is_active?: boolean | null; deep_thinking_type?: number | null };
  return { ok: true, agentDefault: Number(row.deep_thinking_type || 0) > 0 };
}

function parseScope(raw: string | null): PreferenceScope | null {
  if (raw === "agent" || raw === "feature" || raw === "ui") return raw;
  return null;
}

/**
 * GET /api/user-preferences?scope=agent&target_id=<agentId>&key=deep_thinking
 * 返回解析后的值：用户偏好 > 智能体默认 > 全局默认。
 */
export async function GET(req: NextRequest) {
  return withAuth(req, async (user) => {
    const client = asPreferencesClient(getSupabaseClient());
    const scope = parseScope(req.nextUrl.searchParams.get("scope"));
    const targetId = (req.nextUrl.searchParams.get("target_id") || "").trim();
    const key = (req.nextUrl.searchParams.get("key") || "").trim();
    if (!scope || !targetId || !key) {
      return NextResponse.json({ error: "缺少 scope / target_id / key" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (!isSupportedPreferenceKey(key) || expectedScopeForKey(key) !== scope) {
      return NextResponse.json({ error: "不支持的偏好项" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (scope === "agent") {
      const target = await validateAgentTarget(client, targetId);
      if (!target.ok) return NextResponse.json({ error: target.error }, { status: target.status, headers: RESPONSE_HEADERS });
      const resolved = await resolveAgentBooleanPreference(client, {
        userId: user.id,
        agentId: targetId,
        key,
        agentDefault: target.agentDefault,
        globalDefault: GLOBAL_DEEP_THINKING_DEFAULT,
      });
      return NextResponse.json({ scope, target_id: targetId, key, ...resolved }, { headers: RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: "该偏好暂未开放" }, { status: 400, headers: RESPONSE_HEADERS });
  });
}

/**
 * PUT /api/user-preferences
 * body: { scope, target_id, key, value }
 * 写入用户显式偏好（覆盖智能体默认），并记录审计事件。
 */
export async function PUT(req: NextRequest) {
  return withAuth(req, async (user) => {
    const client = asPreferencesClient(getSupabaseClient());
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    const scope = parseScope(typeof body.scope === "string" ? body.scope : null);
    const targetId = typeof body.target_id === "string" ? body.target_id.trim() : "";
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!scope || !targetId || !key) {
      return NextResponse.json({ error: "缺少 scope / target_id / key" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (!isSupportedPreferenceKey(key) || expectedScopeForKey(key) !== scope) {
      return NextResponse.json({ error: "不支持的偏好项" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (!validatePreferenceValue(key, body.value)) {
      return NextResponse.json({ error: "偏好值不合法" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (scope !== "agent") {
      return NextResponse.json({ error: "该偏好暂未开放" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    const target = await validateAgentTarget(client, targetId);
    if (!target.ok) return NextResponse.json({ error: target.error }, { status: target.status, headers: RESPONSE_HEADERS });
    try {
      const stored = await writeStoredPreference(client, {
        userId: user.id,
        scope,
        targetId,
        key,
        value: body.value,
      });
      return NextResponse.json({
        scope,
        target_id: targetId,
        key,
        value: stored.value,
        source: "user",
        stored: true,
      }, { headers: RESPONSE_HEADERS });
    } catch (error) {
      const status = error instanceof PreferenceValidationError ? 400 : 503;
      return NextResponse.json({ error: error instanceof PreferenceValidationError ? "偏好参数不合法" : "偏好保存失败，请稍后重试" }, { status, headers: RESPONSE_HEADERS });
    }
  });
}

/**
 * DELETE /api/user-preferences?scope=agent&target_id=<agentId>&key=deep_thinking
 * 恢复默认：删除显式偏好，返回新的解析值。
 */
export async function DELETE(req: NextRequest) {
  return withAuth(req, async (user) => {
    const client = asPreferencesClient(getSupabaseClient());
    const scope = parseScope(req.nextUrl.searchParams.get("scope"));
    const targetId = (req.nextUrl.searchParams.get("target_id") || "").trim();
    const key = (req.nextUrl.searchParams.get("key") || "").trim();
    if (!scope || !targetId || !key) {
      return NextResponse.json({ error: "缺少 scope / target_id / key" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (!isSupportedPreferenceKey(key) || expectedScopeForKey(key) !== scope) {
      return NextResponse.json({ error: "不支持的偏好项" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    if (scope !== "agent") {
      return NextResponse.json({ error: "该偏好暂未开放" }, { status: 400, headers: RESPONSE_HEADERS });
    }
    const target = await validateAgentTarget(client, targetId);
    if (!target.ok) return NextResponse.json({ error: target.error }, { status: target.status, headers: RESPONSE_HEADERS });
    try {
      await resetStoredPreference(client, { userId: user.id, scope, targetId, key });
    } catch {
      return NextResponse.json({ error: "恢复默认失败，请稍后重试" }, { status: 503, headers: RESPONSE_HEADERS });
    }
    const resolved = await resolveAgentBooleanPreference(client, {
      userId: user.id,
      agentId: targetId,
      key,
      agentDefault: target.agentDefault,
      globalDefault: GLOBAL_DEEP_THINKING_DEFAULT,
    });
    return NextResponse.json({ scope, target_id: targetId, key, ...resolved }, { headers: RESPONSE_HEADERS });
  });
}
