import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defaultDirectorTextModel, createCardFromTemplate, checkAvatar, directorInstructionText } from '../src/commerce/shared/card-creation';
import { chooseOpening, directorWelcomeFields, selectedOpening } from '../src/commerce/shared/director-openings';
import { CommerceCardCenterPanel, NewCardForm } from '../src/components/admin/commerce-card-center-panel';

import { directorCardPath, resolveDirectorRoute, videoDraftRoute } from '../src/features/commerce-studio/scene-storyboards';
import { directorCatalog } from '../src/commerce/server/director-catalog';
import { commerceCardVersion } from '../src/commerce/server/configuration-platform';
import { commerceV2DirectorDefinition,publicCommerceV2DirectorCatalog } from '../src/commerce-v2/server/director-registry';
import { directorReferenceLayout } from '../src/commerce/shared/director-reference-layout';
import { directorThreadFor } from '../src/commerce/shared/video-director-mode';

async function main(){
  require.extensions['.css']=()=>{};
  const {StudioScenes}=require('../src/features/commerce-studio/scenes') as typeof import('../src/features/commerce-studio/scenes');
  const {DirectorWelcome}=require('../src/commerce/components/commerce-agent/video-story-start') as typeof import('../src/commerce/components/commerce-agent/video-story-start');
  const key='card-'+crypto.randomUUID(),op='director.'+key;
  const template={id:'template',executor_type:'director',display:{name:'原模板',icon:'old.jpg'},knowledge_document_ids:['private'],
    model_policy:{operationId:'director.source'},material_slots:[
      {id:'pic',mediaTypes:['image'],label:'图片',minCount:0,maxCount:6},
      {id:'audio',mediaTypes:['audio'],label:'声音',minCount:0,maxCount:2}],
    test_cases:[{status:'passed'}],prompt_version_id:'old'};
  const input={stableKey:key,name:'手工创建测试编导',category:'临时创作分组',description:'说明',icon:'/api/commerce/shared-media/'+crypto.randomUUID(),
    sortOrder:1,prompt:'独立私有指令',modelId:'model-b',chatGuide:'告诉我想拍什么',openingSuggestions:['按动作开场','定格开场','定格开场'],offerCharacter:true};
  const model={id:'base',displayName:'GPT-5',kind:'agent' as const,available:true,costPrice:0.02,publicPrice:0.04,verifiedAt:1000};
  const opus={...model,id:'new-opus',displayName:'GPT-6.2 Astra',directorProfile:'agent-gpt-6-2-astra',verifiedAt:null};
  const ranked=[model,{...model,id:'sonnet',displayName:'Claude Sonnet 5.5'},opus,
    {...model,id:'other',displayName:'Other 120'},{...opus,id:'wrong',directorProfile:null},
    {...opus,id:'offline',available:false},{...opus,id:'video',kind:'video' as const}];
  assert.equal(defaultDirectorTextModel(ranked)?.id,'new-opus');
  assert.equal(defaultDirectorTextModel(ranked.slice(3)),undefined);
  assert.equal(defaultDirectorTextModel([opus,opus]),undefined);
  const form=renderToStaticMarkup(createElement(NewCardForm,{
    rows:[{card:{id:1,stable_key:'default-director'},version:template,active:template,display:template.display,executorType:'director'}],
    token:'',busy:false,models:[...ranked,{id:'model-b',displayName:'文本乙',kind:'agent',costPrice:1,publicPrice:2,available:true},
     {id:'v',displayName:'视频甲',kind:'video',costPrice:1,publicPrice:2,available:true}],
    canEditPrompts:true,canManageModels:true,onCreated:async()=>{}
  }));
  for(const text of ['上传头像','系统提示词','导入 .md 文件','聊天引导语','快捷开场','文本乙','保存卡片草稿'])assert.ok(form.includes(text),text);
  assert.ok(!form.includes('视频甲'));
  assert.match(form,/<option[^>]*value="new-opus"[^>]*selected=""[^>]*>/);
  const old={...input,stableKey:'turn-product',sceneTask:'turn-product',name:'反转带货3.0',modelId:model.id};
  const savedOld={...old,stableKey:'used-card'};
  const overview={cards:[{id:'base',stable_key:'default-director'},{id:'old',stable_key:savedOld.stableKey}],
    cardVersions:[{...template,id:'base-v',card_id:'base',version:1},{...template,id:'old-v',card_id:'old',display:savedOld,version:1,prompt_version_id:'p'}],
    current:{manifest:{cardVersionIds:['base-v','old-v'],operationRouteIds:['r']}},
    prompts:[{id:'p',name:savedOld.name,prompt_key:'director.used-card',version:1,content:'已保存的专属提示词'}],
    models:ranked,routes:[{id:'r',operation_id:'director.used-card',primary_model_id:'base',version:1}],inheritedDirectors:[old]};
  for(const initialCardKey of [old.stableKey,savedOld.stableKey]){
    const html=renderToStaticMarkup(createElement(CommerceCardCenterPanel,{initialCardKey,token:'',data:overview,
      canManageCards:true,canEditPrompts:true,canManageModels:true,reload:async()=>{}}));
    for(const text of ['更换头像','菜单预览','对话模型',initialCardKey===old.stableKey?old.prompt:'已保存的专属提示词'])assert.ok(html.includes(text),text);
    assert.match(html,/<option[^>]*value="base"[^>]*selected=""[^>]*>/);
    assert.equal(html.split('data-testid="commerce-card-select-'+initialCardKey+'"').length-1,1);
    if(initialCardKey===old.stableKey){
      const saveButton=html.match(/<button[^>]*>保存卡片草稿<\/button>/)?.[0];
      assert.ok(saveButton&&!/\sdisabled(?:=""|[\s>])/.test(saveButton), 'the menu placeholder must allow saving the first draft');
      assert.ok(!html.includes('标识已存在，请编辑原卡或更换标识'));
    }
  }
  const adopt:Record<string,unknown>[]=[];
  await createCardFromTemplate(template,old,async(path,body)=>{adopt.push({path,...body});return {version:{id:'s'+adopt.length}}});
  assert.equal((adopt[0].card as Record<string,unknown>).adoptScene,old.sceneTask);
  assert.equal(adopt[1].promptKey,'director.turn-product');
  assert.equal(adopt[3].operationId,adopt[1].promptKey);
  assert.equal(adopt[3].primaryModelId,model.id);
  for(const type of ['image/jpeg','image/png','image/webp'])checkAvatar({type,size:18});
  for(const type of ['video/mp4','image/svg+xml','audio/wav'])assert.throws(()=>checkAvatar({type,size:3}));
  assert.throws(()=>checkAvatar({type:'image/jpeg',size:0}));
  assert.throws(()=>directorWelcomeFields({openingSuggestions:['x'.repeat(31)]}));
  assert.throws(()=>directorWelcomeFields({openingSuggestions:Array.from({length:7},(_,i)=>String(i))}));
  assert.throws(()=>directorWelcomeFields({chatGuide:'a'.repeat(161)}));
  const choices=directorWelcomeFields(input).openingSuggestions!;
  assert.equal(choices.length,2);
  assert.equal(chooseOpening(chooseOpening('手写原稿',choices[0],choices),choices[1],choices),'手写原稿\n开场方式：定格开场');
  assert.equal(selectedOpening('开场方式：定格开场'),undefined);
  assert.equal(directorInstructionText('独立原文'),'独立原文');
  const writes:Record<string,unknown>[]=[];
  const result=await createCardFromTemplate(template,input,async (path,body)=>{
    writes.push({path,...body});
    return {version:{id:'new-'+writes.length}};
  });
  assert.equal(result.issue,'');
  assert.deepEqual(writes.map(w=>w.path),['cards','prompts','cards','routes']);
  const card=writes[0].card as Record<string,unknown>;
  assert.equal(card.createOnly,true);
  assert.deepEqual(card.knowledgeDocumentIds,[]);assert.deepEqual(card.testCases,[]);
  assert.deepEqual(card.modelPolicy,{operationId:op});assert.equal(card.promptVersionId,'');
  assert.equal(template.material_slots.length,2);
  assert.equal(writes[1].promptKey,op);assert.equal(writes[1].content,input.prompt);
  assert.equal(writes[2].cardVersionId,'new-1');assert.equal(writes[2].promptVersionId,'new-2');
  assert.equal(writes[3].operationId,op);assert.equal(writes[3].modelKind,'agent');assert.equal(writes[3].primaryModelId,'model-b');
  const partial=await createCardFromTemplate(template,input,async path=>{if(path==='prompts')throw Error('拒绝');return {version:{id:'saved'}};});
  assert.ok(partial.issue.includes('保存独立提示词'));assert.equal(partial.version.id,'saved');
  const value=commerceCardVersion({id:'new-3',card_id:'id',version:2,executor_type:'director',status:'published',
    display:card.display,material_slots:card.materialSlots,prompt_version_id:'new-2'},key);
  const cache=(globalThis as unknown as {commerceConfigurationCache:{value:unknown;checkedAt:number}}).commerceConfigurationCache;
  const original=cache.value,checked=cache.checkedAt;
  try{
    cache.value={cards:[value],prompts:[{id:'new-2',promptKey:op,content:input.prompt,version:1,name:input.name}],
      routes:[{operationId:op,label:input.name,modelKind:'agent',version:1,primaryModelId:'model-b'}]};
    cache.checkedAt=Date.now();
    assert.equal(value.display.visibility,'members');
    assert.equal(directorCatalog().length,1);
    value.display.visibility='admins';
    assert.equal(directorCatalog().length,0);assert.equal(directorCatalog('admin').length,1);
    value.display.visibility='members';
    const cards=directorCatalog();
    assert.equal(cards[0].chatGuide,input.chatGuide);assert.deepEqual(cards[0].openingSuggestions,choices);
    assert.ok(directorReferenceLayout(cards[0]).offerActor);
    assert.equal(directorReferenceLayout(cards[0]).productMinimum,0);
    const html=renderToStaticMarkup(createElement(StudioScenes,{image:false,cards,active:key,group:'',imageSkills:[],
      collapse:()=>{},go:()=>{},retry:()=>{},error:''}));
    for(const text of [input.icon,input.name,input.category,'aria-current="page"'])assert.ok(html.includes(text),text);
    assert.ok(!html.includes(input.prompt));
    const welcome=renderToStaticMarkup(createElement(DirectorWelcome,{guide:cards[0].chatGuide,suggestions:cards[0].openingSuggestions,prompt:'',disabled:false,fill:()=>{}}));
    assert.ok(welcome.includes(input.chatGuide)&&welcome.includes('定格开场')&&!welcome.includes(input.prompt));
    for(const route of [directorCardPath(key),videoDraftRoute(key,false).path]){
      const scene=new URL(route,'http://localhost').searchParams.get('scene')!;
      assert.equal(resolveDirectorRoute(scene,cards)?.selection,key);
    }
    assert.notEqual(directorThreadFor('original',key,'old'),'old');
    const [member]=await publicCommerceV2DirectorCatalog();
    assert.equal('prompt' in member,false);assert.equal(member.configurationIssue,'');
    const definition=await commerceV2DirectorDefinition(key,member.registryVersion,member.promptVersion);
    assert.equal(definition.prompt,input.prompt);
    await assert.rejects(commerceV2DirectorDefinition(key,member.registryVersion,'stale'));
    console.log(JSON.stringify({adminForm:true,isolated:true,draftOnly:true,simulatedMemberCatalog:true,privatePrompt:true,paidCalls:0}));
  }finally{cache.value=original;cache.checkedAt=checked;}
}
main().catch(error=>{console.error(error);process.exitCode=1});
