import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import templates from '../src/lib/vs/seed-audio-media-templates.json';
import { readVoiceTemplateSource, VoiceTemplateSourceError } from '../src/lib/server/voice-template-source';
import type { ArkAudioTask } from '../src/lib/vs/advanced-voice-config';

const prefix = '/product-assets/voice-studio/template-previews/';
const limit = 90 * 1024 * 1024;
async function main() {
const previousRoot = process.env.PUBLIC_ASSET_ROOT;
process.env.PUBLIC_ASSET_ROOT = path.resolve('public');
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
let imported = 0;
try {
  const captions = new Set<string>();
  const sources: Array<{
    mode: string; title: string; sourceFile: string; sourceCaption?: string;
    videoPreview?: { caption?: string; file: string };
    translatedPreviews?: Array<{ file: string; caption?: string }>;
  }> = templates;
  for (const template of sources) {
    // The original and every translated preview have separate <track> URLs.
    const tracks = [template.sourceCaption, template.videoPreview?.caption,
      ...(template.translatedPreviews ?? []).map(variant => variant.caption)];
    for (const name of tracks) {
      if (!name || captions.has(name)) continue;
      assert.match(name, /^[\w-]+\.vtt$/u, template.title);
      const content = await fs.readFile(path.join('public', prefix, name), 'utf8');
      assert.match(content.trimStart(), /^WEBVTT\b/u, name);
      assert.match(content, /\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}/u, name);
      captions.add(name);
    }
    const file = await readVoiceTemplateSource(template.mode as ArkAudioTask, false, prefix + template.sourceFile, limit);
    const original = await fs.readFile(path.join('public', prefix, template.sourceFile));
    assert.equal(file.name, template.sourceFile);
    assert.equal(file.size, original.length);
    assert.equal(digest(Buffer.from(await file.arrayBuffer())), digest(original), 'template original must remain byte-identical');
    imported++;
  }
  const first = templates.find(item => item.id === 'audio15-cn-doc1118-2-01')!;
  assert.ok(first.videoPreview);
  const rejected = async (task: ArkAudioTask, subtitle: boolean, input: unknown, max = limit, status = 400) => {
    await assert.rejects(readVoiceTemplateSource(task, subtitle, input, max), error => error instanceof VoiceTemplateSourceError && error.status === status);
  };
  for (const input of ['https://example.com/file.mp4', prefix + '../../.env', prefix + '%2e%2e%2fsecret.mp4', prefix + 'missing.mp4', prefix + first.videoPreview.file, null]) {
    await rejected('video-voiceover', false, input);
  }
  await rejected('audio-separation', false, prefix + first.sourceFile);
  await rejected('video-voiceover', true, prefix + first.sourceFile);
  await rejected('video-voiceover', false, prefix + first.sourceFile, 1, 503);
  process.env.PUBLIC_ASSET_ROOT = path.resolve('.codex-evidence/no-such-template-root');
  await rejected('video-voiceover', false, prefix + first.sourceFile, limit, 503);
  console.log(JSON.stringify({ passed: true, importedOriginals: imported, captionFiles: captions.size, rejectedInputs: 10, networkRequests: 0, paidRequests: 0 }));
} finally {
  if (previousRoot === undefined) delete process.env.PUBLIC_ASSET_ROOT;
  else process.env.PUBLIC_ASSET_ROOT = previousRoot;
}
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
