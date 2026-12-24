import 'server-only';
import { ARK_AUDIO_TASKS, ADVANCED_VOICE_MODEL_IDS, TTS3_MODEL } from '@/lib/vs/advanced-voice-config';
import { getModelPricing } from '@/lib/vs/pricing';
import { getArkSeedAudioKey } from '@/lib/vs/seed-audio-1.5';

import { canUseAdvancedVoice, getTts3Key } from './voice-model-policy';
export { canUseAdvancedVoice, getTts3Key, isAdvancedVoicePublished } from './voice-model-policy';

export async function listAdvancedVoiceModels(role: string) {
  const eligible = ADVANCED_VOICE_MODEL_IDS.filter(model => canUseAdvancedVoice(model, role) && getModelPricing(model));
  const ttsConfigured = eligible.includes(TTS3_MODEL) && Boolean(getTts3Key());
  const arkConfigured = Object.values(ARK_AUDIO_TASKS).some(task => eligible.includes(task.modelId)) && Boolean(getArkSeedAudioKey());
  return eligible.filter(model => model === TTS3_MODEL ? ttsConfigured : arkConfigured);
}
