import {restoreFactSheet,type FactSheet} from '@/commerce/shared/product-facts';
import {FACTS_ONLY, VIDEO_SOUND_REFERENCE} from '@/commerce/shared/chat-materials';
import type { MaterialReference } from './material-recovery';

type Target = 'agent' | 'image' | 'video';
type Entry = Target | 'home' | 'reply';
export type RoleVersions = {releaseVersion?:number;cardVersion?:number;promptVersion?:number;routeVersion?:number};
export type CreationTask = {
  id:string;
  owner:string;
  revision:number;
  revisionId?:string;
  facts?:FactSheet;
  keepVideoModel?:boolean;
  origin:Entry;
  goal:string;
  scene?:string;
  skill?:string;
  chatSkill?:string;
  chatSkillVersion?:string;
  thread?:string;
  chatCheckpoint?:string;
  sourceJob?:string;
  versions?:RoleVersions;
  // The task keeps references which this particular tool must never receive.
  sources:MaterialReference[];
  shown:string[];
};
type Reference = {id:string;slot:string;instanceId?:string};
type ReplyJob = {
  id:string;
  input:{kind:string;conversationId?:string;prompt:string;skillId?:string;references?:Reference[]};
  configuration?:RoleVersions;
};
const versionFields = ['releaseVersion','cardVersion','promptVersion','routeVersion'] as const;
function publicVersions(value?:RoleVersions){
  const versions:RoleVersions={};
  for(const name of versionFields)if(Number.isSafeInteger(value?.[name])&&Number(value?.[name])>=0)versions[name]=value?.[name];
  return Object.keys(versions).length?versions:undefined;
}
export function materialRecord({id,name,type,slot,serverId,partnerId}:MaterialReference):MaterialReference {
  return {id,name,type,slot,serverId,...(partnerId?{partnerId}:{})};
}
function validRecords(refs:MaterialReference[]){
  return Array.isArray(refs)&&refs.length<=15&&refs.every(m=>m&&typeof m.id==='string'&&!!m.id&&
    typeof m.name==='string'&&typeof m.type==='string'&&typeof m.slot==='string'&&
    (m.partnerId===undefined||typeof m.partnerId==='string'&&!!m.partnerId)&&(m.serverId===undefined||typeof m.serverId==='string'&&!!m.serverId))&&new Set(refs.map(r=>r.id)).size===refs.length;
}
export function readCreationTask(value:CreationTask|undefined,owner:string):CreationTask|undefined{
  if(!value)return;
  if(!owner||value.owner!==owner||typeof value.id!=='string'||!value.id||
    !Number.isSafeInteger(value.revision)||value.revision<0||typeof value.goal!=='string'||
    !['home','agent','reply','image','video'].includes(value.origin)||!validRecords(value.sources)||
    !Array.isArray(value.shown)||value.shown.some(id=>!value.sources.some(m=>m.id===id))||
    [value.scene,value.thread,value.skill,value.sourceJob,value.chatCheckpoint,value.chatSkill,value.chatSkillVersion,value.revisionId].some(v=>v!==undefined&&typeof v!=='string'))
    throw Error('创作记录与当前账号或素材不匹配，请重新打开原任务');
  const {id,revision,revisionId,goal,origin,scene,thread,skill,sourceJob,chatCheckpoint,chatSkill,chatSkillVersion}=value;
  return {id,owner,revision,revisionId,origin,goal,scene,thread,skill,sourceJob,chatCheckpoint,chatSkill,chatSkillVersion,
    ...(value.keepVideoModel===true?{keepVideoModel:true}:{}),
    facts:restoreFactSheet(value.facts),versions:publicVersions(value.versions),sources:value.sources.map(materialRecord),shown:[...value.shown]};
}
export function beginCreation(owner:string,origin:Entry,goal:string,info:{
  scene?:string;skill?:string;thread?:string;sourceJob?:string;versions?:RoleVersions;id?:string
}={}):CreationTask{
  return {id:info.id||crypto.randomUUID(),owner,origin,goal,revision:0,scene:info.scene,skill:info.skill,
    thread:info.thread,sourceJob:info.sourceJob,versions:publicVersions(info.versions),sources:[],shown:[]};
}
export function chatCheckpoint(prompt:string,refs:MaterialReference[]){
  return JSON.stringify([prompt,refs.map(v=>[v.id,v.serverId,v.slot])]);
}

// Compare the matching message AND its job. A stale list, another turn or
// an old message without a job cannot grant permission to reuse attachments.
export function replyRecords(job:ReplyJob|undefined,thread:string,jobId:string|undefined,ids:string[]){
  if(!job||!jobId||job.id!==jobId||job.input.kind!=='agent'||job.input.conversationId!==thread){
    if(ids.length)throw Error('无法核实这条回复的素材用途，请回到原对话重新选取素材');
    return [];
  }
  const refs=job.input.references||[];
  if(refs.length!==ids.length||refs.some((v,i)=>v.id!==ids[i]))throw Error('回复与原素材顺序不一致，请重新选取素材');
  return refs.map((v,i)=>({id:v.instanceId||crypto.randomUUID(),serverId:v.id,name:'素材 '+(i+1),type:'',slot:v.slot}));
}

// Update only the visible projection. A deletion in the editor removes that
// exact instance. Hidden sources keep their original positions and purposes.
export function reviseCreation(task:CreationTask,kind:Entry,visible:MaterialReference[]){
  if(!validRecords(visible))throw Error('素材编号重复或数量超出限制，请核对后重试');
  const oldById=new Map(task.sources.map(m=>[m.id,m]));
  const revised=visible.map(materialRecord).map(m=>{
    const old=oldById.get(m.id);
    if(old&&(old.serverId&&old.serverId!==m.serverId||old.type!==m.type||!task.shown.includes(m.id)))
      throw Error('原素材身份发生变化，请重新选择');
    if(m.slot===FACTS_ONLY&&!m.type.startsWith('image/')||m.slot===VIDEO_SOUND_REFERENCE&&!m.type.startsWith('audio/'))
      throw Error('素材类型与用途不匹配');
    if(kind==='image'&&old?.slot==='character')return {...m,slot:'character'};
    if(kind==='video'&&m.type.startsWith('audio/')&&m.slot==='sound')return {...m,slot:VIDEO_SOUND_REFERENCE};
    if(kind==='home'&&m.type.startsWith('audio/'))return {...m,slot:'reference'};
    return m;
  });
  const retained=new Set(revised.map(m=>m.id));
  const sources:MaterialReference[]=[];
  let cursor=0;
  for(const original of task.sources){
    if(!task.shown.includes(original.id))sources.push(original);
    else if(retained.has(original.id))sources.push(revised[cursor++]);
  }
  sources.push(...revised.slice(cursor));
  if(!validRecords(sources))throw Error('连同留在对话中的素材最多 15 份，请减少素材');
  return {...task,sources,shown:visible.map(m=>m.id)};
}

// Protect screenshot aliases even when the same bytes were uploaded twice.
// Only compare verified digests or the bytes in the owner's local media store.
export async function assertDistinctImages(items:(MaterialReference&{blob?:Blob;sha256?:string})[]){
  const pictures=items.filter(m=>m.type.startsWith('image/'));
  if(!pictures.some(m=>m.slot===FACTS_ONLY)||!pictures.some(m=>m.slot!==FACTS_ONLY))return;
  const byHash=new Map<string,boolean>();
  for(const item of pictures){
    let hash=item.sha256?.toLowerCase();
    if(!hash&&item.blob){
      const digest=await crypto.subtle.digest('SHA-256',await item.blob.arrayBuffer());
      hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    }
    if(!hash||!/^[0-9a-f]{64}$/.test(hash))throw Error('无法核实参数截图，请重新选择原素材');
    const readOnly=item.slot===FACTS_ONLY;
    if(byHash.has(hash)&&byHash.get(hash)!==readOnly)
      throw Error('同一张图片同时用于只读参数和制作，请统一用途或移除重复图片');
    byHash.set(hash,readOnly);
  }
}

export function projectCreation(task:CreationTask,kind:Target){
  const privateAssets=new Set(task.sources.filter(m=>m.slot===FACTS_ONLY&&m.serverId).map(m=>m.serverId));
  const materials:MaterialReference[]=[];
  for(const item of task.sources){
    const audio=item.type.startsWith('audio/'),image=item.type.startsWith('image/');
    if(!audio&&!image&&!item.type.startsWith('video/'))throw Error('请先移除无法识别的素材');
    if(kind==='agent'){
      materials.push({...item,slot:[FACTS_ONLY,VIDEO_SOUND_REFERENCE,'character'].includes(item.slot)?item.slot:'reference'});
      continue;
    }
    if(item.slot===FACTS_ONLY||item.serverId&&privateAssets.has(item.serverId))continue;
    if(kind==='image'&&!image)continue;
    // A verified transcript can inform the brief without granting audio use.
    if(audio&&item.slot!==VIDEO_SOUND_REFERENCE&&task.facts?.applied&&
      task.facts.reads[item.id]?.lines.some(line=>line.kind==='speech'||line.kind==='manual'))continue;
    if(audio&&item.slot!==VIDEO_SOUND_REFERENCE)throw Error('请在对话中勾选声音参考，或移除录音后再带到视频');
    const slot=kind==='image'?'reference':audio?'sound':
      ['character','first-frame','last-frame'].includes(item.slot)?item.slot:'reference';
    materials.push({...item,slot});
  }
  return {materials,task:{...task,revision:task.revision+1,revisionId:crypto.randomUUID(),shown:materials.map(m=>m.id)}};
}
