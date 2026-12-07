import 'server-only';
import { ARK_AUDIO_TASKS, ADVANCED_VOICE_MODEL_IDS, TTS3_MODEL } from '@/lib/vs/advanced-voice-config';
import { getModelPricing } from '@/lib/vs/pricing';
import { getArkSeedAudioKey } from '@/lib/vs/seed-audio-1.5';

function includesModel(config: string | undefined, modelId: string) {
  return config?.split(',').some(entry => entry.trim() === modelId) === true;
}

export function isAdvancedVoicePublished(modelId: string) {
  return includesModel(process.env.VOICE_VERIFIED_MODELS, modelId);
}

export function canUseAdvancedVoice(modelId: string, role: string) {
  return isAdvancedVoicePublished(modelId)
    || (role === 'admin' && includesModel(process.env.VOICE_ADMIN_CANARY_MODELS, modelId));
}

export function getTts3Key(): string {
  return process.env.VOLCENGINE_TTS3_API_KEY?.trim() || '';
}

export async function listAdvancedVoiceModels(role: string) {
  const eligible = ADVANCED_VOICE_MODEL_IDS.filter(model => canUseAdvancedVoice(model, role) && getModelPricing(model));
  const ttsConfigured = eligible.includes(TTS3_MODEL) && Boolean(getTts3Key());
  const arkConfigured = Object.values(ARK_AUDIO_TASKS).some(task => eligible.includes(task.modelId)) && Boolean(getArkSeedAudioKey());
  return eligible.filter(model => model === TTS3_MODEL ? ttsConfigured : arkConfigured);
}
