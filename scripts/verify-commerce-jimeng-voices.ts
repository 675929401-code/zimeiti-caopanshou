import assert from 'node:assert/strict';
import { OFFICIAL_VOICES, findVoiceBySpeakerId, getDefaultModelBySpeaker } from '../src/lib/vs/voices-data';
import { SEED_AUDIO_PRESET_ROWS } from '../src/lib/vs/seed-audio-preset-rows';
import { SEED_AUDIO_PRESET_VOICES, findSeedAudioPresetVoice } from '../src/lib/vs/seed-audio-presets';
import { resolveVoicePreviewText } from '../src/lib/vs/preview-texts';
import { inferModelId, roundVoiceAccounting, roundVoiceSale } from '../src/lib/vs/pricing';
import { emptyVoiceFilters, filterLibrary, isJimengPreset, voiceAge, voiceGenders, voiceAges, voiceLanguage } from '../src/commerce/shared/voice-library';

let previous=0, corrected=0;
for(let n=1;n<=5000;n++){
 const cost=roundVoiceAccounting(n*0.3/1000);
 const raw=n*0.33/1000;
 const standard=roundVoiceSale(raw), cash=roundVoiceSale(raw,cost);
 assert.equal(standard,Math.max(0.01,Math.round(raw*100)/100));
 assert.ok(cash>=cost && cash>=previous);
 if(cash!==standard) { assert.ok(standard<cost); corrected++; }
 previous=cash;
}
assert.equal(corrected,30);
assert.equal(roundVoiceSale(0.01122,0.0102),0.02);
assert.equal(roundVoiceSale(0.01122),0.01);

const ids = new Set<string>(SEED_AUDIO_PRESET_ROWS.map(row => row[0]));
assert.equal(ids.size,504);
assert.equal(ids.size,SEED_AUDIO_PRESET_ROWS.length);
const all=OFFICIAL_VOICES.map(v=>({...v,engine:'volcano' as const,voiceId:'v2-'+v.speakerId,available:true,priceConfigured:true,generationReady:false}));
const target=all.filter(isJimengPreset);
assert.equal(all.length,531);
assert.equal(new Set(all.map(v=>v.speakerId)).size,all.length);
assert.equal(target.length,504);
assert.equal(new Set(target.map(voiceLanguage)).size,16);
assert.equal(SEED_AUDIO_PRESET_VOICES.length,504);
assert.equal(SEED_AUDIO_PRESET_ROWS.filter(row=>row[5]).length,473);
for(const [id,name,,,age] of SEED_AUDIO_PRESET_ROWS){
 const official=findVoiceBySpeakerId(id);
 assert.equal(official?.name,name,id);
 const v=target.find(v=>v.speakerId===id);
 assert.ok(v?.language,id);
 assert.ok(['female','male'].includes(v.gender),id);
 assert.equal(voiceAge(v),age,id);
 assert.equal(inferModelId(id,'volcano'),'seed-tts-2.0',id);
 assert.equal(getDefaultModelBySpeaker(id),'seed-tts-2.0-expressive',id);
 assert.equal(findSeedAudioPresetVoice(id)?.name,name,id);
 assert.match(id,/^[a-zA-Z0-9_.:-]{1,160}$/u);
 assert.ok(resolveVoicePreviewText(v.category,id).length>0);
}
assert.equal(findVoiceBySpeakerId('ICL_uranus_zh_male_unknown_tob'),undefined);
assert.equal(inferModelId('ICL_private','volcano'),'seed-icl-2.0');
assert.equal(findSeedAudioPresetVoice('ICL_uranus_en_male_mafia')?.name,'Mafia');
assert.equal(findSeedAudioPresetVoice('ICL_uranus_es_female_mujer_enojada')?.name,'Mujer Enojada');
assert.equal(findSeedAudioPresetVoice('ICL_uranus_es_private'),undefined);
assert.equal(findSeedAudioPresetVoice('S_private'),undefined);
assert.match(resolveVoicePreviewText('外语音色','ICL_uranus_en_male_mafia'),/^Hello/u);
assert.match(resolveVoicePreviewText('外语音色','ICL_uranus_es_female_mujer_enojada'),/^¡Hola/u);
const zh=filterLibrary(target,{...emptyVoiceFilters,language:'中文'});
assert.equal(zh.length,283);
for (const age of voiceAges.filter(a=>a!=='未标注'))for(const gender of voiceGenders){
 assert.ok(filterLibrary(zh,{...emptyVoiceFilters,age,gender}).length>0,age+gender);
}
const query={...emptyVoiceFilters,gender:'男声',age:'老年',language:'中文'};
assert.deepEqual(filterLibrary(target,query).map(v=>v.name),['幽默大爷 2.0']);
assert.equal(filterLibrary(target,{...query,onlyReady:true}).length,0);
assert.equal(filterLibrary(target,{...query,language:'英语'}).length>0,true);
assert.equal(filterLibrary(target,{...query,keyword:'爷爷'}).length,0);
assert.equal(filterLibrary(target,query,new Set()).length,0);
assert.equal(filterLibrary(all,{...emptyVoiceFilters,keyword:'即梦'}).length,504);
console.log('Verified 504 shared speaker IDs, 504 Seed Audio references (473 cross-listed), 27 retained, 16 languages, 10 Chinese age/gender pairs.');
