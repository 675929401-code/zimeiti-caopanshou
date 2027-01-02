// Account summaries only. Ledger entries, prices and settlement retain full precision.
export function formatCreditBalance(credits: number): string {
  return Number.isFinite(credits) ? String(Math.trunc(credits)) : "—";
}
