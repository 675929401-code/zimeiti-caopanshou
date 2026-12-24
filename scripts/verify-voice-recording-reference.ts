import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { referenceScript, uploadRecording, usableRecording } from '../src/lib/vs/recording-reference';
import { applyPresetAudioVoice, buildNarratedAudioPrompt } from '../src/lib/vs/seed-audio-prompt';
import { buildArkAudioRequest } from '../src/lib/vs/seed-audio-1.5';
import { ARK_SEED_AUDIO_PROVIDER_MODEL } from '../src/lib/vs/seed-audio-config';
import { MAX_REFERENCE_AUDIO_BYTES } from '../src/lib/vs/reference-audio-contract';

async function verify() {
  const text = '灯亮了。\n  天也快亮了。';
  assert.deepEqual(referenceScript(text), { script: text, prompt: '', error: '' });
  assert.equal(referenceScript('').error, '');
  assert.ok(referenceScript('文'.repeat(10_000)).error);
  const dual = referenceScript('一起出发吗？', '好啊！');
  assert.match(dual.prompt, /仅角色1的音色参考 @音频1/u);
  assert.ok(dual.prompt.includes('角色1：“一起出发吗？”\n角色2：“好啊！”'));
  assert.ok(referenceScript('', '只填了第二句').error);

  const own = { audioUrl: '/my-audio', duration: 2, createdAt: '', asset: { id: 'a', contentType: 'audio/mpeg' } };
  assert.ok(usableRecording(own) && usableRecording({ ...own, duration: 30 }));
  for (const duration of [1.99, 30.01]) assert.ok(!usableRecording({ ...own, duration }));
  assert.ok(!usableRecording({ ...own, asset: { contentType: 'audio/mpeg' } }));
  assert.ok(!usableRecording({ ...own, asset: { ...own.asset, contentType: 'audio/ogg' } }));

  const signal = new AbortController().signal;
  const original = globalThis.fetch;
  const requests: string[] = [];
  try {
    globalThis.fetch = async (url, init) => {
      requests.push(String(url));
      assert.equal(url, '/api/voice/upload?purpose=seed-audio');
      assert.equal(init?.method, 'POST');
      assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test');
      assert.ok(init.body instanceof FormData);
      assert.deepEqual([...init.body.keys()], ['file', 'name']);
      const file = init.body.get('file');
      assert.ok(file instanceof File);
      assert.equal(await file.text(), 'test');
      if (file.name === 'short.wav') return Response.json({ error: '真实时长必须在 2–30 秒之间' }, { status: 422 });
      return Response.json({ success: true, voice: { id: 'custom_reference', name: '原声', url: '/owned' } });
    };
    for (const file of [new File([], 'empty.wav'), new File(['x'], 'other.ogg'),
      new File([new Uint8Array(MAX_REFERENCE_AUDIO_BYTES + 1)], 'large.mp3')]) {
      await assert.rejects(uploadRecording(file, 'test', signal));
    }
    assert.equal(requests.length, 0);
    await assert.rejects(uploadRecording(new File(['test'], 'short.wav'), 'test', signal), /2–30/);
    for (const name of ['原声.WAV', '录音.mp3']) {
      const result = await uploadRecording(new File(['test'], name), 'test', signal);
      assert.deepEqual(result, { name: '原声', assetId: 'custom_reference', source: 'upload', url: '/owned' });
    }
    assert.equal(requests.length, 3);
  } finally {
    globalThis.fetch = original;
  }
  const body = buildArkAudioRequest({
    references: [{ audioData: 'YWJj', audioMime: 'audio/mp3' }],
    textPrompt: applyPresetAudioVoice(buildNarratedAudioPrompt(text, '')),
    format: 'mp3', sampleRate: 24000, pitchRate: 0, loudnessRate: 0, speechRate: 0,
  });
  assert.equal(body.model, ARK_SEED_AUDIO_PROVIDER_MODEL);
  assert.deepEqual(body.content[0], { type: 'audio_url', role: 'reference_audio', audio_url: { url: 'data:audio/mp3;base64,YWJj' } });
  assert.match(JSON.stringify(body.content[1]), /说话人的音色以 @音频1 为准/u);
  assert.doesNotMatch(JSON.stringify(body), /speaker:\/\/|voice_id|seed-icl|train|clone/);
  const workspace = readFileSync('src/app/voice-studio/workspace/page.tsx', 'utf8');
  const transfer = workspace.slice(workspace.indexOf('const openReferenceEditor'), workspace.indexOf('const [library,setLibrary]'));
  assert.match(transfer, /startReference\(copy, recording\)/);
  assert.match(transfer, /handleSynthesisModelChange\(ARK_SEED_AUDIO_MODEL\)/);
  assert.doesNotMatch(transfer, /submitVoiceRequest|handleAudioGen|fetch\(/);
  console.log('PASS recording reference · local upload, ownership, limits, single and dual script, provider request, no automatic submission');
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
