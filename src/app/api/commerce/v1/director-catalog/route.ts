import {memberDirectorDirectory} from '../../../../../commerce/server/card-directory';
import {primePublishedCommerceConfiguration} from '../../../../../commerce/server/configuration-platform';
import {json,errorResponse} from '../../../../../commerce/server/http';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(){try{
 // The baseline director cards remain useful for drafting when no shared
 // release is current. Quote and dispatch routes keep their fail-closed gates.
 await primePublishedCommerceConfiguration({required:false,verifyCurrent:true});
 return json({directors:await memberDirectorDirectory()});
}catch(e){return errorResponse(e);}}
