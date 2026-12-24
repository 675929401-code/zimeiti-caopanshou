import assert from 'node:assert/strict';
import {toPublicModelId} from '../src/lib/public-model-dto';
import {resolveLlmProviderBinding} from '../src/lib/llm-provider-contract';
import {resolveImageProviderContract} from '../src/lib/image-provider-contract';
import {
  classifyCommerceCuratedModel, curatedMainCatalogExecutionReadiness,
  independentCommerceChannels, isCuratedConfigurationSelectable, isCuratedRouteCandidate, matchesCuratedPoolIdentity,
} from '../src/commerce/server/commerce-curated-model-profiles';
import {
  assertFrozenPrequoteSelection, orderedModelCandidateIds, selectPrequoteModel,
} from '../src/commerce/server/prequote-model-selection';
import type {Model} from '../src/commerce/server/models';

function row(id:string,provider:string,kind:'agent'|'image'='image'):Model {
  return {
    kind,source:'main',id:toPublicModelId(kind==='image'?'cover':'llm',id),internalModelId:id,provider,
    displayName:kind==='image'?'Seedream 5.5':'Claude Sonnet 4.6',
    modelName:kind==='image'?'doubao-seedream-5-5-261028':'claude-sonnet-4-6',
    enabled:true,billingUnit:'per_use',costPrice:0.16,publicPrice:0.3,configHash:'a'.repeat(64),
    capabilities:{executionSupported:true,credentialsConfigured:true,endpointConfigured:true,protocolConfigured:true,available:true},
  };
}

const primary=row('pending-cover-model-7066e4fb-d986-4d6d-a173-3a7e94c34abc','lconai');
const relay=row('new-relay','lconai');
const direct=row('new-official','volcengine');
const chat=row('new-chat','anthropic','agent');
const items=[primary,relay,direct];
const picker=independentCommerceChannels([...items,relay]);
assert.equal(picker.length,3);
assert.equal(new Set(picker.map(item=>item.displayName)).size,3);
assert.deepEqual(independentCommerceChannels([...items].reverse()).reverse(),picker);
assert.equal(independentCommerceChannels([chat])[0].displayName,chat.displayName);
assert.equal(classifyCommerceCuratedModel({...primary,provider:'volcengine'}),null);
assert.equal(classifyCommerceCuratedModel({...direct,provider:'retired_configuration'}),null);
assert.equal(classifyCommerceCuratedModel({...direct,source:'custom'}),null);
assert.equal(classifyCommerceCuratedModel({...direct,provider:''}),null);
assert.equal(classifyCommerceCuratedModel({...direct,id:relay.id}),null);
assert.equal(classifyCommerceCuratedModel({...direct,id:direct.internalModelId!}),null);
assert.equal(classifyCommerceCuratedModel({...direct,modelName:'doubao-seedream-5-5-unverified'}),null);
assert.equal(classifyCommerceCuratedModel({...direct,modelName:'gemini-3.1-flash-image'}),null);
assert.equal(classifyCommerceCuratedModel({...direct,modelName:'gpt-image-2.5-flare'}),null);
assert.equal(classifyCommerceCuratedModel({...chat,modelName:'gpt-6.2-astra'}),null);
assert.equal(classifyCommerceCuratedModel({...chat,modelName:'doubao-seed'}),null);
assert.equal(isCuratedConfigurationSelectable('image',direct.id),false);
assert.equal(isCuratedRouteCandidate('image',direct.internalModelId!),false);
assert.equal(isCuratedRouteCandidate('image','pending-cover-model-1789125219296-147da9a502d5'),false);
assert.equal(matchesCuratedPoolIdentity('image',direct.id,{id:relay.internalModelId,provider:relay.provider,model_name:relay.modelName}),false);
for(const model of [...items,chat]){
  assert.equal(classifyCommerceCuratedModel(model),model.kind==='image'?'image-seedream-5-5':'agent-claude-sonnet-4-6');
  assert.equal(curatedMainCatalogExecutionReadiness(model).ready,true);
  assert.equal(isCuratedRouteCandidate(model.kind,model.id),true);
  assert.equal(isCuratedConfigurationSelectable(model.kind,model.id,model),true);
  assert.equal(matchesCuratedPoolIdentity(model.kind==='image'?'image':'agent',model.id,{
    id:model.internalModelId,model_name:model.modelName,provider:model.kind==='agent'?null:model.provider,channel:model.provider,
  }),true);
  const route={
    kind:model.kind,id:model.kind==='image'?'image.default':'agent.chat',revision:1,modelId:model.id,
    ...orderedModelCandidateIds({requestedModelId:model.id,userSelectable:true,primaryModelId:primary.id}),
  };
  const selection=selectPrequoteModel(route,[...items,chat],{requireCuratedMainCatalog:true});
  assert.equal(selection.model.id,model.id);
  assert.equal(selection.snapshot.fallbackUsed,false);
  assert.doesNotThrow(()=>assertFrozenPrequoteSelection(selection.snapshot,route,model));
  assert.throws(()=>assertFrozenPrequoteSelection(selection.snapshot,route,{...model,configHash:'b'.repeat(64)}));
  assert.throws(()=>assertFrozenPrequoteSelection(selection.snapshot,route,model===primary?relay:primary));
}
const choose=(model:Model)=>selectPrequoteModel(
  {id:'image.default',kind:'image',revision:1,selection:'user-selection',modelId:model.id},
  [primary,model],{requireCuratedMainCatalog:true},
);
for(const key of ['available','catalogVisible','priceReady','protocolBindingReady','executionSupported','credentialsConfigured','endpointConfigured','protocolConfigured']){
  assert.throws(()=>choose({...direct,capabilities:{...direct.capabilities,[key]:false}}),key);
}
for(const patch of [{enabled:false},{costPrice:null},{publicPrice:0},{publicPrice:0.01},{configHash:''}]){
  assert.throws(()=>choose({...direct,...patch}));
}
assert.throws(()=>orderedModelCandidateIds({userSelectable:false,requestedModelId:relay.id,primaryModelId:primary.id}));
assert.throws(()=>resolveLlmProviderBinding({provider:'relay',protocol_type:'unknown'}));
assert.throws(()=>resolveImageProviderContract({provider:'volcengine',api_protocol_config:{}}));
for(const protocol of ['openai_image','volcengine_images']){
  const contract=resolveImageProviderContract({provider:direct.provider,api_protocol_config:{protocol},supports_image_input:true});
  assert.equal(contract.requestProtocol,'images_generations');
  assert.equal(contract.referenceTransport,'generations_url_array');
}
console.log(JSON.stringify({suite:'commerce-main-pool-channels',imageChannels:items.length,chatChannels:1,providerCalls:0,dbWrites:0}));
