import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_MARKETPLACE_NAVIGATION, validateMarketplaceNavigation } from "@/lib/marketplace-navigation-version";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { readMarketplaceNavigation } from "@/lib/server/marketplace-navigation-publication";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const errorCopy: Record<string, string> = {
  NAVIGATION_INVALID_REQUEST: "请核对导航操作与版本。",
  NAVIGATION_INVALID_ENTRIES: "请核对所有导航名称、顺序和站内入口。",
  NAVIGATION_IDENTITY_CONFLICT: "已有导航键的入口不可更换或删除。可以停用旧项，再新增导航。",
  NAVIGATION_REQUEST_CONFLICT: "操作编号已用于其他变更，请重新载入。",
  NAVIGATION_REVISION_CONFLICT: "导航已在其他窗口更新。请重新载入后核对草稿。",
  NAVIGATION_DRAFT_CONFLICT: "草稿版本或发布基线已改变。请重新载入。",
  NAVIGATION_ROLLBACK_UNAVAILABLE: "请选择仍可读取的历史发布版本。",
  NAVIGATION_MIGRATION_NOT_READY: "应用广场导航版本存储尚未就绪。",
  NAVIGATION_STATE_UNAVAILABLE: "暂时无法读取或提交应用广场导航，请刷新核对版本。",
};

function failure(code: string, status: number) {
  return NextResponse.json({ code, error: errorCopy[code] ?? errorCopy.NAVIGATION_STATE_UNAVAILABLE }, { status, headers });
}

function validRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function GET(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "models.view", {
    operation: "marketplace_navigation_view", requireStepUp: false,
  });
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await readMarketplaceNavigation(true), { headers });
  } catch (error) {
    return failure(error instanceof Error ? error.message : "NAVIGATION_STATE_UNAVAILABLE", 503);
  }
}

export async function POST(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "models.manage", {
    operation: "marketplace_navigation_change", requireStepUp: true,
  });
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return failure("NAVIGATION_INVALID_REQUEST", 400);

  const { action, requestId, expectedPublishedRevision, expectedDraftRevision, targetRevision } = body;
  if ((action !== "draft" && action !== "publish" && action !== "rollback") ||
    typeof requestId !== "string" || !requestIdPattern.test(requestId) ||
    !validRevision(expectedPublishedRevision) || !validRevision(expectedDraftRevision) ||
    (action !== "draft" && !validRevision(targetRevision))) return failure("NAVIGATION_INVALID_REQUEST", 400);

  const entries = action === "draft" ? validateMarketplaceNavigation(body.entries) : null;
  if (action === "draft" && !entries) return failure("NAVIGATION_INVALID_ENTRIES", 400);

  try {
    const { data, error } = await getSupabaseAdminClient().rpc("apply_marketplace_navigation_revision", {
      p_action: action,
      p_actor_id: access.actor.userId,
      p_request_id: requestId,
      p_expected_published: expectedPublishedRevision,
      p_expected_draft: expectedDraftRevision,
      p_target_revision: action !== "draft" ? targetRevision : null,
      p_entries: action === "rollback" && targetRevision === 0 ? DEFAULT_MARKETPLACE_NAVIGATION : entries,
    });
    if (error) return failure(error.code === "PGRST202" ? "NAVIGATION_MIGRATION_NOT_READY" : "NAVIGATION_STATE_UNAVAILABLE", 503);
    const receipt = data as { revision?: number; replayed?: boolean; code?: string };
    if (receipt.code) return failure(receipt.code, receipt.code.includes("INVALID") ? 400 : 409);
    return NextResponse.json({ receipt }, { headers });
  } catch {
    return failure("NAVIGATION_STATE_UNAVAILABLE", 503);
  }
}
