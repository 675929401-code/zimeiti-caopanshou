import 'server-only';
import { randomUUID } from 'node:crypto';
import { withVoiceProviderSlot } from '@/lib/voice-provider-concurrency';
import { TTS3_PROVIDER_MODEL } from './advanced-voice-config';
import type { NormalizedVoiceSubtitle } from './volcengine';

const STREAM_BYTES = 70 * 1024 * 1024;
const AUDIO_BYTES = 50 * 1024 * 1024;
const LINE_LENGTH = 8 * 1024 * 1024;

type Tts3Input = {
  speaker: string;
  text: string;
  format: 'mp3' | 'ogg_opus';
  sampleRate: number;
  speed: number;
  volume: number;
  pitch: number;
  subtitle: boolean;
  watermark: boolean;
  language?: string;
  instruction?: string;
};

export function countTts3BillableCharacters(value: string) {
  return Array.from(value).reduce((total, character) => total + (/\p{Script=Han}/u.test(character) ? 2 : 1), 0);
}

export async function readTts3Audio(stream: ReadableStream<Uint8Array>, format: Tts3Input['format']) {
  const subtitles: NormalizedVoiceSubtitle[] = [];
  const audio: Buffer[] = [];
  let bufferedAudio = 0;
  let received = 0;
  let ready = false;
  let complete = false;
  let remainder = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const reader = stream.getReader();

  function processLine(line: string) {
    if (!line.trim()) return;
    if (line.length > LINE_LENGTH) throw new Error('TTS3_EVENT_TOO_LARGE');
    const event = JSON.parse(line);
    if (!event || typeof event !== 'object') throw new Error('TTS3_EVENT_INVALID');
    if (event.event === 'error') {
      const code = event.error?.code;
      throw new Error('TTS3_PROVIDER_' + (typeof code === 'string' && /^[\w.-]{1,80}$/u.test(code) ? code : 'ERROR'));
    }
    if (event.event === 'ready') ready = true;
    if (event.event === 'audio' && ready) {
      if (typeof event.audio !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(event.audio)) throw new Error('TTS3_AUDIO_INVALID');
      const chunk = Buffer.from(event.audio, 'base64');
      bufferedAudio += chunk.length;
      if (bufferedAudio > AUDIO_BYTES) throw new Error('TTS3_AUDIO_TOO_LARGE');
      audio.push(chunk);
    }
    if (event.event === 'alignment' && ready && Array.isArray(event.words)) {
      for (const word of event.words) {
        if (typeof word?.word === 'string' && Number.isFinite(word.startTime) && Number.isFinite(word.endTime)
          && word.startTime >= 0 && word.endTime >= word.startTime) {
          subtitles.push({ text: word.word, startMs: Math.round(word.startTime * 1000), endMs: Math.round(word.endTime * 1000) });
        }
      }
    }
    if (event.event === 'final') {
      if (!ready || !event.is_final || event.reason !== 'TTS_STREAM_FINAL_REASON_CLOSED') throw new Error('TTS3_STREAM_INCOMPLETE');
      complete = true;
    }
  }

  try {
    while (!complete) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += chunk.value.byteLength;
      if (received > STREAM_BYTES) throw new Error('TTS3_STREAM_TOO_LARGE');
      const lines = (remainder + decoder.decode(chunk.value, { stream: true })).split('\n');
      remainder = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
        if (complete) break;
      }
      if (remainder.length > LINE_LENGTH) throw new Error('TTS3_EVENT_TOO_LARGE');
    }
    if (!complete) processLine(remainder + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!complete || !bufferedAudio) throw new Error('TTS3_STREAM_INCOMPLETE');
  return {
    audioUrl: 'data:' + (format === 'mp3' ? 'audio/mpeg' : 'audio/ogg') + ';base64,' + Buffer.concat(audio, bufferedAudio).toString('base64'),
    subtitles,
  };
}

export async function synthesizeTts3(input: Tts3Input, key: string, request: typeof fetch = fetch) {
  return withVoiceProviderSlot(key, async () => {
    const requestId = randomUUID();
    const response = await request('https://voice.cn-beijing.volces.com/api/v3/text-to-speech/' + encodeURIComponent(input.speaker) + '/streaming', {
      method: 'POST',
      headers: { 'X-Api-Key': key, 'X-Request-Id': requestId, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(300_000),
      body: JSON.stringify({
        model_id: TTS3_PROVIDER_MODEL,
        text: input.text,
        language_code: input.language || 'auto',
        output_format: { format: input.format, sample_rate: input.sampleRate },
        voice_settings: { speed: 1 + input.speed / 100, volume: 1 + input.volume / 100, pitch: input.pitch,
          ...(input.instruction ? { instructions: [input.instruction] } : {}) },
        enable_subtitle: input.subtitle,
        ...(input.watermark ? { watermark: { aigc_watermark: true } } : {}),
      }),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new Error('TTS3_HTTP_' + response.status);
    }
    return { ...await readTts3Audio(response.body, input.format), logId: requestId };
  });
}
