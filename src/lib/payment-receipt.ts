type Receipt = {
  trade_order_id?: unknown;
  type?: unknown;
  amount?: unknown;
  credits_amount?: unknown;
  settlement_status?: unknown;
  refund?: {status?: unknown} | null;
  membership?: {activated?: unknown} | null;
};

type Checkout = {
  tradeOrderId: string;
  payType: 'credits' | 'cash';
  payAmount: number;
  creditsAmount?: number | null;
};

export function validReceiptAmount(order: Receipt) {
  if (typeof order.amount !== 'number' || !Number.isFinite(order.amount) || order.amount <= 0) return false;
  if (order.type === 'credits') {
    return typeof order.credits_amount === 'number' && Number.isSafeInteger(order.credits_amount) && order.credits_amount > 0;
  }
  return order.type === 'cash' || order.type === 'membership';
}

export function matchesCheckout(order: Receipt | undefined, checkout: Checkout) {
  return !!order && validReceiptAmount(order)
    && order.trade_order_id === checkout.tradeOrderId && order.type === checkout.payType
    && order.amount === checkout.payAmount
    && (checkout.payType === 'credits' ? checkout.creditsAmount === order.credits_amount : order.credits_amount == null);
}

// The server publishes 'credited' only after validating the wallet ledger
// or the membership assignment. A provider's paid notification alone is insufficient.
export function receiptSettled(order: Receipt) {
  return validReceiptAmount(order) && order.settlement_status === 'credited'
    && (!order.refund || order.refund.status === 'none')
    && (order.type !== 'membership' || order.membership?.activated === true);
}
