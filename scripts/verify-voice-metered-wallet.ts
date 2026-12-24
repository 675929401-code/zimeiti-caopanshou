import assert from 'node:assert/strict';
import { countTts3BillableCharacters } from '../src/lib/vs/seed-tts-3.0';
import { calculateVoiceCost } from '../src/lib/vs/pricing';
import { readVoiceQuoteConfirmation, voiceQuoteConfirmation } from '../src/lib/voice-quote-confirmation';
import { isVoiceWallet, voicePayment, voiceUnitPrice } from '../src/lib/vs/voice-wallet';
import { tts3Voices } from '../src/lib/vs/tts3-voices';
import { findVoiceBySpeakerId } from '../src/lib/vs/voices-data';

// Read the pricing catalog only. No provider, wallet or database writes.
assert.ok(process.env.VOICE_SQLITE_PATH, 'Pass the local preview pricing database path');
assert.equal(countTts3BillableCharacters('你好，world!'), 11);
assert.equal(countTts3BillableCharacters('日本のアニメ'), 8);
assert.ok(tts3Voices.every(v => !findVoiceBySpeakerId(v.speakerId)));
assert.equal(new Set(tts3Voices.map(v => v.speakerId)).size, tts3Voices.length);
assert.equal(isVoiceWallet('balance'), false);
assert.equal(voiceUnitPrice(1,'分钟'), '¥1.00/分钟（约 ¥0.016667/秒）');
assert.equal(voicePayment('cash', 0.0039, 0.195), '¥0.0039');
assert.equal(voicePayment('credits', 0.0039, 0.195), '0.195 积分');
for (const wallet of ['cash','credits'] as const) {
  const quote = voiceQuoteConfirmation(0.195, 50, 0.3, wallet);
  assert.deepEqual(readVoiceQuoteConfirmation(quote), quote);
  for (const credits of [NaN, Infinity, -1, 0.1234567]) assert.equal(readVoiceQuoteConfirmation({...quote, credits}), null);
  assert.equal(readVoiceQuoteConfirmation({...quote,voiceWallet:'other'}), null);
}
const prices = [
  ['seed-tts-2.0',13,undefined,0.0039], ['seed-icl-2.0',13,undefined,0.0039],
  ['seed-tts-3.0',11,undefined,0.00165], ['seed-tts-3.0',1,undefined,0.00015],
  ['seed-audio-1.0',1,1,0.016667], ['seed-audio-1.0',1,3.4,0.056667],
  ['seed-audio-1.5',1,0.5,0.008333], ['seed-audio-1.5',1,71.04,1.184],
  ['seed-audio-1.5-video-voiceover',1,1,0.1], ['seed-audio-1.5-video-translation',1,3,0.2],
  ['seed-audio-1.5-audio-separation',1,60,0.35],
] as const;
for (const [id,n,sec,cost] of prices) {
  for (const entry of ['standard','commerce-cash'] as const) {
    const result = calculateVoiceCost(n,id,50,sec,entry);
    assert.ok(result,id);
    assert.equal(result.costPriceRmb,cost,id);
    assert.equal(result.sellPriceRmb,cost,id);
    assert.equal(result.profitRmb,0,id);
    assert.equal(result.creditsToCharge,Math.round(cost*50*1e6)/1e6,id);
  }
}
console.log('PASS metered prices, six-decimal payment, wallet binding, model-specific counts and distinct voices');
