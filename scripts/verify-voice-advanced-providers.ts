/** Run with node --conditions=react-server --import tsx scripts/verify-voice-advanced-providers.ts. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ARK_AUDIO_TASKS, TTS3_MODEL } from '../src/lib/vs/advanced-voice-config';
import { readTts3Audio, synthesizeTts3, countTts3BillableCharacters } from '../src/lib/vs/seed-tts-3.0';
import { findTts3Voice, tts3Voices } from '../src/lib/vs/tts3-voices';
import { generateArkSeedAudio } from '../src/lib/vs/seed-audio-1.5';
import { canUseAdvancedVoice, listAdvancedVoiceModels } from '../src/lib/server/advanced-voice-access';
import { readVoiceArtifacts } from '../src/lib/vs/voice-artifacts';
import { calculateVoiceCost } from '../src/lib/vs/pricing';
import { readDubbingSubtitle } from '../src/lib/vs/voice-dubbing-subtitles';
import { validateVoiceVideoSpec } from '../src/lib/server/voice-media-assets';
import { findSeedAudioPresetVoice, SEED_AUDIO_PRESET_VOICES } from '../src/lib/vs/seed-audio-presets';
import { resolveVoicePreviewText } from '../src/lib/vs/preview-texts';

function streamRows(rows: object[]) {
  const bytes = new TextEncoder().encode(rows.map(row => JSON.stringify(row)).join('\n'));
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += 7) controller.enqueue(bytes.slice(offset, offset + 7));
      controller.close();
    },
  });
}

async function main() {
  assert.equal(SEED_AUDIO_PRESET_VOICES.length, 504);
  assert.equal(new Set(SEED_AUDIO_PRESET_VOICES.map(voice => voice.speakerId)).size, 504);
  assert.equal(findSeedAudioPresetVoice('zh_female_tuanzi_uranus_bigtts')?.name, '团子 2.0');
  assert.equal(findSeedAudioPresetVoice('en_male_tim_uranus_bigtts')?.language, 'en-us');
  assert.equal(findSeedAudioPresetVoice('multi_female_tuanzi_v3_uranus_bigtts'), undefined);
  assert.match(resolveVoicePreviewText('外语音色', 'en_male_tim_uranus_bigtts'), /^Hello/u);
  assert.throws(() => validateVoiceVideoSpec({ width: 480, height: 320, frameRate: 24 }), /视频尺寸/u);
  assert.throws(() => validateVoiceVideoSpec({ width: 1280, height: 720, frameRate: 10 }), /帧率/u);
  assert.throws(() => validateVoiceVideoSpec({ width: 1280, height: 720, frameRate: 120 }), /帧率/u);
  assert.doesNotThrow(() => validateVoiceVideoSpec({ width: 480, height: 360, frameRate: 12 }));
  assert.doesNotThrow(() => validateVoiceVideoSpec({ width: 720, height: 1280, frameRate: 60 }));
  const fakeWav = Buffer.from('test audio chunk A');
  const fakeChunk = Buffer.from('test audio chunk B');
  const rows = [
    { event: 'ready' },
    { event: 'audio', audio: fakeWav.toString('base64') },
    { event: 'alignment', words: [{ word: '你好', startTime: .18, endTime: .36 }] },
    { event: 'audio', audio: fakeChunk.toString('base64') },
    { event: 'final', is_final: true, reason: 'TTS_STREAM_FINAL_REASON_CLOSED' },
  ];
  assert.equal(countTts3BillableCharacters('你好，world!'), 11);
  assert.equal(tts3Voices.length, new Set(tts3Voices.map(voice => voice.speakerId)).size);
  assert.ok(tts3Voices.length >= 60);
  const speaker = findTts3Voice('multi_female_tuanzi_v3_uranus_bigtts');
  assert.equal(speaker?.name, '团子 3.0');
  const result = await synthesizeTts3({
    speaker: speaker!.speakerId, text: '你好', format: 'mp3', sampleRate: 24000, speed: 10, volume: -5,
    pitch: 1, subtitle: true, watermark: false, instruction: '轻松自然',
  }, 'fixture', async (url, init) => {
    assert.equal(url, 'https://voice.cn-beijing.volces.com/api/v3/text-to-speech/' + speaker!.speakerId + '/streaming');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model_id, 'doubao-seed-tts-3.0');
    assert.equal(body.ssml, undefined);
    assert.deepEqual(body.voice_settings, { speed: 1.1, volume: .95, pitch: 1, instructions: ['轻松自然'] });
    return new Response(streamRows(rows));
  });
  assert.equal(result.audioUrl, 'data:audio/mpeg;base64,' + Buffer.concat([fakeWav, fakeChunk]).toString('base64'));
  assert.deepEqual(result.subtitles, [{ text: '你好', startMs: 180, endMs: 360 }]);
  await assert.rejects(() => readTts3Audio(streamRows(rows.slice(0, -1)), 'mp3'), /TTS3_STREAM_INCOMPLETE/u);
  await assert.rejects(() => readTts3Audio(streamRows([rows[0], { event: 'error', error: { code: 'WALLET_LIMIT' } }]), 'mp3'), /TTS3_PROVIDER_WALLET_LIMIT/u);

  const base = {
    textPrompt: '生成一段完整台词：“今天出门走走。”',
    references: [], format: 'mp3' as const, sampleRate: 24000, speechRate: 10, loudnessRate: 10, pitchRate: 1,
  };
  const sourceUrl = 'https://fixture.example.com/input.mp4';
  const audioUrl = 'https://fixture.example.com/audio.mp3';
  const videoUrl = 'https://fixture.example.com/video.mp4';
  const srt = 'https://fixture.example.com/captions.srt';
  for (const [task, role, count] of [
    ['video-voiceover', 'reference_video', 3],
    ['video-translation', 'dubbing_video', 4],
    ['audio-separation', 'separate_audio', 2],
  ] as const) {
    const response = await generateArkSeedAudio({
      ...base, media: { task, sourceUrl, duration: 4, targetLanguage: 'en' },
      ...(task === 'video-voiceover' ? { references: [{ speaker: 'zh_example' }] } : {}),
    }, 'fixture', async (url, init) => {
      assert.equal(url, 'https://ark.cn-beijing.volces.com/api/v3/contents/generations');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'doubao-seed-audio-1-5-261128');
      assert.ok(body.content.some((item: Record<string, unknown>) => item.role === role));
      assert.deepEqual(body.audio_config, { sample_rate: 24000 });
      if (task === 'video-translation') {
        assert.deepEqual(body.dubbing_config, { target_language: 'en' });
        assert.ok(body.include.includes('subtitles_source.srt'));
        assert.equal(body.content.length, 1);
      }
      if (task === 'audio-separation') assert.equal(body.include, undefined);
      if (task === 'video-voiceover') {
        assert.equal(body.content[0].role, 'reference_audio');
        assert.equal(body.content[0].audio_url.url, 'speaker://zh_example');
      }
      return Response.json({ id: 'mock-generation', content: task === 'audio-separation'
        ? { audios: [{ url: audioUrl, type: 'speaker' }, { url: audioUrl + '?track=2', type: 'sfx' }] }
        : { audios: [{ url: audioUrl }], video_url: videoUrl, subtitles: [{ format: 'srt', url: srt }],
          ...(task === 'video-translation' ? { subtitles_source: [{ format: 'srt', url: srt + '?source' }] } : {}) },
        usage: { duration_ms: task === 'audio-separation' ? 8000 : 4000, final_duration_ms: 4000 } });
    });
    assert.equal(response.artifacts.length, count);
    assert.equal(response.originalDuration, task === 'audio-separation' ? 8 : 4);
  }
  await assert.rejects(() => generateArkSeedAudio({
    ...base, media: { task: 'video-voiceover', sourceUrl, duration: 4 },
  }, 'fixture', async () => Response.json({ content: { audios: [{ url: audioUrl }] }, usage: { duration_ms: 4000 } })), /ARK_AUDIO_VIDEO_MISSING/u);
  const utf8 = new TextEncoder();
  const validSrt = '1\r\n00:00:00,000 --> 00:00:01,500\r\nHello.\r\n\r\n2\r\n00:00:01,500 --> 00:00:03,125\r\nGood to see you.';
  const parsedSrt = readDubbingSubtitle(utf8.encode('\ufeff' + validSrt));
  assert.equal(parsedSrt.endSeconds, 3.125);
  assert.equal(parsedSrt.cueCount, 2);
  assert.ok(!parsedSrt.text.includes('\r'));
  assert.throws(() => readDubbingSubtitle(utf8.encode(validSrt.replace('01,500 --> 00:00:03', '01,499 --> 00:00:03'))), /重叠/u);
  assert.throws(() => readDubbingSubtitle(utf8.encode(validSrt.replace('03,125', '19,125'))), /不能超过 15 秒/u);
  assert.throws(() => readDubbingSubtitle(new Uint8Array([0xc0, 0xc1])), /UTF-8/u);
  const suppliedSubtitle = await generateArkSeedAudio({
    ...base, media: { task: 'video-translation', sourceUrl, duration: 4, targetLanguage: 'en', subtitleUrl: srt },
  }, 'fixture', async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.dubbing_config, { target_language: 'en', custom_subtitle: { format: 'srt', url: srt } });
    assert.deepEqual(body.include, ['video_url']);
    assert.equal(body.content.length, 1);
    return Response.json({ content: { audios: [{ url: audioUrl }], video_url: videoUrl }, usage: { duration_ms: 4000 } });
  });
  assert.deepEqual(suppliedSubtitle.artifacts.map(item => item.kind), ['audio', 'video']);
  assert.deepEqual(readVoiceArtifacts([{ id: 'asset-1', kind: 'video', url: 'https://malicious.example/' }])[0].url, '/api/storage/files/asset-1/content');

  const scratch = mkdtempSync(path.join(tmpdir(), 'voice-model-prices-'));
  const configPath = path.join(scratch, 'voice.db');
  process.env.VOICE_SQLITE_PATH = configPath;
  process.env.VOLCENGINE_TTS3_API_KEY = 'fixture-only';
  process.env.ARK_API_KEY = 'fixture-only';
  process.env.VOICE_ADMIN_CANARY_MODELS = [TTS3_MODEL, ...Object.values(ARK_AUDIO_TASKS).map(task => task.modelId)].join(',');
  process.env.VOICE_VERIFIED_MODELS = '';
  const db = new Database(configPath);
  try {
    db.exec('CREATE TABLE ModelConfig (id TEXT, name TEXT, modelId TEXT, totalPrice REAL, totalChars INT, costPrice REAL, unit TEXT, profitMargin REAL, isActive INT, sort INT)');
    const seed = db.prepare('INSERT INTO ModelConfig VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0)');
    seed.run('3', 'TTS3', TTS3_MODEL, 1.5, 10000, .15, '千字符');
    seed.run('v', '视频配音', ARK_AUDIO_TASKS['video-voiceover'].modelId, 6, 1, 6, '分钟');
    seed.run('l', '视频翻配', ARK_AUDIO_TASKS['video-translation'].modelId, 4, 1, 4, '分钟');
    seed.run('s', '音频分轨', ARK_AUDIO_TASKS['audio-separation'].modelId, .35, 1, .35, '分钟');
    assert.equal(canUseAdvancedVoice(TTS3_MODEL, 'user'), false);
    assert.equal((await listAdvancedVoiceModels('user')).length, 0);
    assert.equal((await listAdvancedVoiceModels('admin')).length, 3);
    for (const role of ['admin', 'student', 'user']) {
      assert.equal(canUseAdvancedVoice(TTS3_MODEL, role), false);
      assert.equal((await listAdvancedVoiceModels(role)).includes(TTS3_MODEL), false);
    }
    process.env.VOICE_VERIFIED_MODELS = TTS3_MODEL;
    for (const role of ['admin', 'student', 'user']) {
      assert.equal(canUseAdvancedVoice(TTS3_MODEL, role), true);
      assert.equal((await listAdvancedVoiceModels(role)).includes(TTS3_MODEL), true);
    }
    assert.equal((await listAdvancedVoiceModels('admin')).length, 4);
    delete process.env.VOICE_TTS3_KEY_SOURCE;
    delete process.env.VOLCENGINE_TTS3_API_KEY;
    assert.equal((await listAdvancedVoiceModels('admin')).includes(TTS3_MODEL), false);
    assert.equal(calculateVoiceCost(11, TTS3_MODEL, 50)?.charCount, 11);
    assert.equal(calculateVoiceCost(1, ARK_AUDIO_TASKS['video-voiceover'].modelId, 50, 5)?.costPriceRmb, .5);
    assert.equal(calculateVoiceCost(1, ARK_AUDIO_TASKS['video-translation'].modelId, 50, 6)?.costPriceRmb, .4);
    assert.equal(calculateVoiceCost(1, ARK_AUDIO_TASKS['audio-separation'].modelId, 50, 12)?.costPriceRmb, .07);
  } finally {
    db.close();
    // The pricing module keeps a read-only SQLite handle for this Node process.
    process.on('exit', () => { try { rmSync(configPath, { force: true }); rmdirSync(scratch); } catch {} });
  }
  console.log(JSON.stringify({ pass: true, tts3Voices: tts3Voices.length, arkModes: 3, upstreamCalls: 0 }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
