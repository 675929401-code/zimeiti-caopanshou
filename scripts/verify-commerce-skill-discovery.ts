import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {commerceSkills,type MemberSkill} from '../src/features/commerce-studio/member-skills';
import {matchesSkill} from '../src/features/commerce-studio/skill-market-navigation';

const matching=(query:string)=>commerceSkills.filter(s=>matchesSkill(s,query)).map(s=>s.id);
assert.deepEqual(matching(' 视频配音 '),['video-voiceover']);
assert.deepEqual(matching('视频重新配音'),['video-voiceover']);
assert.deepEqual(matching('视频多语种配音'),['video-dub']);
assert.deepEqual(matching('网站设计'),[]);
assert.deepEqual(matching('删除停顿'),['speech-cut']);

// Render the real marketplace in Node without importing its stylesheets.
const load=createRequire(import.meta.url);
const css=load.extensions['.css'];
const previousFetch=globalThis.fetch;
globalThis.fetch=async()=>{throw Error('Unexpected network request');};
load.extensions['.css']=()=>{};
try{
 const {SkillMarket}=load('../src/features/commerce-studio/skill-market.tsx') as typeof import('../src/features/commerce-studio/skill-market');
 const noop=()=>{};
 const render=(tab:'market'|'installed',installed:string[]=[],custom:MemberSkill[]=[])=>renderToStaticMarkup(createElement(SkillMarket,{
  navigation:{tab,service:'',changeTab:noop,closeEntry:noop},library:{installed,custom},
  busy:false,create:noop,open:noop,install:noop,apply:noop,
 }));
 const market=render('market');
 assert.doesNotMatch(market,/>开发<\/button>|网站设计与排版美化/);
 assert.match(market,/查看 视频重新配音 详情/);
 assert.match(market,/查看 视频多语种配音 详情/);
 assert.match(market,/>视频<\/button>/);
 const example=[{id:'future-tool',category:'开发',name:'示例',description:'仅供测试'}];
 assert.match(render('market',[],example),/>开发<\/button>/);
 assert.doesNotMatch(render('installed',['site-design'],example),/>开发<\/button>|网站设计与排版美化/);
 assert.match(render('installed',['future-tool'],example),/>开发<\/button>/);
 console.log('PASS search alias, original names, scope and development category in market and installed lists. No service calls.');
}finally{
 if(css)load.extensions['.css']=css;else delete load.extensions['.css'];
 globalThis.fetch=previousFetch;
}
