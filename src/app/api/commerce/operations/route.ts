import {operations} from '../../../../commerce/server/operation-routing';
import {directorCatalog} from '../../../../commerce/server/director-catalog';
import {primePublishedCommerceConfiguration} from '../../../../commerce/server/configuration-platform';
import {json} from '../../../../commerce/server/http';
export const dynamic='force-dynamic';
export async function GET(){
 await primePublishedCommerceConfiguration({required:process.env.SHARED_CONFIGURATION_ENABLED==='1'});
 const memberDirectors=new Set(directorCatalog().map(card=>'director.'+card.key));
 const visible=operations().filter(operation=>!operation.id.startsWith('director.')||memberDirectors.has(operation.id));
 return json({operations:visible.map(({modelId:_,promptId:__,fallbackModelIds:___,capabilityRequirements:____,...operation})=>operation)});
}
