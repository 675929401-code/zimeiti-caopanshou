'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {EditBrief} from '../../server/edit-briefs';
import {api,type UIAsset} from './runtime-ui';
import {workspaceOwnerKey} from './workspace-storage';
import './edit-brief.css';

export type LoadedBrief=EditBrief&{assets:UIAsset[];bgm?:UIAsset};
type Recent={id:string;title:string;count:number;savedAt:number};
const endpoint='/api/commerce/edit-briefs';

export async function keepEditBrief(ownerKey:string,draft:EditBrief){
 const result=await api<{ownerId:string;id:string}>(endpoint,{ownerKey,draft});
 if(workspaceOwnerKey(result.ownerId)!==ownerKey||result.id!==draft.id)throw Error('账号已变化，请重新打开工作区');
 return result.id;
}
export function EditEntry({ownerKey,id,kind,children,back}:{ownerKey:string;id:string;kind:EditBrief['kind'];children:(draft?:LoadedBrief)=>ReactNode;back:()=>void}){
 const [draft,setDraft]=useState<LoadedBrief>(),[error,setError]=useState(''),[attempt,retry]=useState(0);
 useEffect(()=>{
  if(!id)return;
  let current=true;
  setError('');
  void api<{ownerId:string;draft:LoadedBrief}>(endpoint+'?id='+encodeURIComponent(id)).then(value=>{
   if(workspaceOwnerKey(value.ownerId)!==ownerKey||value.draft.kind!==kind||value.draft.id!==id)throw Error('该草稿与当前工作区不符');
   if(current)setDraft(value.draft);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;};
 },[ownerKey,kind,id,attempt]);
 if(id&&draft?.id!==id)return <section className="ca-edit-wait" role="status">{error||'正在读取素材和剪辑要求…'}
  {error&&<button onClick={()=>retry(n=>n+1)}>重新读取</button>}<button onClick={back}>返回</button></section>;
 return children(draft);
}

export function MixBriefs({ownerKey,value,change,open,locked,onNotice}:{ownerKey:string;value:Omit<EditBrief,'id'>;change:(v:string)=>void;open:(id:string)=>void;locked:boolean;onNotice:(s:string)=>void}){
 const [items,setItems]=useState<Recent[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[attempt,retry]=useState(0);
 const pending=useRef<{body:string;id:string}|null>(null);
 useEffect(()=>{
  let alive=true;
  void api<{ownerId:string;items:Recent[]}>(endpoint).then(result=>{
   if(workspaceOwnerKey(result.ownerId)!==ownerKey)throw Error('请重新打开工作区');
   if(alive){setItems(result.items);setError('');}
  }).catch(e=>{if(alive)setError(e.message);});
  return()=>{alive=false;};
 },[ownerKey,attempt]);
 async function save(){
  if(busy||locked)return;
  setBusy(true);setError('');
  const body=JSON.stringify(value);
  if(pending.current?.body!==body)pending.current={body,id:crypto.randomUUID()};
  try{
   await keepEditBrief(ownerKey,{...value,id:pending.current.id});
   retry(n=>n+1);onNotice('已保存混剪草稿，可在“恢复混剪草稿”中找回。');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <div className="ca-mix-brief">
  <textarea aria-label="混剪要求" placeholder="记录剪辑要求，按下方片段和配乐设置合成" rows={2} maxLength={12000} value={value.note} onChange={e=>change(e.target.value)}/>
  <div><button type="button" disabled={locked||busy||!value.sources.length} onClick={()=>void save()}>{busy?'正在保存…':'保存混剪草稿'}</button>
   <select aria-label="恢复混剪草稿" disabled={locked||busy||!items.length} value="" onChange={e=>{
    const id=e.target.value;
    if(id&&(!(value.sources.length||value.note||value.music)||window.confirm('打开保存的混剪草稿？当前未保存的修改将被替换。')))open(id);
   }}><option value="">恢复混剪草稿</option>{items.map(i=><option key={i.id} value={i.id}>{new Date(i.savedAt).toLocaleString('zh-CN')} · {i.count} 条 · {i.title}</option>)}</select>
  </div>{error&&<small role="alert">{error} <button onClick={()=>retry(n=>n+1)}>重新读取</button></small>}
 </div>;
}
