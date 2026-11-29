import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { inspectImageModelAddition } from "@/lib/server/image-model-addition-publication";
import { PlatformConfigurationError, previewPlatformConfigurationRelease, readCurrentPlatformConfiguration, readPlatformConfigurationRelease } from "@/lib/server/platform-configuration-admin";

export type PoolAdmissionTarget = { modelTable: "llm_models" | "cover_models" | "video_models"; name: string; targetId: string; probeId: string; textPassed: boolean; needsVision: boolean; visionPassed: boolean; passed: boolean };

export async function prepareModelPoolAdmission(actorId: string, releaseId: string, previewHash: string) {
  const preview = await previewPlatformConfigurationRelease("model-pool", releaseId);
  if (preview.previewSha256 !== previewHash) throw new PlatformConfigurationError("POOL_ADMISSION_STALE", "候选或基础版本已经变化，请重新查看差异。");
  const [current, candidate] = await Promise.all([
    readCurrentPlatformConfiguration("model-pool"), readPlatformConfigurationRelease("model-pool", releaseId),
  ]);
  const addition = current && !candidate.rollback_target_id ? inspectImageModelAddition(current.snapshot, candidate.snapshot) : null;
  const result = await getSupabaseAdminClient().rpc("prepare_pool_admission", {
    p_actor: actorId, p_release: releaseId, p_snapshot_hash: preview.candidate.snapshotSha256,
    p_base: preview.current?.releaseId ?? null, p_base_hash: preview.current?.snapshotSha256 ?? null,
    p_image_only: addition && !preview.credentialChanges?.some(row => row.modelKey !== "cover_models:" + addition.targetId) ? addition.targetId : null,
  });
  if (result.error || !Array.isArray(result.data)) {
    const code = String(result.error?.message || "");
    throw new PlatformConfigurationError("POOL_ADMISSION_PREPARATION_FAILED", "无法准备候选模型检查。请核对配置和基础版本。" + (/^[A-Z][A-Z0-9_]{2,100}$/.test(code) ? "（" + code + "）" : ""));
  }
  return result.data as PoolAdmissionTarget[];
}

export async function isPrivatePoolTextProbe(id: string) {
  if (!id.startsWith("ad17cafe-")) return false;
  const db = getSupabaseAdminClient();
  const result = await db.from("model_pool_admission_checks").select("release_id").eq("model_table", "llm_models").eq("probe_id", id).maybeSingle();
  if (result.error || !result.data) return false;
  const release = await db.from("model_pool_config_releases").select("status,is_current").eq("id", result.data.release_id).maybeSingle();
  return !release.error && release.data?.status === "validated" && release.data.is_current === false;
}
