import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../src/lib/vs/volcengine.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS,
} }).outputText;

const exports = {};
const replies = [];
const traceId = '983fb889d7594d09849cc076b9b8f848c';
const externalUrl = 'https://expired.example.invalid/asset';
const inlineAudio = Buffer.from('fixture-audio').toString('base64');
let calls = 0;
vm.runInNewContext(compiled, {
  exports, process: { env: {} }, Buffer, AbortSignal, crypto,
  require(name) {
    if (name === '@/lib/server/voice-provider-config') {
      return { loadVolcanoVoiceProviderConfig: async () => ({ apiKey: 'fixture-key' }) };
    }
    assert.equal(name, '@/lib/voice-provider-concurrency');
    return { withVoiceProviderSlot: (_, run) => run() };
  },
  fetch: async (url, init) => {
    calls++;
    assert.equal(url, 'https://openspeech.bytedance.com/api/v3/tts/create');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-Api-Request-Id'], traceId);
    assert.equal(init.headers['X-Api-Resource-Id'], undefined);
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'seed-audio-1.0');
    assert.deepEqual(body.references, [{ audio_data: inlineAudio }]);
    assert.equal(body.audio_config.speech_rate, 50);
    return Response.json(replies.shift(), { headers: { 'X-Tt-Logid': 'fixture-log-123' } });
  },
});

async function generate(reply, format = 'mp3') {
  replies.push(reply);
  return exports.generateAudio({
    textPrompt: '@音频1 说一句测试文本。',
    references: [{ audioData: inlineAudio }],
    requestId: traceId,
    speechRate: 50,
    format,
  });
}

for (const [format, mediaType] of [['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['ogg_opus', 'audio/ogg']]) {
  const result = await generate({ url: externalUrl, audio: inlineAudio, duration: 20, original_duration: 30 }, format);
  assert.equal(result.audioUrl, `data:${mediaType};base64,${inlineAudio}`);
  assert.equal(result.duration, 20);
  assert.equal(result.originalDuration, 30);
  assert.equal(result.logId, 'fixture-log-123');
}
assert.equal((await generate({ url: externalUrl, original_duration: 30 })).audioUrl, externalUrl);
await assert.rejects(generate({ audio: inlineAudio, duration: 20 }), /VOICE_PROVIDER_ORIGINAL_DURATION_INVALID/u);
await assert.rejects(generate({ audio: inlineAudio, original_duration: 121 }), /VOICE_PROVIDER_ORIGINAL_DURATION_INVALID/u);
await assert.rejects(generate({ original_duration: 30 }), /VOICE_PROVIDER_AUDIO_MISSING/u);
assert.equal(calls, 7);
console.log('PASS 7 Seed Audio adapter scenarios with no network or real charges.');
