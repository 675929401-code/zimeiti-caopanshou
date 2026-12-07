export const DEFAULT_SEED_AUDIO_MODEL = 'seed-audio-1.0';
export const ARK_SEED_AUDIO_MODEL = 'seed-audio-1.5';
export const ARK_SEED_AUDIO_PROVIDER_MODEL = 'doubao-seed-audio-1-5-261128';

export const SEED_AUDIO_LIMITS = {
  [DEFAULT_SEED_AUDIO_MODEL]: { maxPromptLength: 3000, maxReferences: 3, reservationSeconds: 120 },
  [ARK_SEED_AUDIO_MODEL]: { maxPromptLength: 10000, maxReferences: 6, reservationSeconds: 360 },
} as const;

export type SeedAudioModel = keyof typeof SEED_AUDIO_LIMITS;

export function isSeedAudioModel(value: unknown): value is SeedAudioModel {
  return value === DEFAULT_SEED_AUDIO_MODEL || value === ARK_SEED_AUDIO_MODEL;
}

const SEED_AUDIO_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export type SeedAudioSampleRate = typeof SEED_AUDIO_SAMPLE_RATES[number];

export function seedAudioSampleRates(format: string): readonly SeedAudioSampleRate[] {
  return format === 'ogg_opus' ? [48000] : SEED_AUDIO_SAMPLE_RATES;
}
