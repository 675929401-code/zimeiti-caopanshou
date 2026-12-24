type Row = Record<string, unknown>;
export type VideoMemberReceipt = {
  taskId: string;
  state: "pending" | "unconfirmed" | "no_charge" | "matched";
  chargeFen?: number;
  transactionId?: string;
  paidAt?: string;
  balanceAfter?: number;
};

function fen(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return;
  const match = /^(\d+)(?:\.(\d{1,2})0*)?$/u.exec(String(value));
  if (!match) return;
  const amount = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : undefined;
}

// The submission estimate and the budget hold never establish a payment.
export function videoMemberReceipt(task: Row, operation?: Row | null, entry?: Row | null): VideoMemberReceipt {
  const taskId = String(task.id);
  const unknown = { taskId, state: "unconfirmed" as const };
  const status = String(task.status);
  const billing = String(task.billing_state);
  const charge = fen(task.price_charged);
  if (["pending","processing","queued","generating","finalizing","billing_pending"].includes(status)) {
    return { taskId, state: "pending" };
  }
  if (!task.user_id || !task.billing_idempotency_key || charge === undefined) return unknown;
  if (!operation && !entry && task.billing_operation_id == null && charge === 0 &&
      ((status === "completed" && billing === "not_required" && (task.explicitly_free === true || task.billing_exempt === true)) ||
       (["failed","cancelled"].includes(status) && ["submission_failed","failed"].includes(billing)))) {
    return { taskId, state: "no_charge", chargeFen: 0 };
  }
  if (status !== "completed" || billing !== "settled" || !charge || !operation || !entry ||
      !operation.id || !entry.id || !operation.legacy_transaction_id ||
      String(operation.id) !== String(task.billing_operation_id) ||
      String(operation.legacy_transaction_id) !== String(entry.id) ||
      operation.user_id !== task.user_id || entry.user_id !== task.user_id ||
      operation.idempotency_key !== task.billing_idempotency_key || entry.reference_id !== task.billing_idempotency_key ||
      operation.wallet !== "cash" || operation.operation_kind !== "cash_charge" || operation.status !== "completed" ||
      entry.type !== "consume" || fen(operation.amount) !== charge || fen(entry.amount) !== charge ||
      !String(operation.delta).startsWith("-") || fen(String(operation.delta).slice(1)) !== charge) return unknown;
  const metadata = operation.metadata as Row | undefined;
  const cash = entry.metadata as Row | undefined;
  if (metadata?.video_task_id !== taskId || String(cash?.wallet_operation_id) !== String(operation.id)) return unknown;
  const paidAt = typeof entry.created_at === "string" && Number.isFinite(Date.parse(entry.created_at)) ? entry.created_at : undefined;
  return { taskId, state: "matched", chargeFen: charge, transactionId: String(entry.id), paidAt, balanceAfter: fen(entry.balance_after) };
}

export function videoHistoryCost(state: string | undefined, value: unknown) {
  const amount = fen(value);
  if (state === "settled" && amount !== undefined && amount > 0) return "任务记录 ¥" + (amount / 100).toFixed(2);
  if (state === "not_required" && amount === 0) return "无需付费";
  return "费用待核对";
}
