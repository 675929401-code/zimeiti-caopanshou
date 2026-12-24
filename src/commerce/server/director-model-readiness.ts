import type {Model} from './models';
import {curatedMainCatalogExecutionReadiness,isCuratedConfigurationSelectable} from './commerce-curated-model-profiles';

// Use the same main-site identity and price snapshot for the picker, activation and quote.
export function directorModelReadiness(model:Model) {
  const execution=curatedMainCatalogExecutionReadiness(model);
  if(!execution.ready)return execution;
  if(model.kind!=='agent'||model.enabled===false||!isCuratedConfigurationSelectable('agent',model.id,model))
    return {...execution,ready:false,reason:'尚未接入编导对话'};
  const rate=model.directorPricing;
  if(model.billingUnit!=='token'||!rate||rate.publicModelId!==model.id||
     rate.internalModelId!==model.internalModelId||!rate.priceSnapshot||
     rate.priceSnapshot.publicModelId!==model.id||rate.priceSnapshot.internalModelId!==rate.internalModelId)
    return {...execution,ready:false,reason:'主站对话计价未就绪'};
  return {...execution,reason:'按主站用量计费'};
}
