import { z } from "zod";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { coverHistoryCutoff } from "@/lib/cover-history-retention";
import { CoverReviewPlanSchema } from "@/lib/cover-review-contract";
import { CoverContentAnalysisSchema } from "@/lib/cover-workbench-contract";
import { loadCoverPreparation } from "./cover-prepare-repository";
import { coverReviewAnalysisHash } from "./cover-review-projection";

// A history selection is read-only. Never search by text, title, or most recent order.
export async function readCoverHistoryPlan(userId: string, assetId: string, historyRecordId: string) {
  const db = getSupabaseClient();
  const history = await db.from("cover_generation_history").select("asset_id,history_record_id")
    .eq("user_id", userId).eq("asset_id", assetId).eq("history_record_id", historyRecordId)
    .is("hidden_at", null).gt("created_at", coverHistoryCutoff()).maybeSingle();
  if (history.error) throw new Error("COVER_HISTORY_READ_FAILED");
  if (!history.data) return null;
  const attempt = await db.from("cover_generation_attempts").select("client_idempotency_key,client_trace_id")
    .eq("user_id", userId).eq("surface", "cover-studio").eq("state", "completed")
    .eq("result_asset_id", assetId).eq("history_record_id", historyRecordId).maybeSingle();
  if (attempt.error) throw new Error("COVER_HISTORY_ATTEMPT_READ_FAILED");
  const trace = attempt.data?.client_trace_id;
  if (typeof trace !== "string" || trace !== attempt.data?.client_idempotency_key || !trace.startsWith("coverwb_")) return null;
  const id = z.string().uuid().safeParse(trace.slice("coverwb_".length));
  if (!id.success) return null;
  const child = await loadCoverPreparation(userId, id.data);
  if (!child || child.user_id !== userId || child.id !== id.data || child.preparation.recordKind !== "confirmation") return null;
  const plan = CoverReviewPlanSchema.safeParse(child.preparation.confirmedPlan);
  if (!plan.success) return null;

  // The confirmed draft includes user edits. The parent supplies quoted evidence only.
  const parentId = z.string().uuid().safeParse(child.preparation.originalAnalysisOperationId);
  const parent = parentId.success ? await loadCoverPreparation(userId, parentId.data) : null;
  const analysis = parent && parent.user_id === userId && parent.id === parentId.data
    && coverReviewAnalysisHash(parent) === child.preparation.originalAnalysisHash
    ? CoverContentAnalysisSchema.safeParse(parent.result?.analysis) : null;
  return { draft: plan.data, evidence: analysis?.success ? analysis.data.evidence.map(({ id, quote }) => ({ id, quote })) : [] };
}
