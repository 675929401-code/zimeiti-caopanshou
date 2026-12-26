// The query endpoint and the refund endpoint use different status vocabularies.
// These hints may guide a review. Only the signed fulfilment path can post money.
export type OrderChannelHint =
  | { status: "NOT_FOUND" }
  | { status: "OD" | "WP" | "CD"; amountMatches: boolean; hasTransactionId: boolean };

export function readOrderHint(result: Record<string, unknown>, orderId: string) {
  if ((result.errcode !== 0 && result.errcode !== "0") || !result.data || typeof result.data !== "object" || Array.isArray(result.data)) return null;
  const data = result.data as Record<string, unknown>;
  const status = data.status;
  if (!orderId || data.out_trade_order !== orderId || (status !== "OD" && status !== "CD" && status !== "WP")) return null;
  const raw = data.total_amount;
  if ((typeof raw !== "number" && typeof raw !== "string") || !/^\d+(?:\.\d{1,2})?$/u.test(String(raw)) || !Number.isFinite(Number(raw)) || Number(raw) <= 0) return null;
  return { status, amount: Number(raw), hasTransactionId: typeof data.transaction_id === "string" && Boolean(data.transaction_id.trim()) } as const;
}

export function describeOrderQuery(result: Record<string, unknown>, orderId: string, expectedYuan: number): OrderChannelHint | null {
  if ((result.errcode === -1 || result.errcode === "-1") && result.data == null
    && typeof result.errmsg === "string" && /^(?:订单不存在|未找到订单|order (?:is )?not found)[.!。！]?$/iu.test(result.errmsg.trim())) {
    return { status: "NOT_FOUND" };
  }
  const hint = readOrderHint(result, orderId);
  if (!hint) return null;
  return { status: hint.status, amountMatches: hint.amount === expectedYuan, hasTransactionId: hint.hasTransactionId };
}

export function channelHint(inquiry: {
  order: { payment_provider: string | null };
  channelChecked?: boolean;
  channel: OrderChannelHint | null;
}): string {
  if (inquiry.order.payment_provider === "epay") return "易支付请到渠道后台按原单号核实。";
  if (inquiry.order.payment_provider !== "xunhupay") return "当前订单渠道待核实。";
  if (!inquiry.channelChecked) return "尚未查询迅虎渠道。";
  const { channel } = inquiry;
  if (!channel) return "暂时无法核实渠道状态，请稍后重查。";
  if (channel.status === "NOT_FOUND") return "当前商户未查到此单，请核对收款商户和原订单号。";
  if (channel.amountMatches !== true) return "渠道金额与原订单不一致，请核对原始回执。";
  if (channel.status === "CD") return "渠道订单已取消，退款情况请查看退款记录。";
  if (channel.status === "WP") return "渠道显示待支付。";
  if (channel.status !== "OD") return "请以渠道原始回执核实订单状态。";
  return channel.hasTransactionId
    ? "渠道显示已收款，金额一致，已返回交易号。"
    : "渠道显示已收款，金额一致，缺少交易号。";
}
