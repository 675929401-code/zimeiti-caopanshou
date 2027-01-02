import type { getSupabaseAdminClient } from "@/storage/database/supabase-client";

type Database = ReturnType<typeof getSupabaseAdminClient>;
type Notice = { id?: unknown; type?: unknown; metadata?: unknown };

// Only server-issued wallet references identify a deposit. A notification may
// be delivered later or retried, so its creation time cannot date the deposit.
function operationKeys(notice: Notice): string[] {
  const meta = notice.metadata as Record<string, unknown> | null;
  if (notice.type === "wallet_recharge" && meta?.source === "cami_recharge"
    && typeof meta.card_id === "string" && /^[a-f0-9-]{36}$/i.test(meta.card_id)) {
    return ["cash", "credits"].map(wallet => `cami:${meta.card_id}:${wallet}`);
  }
  if (notice.type === "wallet_recharge" && meta?.source === "online_recharge"
    && typeof meta.trade_order_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(meta.trade_order_id)) {
    return ["payment:" + meta.trade_order_id];
  }
  if ((notice.type === "wallet_cash" || notice.type === "wallet_credit") && meta?.source === "admin_wallet"
    && typeof meta.dedupe_key === "string" && /^wallet-notification:admin-(cash|credits):[A-Za-z0-9_.:-]{1,200}$/.test(meta.dedupe_key)) {
    return [meta.dedupe_key.slice("wallet-notification:".length)];
  }
  return [];
}

export async function rechargeTimes(db: Database, userId: string, notices: Notice[]) {
  const entries = notices.map(n => ({id: String(n.id), keys: operationKeys(n)}));
  const keys = [...new Set(entries.flatMap(n => n.keys))];
  const times = new Map<string, string>();
  if (!keys.length) return times;
  const completed = new Map<string, string>();
  // Bound the URL length even for a full inbox page. A time lookup failure
  // cannot turn a committed redemption into a failed (and retried) recharge.
  for (let start = 0; start < keys.length; start += 32) {
    try {
      const {data, error} = await db.from("wallet_operations")
        .select("idempotency_key,completed_at")
        .eq("user_id", userId).eq("status", "completed")
        .in("operation_kind", ["cash_topup", "credit_topup"])
        .in("idempotency_key", keys.slice(start, start + 32));
      if (error) return times;
      for (const op of data || []) {
        if (typeof op.completed_at === "string" && Number.isFinite(Date.parse(op.completed_at))) {
          completed.set(op.idempotency_key, op.completed_at);
        }
      }
    } catch { return times; }
  }
  for (const entry of entries) {
    // Cash and credits on the same card settle atomically. Use the last leg.
    for (const key of entry.keys) {
      const time = completed.get(key);
      const previous = times.get(entry.id);
      if (time && (!previous || Date.parse(time) > Date.parse(previous))) times.set(entry.id, time);
    }
  }
  return times;
}
