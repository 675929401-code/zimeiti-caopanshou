import assert from 'node:assert/strict';
import {compileCommercePrompt} from '../src/commerce/server/prompt-compiler';
import {commercialRolePrompt} from '../src/commerce/server/commercial-instruction';
import {DEPTH_DEFAULT_PROMPT,DEPTH_PURPOSE,defaultDepthConfig,type DepthSnapshot} from '../src/commerce/server/depth-video-clone-schema';

const systemPrompt=[DEPTH_DEFAULT_PROMPT,commercialRolePrompt({kind:'video',purpose:DEPTH_PURPOSE}),'额外约束：杯沿棕边不可丢失。'].join('\n');
const job={systemPrompt,knowledge:[],materialBindings:'',configuredFields:{duration:10},userRequest:'普通任务'};
const spokenScript='你握杯把还是捧杯身？';
const base={...defaultDepthConfig,duration:10,spokenMode:'custom' as const,spokenScript,spokenConfirmed:true};
const samples=[
  {config:base,yes:'按动作的先后关系',no:/局部替换|逐镜对应|按已确认的新脚本/},
  {config:{...base,remixMethod:'shots' as const},yes:'单镜头原片保持一镜到底',no:/局部替换|按已确认的新脚本/},
  {config:{...base,elementMode:true,targets:[{scope:'face' as const,id:'face',source:'左边的主播'}]},yes:'只替换该人物面部身份，保留原发型、服装',no:/补充说明优先|人物，面貌、发型和服装/},
  {config:{...base,remixMethod:'original' as const,analysis:{jobId:'job',projectId:'project',plan:'首镜杯口特写，收尾放下杯子。'}},yes:'首镜杯口特写，收尾放下杯子。',no:/原手势|借原片动作|按原片节奏|按原片的动作时点|逐镜对应/},
];
for(const {config,yes,no} of samples){
  const depthSnapshot={config,references:[{slot:'person',id:'face'}],prepared:{range:{end:10}}} as DepthSnapshot;
  const input={...job,depthSnapshot};
  const full=compileCommercePrompt(input);
  let condensed=false;
  const brief=compileCommercePrompt({...input,shortVideoModel:{maxCharacters:Array.from(full).length-1,confirmedDirectorScript:false,onCondense:()=>{condensed=true;}}});
  assert.equal(condensed,true);
  for(const value of [full,brief]){
    assert.match(value,/额外约束：杯沿棕边不可丢失/);
    assert.doesNotMatch(value,no);
    if('elementMode' in config&&config.elementMode)assert.ok(value.includes('不混入原脸'));
    assert.doesNotMatch(value,/对标私有提示词|给定leading/);
    assert.ok(value.includes(yes)&&value.endsWith('“'+spokenScript+'”'));
  }
}
assert.ok(compileCommercePrompt(job).includes(systemPrompt));
const sampledTimeline='镜头1（0秒至10秒）平视，中近景，开头保持原片起始姿态，不提前抓握或举起，约3.33秒握住，约4.43秒举起，约8.87秒松手';
const sampled={config:{...base,remixMethod:'shots',shotTiming:{projectId:'p',jobId:'j',seconds:10,text:sampledTimeline}},
 references:[],prepared:{range:{end:10}}} as unknown as DepthSnapshot;
for(const maxCharacters of [2000,850]){
  const prompt=compileCommercePrompt({...job,depthSnapshot:sampled,shortVideoModel:{maxCharacters,confirmedDirectorScript:false}});
  assert.ok(prompt.includes(sampledTimeline)&&prompt.includes('0–3.33秒保持物品原位')&&prompt.includes('至4.43秒再向上提'));
  assert.ok(prompt.includes('本人从首字起开口')&&prompt.endsWith('“'+spokenScript+'”'));
}
const silent=compileCommercePrompt({...job,depthSnapshot:{...sampled,config:{...sampled.config,generateAudio:false}}});
assert.ok(silent.includes('全片静音')&&!silent.includes('本人从首字起开口')&&!silent.includes(spokenScript));
const untimed=compileCommercePrompt({...job,depthSnapshot:{...sampled,config:base}});
assert.doesNotMatch(untimed,/保持物品原位|秒再向上提/);
console.log('depth mode directions passed');
