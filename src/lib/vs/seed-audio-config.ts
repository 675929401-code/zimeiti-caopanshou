const SEED_AUDIO_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export type SeedAudioSampleRate = typeof SEED_AUDIO_SAMPLE_RATES[number];

export function seedAudioSampleRates(format: string): readonly SeedAudioSampleRate[] {
  return format === 'ogg_opus' ? [48000] : SEED_AUDIO_SAMPLE_RATES;
}
