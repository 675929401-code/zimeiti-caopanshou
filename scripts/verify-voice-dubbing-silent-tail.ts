import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { findDubbingTailFadeStart, silenceDubbingTail } from '../src/lib/server/voice-dubbing-silence';
import { resolveFfmpegExecutable } from '../src/lib/video-postprocess';
import { resolveAppRuntimeDir } from '../src/lib/runtime-paths';

const run = promisify(execFile);
const ffmpeg = path.resolve(resolveFfmpegExecutable());
const options = { windowsHide: true, timeout: 30_000 };

async function main() {
  const runtime = resolveAppRuntimeDir();
  await mkdir(runtime, { recursive: true });
  const dir = await mkdtemp(path.join(runtime, 'voice-dubbing-regression-'));
  const source = path.join(dir, 'source.mp4');
  const withBackground = path.join(dir, 'with-background.mp4');
  const audio = path.join(dir, 'audio.wav');
  const videoResult = path.join(dir, 'translated.mp4');
  const audioResult = path.join(dir, 'translated.wav');
  const subtitle = Buffer.from('1\n00:00:00,200 --> 00:00:02,100\nKeep this line.\n');
  const lateSubtitle = Buffer.from('1\n00:00:03,000 --> 00:00:04,800\nKeep the late line.\n');

  const sourceFile = async (file: string) => ({ buffer: await readFile(file), extension: '.mp4' });
  const videoHash = async (file: string) => (await run(ffmpeg, [
    '-v', 'error', '-i', file, '-map', '0:v:0', '-c:v', 'copy', '-f', 'hash', '-',
  ], options)).stdout;
  const peak = async (file: string, start: string) => {
    const { stdout } = await run(ffmpeg, [
      '-v', 'error', '-ss', start, '-i', file, '-t', '0.3', '-map', '0:a:0', '-ac', '1',
      '-ar', '16000', '-f', 's16le', '-',
    ], { ...options, encoding: 'buffer' });
    assert.ok(stdout.length >= 8_000);
    let greatest = 0;
    for (let offset = 0; offset < stdout.length; offset += 2) {
      greatest = Math.max(greatest, Math.abs(stdout.readInt16LE(offset)));
    }
    return greatest;
  };

  try {
    const inputs = [
      '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=size=480x360:rate=24:duration=5',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-c:v', 'libx264', '-c:a', 'aac',
    ];
    await run(ffmpeg, [...inputs, '-af', "volume=0:enable='gte(t,2.1)'", source], options);
    await run(ffmpeg, [...inputs, withBackground], options);
    await run(ffmpeg, ['-v', 'error', '-i', withBackground, '-vn', '-c:a', 'pcm_s16le', audio], options);

    const fade = await findDubbingTailFadeStart(5, subtitle, () => sourceFile(source));
    assert.ok(fade !== undefined && fade > 2.1 && fade < 2.5);
    assert.equal(await findDubbingTailFadeStart(5, subtitle, () => sourceFile(withBackground)), undefined);
    assert.equal(await findDubbingTailFadeStart(5, lateSubtitle, () => sourceFile(source)), undefined);
    assert.equal(await findDubbingTailFadeStart(5, Buffer.from('invalid'), () => sourceFile(source)), undefined);

    await writeFile(videoResult, await silenceDubbingTail(await readFile(withBackground), '.mp4', fade));
    await writeFile(audioResult, await silenceDubbingTail(await readFile(audio), '.wav', fade));
    assert.equal(await videoHash(videoResult), await videoHash(withBackground));
    assert.ok(await peak(videoResult, '1.2') > 1_000 && await peak(audioResult, '1.2') > 1_000);
    assert.ok(await peak(videoResult, '3.5') < 8 && await peak(audioResult, '3.5') < 8);
    console.log('Voice dubbing: silent tail removed from video and audio. Picture, early audio, background and late subtitle coverage passed.');
  } finally {
    for (const file of [source, withBackground, audio, videoResult, audioResult]) await unlink(file).catch(() => {});
    await rmdir(dir);
  }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
