export const MAX_CAMI_AMOUNT = 100_000_000;
const cashFormat = /^[0-9]+(?:\.[0-9]{1,2})?$/u;
const creditsFormat = /^[0-9]+(?:\.[0-9]{1,6})?$/u;

export function parseCamiAmount(value: unknown, fractionDigits: 2 | 6): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!(fractionDigits === 2 ? cashFormat : creditsFormat).test(text)) return null;
  const parsed = Number(text);
  return parsed <= MAX_CAMI_AMOUNT ? parsed : null;
}
