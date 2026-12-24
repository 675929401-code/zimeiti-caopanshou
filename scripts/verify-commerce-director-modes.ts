import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {applicationVideoSlots,directorEntrySeconds,directorThreadFor,isVideoEditorMode,videoEditorRoute,videoRouteState,resumeDirectorText} from '../src/commerce/shared/video-director-mode';
import {matchingDirectorApplication,type DirectorApplication} from '../src/commerce/server/director-conversation-schema';
import {directorScenes,sceneCharacterSlot} from '../src/commerce/shared/director-scenarios';
import {chooseOpening,spokenOpenings} from '../src/commerce/shared/director-openings';

const app='/commerce/toolbox/video-generation';
for(const scene of ['turn-product','turn-store','turn-proof','spoken-product','art-motion']){
 const start=app+'?scene='+scene+'&mode=director&draft=keep#edit';
 const direct=videoEditorRoute(start,'direct');
 const out=new URL(direct,'http://localhost');
 assert.equal(out.searchParams.get('scene'),scene);
 assert.deepEqual(videoRouteState(out.searchParams),{direct:true,resetDirector:false});
 assert.equal(videoEditorRoute(direct,'director'),start);
}
for(const owner of ['brief:turn-product','brief:turn-store','brief:turn-proof','default-director']){
 const thread='saved-'+owner;
 assert.equal(directorThreadFor(owner,owner,thread),thread);
 assert.ok(directorThreadFor(owner,owner));
 if(owner!=='default-director')assert.notEqual(directorThreadFor(owner,'default-director',thread),thread);
}
assert.equal(videoRouteState(new URLSearchParams('mode=direct')).resetDirector,true);
assert.equal(videoRouteState(new URLSearchParams('mode=director')).direct,false);
assert.equal(videoRouteState(new URLSearchParams('scene=turn-store')).direct,false);
const durationRange={min:4,max:90};
for(const total of [8,10,15,30,60,89,90])assert.equal(directorEntrySeconds(total,15,false,durationRange),total);
assert.equal(directorEntrySeconds(90,30,true,durationRange),30);
assert.equal(directorEntrySeconds(90,15,false,{min:4,max:30}),30);
assert.equal(directorEntrySeconds(2,15,false,durationRange),4);
assert.equal(resumeDirectorText('没发出的意见',null),'没发出的意见');
assert.equal(resumeDirectorText(''),'');
assert.equal(resumeDirectorText('旧草稿','首页明确带来的需求'),'首页明确带来的需求');
assert.equal(resumeDirectorText('上一份',''),'');
for(const opening of spokenOpenings){
 const full=chooseOpening('只拍商品，别加字幕',opening);
 assert.ok(full.includes('只拍商品，别加字幕')&&full.includes(opening));
}
const settings={aspectRatio:'9:16',resolution:'720p',duration:30,generateAudio:true};
const applied:DirectorApplication={id:'a',conversationId:'c',jobId:'j',messageId:'m',script:'原稿',
  settings:{skillKey:'default-director',sceneTask:'turn-product',selections:{},generateAudio:true,spokenLanguage:'中文',durationSeconds:30},
  references:[{id:'cup',slot:'reference'},{id:'person',slot:'reference'},{id:'music',slot:'sound'}],
  sourceReferences:[{id:'cup',slot:'reference_1'},{id:'person',slot:'reference_1',sceneRole:'character'},{id:'music',slot:'audio_1'}],
  videoSettings:settings,createdAt:1};
const refs=[{id:'cup',slot:'reference_1'},{id:'photo',serverId:'person',slot:sceneCharacterSlot},{id:'music',slot:'audio_1'}];
const match=(items:typeof refs)=>matchingDirectorApplication(applied,'原稿',applicationVideoSlots(items,applied),settings);
assert.equal(match(refs),applied);
assert.equal(match([...refs].reverse()),null);
assert.equal(match([refs[0],{...refs[1],slot:'reference_1'},refs[2]]),null);
assert.equal(match([refs[0],{...refs[1],serverId:'other'},refs[2]]),null);
assert.equal(match(refs.slice(0,2)),null);
assert.equal(refs[1].slot,sceneCharacterSlot);

function renderViews(){
  // Node only. CSS is compiled separately by the application build.
  require.extensions['.css']=()=>{};
  const {DirectorWelcome,VideoStoryStart}=require('../src/commerce/components/commerce-agent/video-story-start');
  const {DirectorConversationPanel}=require('../src/commerce/components/commerce-agent/director-conversation');
  const {StudioScenes}=require('../src/features/commerce-studio/scenes');
  const {directorCatalog}=require('../src/commerce/server/director-catalog');
  const {directorCardPath,resolveDirectorRoute,videoDraftRoute,visibleSceneCards}:typeof import('../src/features/commerce-studio/scene-storyboards')=require('../src/features/commerce-studio/scene-storyboards');
  const {DatabaseSync}=require('node:sqlite');
  const state=globalThis as typeof globalThis&{commerceDatabase?:import('node:sqlite').DatabaseSync};
  assert.ok(!state.commerceDatabase);
  const db=state.commerceDatabase=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE records(bucket TEXT,id TEXT,owner TEXT,value TEXT,updated INTEGER,PRIMARY KEY(bucket,id));');
  const noop=()=>{};
  const render=(component:Parameters<typeof createElement>[0],props:object)=>renderToStaticMarkup(createElement(component,props));
  const {TaskQueue}=require('../src/commerce/components/commerce-agent/runtime-ui');
  const {ModelPopover,MediaSettings}=require('../src/commerce/components/commerce-agent/reference-ui');
  const chooser=render(ModelPopover,{routeOrder:true,selected:'mini',onSelect:noop,onClose:noop,items:[
    {id:'other',displayName:'Seedance-2.5',generationReady:true,capabilities:{}},
    {id:'mini',displayName:'Seedance-2.0-Mini',generationReady:true,capabilities:{}}
  ]});
  assert.match(chooser,/aria-label="选择生成模型"/);
  assert.match(chooser,/data-model-id="mini"[^>]+aria-pressed="true"/);
  assert.match(chooser,/data-model-id="other"[^>]+aria-pressed="false"/);
  const settings=render(MediaSettings,{kind:'video',aspectRatio:'9:16',resolution:'720p',duration:15,
    capabilities:{aspectRatios:['16:9','9:16'],resolutionOptions:['720p'],durationOptions:[5,10,15]},
    onRatio:noop,onResolution:noop,onDuration:noop,onFormat:noop,onClose:noop});
  for(const word of ['视频设置','视频比例','9:16','分辨率','720','音频'])assert.ok(settings.includes(word),word);
  assert.ok(!settings.includes('编导聊天输入'));
  const now=new Date('2026-12-14T04:00:00Z').getTime();
  const recent=render(TaskQueue,{selected:'saved',onSelect:noop,onRemoveJob:noop,onClose:noop,
    drafts:[{id:'d',title:'草稿样例',number:1,createdAt:now}],jobs:[
      {id:'saved',status:'succeeded',input:{kind:'video',prompt:'成品样本'},assetIds:['asset'],createdAt:now},
      {id:'running',status:'running',input:{kind:'video',prompt:'处理中样本'},assetIds:[],createdAt:now}
    ]});
  assert.ok(recent.includes('恢复草稿 草稿样例')&&recent.includes('草稿(1)'));
  assert.ok(recent.includes('删除任务 成品样本')&&!recent.includes('删除任务 处理中样本'));
  assert.ok(recent.includes('<strong>已完成</strong>')&&recent.includes('<strong>生成中</strong>'));
  assert.ok(recent.includes('12/14')&&!recent.includes('>成品样本<'));
  const welcome=render(DirectorWelcome,{disabled:false,prompt:'',fill:noop});
  assert.equal((welcome.match(/<button/g)||[]).length,6);
  assert.ok(welcome.includes('你想创作一条什么视频？'));
  const cards=directorCatalog();
  const {creativeEntries,activeWorkflow}:typeof import('../src/features/commerce-studio/creative-workflows')=require('../src/features/commerce-studio/creative-workflows');
  const creative=creativeEntries(cards);
  const visible=[...visibleSceneCards(cards),...creative];
  const routes=new Set<string>();
  for(const item of visible){
    const path=directorCardPath(item.key);
    const query=new URL(path,'http://localhost').searchParams;
    assert.equal(query.get('mode'),'director');
    const scene=query.get('scene')!;
    assert.ok(scene&&!routes.has(scene),item.name);
    routes.add(scene);
    const target=resolveDirectorRoute(scene,cards);
    assert.ok(target,item.name);
    if(target.selection.startsWith('brief:')){
      assert.equal(target.selection,'brief:'+scene);
      assert.equal(target.card.key,'default-director');
      assert.equal(directorScenes[scene as keyof typeof directorScenes]?.cardKey,item.key);
    }else if(creative.some(flow=>flow.key===item.key)){
      const routed=activeWorkflow(item.key,cards);
      assert.ok(routed,item.name);
      assert.equal(target.selection,item.key);
      assert.equal(target.card.key,routed.flow.director);
    }else assert.equal(target.card.key,item.key);
    assert.equal(videoDraftRoute(target.selection,true).path,path,item.name+' 聊天草稿');
    assert.equal(videoDraftRoute(target.selection,false).path,videoEditorRoute(path,'direct'),item.name+' 制作草稿');
    const out=new URL(videoEditorRoute(path,'direct'),'http://localhost').searchParams;
    assert.equal(out.get('scene'),scene);
    assert.ok(isVideoEditorMode(out.get('mode')!));
    assert.equal(videoRouteState(out).resetDirector,false);
    assert.equal(videoEditorRoute(videoEditorRoute(path,'direct'),'director'),path);
  }
  assert.ok(!isVideoEditorMode('')&&!isVideoEditorMode('storyboard'));
  assert.equal(resolveDirectorRoute('missing-card',cards),undefined);
  for(const chat of [true,false]){
    const general=videoDraftRoute(undefined,chat);
    const state=videoRouteState(new URL(general.path,'http://localhost').searchParams);
    assert.equal(state.direct,!chat);
    assert.equal(state.resetDirector,false);
    assert.equal(resolveDirectorRoute(general.scene,cards)?.selection,'default-director');
  }
  const count=new Set();
  const gallery=new Set();
  for(const scene of ['turn-product','turn-store','turn-proof'] as const){
    const card=directorScenes[scene];
    const nav=render(StudioScenes,{active:card.cardKey,group:'',image:false,imageSkills:[],cards,retry:noop,go:noop,collapse:noop,error:''});
    assert.ok(nav.includes('自然流反转')&&nav.includes('收起场景栏'));
    assert.ok(nav.split('aria-current="page"')[1]?.split('</button>')[0].includes(card.name));
    for(const item of creative)assert.ok(nav.includes('<b>'+item.name+'</b>'),item.name);
    count.add((nav.match(/<b>/g)||[]).length);
    const motion=render(VideoStoryStart,{scene,name:card.name});
    assert.match(motion,/<video[^>]*video-creation-preview\.webm/);
    assert.ok(motion.includes('muted')&&motion.includes('loop')&&!motion.includes('controls='));
    gallery.add(motion);
    for(const duration of [15,30,89,90]){
      const html=render(DirectorConversationPanel,{runtime:{ready:true},conversationId:scene,prompt:'',setPrompt:noop,
        language:'中文',duration,sceneTask:scene,materials:null,hasMaterials:false,onExit:noop,
        production:{seconds:duration,pending:false,current:'test',segments:[15,15]},onSend:noop,onUse:noop});
      assert.equal((html.match(/<textarea/g)||[]).length,1);
      assert.ok(html.includes(card.name)&&html.includes('退出编导')&&html.includes('编导聊天输入'));
      assert.doesNotMatch(html,/套用案例|ca-director-film-plan|可制作当前时长的视频模型|立即生成视频|ca-director-start-brief|cb-trigger/);
    }
  }
  assert.equal(gallery.size,3);
  assert.equal(count.size,1);
  assert.ok(routes.size>=3);
  assert.equal([...count][0],routes.size);
  delete state.commerceDatabase;db.close();
  return [...count][0];
}
const workspace=readFileSync('src/commerce/components/commerce-agent/workspace.tsx','utf8');
assert.doesNotMatch(workspace,/scene-collapsed|ca-director-nav-collapsed|handoffCase/);
const production=workspace.slice(workspace.indexOf('<div className="ca-prompt-box"'),workspace.indexOf('<section className="ca-preview"'));
for(const marker of ['视频创作要求','超级编导','视频设置','modelSelect','立即生成视频'])assert.ok(production.includes(marker),marker);
assert.doesNotMatch(production,/kind="video" name=|<DirectorPanel/);
const enter=workspace.slice(workspace.indexOf('function openVideoDirector()'),workspace.indexOf('const openedTurn='));
assert.doesNotMatch(enter,/prompts\.video|setHelperPrompt\(|home-director-brief/);
assert.match(enter,/chooseDirector\(director\)/);
const exit=workspace.slice(workspace.indexOf('function exitDirector()'),workspace.indexOf('const savedEditorDraft='));
assert.ok(exit.includes("reflectVideoMode('direct')"));
assert.doesNotMatch(exit,/generate\(|setHelperConversationId\(|setHelperPrompt\(|setDirector\(|setPrompt\(|submit\(/);
console.log(JSON.stringify({passed:true,kind:'server-render and transition checks only',sidebarCards:renderViews(),panels:['model','video-settings','recent'],confirmedRoutes:'all rendered cards, both modes',directorViews:12,examples:3,suggestions:6,providerCalls:0}));
