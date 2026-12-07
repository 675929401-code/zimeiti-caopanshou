import 'server-only';
import type { ArkVoiceMedia, VoiceArtifactKind } from '@/lib/server/voice-media-assets';
import { ARK_AUDIO_TASKS } from './advanced-voice-config';
import { withVoiceProviderSlot } from '@/lib/voice-provider-concurrency';
import { safeFetch, SafeFetchError } from '@/lib/safe-fetch';
import { ARK_SEED_AUDIO_MODEL, ARK_SEED_AUDIO_PROVIDER_MODEL, SEED_AUDIO_LIMITS } from './seed-audio-config';

type ArkAudioReference = { speaker?: string; audioData?: string; audioMime?: 'audio/mp3' | 'audio/wav' };

type ArkSeedAudioInput = {
  textPrompt: string;
  references: readonly ArkAudioReference[];
  format: 'mp3' | 'wav' | 'ogg_opus';
  sampleRate: number;
  speechRate: number;
  loudnessRate: number;
  pitchRate: number;
  media?: ArkVoiceMedia;
};

type ArkAudioReply = {
  id?: unknown;
  content?: {
    audios?: Array<{ url?: unknown; type?: unknown; description?: unknown }>;
    video_url?: unknown;
    subtitles?: Array<{ format?: unknown; url?: unknown }>;
    subtitles_source?: Array<{ format?: unknown; url?: unknown }>;
  };
  usage?: { duration_ms?: unknown; final_duration_ms?: unknown };
  error?: { code?: unknown };
};

export class ArkSeedAudioError extends Error {
  constructor(readonly code: string, readonly status?: number, readonly requestId?: string) {
    super(status && status >= 400 ? `HTTP ${status} ${code}` : code);
    this.name = 'ArkSeedAudioError';
  }
}

function safeIdentifier(value: unknown) {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value) ? value : undefined;
}

export function getArkSeedAudioKey() {
  return process.env.ARK_API_KEY?.trim() || '';
}

export async function downloadArkSeedAudioResult(audioUrl: string, maxBytes = 100 * 1024 * 1024, timeoutMs = 45_000) {
  const options = {
    maxBytes,
    timeoutMs,
    allowedPorts: [443],
    maxRedirects: 0,
  };
  try {
    return await safeFetch(audioUrl, { ...options, networkPolicy: 'system-dns-pinned' });
  } catch (error) {
    if (!(error instanceof SafeFetchError) || !['IP_FORBIDDEN', 'DNS_LOOKUP_FAILED', 'FETCH_ABORTED', 'FETCH_FAILED'].includes(error.code)) {
      throw error;
    }
    // Retry only the signed file download, with a second pinned DNS transport.
    // Provider generation is never repeated when a file download stalls.
    return safeFetch(audioUrl, { ...options, networkPolicy: 'fixed-public-dns-pinned' });
  }
}

type ProviderArtifact = { kind: VoiceArtifactKind; url: string; track?: string; description?: string };

function readHttps(value: unknown) {
  return typeof value === 'string' && value.startsWith('https://') ? value : '';
}

export function buildArkAudioRequest(input: ArkSeedAudioInput) {
  const referenceContents = input.references.map((reference) => {
    const url = reference.speaker
      ? `speaker://${reference.speaker}`
      : `data:${reference.audioMime};base64,${reference.audioData}`;
    return { type: 'audio_url', role: 'reference_audio', audio_url: { url } };
  });
  const media = input.media;
  const timing = media?.task === 'video-voiceover'
    ? '让生成音频与参考视频同长（约 ' + media.duration.toFixed(2) + ' 秒），将台词和声音安排在原视频时间范围内。\n'
    : '';
  const prompt = { type: 'text', text: timing.length + input.textPrompt.length <= SEED_AUDIO_LIMITS[ARK_SEED_AUDIO_MODEL].maxPromptLength
    ? timing + input.textPrompt : input.textPrompt };
  const originalAudio = media?.task === 'audio-separation';
  const translating = media?.task === 'video-translation';
  const mediaContent = media && (originalAudio
    ? { type: 'audio_url', role: 'separate_audio', audio_url: { url: media.sourceUrl } }
    : { type: 'video_url', role: translating ? 'dubbing_video' : 'reference_video', video_url: { url: media.sourceUrl } });
  const include = media && !originalAudio
    ? media.subtitleUrl ? ['video_url'] : ['video_url', 'subtitles.srt', ...(translating ? ['subtitles_source.srt'] : [])] : [];
  return {
    model: ARK_SEED_AUDIO_PROVIDER_MODEL,
    content: [
      ...referenceContents, ...(mediaContent ? [mediaContent] : []), ...(translating ? [] : [prompt]),
    ],
    output_format: input.format,
    audio_config: {
      sample_rate: input.sampleRate,
      ...(!media && input.speechRate ? { speech_rate: input.speechRate } : {}),
      ...(!media && input.loudnessRate ? { loudness_rate: input.loudnessRate } : {}),
      ...(!media && input.pitchRate ? { pitch_rate: input.pitchRate } : {}),
    },
    ...(include.length ? { include } : {}),
    ...(translating ? { dubbing_config: {
      target_language: media.targetLanguage,
      ...(media.subtitleUrl ? { custom_subtitle: { format: 'srt', url: media.subtitleUrl } } : {}),
    } } : {}),
  };
}

export async function generateArkSeedAudio(input: ArkSeedAudioInput, apiKey: string, request: typeof fetch = fetch) {
  const response = await withVoiceProviderSlot(apiKey, () => request('https://ark.cn-beijing.volces.com/api/v3/contents/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(input.media ? 780_000 : 480_000),
    body: JSON.stringify(buildArkAudioRequest(input)),
  })).catch((error: unknown) => {
    const cause = error instanceof Error ? error.cause : undefined;
    const code = cause && typeof cause === 'object' && 'code' in cause ? safeIdentifier(cause.code) : undefined;
    throw new ArkSeedAudioError(code ?? 'ARK_AUDIO_NETWORK_ERROR');
  });
  const payload = await response.json().catch(() => null) as ArkAudioReply | null;
  const providerRequestId = safeIdentifier(payload?.id) ?? safeIdentifier(response.headers.get('x-request-id'))
    ?? safeIdentifier(response.headers.get('x-tt-logid'));
  if (!response.ok || payload?.error) {
    throw new ArkSeedAudioError(safeIdentifier(payload?.error?.code) ?? 'ARK_AUDIO_HTTP_ERROR', response.status, providerRequestId);
  }
  const tracks = payload?.content?.audios;
  const audioUrl = readHttps(tracks?.[0]?.url);
  const mediaTask = input.media?.task;
  const maxSeconds = mediaTask ? ARK_AUDIO_TASKS[mediaTask].seconds : SEED_AUDIO_LIMITS[ARK_SEED_AUDIO_MODEL].reservationSeconds;
  const originalMs = payload?.usage?.duration_ms;
  const finalMs = payload?.usage?.final_duration_ms;
  if (typeof audioUrl !== 'string' || !audioUrl.startsWith('https://')
    || typeof originalMs !== 'number' || !Number.isSafeInteger(originalMs) || originalMs < 1
    || originalMs > maxSeconds * 1000) {
    throw new ArkSeedAudioError('ARK_AUDIO_RESULT_INVALID', response.status, providerRequestId);
  }
  const artifacts: ProviderArtifact[] = [];
  if (mediaTask) {
    if (!Array.isArray(tracks) || tracks.length > (mediaTask === 'audio-separation' ? 6 : 1)) {
      throw new ArkSeedAudioError('ARK_AUDIO_TRACK_COUNT_INVALID', response.status, providerRequestId);
    }
    for (const track of tracks) {
      const url = readHttps(track.url);
      if (!url) throw new ArkSeedAudioError('ARK_AUDIO_TRACK_URL_INVALID', response.status, providerRequestId);
      artifacts.push({ kind: 'audio', url,
        track: typeof track.type === 'string' && ['speaker', 'sfx', 'bgm', 'composite'].includes(track.type) ? track.type : undefined,
        description: typeof track.description === 'string' ? track.description.slice(0, 250) : undefined,
      });
    }
    if (mediaTask !== 'audio-separation') {
      const url = readHttps(payload?.content?.video_url);
      if (!url) throw new ArkSeedAudioError('ARK_AUDIO_VIDEO_MISSING', response.status, providerRequestId);
      artifacts.push({ kind: 'video', url });
      for (const [kind, subtitles] of [
        ['subtitle', payload?.content?.subtitles],
        ['source-subtitle', payload?.content?.subtitles_source],
      ] as const) {
        const subtitle = Array.isArray(subtitles) ? subtitles.find(item => item.format === 'srt') : undefined;
        const subtitleUrl = readHttps(subtitle?.url);
        if (subtitleUrl) artifacts.push({ kind, url: subtitleUrl });
      }
    }
  }
  return {
    audioUrl,
    artifacts,
    duration: typeof finalMs === 'number' && finalMs > 0 ? finalMs / 1000 : originalMs / 1000,
    originalDuration: originalMs / 1000,
    logId: providerRequestId,
  };
}
