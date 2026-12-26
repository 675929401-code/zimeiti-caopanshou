// Read-only operators receive the billing unit, never the provider's rate card.
export function publicBillingLabel(model: {
  billing_mode?: string;
  billing_unit?: string;
  tiered_price?: boolean;
  token_billing_enabled?: boolean;
  selling_price?: number;
  price_per_use?: number;
}) {
  if (model.billing_mode === "token" || model.token_billing_enabled || model.billing_unit === "token") return "按 Token 计费";
  const seconds = model.billing_unit === "output_second";
  if (model.tiered_price) return seconds ? "按分辨率和秒数计费" : "按分辨率分档计费";
  const value = model.selling_price ?? model.price_per_use;
  if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0) return "价格待核对";
  const price = Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
  if (model.billing_mode === "credit") return price + " 积分／次";
  return "¥" + price + (seconds ? "／秒" : "／次");
}
