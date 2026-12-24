import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acceptsVoiceOrderWallet, VOICE_ORDER_WALLET, voiceMoney, voicePayment } from '../src/lib/vs/voice-wallet';
import { readVoiceQuoteConfirmation, voiceQuoteConfirmation } from '../src/lib/voice-quote-confirmation';
import { assertNewVoicePayment, freezeCommerceVoiceInput } from '../src/commerce/server/voice-bridge';
import { voiceHistorySourceFromRequestId } from '../src/lib/voice-history-scope';

async function verify() {
  for (const wallet of [undefined, 'cash']) {
    assert.ok(acceptsVoiceOrderWallet(wallet));
    assert.doesNotThrow(() => assertNewVoicePayment(wallet));
  }
  for (const wallet of ['credits', 'balance', null, '', false, 0, [], {}]) {
    assert.equal(acceptsVoiceOrderWallet(wallet), false);
    assert.throws(() => assertNewVoicePayment(wallet), {code:'VOICE_WALLET_INVALID'});
  }
  await assert.rejects(freezeCommerceVoiceInput({voiceId:'',text:'',wallet:'credits'}), {code:'VOICE_WALLET_INVALID'});
  const cash = voiceQuoteConfirmation(0.195, 50, 0.3, VOICE_ORDER_WALLET);
  assert.equal(readVoiceQuoteConfirmation(cash)?.voiceWallet, 'cash');
  assert.equal(voiceMoney(cash.credits / cash.creditsPerYuan), '¥0.0039');
  assert.equal(voicePayment('credits', 0.0039, 0.195), '0.195 积分');
  assert.equal(voiceHistorySourceFromRequestId('voice-imitate-example'), 'imitate');
  assert.equal(voiceHistorySourceFromRequestId('voice-seed-audio-example'), 'workspace');

  const read = (f: string) => readFileSync('src/' + f, 'utf8');
  const studio = read('app/voice-studio/workspace/page.tsx');
  const commerce = read('commerce/components/commerce-agent/voice-synthesis-studio.tsx');
  const api = read('app/api/voice/tts/route.ts');
  assert.doesNotMatch(studio + commerce, /结算钱包|管理员试用|合成权限待验证|setVoiceWallet|setWallet\(/);
  assert.match(api, /!acceptsVoiceOrderWallet\(body.voiceWallet\)/);
  assert.match(api, /confirmed.voiceWallet !== expected.voiceWallet/);
  assert.match(api, /body.voiceWallet = VOICE_ORDER_WALLET/);
  for (const f of ['features/commerce-studio/agent-sound.tsx', 'app/voice-studio/imitate/page.tsx']) {
    assert.match(read(f), /confirmation.voiceWallet\s*!==\s*VOICE_ORDER_WALLET/);
  }
  console.log('PASS cash quotes and rejection of points, historical currency and UI checks');
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
