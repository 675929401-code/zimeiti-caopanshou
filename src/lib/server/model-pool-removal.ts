import {
  configurationSha256, diffModelPoolSnapshots, validateModelPoolSnapshot, type ModelPoolSnapshot,
} from "@/lib/platform-configuration-contract";
import { RETIRED_MODEL_PROVIDER, isCurrentResourceModel } from "@/lib/model-retirement";
import { toPublicModelId } from "@/lib/public-model-dto";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { assertPlatformConfigurationPublishReady, readCurrentPlatformConfiguration } from "./platform-configuration-admin";

const tables = { drawing: "cover_models", text: "llm_models", video: "video_models" } as const;
type Target = { type: keyof typeof tables; id: string; updatedAt: string | null };
export class RemovalConflict extends Error {}

export function parseRemovalTarget(params: URLSearchParams): Target {
  const type = params.get("model_type");
  const id = params.get("id") || "";
  const updatedAt = params.get("updated_at") || null;
  if ((type !== "drawing" && type !== "video" && type !== "text")
    || !id.trim() || id.trim() !== id || id.length > 256 || !isCurrentResourceModel({ id })
    || (type === "text" && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(id))
    || Array.from(params.keys()).length !== 3 || !params.has("updated_at")
    || (updatedAt && !Number.isFinite(Date.parse(updatedAt)))) {
    throw new RemovalConflict("模型标识或版本无效，请重新核对。");
  }
  return { id, type, updatedAt };
}

// Only the selected physical deployment may leave the published set. Never
// derive a removal from the editor's pending releases or a caller-supplied diff.
export function planModelRemoval(snapshot: ModelPoolSnapshot, target: Target) {
  const table = tables[target.type];
  const existing = snapshot.models.filter(row =>
    row.configuration.legacyTable === table && row.configuration.legacyId === target.id);
  if (existing.length > 1) throw new RemovalConflict("该模型关联多条配置，请先核对。");
  const next = { ...snapshot, models: snapshot.models.filter(row => row !== existing[0]) };
  const diff = diffModelPoolSnapshots(snapshot, next);
  const validation = validateModelPoolSnapshot(next);
  if (!validation.ok || diff.models.changed.length || diff.models.added.length
      || diff.models.removed.length !== existing.length) {
    throw new RemovalConflict("请先为该类型保留至少一个可用模型，并核对配置。");
  }
  return { hash: configurationSha256(next), validation };
}

export async function readModelRemoval(target: Target) {
  const { data, error } = await getSupabaseAdminClient().from(tables[target.type])
    .select("id,provider,is_hidden,is_active,updated_at").eq("id",target.id).maybeSingle();
  if (error || !data || String(data.id) !== target.id) throw new RemovalConflict("未找到该配置，请核对模型列表。");
  const deleted = data.provider === RETIRED_MODEL_PROVIDER && data.is_active === false && data.is_hidden === true;
  return { deleted, id: target.id, model_type: target.type };
}

export async function removeSingleModel(actorId: string, target: Target) {
  const status = await readModelRemoval(target);
  if (status.deleted) return status;
  await assertPlatformConfigurationPublishReady();
  const base = await readCurrentPlatformConfiguration("model-pool");
  if (!base) throw new RemovalConflict("当前模型池版本不可用。");
  const { hash, validation } = planModelRemoval(base.snapshot, target);
  const { data, error } = await getSupabaseAdminClient().rpc("remove_single_model_configuration", {
    p_actor: actorId, p_table: tables[target.type], p_id: target.id, p_updated_at: target.updatedAt,
    p_public_id: target.type === "drawing" ? toPublicModelId("cover", target.id) : null,
    p_base: base.release.id, p_base_hash: base.release.snapshot_sha256, p_next_hash: hash,
    p_validation: { ...validation, schema: "platform-configuration-validation/v1", mode: "deterministic-contract",
      checkedBy: actorId, checkedAt: new Date().toISOString() },
  });
  if (error) {
    const messages: Record<string,string> = {
      MODEL_DELETE_BUSY: "该模型还有生成任务，完成后再删除。",
      MODEL_DELETE_AGENT_IN_USE: "有智能体正在使用此模型，请先为它们更换模型。",
      MODEL_DELETE_STALE: "配置已变更，请核对最新版本再删除。",
      MODEL_DELETE_AMBIGUOUS: "模型映射不唯一，请先核对渠道。",
      MODEL_DELETE_LAST_MODEL: "请先保留一个同类型的可用模型。",
      MODEL_DELETE_SHARED_BINDING: "其他模型正在共用该凭据，请先分开绑定。",
    };
    const message = messages[String(error.message || "")];
    if (typeof message === "string") throw new RemovalConflict(message);
    throw new Error("REMOVAL_RECEIPT_UNAVAILABLE");
  }
  if (data?.deleted !== true || data.id !== target.id || data.modelTable !== tables[target.type]) throw new Error("REMOVAL_RECEIPT_INVALID");
  return { ...status, deleted: true };
}
