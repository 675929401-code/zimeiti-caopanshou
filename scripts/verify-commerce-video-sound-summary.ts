import assert from 'node:assert/strict';
import {referenceNames} from '../src/commerce/shared/director-reference-names';
import {videoConstraints} from '../src/commerce/shared/product-direction';
import {videoSoundSummary,referenceVoiceName} from '../src/commerce/components/commerce-agent/video-sound-summary';

const person={id:'image-a',serverId:'actor-a',type:'image/png',slot:'character'};
const face={id:'image-b',type:'image/webp',slot:'character'};
const pair={id:'clip-a',type:'audio/mp3',partnerId:'actor-a'};
const beat={id:'clip-b',type:'audio/wav'};
const film={id:'film',type:'video/mp4'};
type Input=Parameters<typeof videoSoundSummary>[0];
const status=(refs:Input['refs'],options:Partial<Input>={})=>videoSoundSummary({
  refs,tags:referenceNames(refs),muted:false,mutedByText:false,mode:'toggle',...options,
});
assert.match(status([],{mode:'default'}).summary,/是否出声按模型默认/);
assert.match(status([]).summary,/视频含音频/);
assert.match(status([face]).summary,/未指定参考音色/);
assert.match(status([person,pair]).summary,/@角色1 自带音色/);
assert.match(status([pair,face,person,beat]).summary,/@角色2 自带音色.*@声音2 请注明用途/);
assert.match(status([beat,person,pair]).summary,/@角色1 自带音色.*@声音1 请注明用途/);
assert.doesNotMatch(status([beat]).summary,/角色|自带/);
assert.match(status([film]).summary,/未另加声音参考/);
assert.match(status([person,pair],{muted:true}).summary,/已选静音/);
assert.match(status([beat],{muted:true}).detail,/占用名额/);
assert.match(status([],{mode:'director',mutedByText:videoConstraints('全片静音').silent}).summary,/文案要求静音/);
assert.doesNotMatch(status([],{mode:'director',mutedByText:videoConstraints('全片无对白，保留环境声').silent}).summary,/静音/);
assert.match(status([],{mode:'director'}).detail,/编导只写脚本/);
assert.match(status([],{mode:'pending'}).summary,/待匹配/);
assert.match(status([beat]).detail,/计费方式/);
assert.match(status([person,pair,beat],{muted:true}).summary,/保留 2 段声音参考/);
assert.doesNotMatch(status([beat],{mutedByText:true}).summary,/注明用途/);
assert.equal(referenceVoiceName('云舟 3.0'),'云舟');
assert.equal(referenceVoiceName('爽快思思 2.0'),'爽快思思');
assert.equal(referenceVoiceName('第2组 · 原音'),'第2组 · 原音');
console.log('20 video sound summary checks passed');
