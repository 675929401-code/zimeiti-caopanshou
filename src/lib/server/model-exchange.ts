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
type CandidateCredentialTarget = { kind: CredentialReuseKind; modelId: string };
type CandidateCredentialBinding = CandidateCredentialTarget & ({ sourceModelId: string } | { credentialValue: string });
const reuseTable = { agent: "llm_models", image: "cover_models" } as const;
const reuseType = { agent: "text", image: "drawing" } as const;
const reuseId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/u;
const reuseUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const reuseTransportKeys = ["provider_contract", "connection_group", "provider_group_id", "provider_channel", "auth_scheme"] as const;

function candidateCredentialInput(input: unknown) {
  const body = exchangeRecord(input);
  const { action } = body;
  const fields = ["action", "releaseId", "previewSha256", "requestId", "bindings"];
  if (Object.keys(body).some(key => !fields.includes(key)) || (action !== "stage-credential-reuse" && action !== "stage-candidate-credentials")
    || typeof body.releaseId !== "string" || !reuseUuid.test(body.releaseId)
    || typeof body.requestId !== "string" || !reuseUuid.test(body.requestId)
    || typeof body.previewSha256 !== "string" || !/^[0-9a-f]{64}$/u.test(body.previewSha256)
    || !Array.isArray(body.bindings) || !body.bindings.length || body.bindings.length > MODEL_EXCHANGE_LIMIT) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "请输入原候选、预览摘要、请求标识和凭据来源");
  }
  const bindings = body.bindings.map((value: unknown): CandidateCredentialBinding => {
    const binding = exchangeRecord(value);
    const { kind, modelId, sourceModelId, credentialValue } = binding;
    if (Object.keys(binding).length !== 3 || (kind !== "agent" && kind !== "image")
      || typeof modelId !== "string" || !reuseId.test(modelId)) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "每个绑定必须指定一个有效的图像或文本模型");
    }
    if (typeof sourceModelId === "string" && reuseId.test(sourceModelId) && modelId !== sourceModelId) {
      return { kind, modelId, sourceModelId };
    }
    if (action === "stage-candidate-credentials" && typeof credentialValue === "string"
      && credentialValue.length >= 8 && credentialValue.length <= 4096 && !/\s|\p{Cc}/u.test(credentialValue)) {
      return { kind, modelId, credentialValue };
    }
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "请指定一个同类模型来源或有效的渠道凭据");
  });
  const targetKeys = bindings.map(({ kind, modelId }) => kind + ":" + modelId);
  if (new Set(targetKeys).size !== targetKeys.length) {
    throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_INPUT_INVALID", "同一目标只能指定一个凭据来源");
  }
  return {
    action, releaseId: body.releaseId, requestId: body.requestId, previewSha256: body.previewSha256,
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

/** Bind credentials to a reviewed snapshot and keep its exact model IDs. */
export async function stageModelPoolCandidateCredentials(actorId: string, raw: unknown) {
  const input = candidateCredentialInput(raw);
  const requestPayload = {
    ...input,
    // Bind replay to the submitted credential without including it in request receipts.
    bindings: input.bindings.map(binding => {
      if ("sourceModelId" in binding) return binding;
      const { kind, modelId, credentialValue } = binding;
      return { kind, modelId, credentialSha256: createHash("sha256").update(credentialValue).digest("hex") };
    }),
  };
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
  const credentials = await Promise.all(input.bindings.map(async (binding): Promise<PlatformCredentialChange> => {
    const { kind, modelId } = binding;
    const target = snapshot.models.find(row => row.id === modelId && row.kind === kind);
    if (target?.catalogState !== "enabled" || current.snapshot.models.some(row => row.id === modelId && row.kind === kind)) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "只能为候选中新增且启用的模型暂存凭据");
    }
    const table = reuseTable[kind];
    const targetId = credentialReusePhysicalId(target, kind);
    const ref = "secret://platform-model/" + table + "/" + targetId;
    if (target.credentialRef !== ref) {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "目标模型未声明与原 ID 对应的凭据引用");
    }
    const credentialBinding = { model_key: table + ":" + targetId, credential_ref: ref };
    if ("credentialValue" in binding) {
      try {
        modelExchangeEndpoint(target.endpoint);
        resolveProviderSecret(binding.credentialValue);
      } catch {
        throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_SOURCE_INVALID", "服务器无法解析凭据或候选渠道地址不符合要求");
      }
      return { ...credentialBinding, secret_value: binding.credentialValue };
    }

    const source = current.snapshot.models.find(row => row.id === binding.sourceModelId && row.kind === kind);
    if (source?.catalogState !== "enabled") {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_TARGET_INVALID", "只能引用当前已启用的同类渠道");
    }
    const sourceId = credentialReusePhysicalId(source, kind);
    let credential: Awaited<ReturnType<typeof readModelExchangeCredential>>;
    try {
      credential = await readModelExchangeCredential(reuseType[kind], reuseType[kind] + ":" + sourceId);
      if (!sameCredentialRoute(target, credential, kind)) throw new Error("CREDENTIAL_ROUTE_MISMATCH");
    } catch {
      throw new PlatformConfigurationError("MODEL_CREDENTIAL_REUSE_SOURCE_INVALID", "来源未启用、凭据不可解析，或渠道接口与目标不一致");
    }
    return { ...credentialBinding, secret_value: credential.apiKey };
  }));
  const stage = await stagePlatformModelCandidateWithCredentials({
    actorId, requestId: input.requestId, requestPayload, snapshot, credentialChanges: credentials,
    expectedBase: { releaseId: String(current.release.id), snapshotSha256: String(current.release.snapshot_sha256) },
    changeNote: "按原模型标识暂存候选渠道凭据",
  });
  return { releaseId: String(stage.id), status: String(stage.status), snapshotSha256: String(stage.snapshot_sha256) };
}
