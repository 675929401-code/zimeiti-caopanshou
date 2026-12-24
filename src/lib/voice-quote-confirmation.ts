import { isVoiceWallet, type VoiceWallet } from './vs/voice-wallet';

export type VoiceQuoteConfirmation = {
  voiceWallet?: VoiceWallet;
  credits: number;
  creditsPerYuan: number;
  unitPriceFen: number;
  unitPriceYuan?: number;
};

export function voiceQuoteConfirmation(credits: number, creditsPerYuan: number, unitPriceYuan: number, voiceWallet?: VoiceWallet): VoiceQuoteConfirmation {
  const unitPriceFen = Math.round(unitPriceYuan * 100);
  const exact = Math.round(unitPriceYuan * 1e6) / 1e6;
  return { ...(voiceWallet ? { voiceWallet } : {}), credits, creditsPerYuan, unitPriceFen,
    ...(exact === unitPriceFen / 100 ? {} : { unitPriceYuan: exact }) };
}

export function voiceQuoteRate(quote: VoiceQuoteConfirmation) {
  return quote.unitPriceYuan ?? quote.unitPriceFen / 100;
}

export function readVoiceQuoteConfirmation(value: unknown): VoiceQuoteConfirmation | null {
  if (!value || typeof value !== "object") return null;
  const { credits, creditsPerYuan, unitPriceFen, unitPriceYuan, voiceWallet } = value as Partial<VoiceQuoteConfirmation>;
  if (typeof credits !== "number" || !Number.isSafeInteger(Math.round(credits * 1e6)) || Math.abs(credits * 1e6 - Math.round(credits * 1e6)) > 1e-5 || credits < 0
    || (voiceWallet !== undefined && !isVoiceWallet(voiceWallet))
    || typeof creditsPerYuan !== "number" || !Number.isFinite(creditsPerYuan) || creditsPerYuan <= 0
    || typeof unitPriceFen !== "number" || !Number.isSafeInteger(unitPriceFen) || unitPriceFen < 0) return null;
  if (unitPriceYuan !== undefined && (!Number.isFinite(unitPriceYuan) || unitPriceYuan <= 0
    || Math.round(unitPriceYuan * 100) !== unitPriceFen)) return null;
  return { credits, creditsPerYuan, unitPriceFen, ...(unitPriceYuan ? { unitPriceYuan } : {}), ...(voiceWallet ? { voiceWallet } : {}) };
}

export function isVoiceQuoteRejection(code: unknown): boolean {
  return code === "VOICE_QUOTE_CHANGED" || code === "VOICE_QUOTE_REQUIRED";
}
