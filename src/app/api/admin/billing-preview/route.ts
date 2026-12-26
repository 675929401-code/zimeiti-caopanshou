import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { toSelectedModelBillingConfig } from "@/lib/text-model-pricing";
import { calculateCredits, getBillingConfig } from "@/lib/billing";

export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "billing.view", {operation: "billing_preview"});
  if (!auth.ok) return auth.response;
  const reply = (body: object, status = 200) => NextResponse.json(body,{status, headers: {"Cache-Control": "private, no-store"}});
  const params = request.nextUrl.searchParams;
  function number(key: string, integer = false) {
    const raw = params.get(key);
    if (raw === null || !raw.trim() || params.getAll(key).length !== 1) return NaN;
    const value = Number(raw);
    return value >= 0 && value <= 1e9 && (!integer || Number.isSafeInteger(value)) ? value : NaN;
  }
  const inputCostPerMillion = number("input"), cachedCostPerMillion = number("cache"), outputCostPerMillion = number("output");
  const profitMargin = number("margin"), prompt = number("prompt",true), cached = number("hit",true), completion = number("completion",true);
  const write = params.has("write") ? number("write", true) : 0;
  const writeRate = params.has("writeRate") ? number("writeRate") : undefined;
  const tierKeys = ["minPromptTokens", "inputCostPerMillion", "outputCostPerMillion", "cachedCostPerMillion", "cacheWriteCostPerMillion"];
  const longContextPricing = tierKeys.some(key => params.has(key))
    ? Object.fromEntries(tierKeys.map(key => [key, number(key, key === "minPromptTokens")])) : undefined;
  const rounding = params.has("rounding") ? number("rounding", true) : 0;
  if (![inputCostPerMillion, cachedCostPerMillion, outputCostPerMillion, profitMargin, prompt, cached, completion,
      write, writeRate ?? 0, rounding].every(Number.isFinite) || profitMargin >= 100 || cached + write > prompt) {
    return reply({ error: "请核对价格和用量，缓存读取与写入之和不能超过总输入。" }, 400);
  }
  try {
    const config = toSelectedModelBillingConfig({
      token_billing_enabled: true, input_cost_per_million: inputCostPerMillion,
      output_cost_per_million: outputCostPerMillion, cached_cost_per_million: cachedCostPerMillion,
      api_protocol_config: { cache_write_cost_per_million: writeRate, long_context_pricing: longContextPricing },
      profit_margin: profitMargin, token_rounding_unit: rounding,
    }, await getBillingConfig());
    if (!config) return reply({ error: "请核对模型计费配置。" }, 400);
    const result = calculateCredits(config, prompt, completion, cached, 0, write);
    const revenue = result.creditsCharged / config.creditsPerYuan;
    const tier = config.longContextPricing;
    return reply({ ...(tier ? { contextTier: prompt >= tier.minPromptTokens ? "long_context" : "standard" } : {}), cost: result.actualCostRmb, sale: result.sellPriceRmb, credits: result.creditsCharged,
      creditsPerYuan: config.creditsPerYuan, roundingUnit: result.rounding?.unit ?? 0,
      difference: Number((revenue - result.actualCostRmb).toFixed(8)),
      cacheReadCapLoss: result.cacheReadCapLossRmb ?? 0 });
  } catch {
    return reply({error: "当前计费配置无法读取，请稍后重试。"},503);
  }
}
