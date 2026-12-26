import type { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { evaluatePaidOrderSettlement, type PaymentSettlementRow } from "@/lib/payment-settlement-status";

type Client = ReturnType<typeof getSupabaseAdminClient>;
export type MemberTopupStatus = "credited" | "reconciliation_required" | "unavailable";

// Use the same evidence rule as the payment result page. Never contact a provider
// from the history view or expose the evidence or other customers' rows.
export async function readMemberTopupStatuses(
  client: Client, userId: string, orders: PaymentSettlementRow[],
): Promise<Map<string, MemberTopupStatus>> {
  const paid = orders.filter(row => row.user_id === userId && row.status === "paid"
    && (row.type === "cash" || row.type === "credits"));
  const result = new Map<string, MemberTopupStatus>();
  for (const row of paid) result.set(String(row.id), "unavailable");
  if (!paid.length) return result;
  const keys = paid.filter(row => row.trade_order_id).map(row => "payment:" + row.trade_order_id);
  try {
    const operations = keys.length ? await client.from("wallet_operations")
      .select("id,user_id,wallet,operation_kind,idempotency_key,status,amount,delta,balance_before,balance_after")
      .eq("user_id", userId).in("idempotency_key", keys) : {data: [], error: null};
    if (operations.error || !operations.data) return result;
    const rows: PaymentSettlementRow[] = operations.data;
    const ids = rows.map(row => String(row.id));
    const entries = ids.length ? await client.from("wallet_ledger_entries")
      .select("operation_id,user_id,wallet,operation_kind,idempotency_key,delta,balance_before,balance_after")
      .eq("user_id", userId).in("operation_id", ids) : {data: [], error: null};
    if (entries.error || !entries.data) return result;
    const ledger: PaymentSettlementRow[] = entries.data;
    for (const order of paid) {
      const matches = rows.filter(row => row.idempotency_key === "payment:" + order.trade_order_id);
      const ledgerEntries = ledger.filter(entry => matches.some(row => String(entry.operation_id) === String(row.id)));
      const assessment = evaluatePaidOrderSettlement({ order, walletOperations: matches, ledgerEntries });
      result.set(String(order.id), assessment.status);
    }
  } catch {
    // Keep the order and amount visible if evidence storage is temporarily unavailable.
    return result;
  }
  return result;
}
