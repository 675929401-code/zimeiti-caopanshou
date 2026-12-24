import assert from 'node:assert/strict';
import {checkTrialIssues,localDirectorSelection} from '@/commerce/server/local-director-trial';
import type {CommerceReleaseManifest} from '@/commerce/shared/configuration-types';
import type {CardDirectoryLayout} from '@/commerce/shared/card-directory';

const current:CommerceReleaseManifest={schema:'commerce-config/v1',cardVersionIds:['live'],
  promptVersionIds:[],operationRouteIds:['r0'],knowledgeDocumentIds:[],defaultModels:{}};
const layout:CardDirectoryLayout={revision:8,groups:[],listings:{},plannedRoutes:{demo:'next'}};
const catalog={
  cards:[{id:'k',stable_key:'demo'}],cardVersions:[{id:'live',card_id:'k',executor_type:'director',
    display:{visibility:'members'},model_policy:{operationId:'director.demo'}}],
  prompts:[],knowledge:[],routes:[{id:'next',operation_id:'director.demo',model_kind:'agent',status:'draft',
    primary_model_id:'m',user_selectable:false,fallback_model_ids:[] as string[]}]
};
const choose=(value=structuredClone(catalog))=>localDirectorSelection(layout,current,value,'m');
assert.deepEqual(choose(),{operationRouteIds:['next'],promptVersionIds:[],knowledgeDocumentIds:[],cardVersionIds:[]});
for(const patch of [{operation_id:'image.demo'},{status:'disabled'},{model_kind:'video'},
  {user_selectable:true},{primary_model_id:'unknown'},{fallback_model_ids:['other']}]) {
  const value=structuredClone(catalog);
  Object.assign(value.routes[0],patch);
  assert.throws(()=>choose(value));
}
const hidden=structuredClone(catalog);
hidden.cardVersions[0].display.visibility='admins';
assert.throws(()=>choose(hidden));
const wrongCard={...layout,listings:{x:{versionId:'missing',routeId:'next'}}};
assert.throws(()=>localDirectorSelection(wrongCard,current,catalog,'m'));
assert.throws(()=>localDirectorSelection(layout,{...current,operationRouteIds:['next']},catalog,'m'));
checkTrialIssues(['existing'],['existing','quality'],new Set(['quality']));
assert.throws(()=>checkTrialIssues(['existing'],['existing','quality','price'],new Set(['quality'])));
assert.throws(()=>checkTrialIssues([],['other card'],new Set(['quality'])));
console.log('PASS local director trial: selected member routes only, no extra models, no new technical blockers');
