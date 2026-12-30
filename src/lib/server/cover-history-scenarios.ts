import { getSupabaseClient } from "@/storage/database/supabase-client";
import { coverMaterialScenario, coverPlanScenario, type CoverCreationScenario } from "../cover-creation-scenario";
import type { CoverCompositionPlan } from "../cover-composition";

type HistoryEntry = { assetId?: string; historyRecordId?: string; clientTraceId?: string; clientIdempotencyKey?: string; renderPlan?: CoverCompositionPlan; imageOrigin?: string };
type Link = { result_asset_id: string; history_record_id: string; client_trace_id: string; client_idempotency_key: string };
type Preparation = { id: string; materials: Parameters<typeof coverMaterialScenario>[0] };

// Resolve the same owner + asset + history receipt as readCoverHistoryPlan, in
// two batched reads. No prompts, user material or operation IDs leave this helper.
export async function classifyCoverHistory(userId: string, entries: HistoryEntry[]) {
  const db = getSupabaseClient();
  const assets = entries.flatMap(item => item.assetId && item.historyRecordId ? [item.assetId] : []);
  const links = assets.length ? await db.from("cover_generation_attempts")
    .select("result_asset_id,history_record_id,client_trace_id,client_idempotency_key")
    .eq("user_id", userId).eq("surface", "cover-studio").eq("state", "completed").in("result_asset_id", assets)
    : { data: [], error: null };
  if (links.error) throw new Error("COVER_HISTORY_LINK_UNAVAILABLE");
  const byReceipt = new Map((links.data as Link[]).map(link => [link.result_asset_id + "/" + link.history_record_id, link]));
  const operations = entries.map(entry => {
    const link = byReceipt.get(entry.assetId + "/" + entry.historyRecordId);
    const trace = link?.client_trace_id ?? entry.clientTraceId;
    if (!trace || trace !== (link?.client_idempotency_key ?? entry.clientIdempotencyKey)) return;
    return /^coverwb_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/iu.exec(trace)?.[1];
  });
  const ids = [...new Set(operations.filter((id): id is string => Boolean(id)))];
  const prepared = ids.length ? await db.from("cover_prepare_operations").select("id,materials")
    .eq("user_id", userId).in("id", ids) : { data: [], error: null };
  if (prepared.error) throw new Error("COVER_HISTORY_SOURCE_UNAVAILABLE");
  const sources = new Map<string, CoverCreationScenario>();
  for (const row of prepared.data as Preparation[]) {
    if (Array.isArray(row.materials?.assets)) sources.set(row.id, coverMaterialScenario(row.materials));
  }
  return entries.map((entry, i) => sources.get(operations[i] || "") ?? coverPlanScenario(entry.renderPlan, entry.imageOrigin));
}

export async function latestCoverAnalysisId(userId: string, scenario: CoverCreationScenario) {
  // Only look up an analysis, never a generated image or another mode's confirmation.
  const pageSize = 40;
  for (let offset = 0; ; offset += pageSize) {
    const result = await getSupabaseClient().from("cover_prepare_operations")
      .select("id,materials,kind:preparation->>recordKind").eq("user_id", userId).eq("state", "plan_ready")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + pageSize - 1);
    if (result.error) throw new Error("COVER_HISTORY_SOURCE_UNAVAILABLE");
    const rows = result.data as Array<Preparation & { kind?: string }>;
    const match = rows.find(row => row.kind !== "confirmation" && Array.isArray(row.materials?.assets)
      && coverMaterialScenario(row.materials) === scenario);
    if (match || rows.length < pageSize) return match?.id;
  }
}
