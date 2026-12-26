// A what-if calculation on the server quote. It never changes settlement or the stored rates.
export function saleScenario(cost: number, gross: number, discount: number, bonus: number, fee: number, rise: number) {
  if (![cost, gross, discount, bonus, fee, rise].every(n => Number.isFinite(n) && n >= 0)
    || discount > 100 || fee > 100 || bonus > 10000 || rise > 10000) return null;
  const receipts = gross * (1 - discount / 100) * (1 - fee / 100) / (1 + bonus / 100);
  const expense = cost * (1 + rise / 100);
  const gap = receipts - expense;
  return { receipts, expense, gap, margin: receipts > 0 ? gap / receipts * 100 : null };
}
