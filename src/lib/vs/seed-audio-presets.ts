import { OFFICIAL_VOICES } from './voices-data';
import { SEED_AUDIO_PRESET_ROWS } from './seed-audio-preset-rows';

// Seed Audio 1.5 accepts references from the official voice list. The list
// includes international presets not shown in the secondary TTS table.
// Never infer public access from an ICL_ prefix or a user-provided display name.
const presetIds = new Set<string>(SEED_AUDIO_PRESET_ROWS.map(row => row[0]));
export const SEED_AUDIO_PRESET_VOICES = OFFICIAL_VOICES.filter(voice => presetIds.has(voice.speakerId));
const presets = new Map(SEED_AUDIO_PRESET_VOICES.map(voice => [voice.speakerId, voice]));
export function findSeedAudioPresetVoice(speakerId: string) {
  return presets.get(speakerId);
}
