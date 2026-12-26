import {
  MAX_REFERENCE_AUDIO_BYTES, REFERENCE_AUDIO_MAX_DURATION_SECONDS, SEED_AUDIO_REFERENCE_MIN_DURATION_SECONDS,
} from './reference-audio-contract';
import { AudioDownloadError, fetchAudioDownload } from './download-audio';
import { ARK_SEED_AUDIO_MODEL, SEED_AUDIO_LIMITS } from './seed-audio-config';
import { applyPresetAudioVoice, buildNarratedAudioPrompt } from './seed-audio-prompt';

export interface AudioGenReference {
  assetId: string;
  url: string;
  name: string;
  source: 'upload' | 'link';
  templateFile?: string;
}

export type FinishedRecording = {
  duration: number;
  audioUrl: string;
  asset?: { id?: string; contentType?: string; size?: number } | null;
  voiceLabel?: string;
  createdAt: string;
};

export const recordingLimits = 'MP3 / WAV · ' + SEED_AUDIO_REFERENCE_MIN_DURATION_SECONDS + '–' +
  REFERENCE_AUDIO_MAX_DURATION_SECONDS + ' 秒 · ≤ ' + MAX_REFERENCE_AUDIO_BYTES / 1048576 + ' MB';

export function usableRecording(take: FinishedRecording) {
  return Boolean(take.asset?.id && take.duration >= SEED_AUDIO_REFERENCE_MIN_DURATION_SECONDS &&
    take.duration <= REFERENCE_AUDIO_MAX_DURATION_SECONDS && (take.asset.size ?? 0) <= MAX_REFERENCE_AUDIO_BYTES &&
    /^audio\/(?:x-wav|wav|mpeg|mp3)(?:;|$)/i.test(take.asset.contentType ?? ''));
}

// Read the signed-in member's file via the same authenticated download path as the player.
async function recordingFile(take: FinishedRecording, token: string, signal: AbortSignal) {
  if (!usableRecording(take)) throw new Error('请选择符合格式和时长要求的成品。');
  const blob = await fetchAudioDownload({ origin: location.origin, assetId: take.asset!.id, audioUrl: take.audioUrl, token, signal });
  const wav = /wav/i.test(take.asset!.contentType!);
  return new File([blob], (take.voiceLabel || '我的配音') + (wav ? '.wav' : '.mp3'), { type: wav ? 'audio/wav' : 'audio/mpeg' });
}

// The returned ID identifies a member-owned audio file, never an upstream voice ID.
export async function uploadRecording(input: File | FinishedRecording, token: string, signal: AbortSignal) {
  let file: File;
  try {
    file = input instanceof File ? input : await recordingFile(input, token, signal);
  } catch (error) {
    throw new Error(error instanceof AudioDownloadError ? error.message : '暂时无法读取这条成品，请重新选择。');
  }
  if (!/\.(?:mp3|wav)$/i.test(file.name)) throw new Error('请上传 MP3 或 WAV 录音。');
  if (!file.size || file.size > MAX_REFERENCE_AUDIO_BYTES) throw new Error('请选择非空且不超过 15 MB 的录音。');
  const body = new FormData();
  body.append('file', file);
  body.append('name', file.name.replace(/\.[^/.]+$/, '').trim() || '参考音频');
  const response = await fetch('/api/voice/upload?purpose=seed-audio', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body, signal,
  });
  if (response.status === 401) throw new Error('登录已过期，请重新登录后上传。');
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data.voice?.id || !data.voice.url) {
    throw new Error(response.status < 500 && typeof data?.error === 'string' ? data.error : '录音上传失败，请重试。');
  }
  return { assetId: String(data.voice.id), url: String(data.voice.url), name: String(data.voice.name || file.name),
    source: 'upload' } satisfies AudioGenReference;
}

export function referenceScript(text: string, roleTwo?: string) {
  const dual = roleTwo !== undefined;
  const lines = dual ? [text.trim() && '角色1：“' + text.trim() + '”', roleTwo.trim() && '角色2：“' + roleTwo.trim() + '”']
    .filter(Boolean).join('\n') : '';
  const prompt = dual && lines ? applyPresetAudioVoice('仅朗读引号内台词，按角色顺序自然对话，无背景音乐。\n' + lines, true) : '';
  const script = dual ? '' : text;
  const assembled = prompt || applyPresetAudioVoice(buildNarratedAudioPrompt(script, ''));
  const limit = SEED_AUDIO_LIMITS[ARK_SEED_AUDIO_MODEL].maxPromptLength;
  const error = dual && !text.trim() && roleTwo.trim() ? '这段录音将用于角色一，请先填写角色一的台词。'
    : Math.max(script.length, assembled.length) > limit ? '文案加声音要求超过 ' + limit.toLocaleString('zh-CN') + ' 字符，请缩短后再上传。'
    : '';
  return { script, prompt, error };
}
