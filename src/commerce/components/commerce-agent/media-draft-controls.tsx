'use client';

import {useEffect,useRef,useState} from 'react';
import type {MediaToolDraft,MediaToolDraftState} from '../../server/media-tool-drafts';
import {api,type UIAsset} from './runtime-ui';
import {workspaceOwnerKey} from './workspace-storage';

type Snapshot={ownerId:string;draft:MediaToolDraft|null;asset:UIAsset|null};
const endpoint='/api/commerce/media-tool-drafts';

export function MediaDraftControls({ownerKey,locked,state,source,onRestore,onNotice}:{
 ownerKey:string;locked:boolean;state:MediaToolDraftState;source?:UIAsset;
 onRestore:(draft:MediaToolDraft,asset:UIAsset)=>void;onNotice:(message:string)=>void;
}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [attempt,setAttempt]=useState(0),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const request=useRef<{clientId:string;sequence:number;body:string}|null>(null);
 const sequence=useRef(0),client=useRef('');
 const tool=state.tool;
 useEffect(()=>{
  let active=true;
  setSnapshot(null);setError('');
  void api<Snapshot>(endpoint+'?tool='+tool).then(value=>{
   if(!active)return;
   if(workspaceOwnerKey(value.ownerId)!==ownerKey)throw Error('账号已切换，请重新打开工具');
   setSnapshot(value);
  }).catch(e=>{if(active)setError((e as Error).message);});
  return()=>{active=false;};
 },[ownerKey,tool,attempt]);
 async function save(){
  if(!snapshot||saving||!source||locked)return;
  const prior=snapshot.draft;
  if(prior?.assetId&&prior.assetId!==source.id&&!window.confirm('用当前视频的设置替换本工具的上次草稿？已导出的成片会保留。'))return;
  const body=JSON.stringify({...state,ownerId:snapshot.ownerId,expectedRevision:prior?.revision??0});
  if(!client.current)client.current=crypto.randomUUID();
  if(request.current?.body!==body)request.current={body,clientId:client.current,sequence:++sequence.current};
  setSaving(true);
  try{
   const {clientId,sequence:seq}=request.current;
   const result=await api<Pick<Snapshot,'ownerId'|'draft'>>(endpoint,{...JSON.parse(body),clientId,sequence:seq});
   if(result.ownerId!==snapshot.ownerId||!result.draft)throw Error('草稿未确认，请重新读取');
   setSnapshot({...result,asset:source});request.current=null;setError('');
   onNotice('已保存本工具的设置。再次进入时，点击“恢复草稿”继续编辑。');
  }catch(e){setError((e as Error).message);}finally{setSaving(false);}
 }
 const draft=snapshot?.draft,asset=snapshot?.asset;
 if(!source&&!draft&&!error)return null;
 return <div className="ca-media-drafts">
  {source&&<button type="button" disabled={!snapshot||saving||locked} onClick={()=>void save()}>{saving?'保存中…':'保存草稿'}</button>}
  {draft&&asset&&<button type="button" title={asset.name} disabled={saving||locked} onClick={()=>{
   if(source&&!window.confirm('恢复上次保存的设置？当前未保存的修改将被替换。'))return;
   onRestore(draft,asset);
  }}>恢复草稿</button>}
  {draft&&!asset&&!source&&<small>草稿原片已不可用，请重新选片。</small>}
  {error&&<><small role="alert">{error}</small><button type="button" onClick={()=>setAttempt(n=>n+1)}>重新读取草稿</button></>}
 </div>;
}
