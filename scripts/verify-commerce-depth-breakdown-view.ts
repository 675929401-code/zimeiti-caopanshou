import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const req=createRequire(import.meta.url),previous=req.extensions['.css'];
req.extensions['.css']=mod=>{mod.exports={};};
const {DepthBreakdownView}=req('../src/commerce/components/commerce-agent/depth-breakdown-view.tsx') as typeof import('../src/commerce/components/commerce-agent/depth-breakdown-view');
if(previous)req.extensions['.css']=previous;else delete req.extensions['.css'];
const html=renderToStaticMarkup(createElement(DepthBreakdownView,{breakdown:{
 sourceDurationSeconds:10,script:'举杯<台词>',shootingMethod:null,contentType:null,uncertainties:['杯底接触点'],audio:{track:'present',speech:'unknown',music:'unknown'},
 confirmedCues:[{id:'c1',start:2,end:3,source:'spoken',text:'看杯沿。'},{id:'c2',start:3,end:4,source:'effect',text:'轻响'}],
 semantics:[{shotIndex:0,role:'hook',explanation:'举杯引发好奇',frameIds:['frame-1'],cueIds:['c1']}],
 shots:[{start:0,end:3,visualText:'frame-1',action:'拿杯',camera:'平视',transition:'切',frameIds:['frame-1'],staging:{camera:'fixed',beats:[{action:'lift',frameId:'frame-1'}]}},
 {start:3,end:10,visualText:'桌面',action:'放杯',camera:'俯拍',transition:'',frameIds:['frame-2']}]
}}));
for(const key of ['第 1 镜','第 2 镜','原片脚本','举杯&lt;台词&gt;','举起','第 1 帧','开场钩子','待核对','轻响','复制脚本'])assert.ok(html.includes(key),key);
assert.equal(html.split('看杯沿。').length,2);
assert.ok(html.indexOf('轻响')>html.indexOf('第 2 镜'));
console.log('原片镜头、时间码、台词、音效、结构与待核对事项已通过');
