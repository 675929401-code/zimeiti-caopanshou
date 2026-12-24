import {after} from 'next/server';
import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '../../../../commerce/server/main-account-access';
import {edits,createClipBatch,createEdit,runEdit} from '../../../../commerce/server/media-tools';
import {json,errorResponse} from '../../../../commerce/server/http';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=300;
export async function GET(request:Request){try{const user=requireIdentity(request);return json({jobs:edits(user.id).map(({owner,...j})=>j)});}catch(e){return errorResponse(e);}}
export async function POST(request:Request){try{sameOrigin(request);const user=requireIdentity(request);await authorizeCurrentCommerceIdentity(user);const body=await request.json();
 if(body?.action==='export-clips'){
  const jobs=createClipBatch(user.id,body);
  after(async()=>{for(const job of jobs)await runEdit(job.id,user.id);});
  return json({jobs:jobs.map(({owner,...job})=>job)},202);
 }
 const value=createEdit(user.id,body);after(()=>runEdit(value.id,user.id));const {owner,...job}=value;return json({job},202);}catch(e){return errorResponse(e);}}
