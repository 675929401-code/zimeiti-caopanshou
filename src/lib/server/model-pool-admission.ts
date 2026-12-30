import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { inspectImageModelAddition } from "@/lib/server/image-model-addition-publication";
import { assertDedicatedVideoCredentials, PlatformConfigurationError, previewPlatformConfigurationRelease, readCurrentPlatformConfiguration, readPlatformConfigurationRelease } from "@/lib/server/platform-configuration-admin";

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

/** Verify the effective credentials in server memory without making a provider request. */
export async function checkConfiguredPoolBindings(checks: PoolAdmissionTarget[]) {
  const db = getSupabaseAdminClient();
  for (const modelTable of ["llm_models", "cover_models", "video_models"] as const) {
    const targets = checks.filter(check => check.modelTable === modelTable);
    if (!targets.length) continue;
    const rows = await db.from(modelTable).select("id,api_key").in("id", targets.map(target => target.probeId));
    if (rows.error) throw new PlatformConfigurationError("POOL_CONFIGURATION_READ_FAILED", "读取候选模型配置失败，请重新预览。");
    const videoKeys: Array<{ id: string; key: string }> = [];
    for (const target of targets) {
      const row = rows.data?.find((model: { id: string; api_key: string }) => model.id === target.probeId);
      let ready = false;
      try { ready = Boolean(row && resolveProviderSecret(row.api_key).trim()); } catch { /* Keep private credentials out of diagnostics. */ }
      if (!ready) throw new PlatformConfigurationError("POOL_CONFIGURATION_CREDENTIAL_UNAVAILABLE", target.name + " 的 API 密钥缺失或无法读取，请更新密钥。");
      if (modelTable === "video_models") videoKeys.push({ id: target.targetId, key: row.api_key });
    }
    if (videoKeys.length) await assertDedicatedVideoCredentials(videoKeys, db);
  }
}

export async function isPrivatePoolTextProbe(id: string) {
  if (!id.startsWith("ad17cafe-")) return false;
  const db = getSupabaseAdminClient();
  const result = await db.from("model_pool_admission_checks").select("release_id").eq("model_table", "llm_models").eq("probe_id", id).maybeSingle();
  if (result.error || !result.data) return false;
  const release = await db.from("model_pool_config_releases").select("status,is_current").eq("id", result.data.release_id).maybeSingle();
  return !release.error && release.data?.status === "validated" && release.data.is_current === false;
}
