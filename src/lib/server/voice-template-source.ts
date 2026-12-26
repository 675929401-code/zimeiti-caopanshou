import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import templates from '@/lib/vs/seed-audio-media-templates.json';
import type { ArkAudioTask } from '@/lib/vs/advanced-voice-config';

const prefix = '/product-assets/voice-studio/template-previews/';

export class VoiceTemplateSourceError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

/** Import only a source/subtitle registered for this task, never a supplied URL. */
export async function readVoiceTemplateSource(task: ArkAudioTask, subtitle: boolean, input: unknown, limit: number) {
  if (typeof input !== 'string' || !input.startsWith(prefix)) {
    throw new VoiceTemplateSourceError('请选择模板库中的示例素材。', 400);
  }
  const name = input.slice(prefix.length);
  const allowed = /^[a-zA-Z0-9_-]+\.(mp4|mov|mp3|wav|srt)$/u.test(name)
    && templates.some(template => template.mode === task
      && (subtitle ? ('subtitleFile' in template && template.subtitleFile === name) : template.sourceFile === name));
  if (!allowed) throw new VoiceTemplateSourceError('该素材不是此任务的模板原片或字幕。', 400);
  // Local acceptance serves the public tree materialized with the checked standalone build.
  // A deployed process must keep using its configured asset release.
  const acceptanceRoot = process.env.LOCAL_ACCEPTANCE_SOURCE_ROOT;
  const preview = process.env.LOCAL_ACCEPTANCE_PREVIEW === 'true'
    && process.env.LOCAL_RUNTIME_PROFILE === 'local-acceptance'
    && acceptanceRoot && path.isAbsolute(acceptanceRoot)
    ? path.join(/* turbopackIgnore: true */ acceptanceRoot, '.next', 'standalone', 'public')
    : undefined;
  const configured = process.env.PUBLIC_ASSET_ROOT?.trim() || preview;
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new VoiceTemplateSourceError('模板素材存储尚未就绪，请稍后重试。', 503);
  }
  try {
    const root = await fs.realpath(/* turbopackIgnore: true */ configured || path.join(/* turbopackIgnore: true */ process.cwd(), 'public'));
    const target = path.join(/* turbopackIgnore: true */ root, 'product-assets', 'voice-studio', 'template-previews', name);
    const resolved = await fs.realpath(/* turbopackIgnore: true */ target);
    if (resolved !== target || !resolved.startsWith(root + path.sep)) throw new Error('unsafe asset path');
    const handle = await fs.open(/* turbopackIgnore: true */ resolved, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > limit) throw new Error('invalid template size');
      const buffer = await handle.readFile();
      if (buffer.length !== stat.size || buffer.length > limit) throw new Error('template changed');
      const type = name.endsWith('.mov') ? 'video/quicktime' : name.endsWith('.mp4') ? 'video/mp4'
        : name.endsWith('.wav') ? 'audio/wav' : name.endsWith('.mp3') ? 'audio/mpeg' : 'text/plain';
      return new File([new Uint8Array(buffer)], name, { type });
    } finally { await handle.close(); }
  } catch {
    throw new VoiceTemplateSourceError('示例素材暂时无法读取，请稍后重试。', 503);
  }
}
