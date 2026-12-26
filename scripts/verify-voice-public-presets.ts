import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { OFFICIAL_VOICES, findVoiceBySpeakerId, getDefaultModelBySpeaker, getResourceIdBySpeaker } from '../src/lib/vs/voices-data';
import { inferModelId } from '../src/lib/vs/pricing';

const route = fs.readFileSync('src/app/api/voice/tts/route.ts', 'utf8');
// Exercise the route's actual pure target selection and rejection functions without
// loading the provider, database or wallet. Do not submit any generation here.
const ast = ts.createSourceFile('tts-route.ts', route, ts.ScriptTarget.Latest, true);
const names = ['resolvePublishedVoiceModelId', 'freezeVolcanoVoiceTarget', 'publicVoiceConflict'];
const functions = ast.statements.filter((s): s is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(s) && !!s.name && names.includes(s.name.text));
assert.equal(functions.length, names.length);
const js = ts.transpileModule(functions.map(s => s.getText(ast)).join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
type Target = { providerModelId: string; providerResourceId: string; billingModelId: string };
const { freeze, conflict } = vm.runInNewContext(js + '\n({ freeze: freezeVolcanoVoiceTarget, conflict: publicVoiceConflict })',
  { findVoiceBySpeakerId, getDefaultModelBySpeaker }, { timeout: 2000 }) as {
  freeze: (id: string, model?: string) => Target;
  conflict: (id: string, target: Target) => boolean;
};

const presets = OFFICIAL_VOICES.filter(v => v.speakerId.startsWith('ICL_uranus_'));
assert.ok(presets.find(v => v.speakerId === 'ICL_uranus_zh_female_heainainai_tob'));
assert.ok(presets.find(v => v.speakerId === 'ICL_uranus_zh_female_chunzhenshaonv_tob'));
for (const voice of OFFICIAL_VOICES) {
  const id = voice.speakerId;
  const target = freeze(id, 'auto');
  assert.equal(voice.resourceId ?? getResourceIdBySpeaker(id), 'seed-tts-2.0', id);
  assert.equal(target.billingModelId, inferModelId(id, 'volcano'), id);
  assert.equal(target.providerModelId, 'seed-tts-2.0-expressive', id);
  assert.equal(target.providerResourceId, 'seed-tts-2.0', id);
  assert.equal(conflict(id, target), false, id);
  assert.equal(conflict(id, freeze(id, 'seed-icl-2.0')), true, id);
}
for (const id of ['S_owned_voice', 'ICL_owned_voice']) {
  const model = inferModelId(id, 'volcano');
  assert.equal(model, 'seed-icl-2.0');
  assert.equal(conflict(id, freeze(id, model)), false);
}
for (const [guard, quote] of [
  ['publicVoiceConflict(speaker, target1) || publicVoiceConflict(speaker2, target2)', 'await resolveVoiceBillingQuote(text.length, target1.billingModelId)'],
  ['publicVoiceConflict(speakerId, frozenVolcanoTarget)', 'await resolveVoiceBillingQuote(charCount, modelId)'],
]) {
  const index = route.indexOf(guard);
  assert.ok(index > 0 && index < route.lastIndexOf(quote));
  assert.ok(route.slice(index, index + 170).includes('return publicVoiceConflictResponse()'));
}
console.log(`PASS ${OFFICIAL_VOICES.length} public voices, ${presets.length} ICL-named presets, two private ID families and single/dual pre-billing rejection`);
