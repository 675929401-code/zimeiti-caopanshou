/** Historical evidence only. Current catalog prices are deliberately not an input. */
type Row = Record<string, unknown>;
const object = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const number = (v: unknown) => (typeof v === 'number' || typeof v === 'string' && v.trim()) && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const safeText = (v: unknown) => typeof v === 'string' && !/sk-[A-Za-z0-9_-]{16,}|Bearer\s|-----BEGIN|[a-f0-9]{24,40}\.[A-Za-z0-9_-]{12,}/i.test(v) ? v.trim().slice(0, 120) : '';
const priceKeys = ['inputCostPerMillion','outputCostPerMillion','cachedCostPerMillion','cacheWriteCostPerMillion','billableCachedCostPerMillion','profitMargin','creditsPerYuan','effectiveTokenRoundingUnit','tokenRoundingUnit','tokenRoundingMin','tokenRoundingMax','unitPriceRmb','unitCostRmb'] as const;

export function historicalBillingEvidence(value: unknown, occurredAt: unknown) {
  const m = object(value), snapshot = object(m.price_snapshot);
  const prices: Record<string, number | boolean> = {};
  for (const k of priceKeys) { const n = number(snapshot[k]); if (n !== null) prices[k] = n; }
  if (typeof snapshot.tokenRoundingEnabled === 'boolean') prices.tokenRoundingEnabled = snapshot.tokenRoundingEnabled;
  const long = object(snapshot.longContextPricing), longContext: Record<string, number> = {};
  for (const k of ['minPromptTokens','inputCostPerMillion','outputCostPerMillion','cachedCostPerMillion','cacheWriteCostPerMillion']) { const n = number(long[k]); if (n !== null) longContext[k] = n; }
  const token = snapshot.schemaVersion === 'llm_public_model_price.v1';
  const complete = (token
    ? ['inputCostPerMillion','outputCostPerMillion','cachedCostPerMillion','profitMargin','creditsPerYuan','tokenRoundingUnit','tokenRoundingMin','tokenRoundingMax'].every(k => k in prices)
      && typeof prices.tokenRoundingEnabled === 'boolean' && Number(prices.profitMargin) < 100 && Number(prices.creditsPerYuan) > 0
      && Number(prices.tokenRoundingMax) >= Number(prices.tokenRoundingMin)
    : number(snapshot.unitPriceRmb) !== null && number(snapshot.unitCostRmb) !== null)
    && (snapshot.longContextPricing === undefined || ['minPromptTokens','inputCostPerMillion','outputCostPerMillion','cachedCostPerMillion'].every(k => k in longContext));
  const status = !Object.keys(snapshot).length ? 'missing_snapshot' : complete ? 'recorded_snapshot' : 'incomplete_snapshot';
  const reference = m.wallet_operation_id;
  const walletOperation = (typeof reference === 'number' && Number.isSafeInteger(reference) && reference > 0) || typeof reference === 'string' && /^[1-9][0-9]{0,19}$/.test(reference) ? String(reference) : null;
  const cost = number(m.actual_cost_rmb), sale = number(m.sell_price_rmb);
  const positiveCost = cost !== null && cost > 0 ? cost : null;
  const quantity: Record<string, number> = {};
  for (const k of ['prompt_tokens','completion_tokens','cached_tokens','cache_write_tokens','total_tokens','credits_charged','cash_charged']) { const n = number(m[k]); if (n !== null) quantity[k] = n; }
  return {
    schemaVersion: 'historical_billing_evidence.v1' as const,
    status, description: complete ? (token ? `本笔输入成本${prices.inputCostPerMillion}元/百万Token、输出成本${prices.outputCostPerMillion}元/百万Token；目标毛利率${prices.profitMargin}%。` : `本笔单价${prices.unitPriceRmb}元、单位成本${prices.unitCostRmb}元。`) + '采用当时保存的配置，后续调价不改写历史。' : '本笔计价快照缺失或不完整；保留原扣费，不使用今日价格倒算。',
    occurredAt: typeof occurredAt === 'string' && Number.isFinite(Date.parse(occurredAt)) ? occurredAt : null,
    agentName: safeText(m.agent_name) || null, modelName: safeText(snapshot.modelName ?? m.model_name ?? m.model) || null,
    walletOperation, quantity, pricing: complete ? prices : null, longContext: complete && Object.keys(longContext).length ? longContext : null,
    recordedCostRmb: positiveCost, recordedSaleRmb: sale,
    recordedGrossProfitRmb: positiveCost !== null && sale !== null ? Math.round((sale - positiveCost) * 1e6) / 1e6 : null,
    costBasis: positiveCost === null ? '成本为零或未记录，待核实' : '本笔记录的调用成本；尚未代表已与供应商账单核对',
    marginMeaning: 'profitMargin 是当时配置的目标毛利率，不是最终净利润。',
  };
}
