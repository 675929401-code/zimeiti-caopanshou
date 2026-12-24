import type { MaterialReference } from '@/commerce/components/commerce-agent/material-recovery';
import type { ImageReferenceDocument } from '@/commerce/shared/image-reference-mentions';
import { reconcileImageReferenceDocument } from '@/commerce/shared/image-reference-mentions';

type HomeDraft = {
  creationId?:string;
  mode: 'agent'|'image'|'video';
  document: ImageReferenceDocument;
  materials: MaterialReference[];
  skill?: {id:string;name:string;description:string;expertId?:string} | null;
};

// The local creation id cannot authorize a job. No tokens, files, signed links or executable instructions.
export async function homeSessionKey(owner:string) {
  const token=localStorage.getItem('auth_token')?.trim();
  if(!token||!owner)throw Error('登录已失效');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return owner+':home-input:v1:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}

export function parseHomeDraft(raw:string):HomeDraft {
  const item=JSON.parse(raw) as HomeDraft;
  if(!item||item.creationId!==undefined&&(typeof item.creationId!=='string'||!/^[0-9a-f-]{36}$/i.test(item.creationId))||!['agent','image','video'].includes(item.mode)||!Array.isArray(item.materials)||item.materials.length>12||
     item.materials.some(r=>!r||![r.id,r.name,r.type,r.slot].every(v=>typeof v==='string')||
       (r.serverId!==undefined&&typeof r.serverId!=='string'))||
     (item.skill&&(!item.skill.id||typeof item.skill.id!=='string'||typeof item.skill.name!=='string'))||
     typeof item.document?.text!=='string'||item.document.text.length>10000)throw Error('首页草稿格式无效');
  // Validate shape before attempting to recover any references. The live editor
  // binds mention identities to the verified owner’s local or server assets.
  reconcileImageReferenceDocument(item.document,[],['reference']);
  return item;
}

export function saveHomeDraft(key:string,draft:HomeDraft){
  if(!key)return;
  if(!draft.document.text&&!draft.materials.length&&!draft.skill){
    sessionStorage.removeItem(key);return;
  }
  const skill=draft.skill?{id:draft.skill.id,name:draft.skill.name,description:'',...(typeof draft.skill.expertId==='string'?{expertId:draft.skill.expertId}:{})}:null;
  sessionStorage.setItem(key,JSON.stringify({...draft,skill}));
}
