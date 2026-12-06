import type { getSupabaseClient } from "@/storage/database/supabase-client";

/** Saved cover compositions have a rolling lifetime measured from their original save. */
export const COVER_HISTORY_DAYS = 15;
export const COVER_HISTORY_LIFETIME_MS = COVER_HISTORY_DAYS * 24 * 60 * 60 * 1000;
export const coverHistoryCutoff = (now = Date.now()) => new Date(now - COVER_HISTORY_LIFETIME_MS).toISOString();

export function isCoverRenderTrace(value: unknown): boolean {
  return typeof value === "string" && /^cover_render_[0-9a-f]{64}$/u.test(value);
}

/** Old covers may predate the dedicated upload and generator provenance markers. */
export async function coverSourceStatus(
  db: ReturnType<typeof getSupabaseClient>, userId: string, assetId: string,
  source: unknown, meta: unknown,
): Promise<"allowed" | "unavailable" | "unrelated"> {
  const provenance = (meta as { coverGeneratedExport?: { schema?: string } } | null)?.coverGeneratedExport;
  if (source === "cover-material" || (source === "image-workbench" && provenance?.schema === "cover_generated_export/1")) return "allowed";
  if (source !== "image-generation" && source !== "image-workbench") return "unrelated";
  const existing = await db.from("cover_generation_history").select("asset_id")
    .eq("user_id", userId).eq("background_asset_id", assetId)
    .is("hidden_at", null).gt("created_at", coverHistoryCutoff()).limit(1).maybeSingle();
  return existing.error ? "unavailable" : existing.data ? "allowed" : "unrelated";
}
