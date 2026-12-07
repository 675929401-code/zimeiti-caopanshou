export const TTS3_MODEL = 'seed-tts-3.0';
export const TTS3_PROVIDER_MODEL = 'doubao-seed-tts-3.0';
export const TTS3_MAX_TEXT = 10_000;
export const TTS3_SAMPLE_RATES = [8000, 16000, 22050, 24000, 32000, 44100, 48000] as const;

export const ARK_AUDIO_TASKS = {
  'video-voiceover': { modelId: 'seed-audio-1.5-video-voiceover', label: '视频配音', seconds: 360 },
  'video-translation': { modelId: 'seed-audio-1.5-video-translation', label: '视频翻配', seconds: 360 },
  'audio-separation': { modelId: 'seed-audio-1.5-audio-separation', label: '音频分轨', seconds: 2160 },
} as const;
export type ArkAudioTask = keyof typeof ARK_AUDIO_TASKS;

export function isArkAudioTask(value: unknown): value is ArkAudioTask {
  return typeof value === 'string' && Object.hasOwn(ARK_AUDIO_TASKS, value);
}

export const VOICE_DUBBING_LANGUAGES = [
  ['zh', '中文'], ['en', '英语'], ['ja', '日语'], ['ko', '韩语'], ['de', '德语'], ['fr', '法语'],
  ['pt-BR', '巴西葡萄牙语'], ['th', '泰语'], ['id', '印度尼西亚语'], ['vi', '越南语'],
  ['ms', '马来语'], ['fil', '菲律宾语'], ['it', '意大利语'], ['ru', '俄语'], ['nl', '荷兰语'],
  ['pl', '波兰语'], ['tr', '土耳其语'], ['sv', '瑞典语'], ['es-ES', '西班牙西语'],
  ['es-MX', '墨西哥西语'], ['ar', '阿拉伯语'], ['pt-PT', '葡萄牙语'], ['fi', '芬兰语'],
  ['da', '丹麦语'], ['no', '挪威语'], ['cs', '捷克语'], ['hu', '匈牙利语'], ['el', '希腊语'],
  ['ro', '罗马尼亚语'], ['hi', '印地语'],
] as const;

export const ADVANCED_VOICE_MODEL_IDS = [TTS3_MODEL, ...Object.values(ARK_AUDIO_TASKS).map(task => task.modelId)];
