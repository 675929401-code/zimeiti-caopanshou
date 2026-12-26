import type { UnifiedModel } from "../unified-models-tab";
import { getVideoBillingUnit } from "@/lib/video-model-capabilities";
import { billableCacheReadRate, costMarkupFromMargin, longContextFields } from "@/lib/text-model-pricing";

type Fields = Record<string, unknown>;
const map = (value: unknown): Fields =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const present = (value: unknown) => value != null && value !== "";
function same(a: unknown, b: unknown) {
  if (!present(a) || !present(b)) return !present(a) && !present(b);
  return a === b || Number(a) === Number(b);
}
function format(value: unknown, margin = false) {
  if (!present(value)) return "未设";
  if (!margin || !Number.isFinite(Number(value)) || Number(value) >= 100) return String(value);
  return Number(costMarkupFromMargin(Number(value)).toFixed(6)) + "%（毛利率 " + Number(Number(value).toFixed(6)) + "%）";
}

/** Rates are yuan per million tokens. Keep cache reads separate from writes. */
export function textRateWarnings(fields: Fields): string[] {
  if (fields.model_type !== "text") return [];
  const rate = (value: unknown) => {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    return Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  };
  const input = rate(fields.input_cost_per_million);
  const cached = rate(fields.cached_cost_per_million);
  const margin = rate(fields.profit_margin);
  const warnings: string[] = [];
  if (input !== null && cached !== null && margin !== null && margin < 100) {
    const sale = billableCacheReadRate(input, cached) / (1 - margin / 100);
    const gap = Number((cached - sale).toFixed(8));
    if (gap > 0) {
      const threshold = input > 0 ? Math.ceil(((cached - input) / input * 100) * 100 - 1e-9) / 100 : Infinity;
      const hint = Number.isFinite(threshold)
        ? "按当前输入价，缓存读取单项保本所需的成本加价率约为 " + threshold + "%。"
        : "输入价为零，单独提高加价率无法覆盖缓存读取成本。";
      warnings.push("缓存命中售价低于配置成本，每百万 Token 相差 ¥" + gap + "。" + hint + "请核对渠道的读取价和写入价。");
    }
  }
  if (rate(fields.output_cost_per_million) === 0) warnings.push("输出成本为零，输出将不收积分。请确认渠道是否仅按输入计费。");
  return warnings;
}

// The editor uses cost markup. Persisted rates use gross margin.
// Omitted fields in a patch retain their values. Explicit null clears a price.
export function checkBillingChange(patch: Fields, original: UnifiedModel | null) {
  const details: string[] = [];
  if (!original) return { changed: false, details };
  const compare = (label: string, before: unknown, after: unknown, margin = false) => {
    if (!same(before, after)) details.push(label + "　" + format(before, margin) + " → " + format(after, margin));
  };
  const before = original.api_protocol_config ?? {};
  const after = "api_protocol_config" in patch ? map(patch.api_protocol_config) : before;
  if (original.model_type === "text") {
    for (const [key, label] of [
      ["input_cost_per_million", "输入成本"], ["output_cost_per_million", "输出成本"],
      ["cached_cost_per_million", "缓存读取成本"], ["profit_margin", "成本加价率"],
      ["token_rounding_unit", "用量取整单位"], ["billing_mode", "计费模式"],
      ["token_billing_enabled", "按 Token 计费"],
    ] as const) {
      if (key in patch) compare(label, original[key], patch[key], key === "profit_margin");
    }
    compare("缓存写入成本", before.cache_write_cost_per_million, after.cache_write_cost_per_million);
    const oldTier = map(before.long_context_pricing), newTier = map(after.long_context_pricing);
    for (const [key, label] of Object.entries(longContextFields)) compare("长上下文" + label, oldTier[key], newTier[key]);
  } else {
    if ("cost_price" in patch) compare("基础成本", original.cost_price, patch.cost_price);
    const sale = ["price_per_use", "cost_per_use", "selling_price"].find(key => key in patch);
    if (sale) compare("基础售价", original.cost_per_use ?? original.price_per_use ?? original.selling_price, patch[sale]);
    for (const [key, label] of [["reference_image_unit_price", "参考图售价"], ["reference_image_unit_cost", "参考图成本"]]) {
      compare(label, before[key], after[key]);
    }
    if (original.model_type === "video" && "api_protocol_config" in patch &&
        getVideoBillingUnit(original) !== getVideoBillingUnit(patch)) details.push("视频计费单位发生变化");
    for (const [key, label] of [
      ["resolution_prices", "分辨率售价"], ["resolution_cost_prices", "分辨率成本"],
      ["token_cost_prices_per_million", "百万 Token 成本"], ["token_sale_prices_per_million", "百万 Token 售价"],
    ]) {
      const left = map(before[key]), right = map(after[key]);
      for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) {
        compare(label + " " + name, left[name], right[name]);
      }
    }
  }
  if (details.length && original.model_type === "text") details.push(...textRateWarnings({ ...original, ...patch }));
  return { changed: details.length > 0, details };
}
