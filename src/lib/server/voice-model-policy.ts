import { TTS3_MODEL } from '../vs/advanced-voice-config';

// Server-side model routing only. Keep all credential values inside the server.
function includesModel(config: string | undefined, modelId: string) {
  return config?.split(',').some(entry => entry.trim() === modelId) === true;
}

export function isAdvancedVoicePublished(modelId: string) {
  return includesModel(process.env.VOICE_VERIFIED_MODELS, modelId);
}

export function canUseAdvancedVoice(modelId: string, role: string) {
  // Both TTS 3.0 entry points have one release state for all signed-in users.
  // A legacy operator trial flag must never start an unverified paid order.
  if (isAdvancedVoicePublished(modelId)) return true;
  return modelId !== TTS3_MODEL && role === 'admin' && includesModel(process.env.VOICE_ADMIN_CANARY_MODELS, modelId);
}

export function getTts3Key(): string {
  const dedicated = process.env.VOLCENGINE_TTS3_API_KEY?.trim();
  if (dedicated) return dedicated;
  // Only an explicit operator binding may reuse the same Volcengine Speech key.
  if (process.env.VOICE_TTS3_KEY_SOURCE !== 'volcengine-speech') return '';
  return process.env.VOLCENGINE_API_KEY_1?.trim() || process.env.VOLC_TOKEN?.trim() || '';
}
