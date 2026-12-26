import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {NextRequest} from 'next/server';
import {localSuperAdmin} from './local-admin-engineering';
import {LOCAL_ENGINEERING_MINUTES} from '@/lib/admin-step-up-contract';
import {getSupabaseAdminClient} from '@/storage/database/supabase-client';
import {getTokenFromHeaders} from '@/lib/auth';
import type {AdminAccessSnapshot} from './admin-governance-authority';

// A verified super administrator can continue local card maintenance after the
// short global unlock ends. The secondary ticket cannot be used as a global unlock.
export const CARD_EDIT_COOKIE='zimeiti_card_edit';
export const CARD_EDIT_SECONDS=LOCAL_ENGINEERING_MINUTES*60;
const paths=new Set(['/api/admin/commerce','/api/admin/commerce/cards','/api/admin/commerce/media','/api/admin/commerce/prompts','/api/admin/commerce/routes']);
const permissions=new Set(['agents.view','agents.manage','models.view','models.manage','prompts.view','prompts.edit']);
export function cardEditScope(path:string,permission:string){
  return paths.has(path)&&permissions.has(permission);
}
export const localCardEditor = localSuperAdmin;
export function cardEditProof(sessionId:string,hash:string,login:string){
  return sessionId+'.'+createHmac('sha256',hash).update('card-edit:v1:'+sessionId+':'+login).digest('hex');
}
export async function readCardEditExpiry(request:NextRequest,actor:string,access:AdminAccessSnapshot,permission:string){
  const proof=request.cookies.get(CARD_EDIT_COOKIE)?.value;
  const login=getTokenFromHeaders(request.headers);
  if(!login||!proof||!/^([a-f0-9-]{36})\.[a-f0-9]{64}$/.test(proof)||!localCardEditor(request,access)||!permissions.has(permission)||!access.permissionKeys.includes(permission))return null;
  const [sessionId]=proof.split('.');
  try{
    const {data,error}=await getSupabaseAdminClient().from('admin_step_up_sessions')
      .select('actor_id,profile_revision,token_hash,scope_keys,created_at,revoked_at').eq('id',sessionId).eq('actor_id',actor).maybeSingle();
    if(error||!data||data.actor_id!==actor||data.revoked_at||data.profile_revision!==access.revision||
      !Array.isArray(data.scope_keys)||!data.scope_keys.includes(permission))return null;
    const until=Date.parse(data.created_at)+CARD_EDIT_SECONDS*1000;
    if(!Number.isFinite(until)||until<=Date.now()||!timingSafeEqual(Buffer.from(proof),Buffer.from(cardEditProof(sessionId,data.token_hash,login))))return null;
    return new Date(until).toISOString();
  }catch{return null;}
}
