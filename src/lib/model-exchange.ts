import { isToApisHappyWan, isHappyWanName, TOAPIS_HAPPYWAN_CONTRACT } from "@/lib/toapis-video-contract";
import { relayTier, suanlichengVideoDefaults } from "@/lib/suanlicheng-jimeng";
import { getLlmProviderPreset } from "@/lib/llm-provider-presets";
import { marginFromCostMarkup } from "@/lib/text-model-pricing";
import { getVideoTokenCheckoutRates } from "@/lib/video-token-billing";
import { modelConnectionSummary } from "@/lib/model-connection-summary";
import { isSecureSkillH3Reference, SECURE_SKILL_H3_REFERENCE_CONTRACT } from "@/lib/video-secure-skill-h3-reference";
import { isSecureSkillWan3Dashscope, SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT } from "@/lib/video-secure-skill-wan3-dashscope";

export const MODEL_EXCHANGE_SCHEMA = "model-resource-transfer/v1";
export const MODEL_EXCHANGE_LIMIT = 500;
export const MODEL_EXCHANGE_BYTES = 2 * 1024 * 1024;
export const MODEL_EXCHANGE_TYPES = ["text", "drawing", "video"] as const;
export type ExchangeType = typeof MODEL_EXCHANGE_TYPES[number];
type Data = Record<string, unknown>;

export const MODEL_EXCHANGE_TABLES = {
  text: "llm_models", drawing: "cover_models", video: "video_models",
} as const;

const MODEL_FIELDS = new Set([
  "model_type", "name", "model_name", "channel_preset", "credential_source", "api_endpoint", "expected_origin", "provider",
  "protocol_type", "api_protocol_config", "description", "category", "cost_price", "cost_per_use", "cost_markup_percent",
  "input_cost_per_million", "output_cost_per_million", "cached_cost_per_million", "profit_margin",
  "max_context_tokens", "max_reply_tokens", "max_context_rounds", "timeout", "frequency_limit",
  "supports_image_input", "requires_image", "duration_seconds", "max_duration",
]);
const WAN3_FLAGS = ["bills_input_video_seconds", "supports_source_video_input"] as const;
const CONFIG_FIELDS = new Set([
  "adapter_contract", ...WAN3_FLAGS, "price_cny_per_usd", "max_reference_files",
  "channel_group", "min_reference_images", "required_reference_images", "min_reference_audios", "required_reference_audios",
  "min_submit_duration", "max_duration", "exact_duration_only", "aspect_ratio_field", "image_field_type",
  "provider", "protocol", "auth_scheme", "protocol_version", "output_token_field", "thinking_strategy", "thinking_effort_on", "thinking_effort_off",
  "connection_group", "provider_group_id", "provider_channel", "documentation_url", "cache_write_cost_per_million", "long_context_pricing",
  "provider_contract", "reference_transport", "reference_input_mode", "max_reference_images",
  "max_reference_videos", "max_reference_audios", "supported_resolutions", "resolution_options",
  "resolution_prices", "resolution_cost_prices", "reference_image_unit_cost", "reference_image_unit_price",
  "aspect_ratios", "default_resolution", "fixed_resolution_sku", "resolution", "resolution_labels",
  "billing_unit", "provider_billing_unit", "duration_options", "min_duration", "default_duration",
  "duration_step", "duration_behavior", "billing_duration_mode", "billing_base_duration",
  "token_cost_prices_per_million", "token_sale_prices_per_million",
  "endpoint_path", "workflow_id", "workflow_input_mode", "task", "req_key", "channel", "provider_group_name", "supports_adaptive_thinking", "supports_thinking_summary",
  "submit_path", "poll_path", "poll_method", "supports_duration", "supports_source_video",
  "supports_audio_input", "supports_audio_reference", "supports_first_last_frame", "supports_generate_audio_toggle",
  "generation_mode", "duration_mode", "requires_source_video", "requires_first_frame", "requires_last_frame",
  "size_field", "resolution_field", "duration_field", "prompt_field", "image_field", "image_field_names",
  "video_url_path", "task_id_path", "status_path", "result_url_path", "content_path",
]);
const CREDENTIAL_SOURCE = /^(?:text|drawing|video):[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/u;
const SECRET_LIKE = /(?:\b(?:Bearer\s+[a-z0-9_-]{12,}|sk-[a-z0-9_-]{12,}|eyJ[a-z0-9_-]{12,}\.)|(?:secret|env):\/\/)/iu;
const UNSAFE_KEY = /^(?:__proto__|constructor|prototype|authorization|password|api[_-]?key|token|secret|cookie)$/iu;
const RELATIVE_PATH = /^\/(?!\/)[a-z0-9_./{}:~-]{1,200}$/iu;

export function exchangeRecord(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}

export function isExchangeType(value: unknown): value is ExchangeType {
  return MODEL_EXCHANGE_TYPES.some(type => type === value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clean(value: unknown, depth = 0): boolean {
  if (depth > 7) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 2000 && !SECRET_LIKE.test(value) && !/[\u0000-\u001f]/u.test(value);
  if (Array.isArray(value)) return value.length <= 80 && value.every(item => clean(item, depth + 1));
  return Boolean(value && typeof value === "object") && Object.entries(exchangeRecord(value)).every(
    ([key, item]) => !UNSAFE_KEY.test(key) && key.length < 100 && clean(item, depth + 1),
  );
}

export function modelExchangeEndpoint(value: unknown): URL {
  let endpoint: URL;
  try { endpoint = new URL(text(value)); } catch { throw new Error("接口地址必须是完整的 HTTPS 地址"); }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || (endpoint.port && endpoint.port !== "443") || SECRET_LIKE.test(endpoint.pathname)
    || /%(?:2e|2f|5c)|\\/iu.test(endpoint.pathname)) {
    throw new Error("接口地址应使用 HTTPS 默认端口，且不含凭据、查询参数或跳转片段");
  }
  return endpoint;
}

/** Match origin AND base path before reuse. A valid preset is a transport
 * hint; it does not grant permissions on a newly listed model. */
export function modelExchangeConnectionBase(value: unknown, type: ExchangeType): string {
  const endpoint = modelExchangeEndpoint(value);
  const path = endpoint.pathname.replace(/\/$/u, "");
  if (type === "text") {
    return endpoint.origin + path.replace(/\/(?:chat\/completions|messages|responses)$/u, "");
  }
  return endpoint.origin + path;
}

export function pickExchangeConfiguration(value: unknown): Data {
  const config = exchangeRecord(value);
  const happy = config.adapter_contract === TOAPIS_HAPPYWAN_CONTRACT;
  const wan3 = config.adapter_contract === SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT;
  const h3 = config.adapter_contract === SECURE_SKILL_H3_REFERENCE_CONTRACT;
  return Object.fromEntries(Object.entries(config).filter(([key, item]) =>
    CONFIG_FIELDS.has(key) && clean(item)
    && (key !== "adapter_contract" || wan3 || h3 || happy)
    && (key !== "price_cny_per_usd" || (happy && typeof item === "number" && Number.isFinite(item) && item > 0))
    && (key !== "max_reference_files" || (happy && typeof item === "number" && Number.isInteger(item) && item > 0 && item <= 70))
    && (!WAN3_FLAGS.some(flag => flag === key) || ((wan3 || happy || h3 && key === "supports_source_video_input") && typeof item === "boolean"))
    && (!["submit_path", "poll_path", "content_path", "endpoint_path"].includes(key) || (typeof item === "string" && RELATIVE_PATH.test(item) && !item.includes(".."))),
  ));
}

export function readModelExchangeManifest(value: unknown): unknown[] {
  const doc = exchangeRecord(value);
  if (doc.schema !== MODEL_EXCHANGE_SCHEMA || Object.keys(doc).some(key => key !== "schema" && key !== "models")
    || !Array.isArray(doc.models) || !doc.models.length || doc.models.length > MODEL_EXCHANGE_LIMIT) {
    throw new Error(`请使用 ${MODEL_EXCHANGE_SCHEMA} 模板，每批填写 1 到 ${MODEL_EXCHANGE_LIMIT} 条模型`);
  }
  return doc.models;
}

export function parseModelExchangeRow(value: unknown) {
  const source = exchangeRecord(value);
  const type = source.model_type;
  if (!isExchangeType(type)) throw new Error("模型类型须填写 text、drawing 或 video");
  if (Object.keys(source).some(key => !MODEL_FIELDS.has(key)) || !clean(source)) {
    throw new Error("此行含未知字段、明文凭据或不支持的数据类型");
  }
  const name = text(source.name), modelName = text(source.model_name);
  const exactRelaySku = type === "video" && relayTier(source.api_endpoint || source.expected_origin, modelName);
  if (!name || name.length > 150 || (!exactRelaySku && !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/u.test(modelName))) {
    throw new Error("请填写显示名称与供应商提供的准确模型标识");
  }
  const credentialSource = text(source.credential_source);
  if (!CREDENTIAL_SOURCE.test(credentialSource) || !credentialSource.startsWith(type + ":")) {
    throw new Error("请选择同类模型的已配置凭据引用");
  }
  const presetName = text(source.channel_preset);
  const preset = presetName ? getLlmProviderPreset(presetName) : undefined;
  if (presetName && (!preset?.endpoint || type !== "text")) throw new Error("此条目不支持所填渠道预设");
  const config = exchangeRecord(source.api_protocol_config);
  const safeConfig = pickExchangeConfiguration(config);
  if (Object.keys(config).length !== Object.keys(safeConfig).length) {
    throw new Error("此行包含未开放的协议配置字段或无效提交路径");
  }
  if (source.cost_markup_percent !== undefined && (typeof source.cost_markup_percent !== "number"
    || !Number.isFinite(source.cost_markup_percent) || source.cost_markup_percent < 0 || source.cost_markup_percent > 10000)) {
    throw new Error("成本加价应是 0 到 10000 之间的数值百分比");
  }
  const fields = { ...source, name, model_name: modelName, model_type: type, api_protocol_config: safeConfig };
  if (type === "text" && typeof source.cost_markup_percent === "number") {
    if (source.profit_margin !== undefined) throw new Error("成本加价和销售毛利率只填写一项");
    (fields as Data).profit_margin = marginFromCostMarkup(source.cost_markup_percent);
  }
  return { type, fields: fields as Data, credentialSource, preset };
}

/** Physical group IDs may be JSON numbers. Display labels are not routing authority. */
export function exchangeGroupValue(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return text(value);
}

export function exchangeRouteGroup(config: Data): string {
  const id = exchangeGroupValue(config.provider_group_id);
  if (id) return "id:" + id;
  return "group:" + [config.connection_group || config.channel_group || config.provider_group_name, config.provider_channel]
    .map(exchangeGroupValue).join("|");
}

export function completeModelExchangeConnection(
  input: ReturnType<typeof parseModelExchangeRow>,
  source: { endpoint: string; provider: string; protocol: string; config: Data },
) {
  const { fields, type, preset } = input;
  const rawEndpoint = text(fields.api_endpoint) || preset?.endpoint || source.endpoint;
  const endpoint = modelExchangeEndpoint(rawEndpoint);
  if (text(fields.expected_origin) && modelExchangeEndpoint(fields.expected_origin).origin !== endpoint.origin) {
    throw new Error("所选凭据指向其他站点，请核对站点网址和 API 凭据引用");
  }
  if (modelExchangeConnectionBase(rawEndpoint, type) !== modelExchangeConnectionBase(source.endpoint, type)) {
    throw new Error("接口地址与引用凭据的站点或基础路径不一致");
  }
  const requestedProtocol = text(fields.protocol_type);
  const protocolFromPath = type === "text"
    ? /\/chat\/completions\/?$/u.test(endpoint.pathname) ? "openai_chat"
      : /\/messages\/?$/u.test(endpoint.pathname) ? "anthropic_messages"
      : /\/responses\/?$/u.test(endpoint.pathname) ? "openai_responses" : ""
    : "";
  const protocol = requestedProtocol || protocolFromPath || preset?.protocol || source.protocol;
  if (!protocol || (requestedProtocol && protocolFromPath && requestedProtocol !== protocolFromPath)) {
    throw new Error("接口路径与协议不一致，请核对供应商文档");
  }
  if (protocol === "openai_responses") throw new Error("此模型需要 Responses 接口，当前对话运行链尚未接入");
  const provider = text(fields.provider) || preset?.provider || source.provider;
  if (source.provider && provider !== source.provider) throw new Error("渠道必须与凭据来源一致");
  if (protocol !== source.protocol) throw new Error("接口协议必须与凭据来源一致，请选用相同协议的来源");
  const config = exchangeRecord(fields.api_protocol_config);
  let videoTokenRates: ReturnType<typeof getVideoTokenCheckoutRates>;
  if (type === "video" && config.billing_unit !== undefined) {
    if (!["per_use", "output_second", "token"].includes(String(config.billing_unit))) {
      throw new Error("视频计费单位仅支持按次、按输出秒或按百万 Token");
    }
    if (config.billing_unit === "token") {
      videoTokenRates = getVideoTokenCheckoutRates({ api_protocol_config: config });
      if (!videoTokenRates) throw new Error("请填写完整且匹配的视频 Token 成本和售价分档");
    }
  }
  const sourceBinding = text(source.config.provider_contract);
  if (text(config.provider_contract) && text(config.provider_contract) !== sourceBinding) throw new Error("执行适配器与凭据来源不一致");
  if (text(config.protocol) && text(config.protocol) !== protocol) throw new Error("协议字段与高级配置不一致");
  if (text(config.provider) && text(config.provider) !== provider) throw new Error("渠道字段与高级配置不一致");
  const group = modelConnectionSummary(source.endpoint, source.config).group;
  const sourceGroup = group === "分组待核对" || group === "官方账户权限" ? "" : group;
  const binding: Data = {};
  if (config.adapter_contract === TOAPIS_HAPPYWAN_CONTRACT || (protocol === "toapis_video" && isHappyWanName(fields.model_name))) {
    if (type !== "video" || !isToApisHappyWan({provider, api_endpoint:rawEndpoint, protocol_type:protocol, model_name:fields.model_name, api_protocol_config:config})) {
      throw new Error("HappyWan 的渠道、型号、原片计费或汇率配置不匹配");
    }
  }
  if (config.adapter_contract === SECURE_SKILL_H3_REFERENCE_CONTRACT) {
    const identity = { api_endpoint: rawEndpoint, protocol_type: protocol, model_name: fields.model_name };
    if (type !== "video" || !isSecureSkillH3Reference({ ...identity, api_protocol_config: config }) ||
        config.billing_unit !== "output_second" || config.supports_source_video_input !== true ||
        config.supports_source_video !== true || config.supports_generate_audio_toggle === true ||
        (isSecureSkillH3Reference({ ...identity, api_protocol_config: source.config })
          && source.config.supports_source_video_input !== true)) {
      throw new Error("H3 参考视频的站点、型号、分组或计费方式不匹配");
    }
  }
  if (config.adapter_contract === SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT) {
    const identity = { api_endpoint: rawEndpoint, protocol_type: protocol, model_name: fields.model_name };
    if (type !== "video" || !isSecureSkillWan3Dashscope({ ...identity, api_protocol_config: config })) {
      throw new Error("万相适配器与模型标识、站点或协议不一致");
    }
    const trustedWan3 = isSecureSkillWan3Dashscope({ ...identity, api_protocol_config: source.config });
    for (const key of WAN3_FLAGS) {
      if (config[key] === undefined) continue;
      if (typeof config[key] !== "boolean" || (trustedWan3 && source.config[key] !== undefined && config[key] !== source.config[key])) {
        throw new Error("万相原片计费或输入能力与凭据来源配置不一致");
      }
    }
  }
  for (const key of ["provider_group_id", "provider_channel", "channel_group", "provider_group_name"] as const) {
    const supplied = exchangeGroupValue(config[key]);
    const trusted = exchangeGroupValue(source.config[key]);
    if ((config[key] != null && config[key] !== "" && !supplied) || (supplied && supplied !== trusted)) {
      throw new Error("凭据来源与指定渠道分组不一致，请核对分组编号和路由");
    }
    if (trusted) binding[key] = source.config[key];
  }
  const requestedGroup = text(config.connection_group);
  if (requestedGroup && sourceGroup !== requestedGroup) throw new Error("凭据来源与指定渠道分组不一致，请使用已核对分组的凭据");
  const auth = text(config.auth_scheme) || preset?.authScheme || text(source.config.auth_scheme);
  if (type === "text" && auth && auth !== (text(source.config.auth_scheme) || "bearer")) throw new Error("鉴权方式与来源凭据不一致");
  const payload: Data = {
    ...fields, provider, protocol_type: protocol,
    api_endpoint: type === "text" ? modelExchangeConnectionBase(rawEndpoint, type) : rawEndpoint,
    api_protocol_config: {
      ...config, ...binding, ...(sourceBinding ? { provider_contract: sourceBinding } : {}), ...(sourceGroup ? { connection_group: sourceGroup } : {}),
      ...(type === "text" ? { provider, protocol, ...(auth ? { auth_scheme: auth } : {}) } : type === "drawing" ? { protocol } : {}),
    },
  };
  if (videoTokenRates) {
    const standardTier = "720p:no_reference_video";
    payload.cost_price ??= videoTokenRates.token_cost_prices_per_million[standardTier];
    payload.cost_per_use ??= videoTokenRates.token_sale_prices_per_million[standardTier];
  }
  if (type !== "text" && typeof fields.cost_markup_percent === "number") {
    const cost = fields.cost_price;
    if (typeof cost !== "number" || cost < 0 || fields.cost_per_use !== undefined) throw new Error("加价计算需要基础成本，且不能同时填写基础售价");
    if (Object.hasOwn(config, "resolution_cost_prices") || Object.hasOwn(config, "resolution_prices")
      || Object.hasOwn(config, "token_cost_prices_per_million") || Object.hasOwn(config, "token_sale_prices_per_million")) {
      throw new Error("分档价请直接填写每档成本和售价，避免覆盖价格表");
    }
    payload.cost_per_use = Math.round(cost * (1 + fields.cost_markup_percent / 100) * 1e8) / 1e8;
  }
  if (type === "video") {
    const defaults = suanlichengVideoDefaults(payload);
    if (defaults) {
      const expected = defaults.api_protocol_config;
      if (protocol !== defaults.protocol_type || (source.config.channel_group ?? source.config.connection_group) !== expected.connection_group
        || (config.billing_unit && config.billing_unit !== expected.billing_unit)) {
        throw new Error(defaults.requires_image ? "算力橙 H3 请使用 default 分组凭据和按次价格" : "算力橙按秒视频请使用即梦 jimeng 分组凭据和按秒价格");
      }
      Object.assign(payload, defaults);
    }
  }
  return payload;
}

export function portableExchangeRow(type: ExchangeType, source: Data): Data | null {
  const id = text(source.id);
  const endpoint = text(source.api_endpoint) || text(source.proxy_url);
  const config = pickExchangeConfiguration(source.api_protocol_config);
  const protocol = text(source.protocol_type) || text(config.protocol);
  try { modelExchangeEndpoint(endpoint); } catch { return null; }
  if (!id || !protocol || !text(source.model_name) || !text(source.name)) return null;
  const identity = { api_endpoint: endpoint, protocol_type: protocol, model_name: source.model_name, api_protocol_config: config };
  const happy = isToApisHappyWan({...identity,provider:text(source.provider)});
  if (protocol === "toapis_video" && isHappyWanName(source.model_name) && !happy) return null;
  if (config.adapter_contract && (type !== "video" || !(isSecureSkillWan3Dashscope(identity) || isSecureSkillH3Reference(identity) || happy))) return null;
  const result: Data = {
    model_type: type, name: source.name, model_name: source.model_name, api_endpoint: endpoint,
    provider: text(config.provider) || text(source.provider), protocol_type: protocol,
    ...(source.api_key_configured === true ? { credential_source: `${type}:${id}` } : {}),
    api_protocol_config: config,
  };
  for (const key of MODEL_FIELDS) {
    if (key in result || !Object.hasOwn(source, key) || source[key] === null || source[key] === undefined || !clean(source[key])) continue;
    result[key] = source[key];
  }
  if (type !== "text") {
    const sale = source.selling_price ?? source.price_per_use ?? source.cost_per_use;
    if (sale != null && clean(sale)) result.cost_per_use = sale;
  }
  return clean(result) ? result : null;
}
