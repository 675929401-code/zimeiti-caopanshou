import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {compareVideoChannels,videoInputBillingIssue} from '../src/commerce/server/video-channel-policy';
import {commerceUnitRate} from '../src/commerce/server/main-site-model-pricing';
import {commerceProductInputIssue,videoReferenceIssue} from '../src/commerce/server/video-reference-capabilities';
import {commerceVideoNativeDurationOptions} from '../src/commerce/shared/video-generation-capabilities';
import {videoPickerProfile,videoPickerProfiles,yuanRate} from '../src/commerce/shared/video-picker-catalog';
import {canvasVideoIssues,newCanvasVideoSettings,videoPatch,type StudioModel} from '../src/commerce/shared/canvas-studio';

// Exercise the real grouping logic, including the ordinary empty-input winner.
// All inputs are public-shaped fixtures. No database, network or wallet.
const source=readFileSync('src/app/api/commerce/models/route.ts','utf8');
function section(from:string,to:string){
 const start=source.indexOf(from),end=source.indexOf(to,start+1);
 assert(start>=0&&end>start,from);return source.slice(start,end);
}
const code=ts.transpileModule([
 section('function canvasVideoVariant(','export async function GET('),
 section('  const videoGroups=new Map','  const hasMemberVideoDirectory='),
 'const scoped=memberVideos,kind="video";',
 section('  const seen=new Set<string>();','  const configuredDefault='),
 'governed;',
].join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const caps={available:true,executionSupported:true,supportsPrompt:true,supportsImageInput:true,
 maxReferenceImages:9,maxReferenceAudios:3,supportsAudioInput:true,supportsSourceVideoInput:true,
 nativeDurations:[4,5,8,15],resolutionOptions:['720p'],aspectRatios:['9:16','16:9'],supportsGenerateAudioToggle:true};
const line=(id:string,name:string,secure:boolean,extra:Record<string,unknown>={})=>({
 id,modelName:name,internalModelId:(secure?'secure-skill-':'other-')+'private-'+id,billingUnit:'output_second',
 source:'main',publicPrice:.2,costPrice:.08,capabilities:{...caps,...extra},kind:'video',generationReady:true,memberPrice:'¥0.20/秒',
 selectionCompatible:true,memberBilling:{unit:'output_second'},displayName:videoPickerProfile(name)?.name||name,
});
const rows=[
 line('h768','minimax-h3',false,{resolutionOptions:['768p'],nativeDurations:[8,15],supportsGenerateAudioToggle:false}),
 line('h720','minimax-h3',true),
 line('g5','grok-imagine-video-1.5',false,{maxReferenceImages:5}),
 line('g1','grok-imagine-video-1.5',true,{maxReferenceImages:1}),
 line('w480','wan3.0-video',false,{resolutionOptions:['480p','720p'],nativeDurations:[2,3,4,5]}),
 line('w720','wan3.0-video',true),
 {...line('required','grok-imagine-video-1.5-preview',true,{requiresImage:true,minReferenceImages:1}),selectionCompatible:false},
 {...line('disabled','minimax-h3',true),generationReady:false},
 {...line('unpriced','minimax-h3',true),memberPrice:''},
 {...line('empty-tier','minimax-h3',true),secondRates:{defaultResolution:'720p',cost:{},sale:{}}},
 {...line('low','minimax-h3',true),costPrice:1},
 {...line('per-use','minimax-h3',true),billingUnit:'per_use'},
 line('paused','minimax-h3',true),
 line('unavailable','minimax-h3',true,{available:false}),
];
type PublicRow=StudioModel&{memberChannelIds:string[]};
function directory(query:string){
 const bindings=new Map(rows.map(r=>[r.id,r]));
 const annotated=rows.map(({internalModelId:_,costPrice:__,...publicRow})=>publicRow);
 return runInNewContext(code,{q:new URLSearchParams(query),directVideoDirectory:true,depthPoolEnabled:false,bindings,annotated,
   standardVideoModelReadiness:(m:typeof rows[number])=>({ready:m.capabilities.available&&m.billingUnit==='output_second'&&m.costPrice<=m.publicPrice}),
   fundingUnknownIds:new Set<string>(),fundingBlockedIds:new Set(['paused']),fitsOtherSettings:new Set(bindings.keys()),costs:new Map(),
   videoPickerProfile,videoPickerProfiles,compareVideoChannels,commerceProductInputIssue,videoInputBillingIssue,videoReferenceIssue,
   commerceVideoNativeDurationOptions,commerceUnitRate,yuanRate}) as PublicRow[];
}
const ordinary=directory('kind=video&operationId=video.generate');
assert.deepEqual(Array.from(ordinary,x=>x.id).sort(),['g1','h720','w720']);
const models=directory('kind=video&operationId=video.generate&surface=canvas');
assert.deepEqual(Array.from(models,x=>x.id).sort(),['g1','g5','h720','h768','required','w480','w720']);
assert.equal(new Set(models.map(x=>x.displayName)).size,models.length);
for(const row of models){
 assert.doesNotMatch(row.displayName,/private|secure.skill|高瑞|toapis/iu);
 assert.equal(row.memberChannelIds.length,1);assert.equal(row.memberChannelIds[0],row.id);
}
assert(models.find(m=>m.id==='g5')!.displayName.includes('参考图≤5'));
assert(models.find(m=>m.id==='h768')!.displayName.includes('768p'));
const graph=(count:number,modelId:string,extra:Record<string,unknown>={})=>({nodes:[
 {id:'a',data:{kind:'image' as const,mode:'input',label:'商品图',prompt:'',assetIds:Array.from({length:count},(_,i)=>String(i))}},
 {id:'v',data:{kind:'video' as const,modelId,label:'视频',prompt:'商品展示',duration:8,aspectRatio:'9:16',resolution:'720p',...extra}},
],edges:count?[{source:'a',target:'v'}]:[]});
const issues=canvasVideoIssues(graph(2,'g1'),'v',{models});
assert.match(issues.get('g1')!,/参考图/);
assert.equal(issues.get('g5'),'');
assert.equal(issues.get('h768'),'');
assert.match(canvasVideoIssues(graph(2,'h768'),'v',{models},'h768').get('h768')!,/分辨率/);
assert.match(canvasVideoIssues(graph(2,'h720',{generateAudio:false}),'v',{models}).get('h768')!,/声音/);
assert.match(canvasVideoIssues(graph(0,'g1'),'v',{models}).get('required')!,/图片/);
assert.equal(canvasVideoIssues(graph(1,'g1'),'v',{models}).get('required'),'');
const wan=models.find(m=>m.id==='w480')!;
const selection=videoPatch(wan,{duration:3,resolution:'480p'});
assert.equal(canvasVideoIssues(graph(1,'w480',selection),'v',{models},'w480').get('w480'),'');
assert.equal(selection.resolution,'480p');
assert.equal(selection.duration,3);
// New nodes use the actual connected inputs, without changing existing selections.
const fresh=(count:number)=>graph(count,'');
const g1=models.find(m=>m.id==='g1')!,g5=models.find(m=>m.id==='g5')!,h720=models.find(m=>m.id==='h720')!;
const catalog={defaultModelId:g1.id,models:[g5,g1]};
assert.equal(newCanvasVideoSettings(fresh(1),'v',catalog).modelId,'g1');
assert.equal(newCanvasVideoSettings(fresh(2),'v',catalog).modelId,'g5');
assert.deepEqual(newCanvasVideoSettings(fresh(6),'v',catalog),{});
assert.deepEqual(newCanvasVideoSettings(graph(2,'g1'),'v',catalog),{});
assert.deepEqual(newCanvasVideoSettings(fresh(1),'v',{models:[{...g1,generationReady:undefined}]}),{});
const main={...g1,capabilities:{...g1.capabilities,supportsAudioInput:false,supportsSourceVideoInput:false}};
for(const kind of ['video','audio'] as const){
 const scene=fresh(1);
 const refs={nodes:[...scene.nodes,{id:'source',data:{kind,mode:'input',prompt:'',label:'参考',assetIds:['attached']}}],
   edges:[...scene.edges,{source:'source',target:'v'}]};
 assert.equal(newCanvasVideoSettings(refs,'v',{models:[main,h720],defaultModelId:'g1'}).modelId,'h720');
}
const textOnly=fresh(0);
assert.equal(newCanvasVideoSettings(textOnly,'v',{models:[models.find(m=>m.id==='required')!,h720],defaultModelId:'required'}).modelId,'h720');
console.log(JSON.stringify({pass:true,ordinary:ordinary.length,canvas:models.length,networkCalls:0,databaseWrites:0}));
