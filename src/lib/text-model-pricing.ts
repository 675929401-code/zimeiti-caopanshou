import type { BillingConfig } from "@/lib/billing";
import type { PublicModelCapability } from "@/lib/public-model-dto";

/** Operators enter cost markup. Stored prices retain their gross-margin convention. */
export function marginFromCostMarkup(markup: number): number {
  return 100 * markup / (100 + markup);
}

export function costMarkupFromMargin(margin: number): number {
  return 100 * margin / (100 - margin);
}

export function billableCacheReadRate(inputRate: number, cacheReadRate: number): number {
  return Math.min(inputRate, cacheReadRate);
}

export function effectiveTokenRoundingUnit(config: BillingConfig): number {
  return config.tokenRoundingEnabled && config.tokenRoundingUnit > 0
    ? Math.max(config.tokenRoundingMin, Math.min(config.tokenRoundingMax, config.tokenRoundingUnit))
    : 0;
}

/** The supplier selects one schedule for the entire request using raw input, including cache hits. */
export interface LongContextPricing {
  minPromptTokens: number;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  cachedCostPerMillion: number;
  cacheWriteCostPerMillion: number;
}

export const longContextFields = {
  minPromptTokens: "起始输入量",
  inputCostPerMillion: "输入成本",
  outputCostPerMillion: "输出成本",
  cachedCostPerMillion: "缓存读取成本",
  cacheWriteCostPerMillion: "缓存写入成本",
} as const;

export function isLongContextPricing(value: unknown): value is LongContextPricing {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const tier = value as Record<string, unknown>;
  return Object.keys(tier).length === Object.keys(longContextFields).length
    && Object.keys(longContextFields).every(key => {
      const rate = tier[key];
      return typeof rate === "number" && Number.isFinite(rate) && rate >= 0 && rate <= 1e9;
    })
    && Number.isSafeInteger(tier.minPromptTokens) && Number(tier.minPromptTokens) > 0
    && Number(tier.cachedCostPerMillion) <= Number(tier.inputCostPerMillion);
}

export function pricingForPrompt(config: BillingConfig, promptTokens: number): BillingConfig {
  const tier = config.longContextPricing;
  if (!tier) return config;
  if (!isLongContextPricing(tier)) throw new Error("长上下文价格无效");
  const base = { ...config };
  delete base.longContextPricing;
  if (promptTokens < tier.minPromptTokens) return base;
  return {
    ...base, inputCostPerMillion: tier.inputCostPerMillion, outputCostPerMillion: tier.outputCostPerMillion,
    cachedCostPerMillion: tier.cachedCostPerMillion, cacheWriteCostPerMillion: tier.cacheWriteCostPerMillion,
  };
}

/** Use the highest reachable rates only for the hold. Settlement uses the measured input. */
export function reservationPricing(config: BillingConfig, inputBudget: number): BillingConfig {
  const selected = pricingForPrompt(config, inputBudget);
  return {
    ...selected,
    inputCostPerMillion: Math.max(config.inputCostPerMillion, config.cacheWriteCostPerMillion ?? 0,
      selected.inputCostPerMillion, selected.cacheWriteCostPerMillion ?? 0),
    outputCostPerMillion: Math.max(config.outputCostPerMillion, selected.outputCostPerMillion),
  };
}

export interface TextModelTokenPricing {
  longContextPricing?: LongContextPricing;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  cachedCostPerMillion: number;
  cacheWriteCostPerMillion?: number;
  profitMargin: number;
  tokenRoundingUnit: number;
}

export type TextModelPricingReadiness =
  | {
      priceReady: true;
      code: "TEXT_MODEL_PRICE_READY";
      message: string;
      pricing: TextModelTokenPricing;
    }
  | {
      priceReady: false;
      code: "TEXT_MODEL_TOKEN_BILLING_DISABLED" | "TEXT_MODEL_PRICE_INCOMPLETE" | "TEXT_MODEL_PRICE_INVALID";
      message: string;
    };

const REQUIRED_TOKEN_PRICE_FIELDS = [
  "input_cost_per_million",
  "output_cost_per_million",
  "cached_cost_per_million",
  "profit_margin",
] as const;

function isExplicit(value: unknown): boolean {
  return value !== null
    && value !== undefined
    && (typeof value !== "string" || value.trim().length > 0);
}

function finiteNonNegative(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Validate the model-owned token price without consulting global defaults.
 * Explicit zero is valid; a missing/invalid field is unknown and must block a
 * provider request rather than silently borrowing another price.
 */
export function inspectTextModelPricing(
  modelRow: Record<string, unknown> | null | undefined,
): TextModelPricingReadiness {
  if (!modelRow || modelRow.token_billing_enabled !== true) {
    return {
      priceReady: false,
      code: "TEXT_MODEL_TOKEN_BILLING_DISABLED",
      message: "当前模型尚未启用按 Token 计费，已暂停提交",
    };
  }

  if (REQUIRED_TOKEN_PRICE_FIELDS.some((field) => !isExplicit(modelRow[field]))) {
    return {
      priceReady: false,
      code: "TEXT_MODEL_PRICE_INCOMPLETE",
      message: "当前模型计费配置不完整，等待管理员补齐后恢复",
    };
  }

  const inputCostPerMillion = finiteNonNegative(modelRow.input_cost_per_million);
  const outputCostPerMillion = finiteNonNegative(modelRow.output_cost_per_million);
  const cachedCostPerMillion = finiteNonNegative(modelRow.cached_cost_per_million);
  const protocol = modelRow.api_protocol_config;
  const tier = (protocol as Record<string, unknown> | null)?.long_context_pricing;
  const malformedProtocol = protocol != null && (typeof protocol !== "object" || Array.isArray(protocol));
  const writeRate = (protocol as Record<string, unknown> | null)?.cache_write_cost_per_million;
  const cacheWriteCostPerMillion = isExplicit(writeRate) ? finiteNonNegative(writeRate) : undefined;
  const profitMargin = finiteNonNegative(modelRow.profit_margin);
  const tokenRoundingUnit = isExplicit(modelRow.token_rounding_unit)
    ? finiteNonNegative(modelRow.token_rounding_unit)
    : 0;

  if (
    inputCostPerMillion === null
    || outputCostPerMillion === null
    || cachedCostPerMillion === null
    || malformedProtocol
    || (tier !== undefined && !isLongContextPricing(tier))
    || cacheWriteCostPerMillion === null
    || profitMargin === null
    || profitMargin >= 100
    || tokenRoundingUnit === null
    || !Number.isSafeInteger(tokenRoundingUnit)
    || tokenRoundingUnit > 1_000_000_000
  ) {
    return {
      priceReady: false,
      code: "TEXT_MODEL_PRICE_INVALID",
      message: "当前模型计费配置无效，等待管理员修正后恢复",
    };
  }

  return {
    priceReady: true,
    code: "TEXT_MODEL_PRICE_READY",
    message: "按实际 Token 用量结算",
    pricing: {
      inputCostPerMillion,
      outputCostPerMillion,
      ...(tier !== undefined ? { longContextPricing: { ...tier } } : {}),
      cachedCostPerMillion,
      ...(cacheWriteCostPerMillion !== undefined ? { cacheWriteCostPerMillion } : {}),
      profitMargin,
      tokenRoundingUnit,
    },
  };
}

export function isTextModelPriceReady(modelRow: Record<string, unknown> | null | undefined): boolean {
  return inspectTextModelPricing(modelRow).priceReady;
}

export function publicTextModelBillingCapabilities(
  modelRow: Record<string, unknown> | null | undefined,
): Record<string, PublicModelCapability> {
  const readiness = inspectTextModelPricing(modelRow);
  const explicitlyFree = readiness.priceReady
    && !readiness.pricing.longContextPricing
    && readiness.pricing.inputCostPerMillion === 0
    && readiness.pricing.outputCostPerMillion === 0
    && readiness.pricing.cachedCostPerMillion === 0 && !readiness.pricing.cacheWriteCostPerMillion;
  return {
    billingUnit: "token",
    pricingMode: "token_usage",
    explicitlyFree,
    priceReady: readiness.priceReady,
    available: readiness.priceReady,
    availabilityMessage: readiness.message,
  };
}

export function toSelectedModelBillingConfig(
  modelRow: Record<string, unknown> | null | undefined,
  globalConfig: BillingConfig,
): BillingConfig | undefined {
  const readiness = inspectTextModelPricing(modelRow);
  if (!readiness.priceReady) return undefined;
  return {
    ...(readiness.pricing.longContextPricing ? { longContextPricing: readiness.pricing.longContextPricing } : {}),
    inputCostPerMillion: readiness.pricing.inputCostPerMillion,
    outputCostPerMillion: readiness.pricing.outputCostPerMillion,
    cachedCostPerMillion: readiness.pricing.cachedCostPerMillion,
    ...(readiness.pricing.cacheWriteCostPerMillion !== undefined ? { cacheWriteCostPerMillion: readiness.pricing.cacheWriteCostPerMillion } : {}),
    profitMargin: readiness.pricing.profitMargin,
    creditsPerYuan: globalConfig.creditsPerYuan,
    tokenRoundingEnabled: readiness.pricing.tokenRoundingUnit > 0,
    tokenRoundingUnit: readiness.pricing.tokenRoundingUnit,
    tokenRoundingMin: globalConfig.tokenRoundingMin,
    tokenRoundingMax: globalConfig.tokenRoundingMax,
  };
}
