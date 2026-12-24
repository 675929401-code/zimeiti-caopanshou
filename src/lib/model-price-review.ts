type PricePreview = {
  unit?: unknown; cost?: unknown; sell?: unknown;
  resolutionCosts?: unknown; resolutionPrices?: unknown;
  tokenCosts?: unknown; tokenSales?: unknown;
  referenceCost?: unknown; referenceSale?: unknown;
};

function tiers(source: unknown): Map<string, unknown> {
  if (!source || typeof source !== "object" || Array.isArray(source)) return new Map();
  return new Map(Object.entries(source).map(([key, value]) => [key.trim().toLowerCase(), value]));
}

function amount(value: unknown) {
  return (typeof value === "number" || (typeof value === "string" && value.trim()))
    && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : undefined;
}

/** Show the same rate pairs an operator is about to import. Never adjust a sale price. */
export function modelPriceReview(input: PricePreview) {
  const token = input.unit === "token";
  const costs = tiers(token ? input.tokenCosts : input.resolutionCosts);
  const sales = tiers(token ? input.tokenSales : input.resolutionPrices);
  const pair = (label: string, rawCost: unknown, rawSale: unknown) => {
    const cost = amount(rawCost), sale = amount(rawSale);
    const warning = cost === undefined || sale === undefined ? "价格待补齐" : sale < cost ? "售价低于成本" : "";
    return { label, cost, sale, warning };
  };
  const result = [...new Set([...costs.keys(), ...sales.keys()])].map(key => {
    const [resolution, reference] = key.split(":");
    const label = token ? resolution + (reference === "reference_video" ? " 有参考视频" : " 无参考视频")
      : resolution.toUpperCase();
    return pair(label, !token && !costs.size ? input.cost : costs.get(key), !token && !sales.size ? input.sell : sales.get(key));
  });
  if (!result.length) result.push(pair("基础价", token ? undefined : input.cost, token ? undefined : input.sell));
  if (input.referenceCost != null || input.referenceSale != null) result.push(pair("参考图", input.referenceCost, input.referenceSale));
  return result;
}
