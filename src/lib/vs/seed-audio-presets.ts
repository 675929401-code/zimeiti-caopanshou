import { OFFICIAL_VOICES, type VoiceData } from './voices-data';
import { SEED_AUDIO_PRESET_ROWS } from './seed-audio-preset-rows';

const existing = new Map(OFFICIAL_VOICES.map(voice => [voice.speakerId, voice]));
const locales: Record<string, string> = {
  zh: 'zh-cn', en: 'en-us', pt: 'pt-br', mx: 'es-mx', es: 'es-es', ja: 'ja-jp', ko: 'ko-kr',
  de: 'de-de', fr: 'fr-fr', it: 'it-it', ru: 'ru-ru', ar: 'ar', id: 'id-id', th: 'th-th',
  vi: 'vi-vn', ms: 'ms-my', tl: 'fil-ph',
};
const official = new Map<string, VoiceData>(SEED_AUDIO_PRESET_ROWS.map(([speakerId, name, languageLabel, scene]) => {
  const [lang, gender] = speakerId.split('_', 2);
  const language = lang === 'en' && languageLabel === '英式英语' ? 'en-gb' : locales[lang];
  const prior = existing.get(speakerId);
  return [speakerId, {
    ...prior, speakerId, name, language, gender, type: 'official', resourceId: 'seed-tts-2.0',
    category: prior?.category || scene,
    description: prior?.description || languageLabel + ' · ' + scene,
    tags: [...new Set([...(prior?.tags || []), languageLabel, scene])],
  }];
}));

// Keep familiar voices in their original order and include the expanded catalog.
export const SEED_AUDIO_PRESET_VOICES = [...new Set([...existing.keys(), ...official.keys()])]
  .flatMap(speakerId => {
    const voice = official.get(speakerId);
    return voice ? [voice] : [];
  });

export function findSeedAudioPresetVoice(speakerId: string) {
  return official.get(speakerId);
}
