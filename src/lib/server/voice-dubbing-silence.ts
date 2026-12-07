import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { probeVoiceMedia } from '@/lib/digital-human-media';
import { resolveAppRuntimeDir } from '@/lib/runtime-paths';
import { resolveFfmpegExecutable } from '@/lib/video-postprocess';
import { readDubbingSubtitle } from '@/lib/vs/voice-dubbing-subtitles';

const run = promisify(execFile);
const MIN_SILENCE_SECONDS = 0.6;
const BOUNDARY_PADDING_SECONDS = 0.2;
const EXTENSIONS = ['.mp3', '.wav', '.ogg', '.mp4', '.mov'];
const AUDIO_ENCODERS: Record<string, string[]> = {
  '.mp3': ['-c:a', 'libmp3lame', '-q:a', '2'],
  '.wav': ['-c:a', 'pcm_s16le'],
  '.ogg': ['-c:a', 'libopus', '-b:a', '96k'],
};

async function withMediaFiles<T>(
  buffer: Buffer,
  extension: string,
  operation: (input: string, output: string) => Promise<T>,
): Promise<T> {
  if (!EXTENSIONS.includes(extension)) throw new Error('VOICE_DUBBING_FORMAT_INVALID');
  const base = path.join(/* turbopackIgnore: true */ resolveAppRuntimeDir(), 'voice-dubbing');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, 'job-'));
  const input = path.join(dir, 'input' + extension);
  const output = path.join(dir, 'output' + extension);
  try {
    await writeFile(input, buffer, { flag: 'wx' });
    return await operation(input, output);
  } finally {
    await unlink(input).catch(() => {});
    await unlink(output).catch(() => {});
    await rmdir(dir).catch(() => {});
  }
}

export async function findDubbingTailFadeStart(
  sourceDuration: number,
  targetSubtitle: Buffer,
  readSource: () => Promise<{ buffer: Buffer; extension: string }>,
): Promise<number | undefined> {
  let lastCueEnd: number;
  try {
    lastCueEnd = readDubbingSubtitle(targetSubtitle).endSeconds;
  } catch {
    return;
  }
  if (sourceDuration - lastCueEnd < MIN_SILENCE_SECONDS + BOUNDARY_PADDING_SECONDS) return;
  const { buffer, extension } = await readSource();
  const source = await probeVoiceMedia(buffer, extension, 'video');
  if (source.audioStreamCount !== 1) return;
  return withMediaFiles(buffer, extension, async input => {
    const duration = sourceDuration.toFixed(3);
    const { stderr } = await run(resolveFfmpegExecutable(), [
      '-nostdin', '-hide_banner', '-nostats', '-xerror', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-i', input,
      '-map', '0:a:0', '-af', 'apad=whole_dur=' + duration + ',silencedetect=n=-65dB:d=' + MIN_SILENCE_SECONDS,
      '-t', duration, '-f', 'null', '-',
    ], { windowsHide: true, timeout: 45_000, maxBuffer: 512 * 1024 });
    const starts = [...stderr.matchAll(/silence_start: (\d+(?:\.\d+)?)/gu)];
    const ends = [...stderr.matchAll(/silence_end: (\d+(?:\.\d+)?)/gu)];
    const tailStart = Number(starts.at(-1)?.[1]);
    const tailEnd = Number(ends.at(-1)?.[1]);
    if (!Number.isFinite(tailStart) || !Number.isFinite(tailEnd) || tailEnd < sourceDuration - 0.005) return;
    // Keep natural pauses, quiet background and a margin after the last target cue.
    const fadeStart = Math.max(tailStart, lastCueEnd) + BOUNDARY_PADDING_SECONDS;
    return sourceDuration - fadeStart >= BOUNDARY_PADDING_SECONDS ? fadeStart : undefined;
  });
}

export async function silenceDubbingTail(buffer: Buffer, extension: string, fadeStart: number): Promise<Buffer> {
  const video = extension === '.mp4' || extension === '.mov';
  const outputLimit = (video ? 200 : 100) * 1024 * 1024;
  return withMediaFiles(buffer, extension, async (input, output) => {
    await run(resolveFfmpegExecutable(), [
      '-nostdin', '-v', 'error', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-i', input,
      ...(video ? ['-map', '0:v:0', '-c:v', 'copy'] : []),
      '-map', '0:a:0', '-af', 'afade=t=out:st=' + fadeStart.toFixed(3) + ':d=0.05',
      ...(video ? ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'] : AUDIO_ENCODERS[extension]),
      '-threads', '1', output,
    ], { windowsHide: true, timeout: 90_000, maxBuffer: 512 * 1024 });
    const { size } = await stat(output);
    if (!size || size > outputLimit) throw new Error('VOICE_DUBBING_RESULT_SIZE_INVALID');
    return readFile(output);
  });
}
