import type { getSupabaseClient } from "@/storage/database/supabase-client";

export const WALLET_TOPUP_TYPES = ["recharge", "topup"];
export const WALLET_SPEND_TYPES = ["consume", "consumption", "deduction"];
// Membership card benefits use cami_redeem. Wallet recharge cards use cami_recharge.
export const WALLET_GIFT_SOURCES = ["registration_welcome", "invitation_reward", "member_package", "cami_redeem"];

export type WalletEntryKind = "topup" | "gift" | "spend" | "refund" | "adjustment";

export function classifyWalletEntry(type: string, metadata?: { source?: unknown } | null): WalletEntryKind {
  if (type === "refund") return "refund";
  if (WALLET_TOPUP_TYPES.includes(type)) {
    return typeof metadata?.source === "string" && WALLET_GIFT_SOURCES.includes(metadata.source) ? "gift" : "topup";
  }
  if (WALLET_SPEND_TYPES.includes(type)) return "spend";
  return "adjustment";
}

export function summarizeWalletEntries(rows: Array<{ type: string; amount: number | string; metadata?: { source?: unknown } | null }>) {
  let recharged = 0, consumed = 0, gifted = 0;
  for (const row of rows) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) throw new Error("INVALID_WALLET_AMOUNT");
    const kind = classifyWalletEntry(row.type, row.metadata);
    if (kind === "topup" && amount > 0) recharged += amount;
    if (kind === "gift" && amount > 0) gifted += amount;
    if (kind === "spend") consumed += Math.abs(amount);
  }
  return { recharged, consumed, gifted };
}

export async function readWalletTotals(client: ReturnType<typeof getSupabaseClient>, userId: string, table: "credit_transactions" | "cash_transactions") {
  let recharged = 0, consumed = 0, gifted = 0;
  // Page past PostgREST's default row cap using its stable primary key.
  let lastId: string | number | undefined;
  for (;;) {
    let q = client.from(table).select("id,amount,type,metadata").eq("user_id",userId).order("id").limit(500);
    if (lastId !== undefined) q = q.gt("id",lastId);
    const {data,error} = await q;
    if (error || !Array.isArray(data)) throw new Error("WALLET_TOTALS_UNAVAILABLE");
    const part = summarizeWalletEntries(data);
    recharged += part.recharged;
    consumed += part.consumed;
    gifted += part.gifted;
    if (data.length < 500) break;
    lastId = data[data.length-1].id;
  }
  return {
    recharged: Math.round(recharged * 100) / 100,
    consumed: Math.round(consumed * 100) / 100,
    gifted: Math.round(gifted * 100) / 100,
  };
}
