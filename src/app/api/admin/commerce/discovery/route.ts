import {NextRequest,NextResponse} from 'next/server';
import {requireCommerceAdmin} from '@/lib/commerce-admin-auth';
import {discoveryDisplayOverview,discoveryDisplayDetail,updateDiscoveryDisplay} from '@/commerce/server/discovery-admin';
import {InvalidPlacement,DisplayConflict} from '@/commerce/server/discovery-display';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(error:unknown){
 if(error instanceof DisplayConflict)return respond({error:error.message},409);
 if(error instanceof InvalidPlacement)return respond({error:error.message},400);
 return respond({error:'无法核对案例目录，请重新读取。'},503);
}
export async function GET(request:NextRequest){
 const auth=await requireCommerceAdmin(request,{
   requiredPermissions:['agents.view','prompts.view','models.view'],stepUpPermissions:['agents.view','prompts.view'],operation:'commerce_discovery_view'
 });
 if('response' in auth)return auth.response;
 try{
   const params=request.nextUrl.searchParams;
   return params.has('id')?respond(await discoveryDisplayDetail(params.get('id')!,params.get('revision')||'')):
     respond(await discoveryDisplayOverview());
 }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
 const auth=await requireCommerceAdmin(request,{mutation:true,
   requiredPermissions:['agents.view','prompts.view','models.view','agents.manage'],
   stepUpPermissions:['agents.manage','prompts.view'],operation:'commerce_discovery_manage'
 });
 if('response' in auth)return auth.response;
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return respond({error:'请使用有效展示设置。'},415);
 try{
   await updateDiscoveryDisplay(String(auth.actor.userId||''),await request.json().catch(()=>null));
   return respond({ok:true});
 }catch(error){return failure(error);}
}
