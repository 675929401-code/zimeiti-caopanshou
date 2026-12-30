// A missing amount is not a confirmed zero. Keep this projection identical
// for polling, recovery after a lost response and reopening a saved project.
export function confirmedVideoCharge(value: unknown): number | undefined {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+(?:\.\d+)?$/u.test(value))) return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}
