import assert from 'node:assert/strict';
import { toPublicModelId } from '../src/lib/public-model-dto';
import { resolveCommerceModelBindings } from '../src/commerce/server/commerce-model-replacements';
import { orderedModelCandidateIds, selectPrequoteModel, assertFrozenPrequoteSelection } from '../src/commerce/server/prequote-model-selection';
import type { PublishedCommerceConfiguration } from '../src/commerce/shared/configuration-types';
import type { Model } from '../src/commerce/server/models';

async function check() {
  const previous = 'pending-cover-model-1789087566193-f4a5f4f1190f';
  const imageId = 'gemini-3-1-flash-image-chA';
  const old = toPublicModelId('cover',previous), next = toPublicModelId('cover',imageId);
  const video = toPublicModelId('video','magi-2-ssa'), fresh = toPublicModelId('video','secure-skill-dec11-g74-magi-2');
  const common = {id:'route', version:1, label:'', capabilityRequirements:{}, status:'published' as const};
  const config: PublishedCommerceConfiguration = {
    releaseId:'r', releaseVersion:1, manifestSha256:'valid', publishedAt:'', validationMode:'full', paidJobsReady:true,
    cards:[], prompts:[], knowledge:[], defaultModels:{image:old, video:'video-default'},
    routes:[
      {...common, operationId:'image.script-storyboard', modelKind:'image', primaryModelId:old, fallbackModelIds:[], userSelectable:false},
      {...common, operationId:'image.default', modelKind:'image', primaryModelId:next, fallbackModelIds:[old], userSelectable:true},
      {...common, operationId:'video.generate', modelKind:'video', primaryModelId:'primary', fallbackModelIds:[video,'other'], userSelectable:true},
      {...common, operationId:'depth-video-clone.generate', modelKind:'video', primaryModelId:video, fallbackModelIds:[video], userSelectable:true},
    ],
  };
  const before = JSON.stringify(config);
  const identities = (table:string, [id,target]:string[]) => [
    {id,provider:'retired_configuration',model_name:'',is_hidden:true,is_active:false},
    {id:target,provider:table==='cover_models'?'secure_skill_images':'secure_skill_video',
      model_name:table==='cover_models'?'nano-banana-2':'magi-2',is_hidden:false,is_active:true},
  ];
  const effective = await resolveCommerceModelBindings(config,async (t,ids)=>identities(t,ids));
  assert.equal(JSON.stringify(config),before);
  assert.equal(effective.defaultModels.image,next);
  assert.equal(effective.routes[0].primaryModelId,next);
  assert.deepEqual(effective.routes[1].fallbackModelIds,[]);
  assert.equal(effective.routes[2].primaryModelId,'primary');
  assert.deepEqual(effective.routes[2].fallbackModelIds,[fresh,'other']);
  assert.deepEqual(effective.routes[3],config.routes[3]);
  for (const patch of [{is_active:false},{is_hidden:true},{provider:'other'},{model_name:'other'}]) {
    const projected = await resolveCommerceModelBindings(config, async (t,ids)=>{
      const [a,b]=identities(t,ids); return [a,{...b,...patch}];
    });
    assert.equal(projected,config);
  }
  assert.equal(await resolveCommerceModelBindings(config,async()=>[]),config);
  assert.equal(await resolveCommerceModelBindings(config,async (t,ids)=>{
    const [a,b]=identities(t,ids);return [{...a,provider:'active'},b];
  }),config);
  const model:Model = {kind:'image', id:next, internalModelId:imageId, modelName:'nano-banana-2', provider:'secure_skill_images',
    displayName:'Nano Banana 2', configHash:'a'.repeat(64), source:'main',billingUnit:'per_use',publicPrice:1,costPrice:0.5,
    capabilities:{available:true,executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,maxReferenceImages:9}};
  const route = {kind:'image' as const,id:effective.routes[0].operationId,revision:1,modelId:effective.routes[0].primaryModelId,selection:'operation-default' as const};
  const {snapshot}=selectPrequoteModel(route,[model],{requireCuratedMainCatalog:true});
  assert.equal(snapshot.selectedModelId,next);
  assertFrozenPrequoteSelection(snapshot,route,model);
  assert.throws(()=>assertFrozenPrequoteSelection(snapshot,{...route,modelId:old},model));
  assert.throws(()=>assertFrozenPrequoteSelection(snapshot,route,{...model,configHash:'b'.repeat(64)}));
  assert.throws(()=>selectPrequoteModel(route,[{...model,costPrice:null}]));
  assert.deepEqual(orderedModelCandidateIds({userSelectable:true,requestedModelId:old,primaryModelId:next}).candidateIds,[old]);
  assert.throws(()=>orderedModelCandidateIds({userSelectable:false,requestedModelId:next,primaryModelId:next}));
  console.log('PASS retired channels, locked choices, separate depth route, price and frozen quote checks');
}
void check();
