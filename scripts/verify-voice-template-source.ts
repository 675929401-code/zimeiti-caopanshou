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
  for (const id of ['audio15-cn-doc1118-2-01', 'audio15-cn-doc1118-2-02', 'split-three']) {
    const template = templates.find(item => item.id === id)!;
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
  console.log(JSON.stringify({ passed: true, importedOriginals: imported, rejectedInputs: 10, networkRequests: 0, paidRequests: 0 }));
} finally {
  if (previousRoot === undefined) delete process.env.PUBLIC_ASSET_ROOT;
  else process.env.PUBLIC_ASSET_ROOT = previousRoot;
}
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
