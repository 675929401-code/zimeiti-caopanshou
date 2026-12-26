import type { UnifiedModel } from "../unified-models-tab";
import { normalizeDisplayText } from "@/lib/display-normalization";
import { modelConnectionSummary } from "@/lib/model-connection-summary";
import { billableCacheReadRate, isLongContextPricing } from "@/lib/text-model-pricing";
import { getVideoBillingUnit } from "@/lib/video-model-capabilities";

export function catalogIdentity(model: UnifiedModel) {
  const config = model.api_protocol_config;
  const raw = model.api_endpoint || model.proxy_url || model.endpoint || "";
  const connection = modelConnectionSummary(raw, config);
  let origin = "";
  try {
    const url = new URL(raw);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) origin = url.origin;
  } catch { /* Incomplete entries have no link. */ }
  const groupId = String(config?.provider_group_id ?? config?.group_id ??
    connection.group.match(/^secure[- ]skill\s*[:·]\s*(\d+)$/i)?.[1] ?? "");
  const group = connection.kind === "official" ? connection.provider
    : /^\d+$/.test(groupId) ? "G" + groupId : connection.group;
  const rawName = normalizeDisplayText(model.name || model.display_name || model.model_name, "未命名");
  const code = normalizeDisplayText(model.model_name || "");
  const provider = connection.provider.split(" · 渠道")[0];
  const shortName = provider && rawName.endsWith(" · " + provider) ? rawName.slice(0, -provider.length - 3) : rawName;
  const name = shortName.replace(/\s*·\s*渠道\s*[A-Z](?:\s*·\s*G\d+)?\s*$/iu, "").trim() || rawName;
  const display = name.replace(/^grok-imagine-video-(\d+(?:\.\d+)?)(-preview)?$/i,
    (_, version, preview) => "Grok Imagine Video " + version + (preview ? " Preview" : ""))
    .replace(/^magi-2-times$/i, "Magi 2 Times").replace(/^omni$/i, "Omni")
    .replace(/^magi-2$/i, "Magi 2").replace(/^kling-video-v4$/i, "Kling Video 4")
    .replace(/^minimax-h3$/i, "MiniMax H3").replace(/^muse-video$/i, "Muse Video")
    .replace(/^omni-1\.2-flash$/i, "Omni 1.2 Flash").replace(/^wan3\.0-video$/i, "Wan 3.0 Video")
    .replace(/^(dreamina|doubao)-seedance-(\d+)-(\d+)-(mini|fast|\d+)$/i, (_, brand, v, revision, variant) =>
      (brand === "dreamina" ? "Dreamina" : "豆包") + " Seedance " + v + "." + revision + " " + variant[0].toUpperCase() + variant.slice(1))
    .replace(/^veo_(\d+)_(\d+)_i2v_(lite|s|s_fast_fl)$/i, (_, major, minor, variant) =>
      "Veo " + major + "." + minor + " " + (variant === "lite" ? "Lite" : variant === "s" ? "S" : "Fast FL"))
    .replace(/^veo_(\d+)_(\d+)_(interpolation|r2v|t2v)(?:_(lite|fast))?$/i, (_, major, minor, mode, variant) =>
      "Veo " + major + "." + minor + " " + (mode === "interpolation" ? "首尾帧" : mode === "r2v" ? "参考图" : "文生视频") +
      (variant ? " " + (variant === "fast" ? "Fast" : "Lite") : ""))
    .replace(/^veo_(fast|lite|quan)$/i, (_, variant) => "Veo " + variant[0].toUpperCase() + variant.slice(1));
  return { ...connection, origin, groupLabel: group, display, code, rawName };
}

const rates = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 8, useGrouping: false });
function numeric(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  return Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
}
function rateMap(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function catalogPrice(value: number | null, unit = "") {
  if (value === null) return "—";
  if (unit === "积分/次") return rates.format(value) + " 积分/次";
  return (value < 0 ? "−" : "") + "¥" + rates.format(Math.abs(value)) + (unit ? " /" + unit : "");
}

function line(label: string, unit: string, cost: number | null, sale: number | null, credits = false) {
  const gap = credits || cost === null || sale === null ? null : Number((sale - cost).toFixed(8));
  return { label, unit, cost, sale, gap, saleUnit: credits ? "积分/次" : unit };
}

// Only the unlocked catalog may derive a review flag from private rates.
export function textRateReview(model: UnifiedModel, rates = catalogRates(model)) {
  if (model.model_type !== "text" || (!model.token_billing_enabled && model.billing_mode !== "token")) return "";
  if (rates.some(r => r.cost === null || r.sale === null)) return "价格未配齐";
  if (rates.some(r => r.label === "缓存读" && r.gap !== null && r.gap < 0)) return "缓存价差为负";
  if (rates.some(r => r.gap !== null && r.gap < 0)) return "价差为负";
  if (rates.some(r => r.label === "输出" && r.cost === 0)) return "输出单价为零";
  return "";
}

// Keep the visible amounts and their difference on the very same rate card.
export function catalogRates(model: UnifiedModel) {
  const cfg = model.api_protocol_config || {};
  if (model.model_type === "text" && (model.token_billing_enabled || model.billing_mode === "token")) {
    const margin = numeric(model.profit_margin);
    const input = numeric(model.input_cost_per_million);
    const cached = numeric(model.cached_cost_per_million);
    function token(label: string, cost: number | null, billed = cost) {
      const sale = billed !== null && margin !== null && margin < 100 ? billed / (1 - margin / 100) : null;
      return line(label, "百万 Token", cost, sale);
    }
    const rows = [token("输入", input), token("输出", numeric(model.output_cost_per_million)),
      token("缓存读", cached, input !== null && cached !== null ? billableCacheReadRate(input, cached) : null)];
    if (cfg.cache_write_cost_per_million != null) rows.push(token("缓存写", numeric(cfg.cache_write_cost_per_million)));
    const tier = cfg.long_context_pricing;
    if (isLongContextPricing(tier)) {
      rows.push(token("输入 ≥ " + tier.minPromptTokens.toLocaleString("zh-CN"), tier.inputCostPerMillion),
        token("长档输出", tier.outputCostPerMillion), token("长档缓存读", tier.cachedCostPerMillion), token("长档缓存写", tier.cacheWriteCostPerMillion));
    }
    return rows;
  }
  const billing = model.model_type === "video" ? getVideoBillingUnit(model) : "per_use";
  const token = billing === "token" || (model.model_type === "video" && cfg.provider_billing_unit === "token");
  const unit = token ? "百万 Token" : billing === "output_second" ? "秒" : "次";
  const costs = rateMap(token ? cfg.token_cost_prices_per_million : cfg.resolution_cost_prices);
  const sales = rateMap(token ? cfg.token_sale_prices_per_million : cfg.resolution_prices);
  const tiers = Array.from(new Set([...Object.keys(costs), ...Object.keys(sales)]));
  const preferred = String(cfg.default_resolution || "").toLowerCase();
  const rank = (key: string) => (key.split(":")[0].toLowerCase() === preferred ? 0 : 2) + Number(key.endsWith(":reference_video"));
  const rows = tiers.sort((a, b) => rank(a) - rank(b)).map(key =>
    line(key.replace(":no_reference_video", " 无参考视频").replace(":reference_video", " 有参考视频"),
      unit, numeric(costs[key]), numeric(sales[key])));
  if (!rows.length) rows.push(line(token ? "按量" : "基础", unit, numeric(model.cost_price),
    numeric(model.cost_per_use ?? model.selling_price ?? model.price_per_use), model.model_type === "text" && model.billing_mode !== "per_use"));
  if (model.model_type === "drawing" && (cfg.reference_image_unit_cost != null || cfg.reference_image_unit_price != null)) {
    rows.push(line("参考图", "张", numeric(cfg.reference_image_unit_cost), numeric(cfg.reference_image_unit_price)));
  }
  return rows;
}
