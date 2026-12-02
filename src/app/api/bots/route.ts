import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hasCurrentSelfUseGrant, requiresOwnerAgentAccess, uniqueAgentCategory } from "@/lib/agent-catalog-lifecycle";
import { getBotsCache, setBotsCache } from "@/lib/bots-cache";
import { getTokenFromHeaders, verifyToken } from "@/lib/auth";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { normalizeAgentPresetFields } from "@/lib/agent-preset-schema";
import { toPublicModelId } from "@/lib/public-model-dto";
import { getAgentNavigationKey, getIndependentAgentCategoryKey } from "@/lib/agent-category-access";
import { readMemberPermissionSnapshot } from "@/lib/server/member-permission-authority";
import { canReadOwnerInternalAgentCatalog } from "@/lib/server/internal-agent-catalog-access";
import { publicStoryboardDirectorOutputStyle } from "@/lib/storyboard-director-public-output-style";
import { isPublishedAgentPreview, type AgentCatalogPreview } from "@/lib/agent-catalog-preview";
import { displayCategory } from "@/lib/business-ip/catalog";

type AgentRecord = Record<string, unknown>;
type CategoryRecord = { id: string; name: string; visibility?: string | null; is_active?: boolean | null; independent_member_access?: boolean };

const AGENT_SELECT =
  "id,name,description,avatar,source,bot_id,model,category,sort_order,cost_per_message,base_fee,is_active,preset_fields,user_access,model_id,cover_url,enable_think_tags,deep_thinking_type,enable_web_search,guide_message,response_format,token_billing_enabled,output_style";

async function getData() {
  try {
    const supabase = getSupabaseClient();
    const [agentResult, categoryResult] = await Promise.all([
      supabase.from("agents")
        .select(AGENT_SELECT)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true }),
      supabase.from("categories").select("id, name, visibility, is_active, independent_member_access"),
    ]);

    if (agentResult.error) throw agentResult.error;

    if (categoryResult.error) throw categoryResult.error;
    return {
      agents: (agentResult.data || []) as AgentRecord[],
      categories: (categoryResult.data || []) as CategoryRecord[],
      source: "supabase" as const,
    };
  } catch (error) {
    console.error("[bots] Supabase data source unavailable:", error);
    throw error;
  }
}

function formatAgent(agent: AgentRecord) {
  const outputStyle = publicStoryboardDirectorOutputStyle(agent.id, agent.output_style);
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description || "",
    icon_url: agent.avatar || "",
    source: agent.source,
    bot_id: agent.bot_id || "",
    model: agent.model || "",
    category: agent.category || "通用",
    sort_order: agent.sort_order || 0,
    cost_per_message: agent.cost_per_message || 0,
    base_fee: agent.base_fee || 0,
    is_active: agent.is_active !== false,
    preset_fields: normalizeAgentPresetFields(agent.preset_fields || []),
    user_access: agent.user_access || "available",
    model_id: agent.model_id || null,
    model_public_id: agent.source === "llm" && agent.model_id ? toPublicModelId("chat", String(agent.model_id)) : null,
    cover_url: agent.cover_url || "",
    enable_think_tags: agent.enable_think_tags || false,
    deep_thinking_type: agent.deep_thinking_type ?? 0,
    enable_web_search: agent.enable_web_search ?? false,
    guide_message: agent.guide_message || "",
    response_format: agent.response_format || null,
    token_billing_enabled: !!agent.token_billing_enabled,
    deleted_at: agent.deleted_at || null,
    model_billing: null,
    ...(outputStyle ? { output_style: outputStyle } : {}),
  };
}

async function readCatalogAccess(request: NextRequest, token: string | null) {
  const payload = token ? await verifyToken(token) : null;
  if (!payload?.userId) return { isAdmin: false, ownerSelfUse: false, allowedNavigationKeys: null };
  const [isAdmin, permission] = await Promise.all([
    payload.role === "admin" ? canReadOwnerInternalAgentCatalog(request) : false,
    readMemberPermissionSnapshot(payload.userId, { knownRole: payload.role }),
  ]);
  if (permission.authorityStatus !== "ready" || !permission.integrityValid) {
    throw new Error(`MEMBER_PERMISSION_${permission.authorityStatus.toUpperCase()}`);
  }
  const ownerSelfUse = isAdmin && hasCurrentSelfUseGrant(permission);
  const allowedNavigationKeys = new Set(permission.agentNavigationKeys);
  if (!ownerSelfUse) allowedNavigationKeys.delete("自用");
  return { isAdmin, ownerSelfUse, allowedNavigationKeys };
}

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const token = getTokenFromHeaders(request.headers);
    const cacheKey = token ? null : `bots:${url.search}:anon`;
    const cached = cacheKey ? getBotsCache(cacheKey) : null;
    if (cached) {
      return NextResponse.json(cached, { headers: { "X-Cache": "HIT" } });
    }

    const [{ agents, categories }, { isAdmin, ownerSelfUse, allowedNavigationKeys }] = await Promise.all([
      getData(),
      readCatalogAccess(request, token),
    ]);

    const visibleAgents = agents.filter((agent) => {
      if (agent.deleted_at != null) return false;
      const category = String(agent.category || "通用");
      const categoryRecord = uniqueAgentCategory(categories,category);
      if (category === "自用" && !ownerSelfUse) return false;
      if (!categoryRecord || (!isAdmin && (categoryRecord.is_active === false || requiresOwnerAgentAccess({ category, user_access: agent.user_access }, categoryRecord)))) return false;
      if (isPublishedAgentPreview(agent, categoryRecord) && (agent.user_access === "view_only" || !isAdmin)) return false;
      if (!allowedNavigationKeys && categoryRecord.independent_member_access) return false;
      if (allowedNavigationKeys !== null) {
        const navigationKey = getAgentNavigationKey({
          id: String(agent.id || ""),
          name: String(agent.name || ""),
          category,
        }, categoryRecord);
        if (!navigationKey || !allowedNavigationKeys.has(navigationKey)) return false;
      }
      return true;
    });

    const formattedAgents = visibleAgents.map(formatAgent);
    // Only previously visible, publicly listed cards may appear during account revalidation.
    // Self-use, private, inactive, preview-only and independent-member listings wait for the new response.
    const publicReturnIds = allowedNavigationKeys && url.searchParams.get("shape") === "agents"
      ? visibleAgents.filter(agent => {
          const category = uniqueAgentCategory(categories, String(agent.category || "通用"));
          return category && category.is_active !== false && !category.independent_member_access
            && agent.is_active !== false && (agent.user_access ?? "available") === "available"
            && !requiresOwnerAgentAccess({ category: agent.category, user_access: agent.user_access }, category)
            && !isPublishedAgentPreview(agent, category);
        }).map(agent => agent.id)
      : [];
    const previews: AgentCatalogPreview[] = [];
    if (allowedNavigationKeys && url.searchParams.get("shape") === "agents") {
      const visibleIds = new Set(visibleAgents.map(agent => agent.id));
      for (const agent of agents) {
        if (visibleIds.has(agent.id) || agent.deleted_at != null || typeof agent.id !== "string") continue;
        const category = uniqueAgentCategory(categories, agent.category);
        if (!category || !isPublishedAgentPreview(agent, category)) continue;
        const name = String(agent.name ?? "").trim();
        if (!name) continue;
        const independentKey = category.name === "自用" ? null : getIndependentAgentCategoryKey(category);
        previews.push({
          id: agent.id,
          name,
          description: String(agent.description ?? ""),
          categoryKey: independentKey ?? displayCategory({ id: agent.id, name, category: category.name }),
          categoryLabel: independentKey ? category.name : "",
        });
      }
    }
    // The legacy default keeps both aliases for external callers. The main
    // client asks for one canonical array so the same 70 records are not sent
    // twice during chat bootstrap.
    const result = url.searchParams.get("shape") === "agents"
      ? { agents: formattedAgents, navigationKeys: allowedNavigationKeys ? [...allowedNavigationKeys] : null, previews, publicReturnIds }
      : { bots: formattedAgents, agents: formattedAgents, navigationKeys: allowedNavigationKeys ? [...allowedNavigationKeys] : null };
    if (token && url.searchParams.get("shape") === "agents") {
      // The validator describes this authorized projection, including its access flags.
      const body = JSON.stringify(result);
      const opaqueTag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
      const headers = { ETag: `W/${opaqueTag}`, "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
      const validators = request.headers.get("if-none-match")?.split(",") ?? [];
      if (validators.some(value => value.trim() === "*" || value.trim().replace(/^W\//, "") === opaqueTag)) {
        return new Response(null, { status: 304, headers });
      }
      return new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
    }
    if (cacheKey) setBotsCache(cacheKey, result);
    return NextResponse.json(result, token ? { headers: { "Cache-Control": "private, no-store" } } : undefined);
  } catch (error) {
    console.error("Error fetching agents:", error);
    return NextResponse.json({ error: "Realtime agent data unavailable" }, { status: 503 });
  }
}
