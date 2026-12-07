import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-middleware';
import { validateUploadBuffer } from '@/lib/file-upload-security';
import { probeVoiceMedia } from '@/lib/digital-human-media';
import { ARK_AUDIO_TASKS, isArkAudioTask } from '@/lib/vs/advanced-voice-config';
import { canUseAdvancedVoice } from '@/lib/server/advanced-voice-access';
import { saveOwnedVoiceMedia, validateVoiceMediaDuration, validateVoiceVideoSpec, VOICE_MEDIA_LIMIT } from '@/lib/server/voice-media-assets';
import { readDubbingSubtitle, VOICE_DUBBING_SUBTITLE_LIMIT } from '@/lib/vs/voice-dubbing-subtitles';
import { readVoiceTemplateSource, VoiceTemplateSourceError } from '@/lib/server/voice-template-source';

export async function POST(request: Request) {
  return withAuth(request, async user => {
    const query = new URL(request.url).searchParams;
    const task = query.get('task');
    if (!isArkAudioTask(task) || !canUseAdvancedVoice(ARK_AUDIO_TASKS[task].modelId, user.role)) {
      return NextResponse.json({ success: false, message: '此音频任务暂未开放。' }, { status: 403 });
    }
    const isSubtitle = query.get('kind') === 'subtitle';
    if (isSubtitle && task !== 'video-translation') {
      return NextResponse.json({ success: false, message: 'SRT 字幕用于视频翻配。' }, { status: 400 });
    }
    const fileLimit = isSubtitle ? VOICE_DUBBING_SUBTITLE_LIMIT : VOICE_MEDIA_LIMIT;
    const bytes = Number(request.headers.get('content-length'));
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > fileLimit + (isSubtitle ? 8192 : 1024 * 1024)) {
      return NextResponse.json({ success: false, message: isSubtitle ? '请上传 128 KB 以内的 SRT 字幕。' : '请选择不超过 90 MB 的素材文件。' }, { status: 413 });
    }
    let file: FormDataEntryValue | null | undefined;
    if (request.headers.get('content-type')?.split(';')[0].trim() === 'application/json') {
      if (bytes > 2048) return NextResponse.json({ success: false, message: '模板请求过大。' }, { status: 413 });
      try {
        const raw = await request.text();
        if (Buffer.byteLength(raw) > 2048) throw new VoiceTemplateSourceError('模板请求过大。', 413);
        const body = JSON.parse(raw);
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'templateFile')) {
          throw new VoiceTemplateSourceError('模板请求无效。', 400);
        }
        file = await readVoiceTemplateSource(task, isSubtitle, body.templateFile, fileLimit);
      } catch (error) {
        return NextResponse.json({ success: false, message: error instanceof VoiceTemplateSourceError ? error.message : '模板请求无效。' },
          { status: error instanceof VoiceTemplateSourceError ? error.status : 400 });
      }
    } else {
      const form = await request.formData().catch(() => null);
      file = form?.get('file');
    }
    if (!(file instanceof File) || file.size <= 0 || file.size > fileLimit || (isSubtitle && !/\.srt$/iu.test(file.name))) {
      return NextResponse.json({ success: false, message: '请选择有效的素材文件。' }, { status: 400 });
    }

    const kind = task === 'audio-separation' ? 'audio' : 'video';
    const buffer = Buffer.from(await file.arrayBuffer());
    if (isSubtitle) {
      let subtitle;
      try {
        subtitle = readDubbingSubtitle(buffer);
      } catch (error) {
        return NextResponse.json({ success: false, message: (error as Error).message }, { status: 400 });
      }
      try {
        const asset = await saveOwnedVoiceMedia({
          buffer: Buffer.from(subtitle.text), userId: user.id, kind: 'subtitle', taskId: randomUUID(),
          duration: subtitle.endSeconds, reference: true, extension: '.srt', contentType: 'text/plain',
        });
        return NextResponse.json({ success: true, data: { assetId: asset.id, duration: subtitle.endSeconds, cueCount: subtitle.cueCount } },
          { headers: { 'Cache-Control': 'private, no-store' } });
      } catch {
        return NextResponse.json({ success: false, message: '字幕暂时无法保存，请稍后重试。' }, { status: 503 });
      }
    }
    let source;
    let probe;
    try {
      source = validateUploadBuffer(buffer, file.type === 'audio/x-wav' ? 'audio/wav' : file.type || 'application/octet-stream');
      const formats = kind === 'audio' ? ['audio/mpeg', 'audio/wav'] : ['video/mp4', 'video/quicktime'];
      if (!formats.includes(source.contentType)) throw new Error('format');
      probe = await probeVoiceMedia(buffer, source.extension, kind);
    } catch {
      return NextResponse.json({ success: false, message: kind === 'audio' ? '分轨请选择可播放的 MP3 或 WAV。' : '请选择可播放的 MP4 或 MOV。' }, { status: 415 });
    }
    try {
      validateVoiceMediaDuration(task, probe.duration, probe.hasAudio);
      if (probe.video) validateVoiceVideoSpec(probe.video);
    } catch (error) {
      return NextResponse.json({ success: false, message: (error as Error).message }, { status: 400 });
    }
    try {
      const asset = await saveOwnedVoiceMedia({
        buffer, userId: user.id, kind, taskId: randomUUID(), duration: probe.duration, hasAudio: probe.hasAudio,
        reference: true, videoSpec: probe.video, ...source,
      });
      return NextResponse.json({ success: true, data: { assetId: asset.id, duration: asset.duration, name: file.name } },
        { headers: { 'Cache-Control': 'private, no-store' } });
    } catch {
      return NextResponse.json({ success: false, message: '素材暂时无法保存，请稍后重试。' }, { status: 503 });
    }
  });
}
