import "server-only";

import { createHash } from "node:crypto";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import {
  modelExchangeConnectionBase, MODEL_EXCHANGE_TABLES,
  type ExchangeType, exchangeRecord, modelExchangeEndpoint,
} from "@/lib/model-exchange";
import {
  normalizeModelPoolSnapshot, type ModelPoolSnapshot,
} from "@/lib/platform-configuration-contract";
import {
  PlatformConfigurationError, readCurrentPlatformConfiguration,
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
