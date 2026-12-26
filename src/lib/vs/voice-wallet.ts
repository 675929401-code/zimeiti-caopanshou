export type VoiceWallet = 'cash' | 'credits';

// Existing receipts keep their original currency. New studio and commerce
// orders must be quoted and explicitly confirmed against the cash wallet.
export const VOICE_ORDER_WALLET = 'cash' as const;

export function acceptsVoiceOrderWallet(value: unknown): boolean {
  return value === undefined || value === VOICE_ORDER_WALLET;
}

export function isVoiceWallet(value: unknown): value is VoiceWallet {
  return value === 'cash' || value === 'credits';
}

export function voiceQuantity(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function voiceDecimal(value: number): string {
  return voiceQuantity(value).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

export function voiceMoney(value: number): string {
  const n = voiceQuantity(value);
  return '¥' + (Math.abs(n * 100 - Math.round(n * 100)) < 1e-8 ? n.toFixed(2) : voiceDecimal(n));
}

export function voicePayment(wallet: VoiceWallet, amount: number, credits: number): string {
  return wallet === 'cash' ? voiceMoney(amount) : voiceDecimal(credits) + ' 积分';
}

export function voiceUnitPrice(unitPrice: number, unit: string) {
  return unit === '分钟' ? voiceMoney(unitPrice) + '/分钟（约 ' + voiceMoney(unitPrice / 60) + '/秒）'
    : voiceMoney(unitPrice) + '/' + unit;
}
