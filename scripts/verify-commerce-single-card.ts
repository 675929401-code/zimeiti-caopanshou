import assert from 'node:assert/strict';
import {singleDirectorSelection} from '../src/commerce/server/single-director-selection';
import type {CommerceReleaseManifest} from '../src/commerce/shared/configuration-types';
const manifest:CommerceReleaseManifest={schema:'commerce-config/v1',cardVersionIds:['live','other'],
 promptVersionIds:['p1','p-other'],knowledgeDocumentIds:[],operationRouteIds:['r1','r-other'],defaultModels:{}};
const old={id:'live',card_id:'one',executor_type:'director',display:{visibility:'members'},model_policy:{operationId:'director.one'},prompt_version_id:'p1',knowledge_document_ids:[],status:'published'};
const draft={...old,id:'next',prompt_version_id:'p2',validation_result:{contractTestsPassed:true},status:'pending_validation'};
const route={id:'r1',operation_id:'director.one',primary_model_id:'current',model_kind:'agent',user_selectable:false,fallback_model_ids:[]};
const other={...old,id:'other',card_id:'two',model_policy:{operationId:'director.two'},prompt_version_id:'p-other'};
const catalog={cards:[{id:'one',stable_key:'one'},{id:'two',stable_key:'two'}],cardVersions:[old,draft,other],
 prompts:[{id:'p1',prompt_key:'director.one',content:'previous',status:'published'},{id:'p2',prompt_key:'director.one',content:'next',status:'draft'}],
 routes:[route,{...route,id:'r2',status:'draft'},{...route,id:'r-other',operation_id:'director.two'}]};
const target={cardKey:'one',cardVersionId:'next',routeId:'r1'};
const checked=(input:Record<string,unknown>={},data:Parameters<typeof singleDirectorSelection>[1]=catalog)=>singleDirectorSelection(manifest,data,{...target,...input},'current');
assert.deepEqual(checked(),{cardVersionIds:['next'],promptVersionIds:['p2'],operationRouteIds:[],knowledgeDocumentIds:[]});
assert.deepEqual(checked({routeId:'r2',cardVersionId:'live'}),{operationRouteIds:['r2'],cardVersionIds:[],promptVersionIds:[],knowledgeDocumentIds:[]});
assert.deepEqual(checked({routeId:'r2'}).operationRouteIds,['r2']);
for(const input of [{cardKey:'default-director'},{cardKey:'two'},{cardVersionId:'other'},{routeId:'r-other'},{cardVersionId:'live'}])
  assert.throws(()=>checked(input));
for(const patch of [{display:{visibility:'admins'}},{validation_result:{}},{knowledge_document_ids:['unrelated']},{prompt_version_id:'p-other'},{model_policy:{operationId:'director.two'}}])
  assert.throws(()=>checked({},{...catalog,cardVersions:[old,{...draft,...patch},other]}));
assert.throws(()=>checked({},{...catalog,cardVersions:[old,draft,{...other,prompt_version_id:'p1'}]}));
assert.throws(()=>checked({},{...catalog,routes:[{...route,fallback_model_ids:['sibling']}]}));
assert.throws(()=>singleDirectorSelection(manifest,catalog,target,'different'));
console.log('PASS 单卡范围、仅模型、提示词联动、跨卡隔离、可见性、合同、知识、计费模型与重复操作');
