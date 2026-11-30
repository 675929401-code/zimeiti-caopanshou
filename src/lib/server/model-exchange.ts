import "server-only";

import { createHash } from "node:crypto";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import {
  modelExchangeConnectionBase, MODEL_EXCHANGE_LIMIT, MODEL_EXCHANGE_TABLES,
  type ExchangeType, exchangeRecord, modelExchangeEndpoint,
} from "@/lib/model-exchange";
import {
  normalizeModelPoolSnapshot, type ModelPoolSnapshot,
} from "@/lib/platform-configuration-contract";
import {
  PlatformConfigurationError, readCurrentPlatformConfiguration,
  previewPlatformConfigurationRelease, readPlatformConfigurationRelease, resumePlatformModelMutation,
  stagePlatformModelCandidateWithCredentials,
} from "@/lib/server/platform-configuration-admin";
import type { PlatformCredentialChange } from "@/lib/server/platform-configuration-pending-credentials";

type Data = Record<string, unknown>;

export async function readModelExchangeCredential(type: ExchangeType, reference: string) {
  const [refType] = reference.split(":", 1);
  const id = reference.slice(refType.length + 1);
  if (refType !== type || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/u.test(id)) {
    throw new Error("请选择同类模型的已配置凭据引用");
  }
  const { data, error } = await getSupabaseAdminClient().from(MODEL_EXCHANGE_TABLES[type]).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("当前无法读取渠道凭据");
  const source = exchangeRecord(data);
  const apiKey = typeof source.api_key === "string" ? source.api_key.trim() : "";
  if (!data || !apiKey || source.is_active === false || source.is_hidden === true) {
    throw new Error("来源模型未启用、已隐藏或缺少凭据，请选择其它来源");
  }
  const config = exchangeRecord(source.api_protocol_config);
  const endpoint = String(source.api_endpoint || source.proxy_url || "");
  modelExchangeEndpoint(endpoint);
  const provider = String(config.provider || source.provider || "").trim();
  const protocol = String(type === "video" ? source.protocol_type : config.protocol || source.protocol_type || "").trim();
  let digest: string;
  try { digest = createHash("sha256").update(resolveProviderSecret(apiKey)).digest("hex"); }
  catch { throw new Error("服务端暂无法解析来源凭据"); }
  return { apiKey, endpoint, provider, protocol, config, digest };
}

export function modelExchangeDuplicateKey(type: ExchangeType, fields: Data) {
  const path = modelExchangeConnectionBase(fields.api_endpoint, type);
  const config = exchangeRecord(fields.api_protocol_config);
  return JSON.stringify([
    type, String(fields.model_name).toLowerCase(), path,
    String(fields.protocol_type || config.protocol || "").toLowerCase(),
    String(config.connection_group || config.provider_group_id || "").toLowerCase(),
  ]);
}

const kindType = { agent: "text", image: "drawing", video: "video" } as const;

export function modelExchangeCurrentKeys(snapshot: ModelPoolSnapshot): Set<string> {
  const keys = new Set<string>();
  for (const item of snapshot.models) {
    try {
      keys.add(modelExchangeDuplicateKey(kindType[item.kind], {
        model_name: item.modelName, api_endpoint: item.endpoint, protocol_type: item.protocol,
        api_protocol_config: item.configuration.protocolConfig,
      }));
    } catch { /* Older, non-portable private endpoints cannot match the transfer contract. */ }
  }
  return keys;
}

export type ModelExchangePrepared = {
  row: number;
  type: ExchangeType;
  values: Data;
};

function modelExchangeLegacyId(actor: string, request: string, row: number, type: ExchangeType) {
  const bytes = createHash("sha256").update(JSON.stringify([actor, request, row, type])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  return type === "drawing" ? `pending-cover-model-${id}` : id;
}

export async function stageModelExchange(
  actorId: string,
  requestId: string,
  requestPayload: Data,
  current: NonNullable<Awaited<ReturnType<typeof readCurrentModelExchangePool>>>,
  models: ModelExchangePrepared[],
  convert: (table: typeof MODEL_EXCHANGE_TABLES[ExchangeType], values: Data) => ModelPoolSnapshot["models"][number],
) {
  const credentials: PlatformCredentialChange[] = [];
  const added = models.map(row => {
    const table = MODEL_EXCHANGE_TABLES[row.type];
    const id = modelExchangeLegacyId(actorId, requestId, row.row, row.type);
    const entry = convert(table, { ...row.values, id });
    if (!entry.credentialRef || typeof row.values.api_key !== "string") {
      throw new PlatformConfigurationError("MODEL_EXCHANGE_CREDENTIAL_REQUIRED", "候选模型缺少渠道凭据");
    }
    credentials.push({ model_key: `${table}:${id}`, credential_ref: entry.credentialRef, secret_value: row.values.api_key });
    return entry;
  });
  const snapshot = normalizeModelPoolSnapshot({ ...current.snapshot, models: [...current.snapshot.models, ...added] });
  return stagePlatformModelCandidateWithCredentials({
    actorId, requestId, requestPayload, snapshot, credentialChanges: credentials,
    expectedBase: { releaseId: String(current.release.id), snapshotSha256: String(current.release.snapshot_sha256) },
    changeNote: `批量添加 ${added.length} 个待验证模型`,
  });
}

export function readCurrentModelExchangePool() {
  return readCurrentPlatformConfiguration("model-pool");
}

type CredentialReuseKind = "agent" | "image";
type CredentialReuseBinding = { kind: CredentialReuseKind; modelId: string; sourceModelId: string };
const reuseTable = { agent: "llm_models", image: "cover_models" } as const;
const reuseType = { agent: "text", image: "drawing" } as const;
const reuseId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/u;
const reuseUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const reuseTransportKeys = ["provider_contract", "connection_group", "provider_group_id", "provider_channel", "auth_scheme"] as const;

function credentialReuseInput(input: unknown) {
  const body = exchangeRecord(input);
  const fields = ["action", "releaseId", "previewSha256", "requestId", "bindings"];
  if (Object.keys(body).some(key => !fields.includes(key)) || body.action !== "stage-credential-reuse"
    || typeof body.releaseId !== "string" || !reuseUuid.test(body.releaseId)
    || typeof body.requestId !== "string" || !reuseUuid.test(body.requestId)
    || typeof body.previewSha256 !== "string" || !/^[0-9a-f]{64}$/u.test(body.previewSha256)
    || !Array.isArray(body.bindings) || !body.bindings.length || body.bindings.length > MODEL_EXCHANGE_LIMIT) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "请输入原候选、预览摘要、请求标识和凭据来源");
  }
  const bindings = body.bindings.map((value: unknown): CredentialReuseBinding => {
    const binding = exchangeRecord(value);
    const { kind, modelId, sourceModelId } = binding;
    if (Object.keys(binding).length !== 3 || (kind !== "agent" && kind !== "image")
      || typeof modelId !== "string" || !reuseId.test(modelId)
      || typeof sourceModelId !== "string" || !reuseId.test(sourceModelId) || modelId === sourceModelId) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "凭据来源和目标须为同类的不同模型");
    }
    return { kind, modelId, sourceModelId };
  });
  const targetKeys = bindings.map(({ kind, modelId }) => kind + ":" + modelId);
  if (new Set(targetKeys).size !== targetKeys.length) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "同一目标只能指定一个凭据来源");
  }
  return {
    releaseId: body.releaseId, requestId: body.requestId, previewSha256: body.previewSha256,
    bindings: bindings.sort((a, b) => (a.kind + ":" + a.modelId).localeCompare(b.kind + ":" + b.modelId)),
  };
}

function credentialReusePhysicalId(entry: ModelPoolSnapshot["models"][number], kind: CredentialReuseKind) {
  const id = entry.configuration.legacyId;
  if (entry.kind !== kind || entry.configuration.legacyTable !== reuseTable[kind] ||
    typeof id !== "string" || !/^[A-Za-z0-9._-]{1,160}$/u.test(id) ||
    entry.id !== (kind === "agent" ? "llm:" + id : id)) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "模型的稳定标识与存储标识不一致");
  }
  return id;
}

function sameCredentialRoute(target: ModelPoolSnapshot["models"][number], source: Awaited<ReturnType<typeof readModelExchangeCredential>>, kind: CredentialReuseKind) {
  const config = exchangeRecord(target.configuration.protocolConfig);
  const missing = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const option = (key: string, value: unknown) => missing(value) || (kind === "agent" && key === "auth_scheme" ? "bearer" : "");
  return target.provider === source.provider && target.protocol === source.protocol &&
    modelExchangeEndpoint(target.endpoint).href === modelExchangeEndpoint(source.endpoint).href &&
    reuseTransportKeys.every(key => option(key, config[key]) === option(key, source.config[key]));
}

/** Add credential references to an existing, reviewed release without rebuilding its model IDs.
 * Only the candidate and pending bindings are written by the established transaction. */
export async function stageModelPoolCredentialReuse(actorId: string, raw: unknown) {
  const input = credentialReuseInput(raw);
  const requestPayload = { action: "stage-credential-reuse", ...input };
  const existing = await resumePlatformModelMutation(actorId, input.requestId, requestPayload);
  if (existing) return { releaseId: String(existing.id), status: String(existing.status), snapshotSha256: String(existing.snapshot_sha256) };
  const [current, candidate, preview] = await Promise.all([
    readCurrentPlatformConfiguration("model-pool"),
    readPlatformConfigurationRelease("model-pool", input.releaseId),
    previewPlatformConfigurationRelease("model-pool", input.releaseId),
  ]);
  if (!current || !preview.current || current.release.id !== candidate.parent_release_id || preview.current.releaseId !== current.release.id
    || preview.current.snapshotSha256 !== current.release.snapshot_sha256 || preview.previewSha256 !== input.previewSha256
    || candidate.status !== "validated" || candidate.is_current === true || candidate.rollback_target_id
    || preview.candidate.snapshotSha256 !== candidate.snapshot_sha256 || preview.credentialChanges?.length) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_STALE", "候选、已发布基础或待生效凭据已变化，请重新核对预览");
  }
  const snapshot = normalizeModelPoolSnapshot(candidate.snapshot);
  const credentials = await Promise.all(input.bindings.map(async ({ kind, modelId, sourceModelId }): Promise<PlatformCredentialChange> => {
    const source = current.snapshot.models.find(row => row.id === sourceModelId && row.kind === kind);
    const target = snapshot.models.find(row => row.id === modelId && row.kind === kind);
    if (source?.catalogState !== "enabled" || target?.catalogState !== "enabled" ||
      current.snapshot.models.some(row => row.id === modelId && row.kind === kind)) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "只能给候选中的新增模型引用当前已启用的同类渠道");
    }
    const table = reuseTable[kind];
    const targetId = credentialReusePhysicalId(target, kind);
    const sourceId = credentialReusePhysicalId(source, kind);
    const ref = "secret://platform-model/" + table + "/" + targetId;
    if (target.credentialRef !== ref) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "目标模型未声明与原 ID 对应的凭据引用");
    }
    let credential: Awaited<ReturnType<typeof readModelExchangeCredential>>;
    try {
      credential = await readModelExchangeCredential(reuseType[kind], reuseType[kind] + ":" + sourceId);
      if (!sameCredentialRoute(target, credential, kind)) throw new Error("CREDENTIAL_ROUTE_MISMATCH");
    } catch {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_SOURCE_INVALID", "来源未启用、凭据不可解析，或渠道接口与目标不一致");
    }
    return { model_key: table + ":" + targetId, credential_ref: ref, secret_value: credential.apiKey };
  }));
  const stage = await stagePlatformModelCandidateWithCredentials({
    actorId, requestId: input.requestId, requestPayload, snapshot, credentialChanges: credentials,
    expectedBase: { releaseId: String(current.release.id), snapshotSha256: String(current.release.snapshot_sha256) },
    changeNote: "按原模型标识暂存已发布渠道凭据",
  });
  return { releaseId: String(stage.id), status: String(stage.status), snapshotSha256: String(stage.snapshot_sha256) };
}
