import {assetDelivery} from '../../../../../../../../commerce/server/asset-delivery';
import {readCanvasShareMedia,assertCanvasShareMediaActive} from '../../../../../../../../commerce/server/canvas-sharing';
import {shareError,shareHeaders} from '../../../../../../../../commerce/server/canvas-share-http';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{token:string;assetRef:string}>}){
 try{
  const {token,assetRef}=await params;
  const media=await readCanvasShareMedia(token,assetRef);
  assertCanvasShareMediaActive(token,assetRef);
  return assetDelivery(request,media,shareHeaders);
 }catch(e){return shareError(e);}
}
export async function HEAD(request:Request,context:{params:Promise<{token:string;assetRef:string}>}){const response=await GET(request,context);return new Response(null,{status:response.status,headers:response.headers});}
