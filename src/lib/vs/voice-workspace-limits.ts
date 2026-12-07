export const VOICE_SINGLE_TEXT_LIMIT = 5_000;
export const VOICE_LONG_TEXT_LIMIT = 12_000;
export const VOICE_LONG_TEXT_PART_LIMIT = 4;
export const VOICE_MEDIA_LIMIT = 90 * 1024 * 1024;

export function voiceTextLimit(mode: unknown) {
  return mode === 'long-text' ? VOICE_LONG_TEXT_LIMIT : VOICE_SINGLE_TEXT_LIMIT;
}
