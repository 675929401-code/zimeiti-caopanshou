'use client';

import {useEffect,useRef,useState} from 'react';
import {api} from '@/commerce/components/commerce-agent/runtime-ui';
import type {CaptionInput} from '@/commerce/server/caption-drafts';

type Item={id:string;name:string;sample:string;savedAt:number};
type Listing={ownerId:string;items:Item[]};
type Restoration={ownerId:string;id:string;draft:CaptionInput;missing:boolean;name:string};
const endpoint='/api/commerce/studio/caption-drafts';

export function CaptionVersions({value,fixedId,restore,busy,perform}:{
  value:CaptionInput;fixedId?:string;restore:(v:CaptionInput,name:string)=>void;
  busy:boolean;perform:(work:()=>Promise<void>)=>Promise<void>;
}){
  const [items,setItems]=useState<Item[]>([]),[selected,select]=useState(''),[message,note]=useState('');
  const [loaded,setLoaded]=useState(false),[attempt,retry]=useState(0);
  const owner=useRef(''),last=useRef(''),sequence=useRef(0);
  const query=new URLSearchParams(fixedId?{assetId:fixedId}:{});
  const source=query.toString(),fingerprint=JSON.stringify(value);
  useEffect(()=>{
    const key=++sequence.current;
    setLoaded(false);setItems([]);select('');note('');
    void api<Listing>(endpoint+'?'+source).then(data=>{
      if(sequence.current!==key)return;
      if(!data.ownerId||owner.current&&data.ownerId!==owner.current)throw Error('账号已变更，请重新打开字幕工作区');
      owner.current=data.ownerId;setItems(data.items);setLoaded(true);
    }).catch(e=>{if(sequence.current===key)note((e as Error).message);});
    return ()=>{sequence.current=key+1;};
  },[source,attempt]);
  useEffect(()=>{if(loaded&&fingerprint!==last.current)note('');},[fingerprint,loaded]);
  async function save(){
    const key=sequence.current;
    const data=await api<{id:string;ownerId:string}>(endpoint,{action:'save',ownerId:owner.current,draft:value});
    if(key!==sequence.current)return;
    if(owner.current!==data.ownerId)throw Error('账号已变更，请重新打开字幕工作区');
    last.current=fingerprint;
    note('字幕草稿已保存');
    const next=await api<Listing>(endpoint+'?'+source);
    if(key!==sequence.current||owner.current!==next.ownerId)return;
    setItems(next.items);select(next.items.some(v=>v.id===data.id)?data.id:'');
  }
  async function load(){
    if(value.srt.trim()&&last.current!==fingerprint&&
       !window.confirm('恢复将替换当前字幕和素材。尚未保存的修改会丢失，确定继续？'))return;
    const key=sequence.current;
    query.set('id',selected);
    const data=await api<Restoration>(endpoint+'?'+query.toString());
    if(key!==sequence.current)return;
    if(data.ownerId!==owner.current||data.id!==selected||fixedId&&data.draft.assetId!==fixedId)throw Error('无法载入这份草稿，请检查账号与成片');
    const {assetId,srt,highlight,language,target,bilingual}=data.draft;
    const restored={assetId,srt,highlight,language,target,bilingual};
    last.current=JSON.stringify(restored);restore(restored,data.name);
    note(data.missing?'已找回文字，原素材已不可用。导出视频前请重新选择。':'已恢复字幕草稿');
  }
  return <div className="cs-caption-history">
    <button type="button" disabled={!loaded||busy||!value.srt.trim()} onClick={()=>void perform(save)}>保存字幕草稿</button>
    {loaded&&items.length>0&&<>
      <label>字幕版本<select aria-label="字幕版本" value={selected} onChange={e=>{select(e.target.value);note('');}}>
        <option value="">选择最近 50 份草稿</option>
        {items.map((v,index)=><option key={v.id} value={v.id}>{index+1}. {new Date(v.savedAt).toLocaleString('zh-CN')} · {v.name} · {v.sample}</option>)}
      </select></label>
      <button type="button" disabled={busy||!selected} onClick={()=>void perform(load)}>恢复字幕草稿</button>
    </>}
    {message&&<small role="status">{message}</small>}
    {!loaded&&message&&<button type="button" onClick={()=>retry(n=>n+1)}>重读字幕版本</button>}
  </div>;
}
