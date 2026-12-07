import 'server-only';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { storageManager, type StorageProviderType } from '@/storage/object';
import { isPublicHttpsVideoAssetUrl } from '@/lib/video-public-url';
import { safeUploadFileName } from '@/lib/file-upload-security';
import { probeVoiceMedia } from '@/lib/digital-human-media';
import type { ArkAudioTask } from '@/lib/vs/advanced-voice-config';
import { VOICE_MEDIA_LIMIT } from '@/lib/vs/voice-workspace-limits';

export const VOICE_MEDIA_SOURCE = 'voice-media-reference';
export { VOICE_MEDIA_LIMIT };

export type ArkVoiceMedia = { task: ArkAudioTask; sourceUrl: string; duration: number; targetLanguage?: string; subtitleUrl?: string };
export type VoiceArtifactKind = 'audio' | 'video' | 'subtitle' | 'source-subtitle';
type VideoSpec = { width: number; height: number; frameRate: number };

export function validateVoiceMediaDuration(task: ArkAudioTask, seconds: number, hasAudio: boolean) {
  const min = task === 'audio-separation' ? 2 : 4;
  if (!Number.isFinite(seconds) || seconds < min || seconds > 360) {
    throw new Error('请选择 ' + min + ' 至 360 秒的素材。');
  }
  if (task === 'video-translation' && !hasAudio) throw new Error('请选择含有中文或英文原声的视频。');
}

export function validateVoiceVideoSpec({ width, height, frameRate }: VideoSpec) {
  const pixels = width * height;
  const aspectRatio = width / height;
  if (![width, height].every(side => Number.isInteger(side) && side >= 300 && side <= 6000)
    || pixels < 172800 || pixels > 2086876 || aspectRatio < 0.4 || aspectRatio > 2.5) {
    throw new Error('视频尺寸不符合方舟要求。建议重新导出为 720p（1280×720 或 720×1280）。');
  }
  if (!Number.isFinite(frameRate) || frameRate < 12 || frameRate > 60) {
    throw new Error('视频帧率需为 12 至 60 帧/秒，请重新导出后上传。');
  }
}

async function readOwnedVoiceReference(userId: string, assetId: unknown, category: 'audio' | 'video' | 'document') {
  if (typeof assetId !== 'string' || !/^[a-z0-9-]{36}$/iu.test(assetId)) throw new Error('请选择已经上传的素材。');
  const { data, error } = await getSupabaseAdminClient().from('user_files')
    .select('id,storage_key,storage_provider,file_category,meta')
    .eq('user_id', userId).eq('id', assetId).eq('source', VOICE_MEDIA_SOURCE).eq('file_category', category).maybeSingle();
  if (error || !data) {
    throw new Error('素材不存在或无法读取。请重新上传。');
  }
  return data;
}

async function signVoiceReference(data: Awaited<ReturnType<typeof readOwnedVoiceReference>>) {
  const url = await storageManager.getSignedUrl(data.storage_key, { expireTime: 1800 }, data.storage_provider as StorageProviderType);
  if (!isPublicHttpsVideoAssetUrl(url)) throw new Error('当前素材存储无法提供方舟可读取的 HTTPS 地址。');
  return url;
}

export async function findOwnedVoiceUpload(userId: string, task: ArkAudioTask, assetId: unknown) {
  const data = await readOwnedVoiceReference(userId, assetId, task === 'audio-separation' ? 'audio' : 'video');
  let duration = Number(data.meta?.duration);
  let hasAudio = data.meta?.hasAudio === 'true';
  if (task !== 'audio-separation') {
    const meta = data.meta;
    let video = meta?.videoWidth && meta.videoHeight && meta.videoFrameRate ? {
      width: Number(meta.videoWidth), height: Number(meta.videoHeight), frameRate: Number(meta.videoFrameRate),
    } : undefined;
    if (!video) {
      try {
        const buffer = await storageManager.readBounded(data.storage_key, VOICE_MEDIA_LIMIT, 30_000, data.storage_provider as StorageProviderType);
        const extension = data.storage_key.endsWith('.mov') ? '.mov' : '.mp4';
        const probe = await probeVoiceMedia(buffer, extension, 'video');
        ({ video, duration, hasAudio } = probe);
      } catch {
        throw new Error('旧视频素材无法验证，请重新上传视频。');
      }
    }
    if (!video) throw new Error('无法读取视频尺寸或帧率，请重新上传视频。');
    validateVoiceVideoSpec(video);
  }
  validateVoiceMediaDuration(task, duration, hasAudio);
  const url = await signVoiceReference(data);
  return { url, duration, storageKey: data.storage_key, storageProvider: data.storage_provider as StorageProviderType };
}

export async function findOwnedVoiceSubtitle(userId: string, assetId: unknown, videoDuration: number) {
  const data = await readOwnedVoiceReference(userId, assetId, 'document');
  const endSeconds = Number(data.meta?.duration);
  if (data.meta?.format !== 'srt' || !Number.isFinite(endSeconds) || endSeconds <= 0) throw new Error('请选择已上传的有效 SRT 字幕。');
  if (endSeconds > videoDuration) throw new Error('字幕结束时间超出视频长度，请修正时间轴后重新上传。');
  return {
    url: await signVoiceReference(data),
    storageKey: data.storage_key,
    storageProvider: data.storage_provider as StorageProviderType,
  };
}

export async function saveOwnedVoiceMedia(input: {
  buffer: Buffer; userId: string; contentType: string; extension: string;
  kind: VoiceArtifactKind; taskId: string; duration?: number; track?: string;
  description?: string; reference?: boolean; hasAudio?: boolean; videoSpec?: VideoSpec;
}) {
  const category = input.kind === 'audio' ? 'audio' : input.kind === 'video' ? 'video' : 'document';
  const fileName = safeUploadFileName(input.extension);
  const stored = await storageManager.upload(input.buffer, fileName, input.contentType, {
    category,
    prefix: input.reference ? 'voice/references/' : 'voice/generated/',
    fileName, userId: input.userId, publicRead: false, requireOwnershipRecord: true,
    source: input.reference ? VOICE_MEDIA_SOURCE : 'voice-generation',
    meta: {
      taskId: input.taskId,
      ...(input.duration !== undefined ? { duration: String(input.duration) } : {}),
      ...(input.hasAudio !== undefined ? { hasAudio: String(input.hasAudio) } : {}),
      ...(input.videoSpec && {
        videoWidth: String(input.videoSpec.width), videoHeight: String(input.videoSpec.height),
        videoFrameRate: String(input.videoSpec.frameRate),
      }),
      ...(input.reference && input.kind === 'subtitle' && { format: 'srt' }),
    },
  });
  const { data, error } = await getSupabaseAdminClient().from('user_files').select('id')
    .eq('user_id', input.userId).eq('storage_key', stored.key).eq('storage_provider', stored.provider).maybeSingle();
  if (error || !data?.id) {
    await storageManager.delete(stored.key, stored.provider).catch(() => {});
    throw new Error('VOICE_ASSET_RECORD_MISSING');
  }
  return {
    id: String(data.id), storageKey: stored.key, storageProvider: stored.provider,
    contentType: stored.contentType, size: stored.size, duration: input.duration,
    kind: input.kind, track: input.track, description: input.description,
    url: '/api/storage/files/' + encodeURIComponent(data.id) + '/content',
  };
}

