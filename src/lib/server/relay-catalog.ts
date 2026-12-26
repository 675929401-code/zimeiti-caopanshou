import "server-only";
import { modelRelayChannelLetter } from "@/lib/model-connection-summary";
import { createHash } from "node:crypto";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { MODEL_EXCHANGE_TABLES, modelExchangeEndpoint, exchangeRecord } from "@/lib/model-exchange";
import { SECURE_SKILL_ORIGIN, SECURE_SKILL_MODELS_URL, parseRelayModelIds, catalogDelta, type CatalogCheck } from "@/lib/relay-catalog";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const STORE_KEY = "admin_relay_a_catalog_v1";
const MAX_SCOPES = 64;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
type Scope = { refs: string[]; groups: Set<string>; models: string[]; key: string };
type Baseline = { ids: string[]; checkedAt: string };

function baselines(value: unknown) {
  if (typeof value !== "string") return new Map<string, Baseline>();
  const source = exchangeRecord(JSON.parse(value));
  return new Map(Object.entries(source) as Array<[string, Baseline]>);
}

async function readCatalog(key: string, signal: AbortSignal, url = SECURE_SKILL_MODELS_URL) {
  const response = await fetch(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + key, Accept: "application/json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(7500)]),
  });
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/json")) {
    await response.body?.cancel();
    throw Error(response.ok ? "CATALOG_FORMAT" : "CATALOG_HTTP_" + response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let json = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw Error("CATALOG_TOO_LARGE");
      json += decoder.decode(value, { stream: true });
    }
    return parseRelayModelIds(JSON.parse(json + decoder.decode()), new URL(url).origin);
  } finally { await reader.cancel().catch(() => undefined); }
}

// A reactivation can only probe the saved relay, never a client-supplied destination.
export async function checkRestoredModelCatalog(saved: string, endpoint: string, model: string, credential: string) {
  let url: URL;
  try {
    url = new URL(saved);
    const next = new URL(endpoint);
    if (url.protocol !== "https:" || url.port || !modelRelayChannelLetter(url.hostname)
      || next.origin !== url.origin || next.username || next.password || url.username || url.password
      || next.search || next.hash || !/^\/(?:v1\/?)?$/u.test(next.pathname)) throw Error();
  } catch { return "请核对原中转站地址。更换站点请从添加模型重新接入。"; }
  let key: string;
  try {
    key = resolveProviderSecret(credential);
    if (!key.trim()) throw Error();
  } catch { return "请填写有效的渠道密钥。"; }
  try {
    const catalog = new URL("/v1/models", url.origin);
    if (modelRelayChannelLetter(url.hostname) === "D") catalog.searchParams.set("type", "all");
    const ids = await readCatalog(key, AbortSignal.timeout(8000), catalog.href);
    return ids.includes(model) ? null : "该密钥的分组未列出此型号，请核对模型 ID 或更换分组密钥。";
  } catch (error) { return failureReason(error) + "，请核对渠道后重试。"; }
}

function failureReason(error: unknown) {
  if (!(error instanceof Error)) return "目录读取失败";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "目录读取超时";
  const value = error.message;
  if (value === "CATALOG_HTTP_401") return "该凭据未通过目录鉴权（401）";
  if (value === "CATALOG_HTTP_403") return "当前凭据没有目录访问权限（403）";
  if (value === "CATALOG_HTTP_429") return "站点目录请求被限流（429）";
  if (value === "CATALOG_INCOMPLETE") return "列表为空、分页未结束或条目超限";
  if (/^CATALOG_HTTP_[0-9]{3}$/u.test(value)) return "目录接口返回 HTTP " + value.slice(-3);
  if (value.startsWith("CATALOG_") || error instanceof SyntaxError) return "目录响应格式不可用";
  return "网络或目录接口未完成";
}

function scopeLabel(scope: Scope, sequence: number) {
  return "凭据 " + sequence + (scope.groups.size ? " · " + [...scope.groups].join(" / ") : "");
}

export async function checkSecureSkillCatalog(signal: AbortSignal): Promise<CatalogCheck> {
  const db = getSupabaseAdminClient();
  const [stored, ...catalogs] = await Promise.all([
    db.from("platform_settings").select("setting_value,updated_at").eq("setting_key", STORE_KEY).maybeSingle(),
    ...Object.values(MODEL_EXCHANGE_TABLES).map(table => db.from(table)
      .select("id,model_name,api_endpoint,api_key,api_protocol_config")
      .eq("is_active", true).not("is_hidden", "is", true).like("api_endpoint", SECURE_SKILL_ORIGIN + "%")
      .order("id")),
  ]);
  if (stored.error || catalogs.some(response => response.error)) throw Error("CATALOG_DATABASE_READ");
  const previous = baselines(stored.data?.setting_value);
  const scopes = new Map<string, Scope>();
  let unresolved = 0;
  for (const [index, response] of catalogs.entries()) {
    for (const row of (response.data ?? []) as Array<Record<string, unknown>>) {
      let key: string;
      try {
        if (modelExchangeEndpoint(row.api_endpoint).origin !== SECURE_SKILL_ORIGIN) continue;
        key = resolveProviderSecret(row.api_key);
        if (!key || /[\u0000-\u0020]/u.test(key)) throw Error("NO_KEY");
      } catch { unresolved++; continue; }
      const identity = createHash("sha256").update(key).digest("hex");
      const scope = scopes.get(identity) ?? { key, refs: [], groups: new Set<string>(), models: [] };
      scope.refs.push(index + ":" + String(row.id));
      const config = exchangeRecord(row.api_protocol_config);
      const group = config.provider_group_name || config.provider_channel || config.connection_group || config.provider_group_id;
      if (typeof group === "string" && group.length <= 120 && !/^(?:sk-|secret:|env:)/iu.test(group)) scope.groups.add(group);
      if (typeof row.model_name === "string") scope.models.push(row.model_name);
      scopes.set(identity, scope);
    }
  }
  const ordered = [...scopes.values()];
  const targets = ordered.slice(0, MAX_SCOPES).map(scope => ({
    ...scope,
    id: createHash("sha256").update(scope.refs.sort()[0]).digest("hex"),
  }));
  const checkedAt = new Date().toISOString();
  const report: CatalogCheck = {
    checkedAt, checked: 0, failed: 0, skipped: unresolved + ordered.length - targets.length,
    observed: 0, baselineSaved: false, changes: [], failures: [],
  };
  const observed = new Set<string>();
  const next = new Map<string, Baseline>();
  for (let start = 0; start < targets.length; start += 4) {
    if (signal.aborted) throw Error("CATALOG_CANCELLED");
    const results = await Promise.allSettled(targets.slice(start, start + 4).map(async (scope, i) => {
      const ids = await readCatalog(scope.key, signal);
      return { scope, ids, sequence: start + i + 1 };
    }));
    for (const [offset, result] of results.entries()) {
      if (result.status === "rejected") {
        report.failed++;
        const target = targets[start + offset];
        report.failures.push({ scope: scopeLabel(target, start + offset + 1), reason: failureReason(result.reason) });
        const id = target.id;
        const old = previous.get(id);
        if (old) next.set(id, old);
        continue;
      }
      const { scope, ids, sequence } = result.value;
      report.checked++;
      ids.forEach(id => observed.add(id));
      report.changes.push(...catalogDelta(scopeLabel(scope, sequence), scope.models, ids, previous.get(scope.id)?.ids));
      next.set(scope.id, { ids, checkedAt });
    }
  }
  report.observed = observed.size;
  if (report.checked && !signal.aborted) {
    const patch = { setting_key: STORE_KEY, setting_value: JSON.stringify(Object.fromEntries(next)), updated_at: checkedAt };
    const update = stored.data
      ? await db.from("platform_settings").update(patch).eq("setting_key", STORE_KEY)
        .eq("updated_at", stored.data.updated_at).select("setting_key").maybeSingle()
      : await db.from("platform_settings").insert(patch).select("setting_key").maybeSingle();
    report.baselineSaved = !update.error && Boolean(update.data);
  }
  return report;
}
