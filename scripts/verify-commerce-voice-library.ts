import assert from 'node:assert/strict';
import {emptyVoiceFilters,filterLibrary,voiceAge,voiceAvailable,voiceGender,voiceUsage,type LibraryVoice} from '../src/commerce/shared/voice-library';
const voice:LibraryVoice={
 voiceId:'v2-narrator',speakerId:'narrator',name:'测试旁白',description:'解说与阅读',language:'zh',
 gender:'female',category:'儿童绘本',tags:['儿童绘本','温暖'],available:true,priceConfigured:true,generationReady:false,engine:'volcano',
};
const child={...voice,voiceId:'v2-kid',speakerId:'kid',gender:'male',name:'测试小童',tags:['童声'],generationReady:true};
const older={...voice,voiceId:'v2-old',speakerId:'old',name:'测试长者',tags:['奶奶','广告口播']};
assert.equal(voiceAge(voice),'未标注');
assert.equal(voiceAge(child),'儿童');
assert.equal(voiceAge(older),'老年');
assert.equal(voiceAge({...voice,tags:['少女']}),'少年/少女');
assert.equal(voiceAge({...voice,tags:['中年']}),'中年');
assert.equal(voiceAge({...voice,tags:undefined}),'未标注');
assert.equal(voiceGender({...voice,gender:'neutral'}),'未标注');
assert.deepEqual(voiceUsage(older),['口播','解说旁白']);
assert.equal(voiceAvailable(voice),false);
assert.equal(voiceAvailable({...child,available:false}),false);
assert.equal(voiceAvailable({...child,priceConfigured:false}),false);
const all=[voice,older,child];
assert.deepEqual(filterLibrary(all,emptyVoiceFilters),[child,voice,older]);
assert.deepEqual(all,[voice,older,child]);
assert.deepEqual(filterLibrary(all,{...emptyVoiceFilters,age:'老年',gender:'女声',use:'口播',keyword:' 奶奶 '}),[older]);
assert.deepEqual(filterLibrary(all,{...emptyVoiceFilters,age:'儿童',gender:'女声'}),[]);
assert.deepEqual(filterLibrary(all,{...emptyVoiceFilters,onlyReady:true}),[child]);
assert.deepEqual(filterLibrary(all,emptyVoiceFilters,new Set(['old','narrator'])),[voice,older]);
assert.deepEqual(filterLibrary(all,{...emptyVoiceFilters,onlyReady:true},new Set(['old'])),[]);
assert.deepEqual(filterLibrary(all,emptyVoiceFilters,new Set(['v2-kid'])),[]);
console.log('voice-library OK: age, gender, use, search, catalog availability, owner favorites, stable order');
