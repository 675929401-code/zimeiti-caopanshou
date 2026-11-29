export type VoiceQuoteConfirmation = {
  credits: number;
  creditsPerYuan: number;
  unitPriceFen: number;
};

export function voiceQuoteConfirmation(credits: number, creditsPerYuan: number, unitPriceYuan: number): VoiceQuoteConfirmation {
  return { credits, creditsPerYuan, unitPriceFen: Math.round(unitPriceYuan * 100) };
}

export function readVoiceQuoteConfirmation(value: unknown): VoiceQuoteConfirmation | null {
  if (!value || typeof value !== "object") return null;
  const { credits, creditsPerYuan, unitPriceFen } = value as Partial<VoiceQuoteConfirmation>;
  if (typeof credits !== "number" || !Number.isSafeInteger(credits) || credits < 0
    || typeof creditsPerYuan !== "number" || !Number.isFinite(creditsPerYuan) || creditsPerYuan <= 0
    || typeof unitPriceFen !== "number" || !Number.isSafeInteger(unitPriceFen) || unitPriceFen < 0) return null;
  return { credits, creditsPerYuan, unitPriceFen };
}

export function isVoiceQuoteRejection(code: unknown): boolean {
  return code === "VOICE_QUOTE_CHANGED" || code === "VOICE_QUOTE_REQUIRED";
}
