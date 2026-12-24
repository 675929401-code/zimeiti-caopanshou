'use client';

import {useEffect,useRef,useState} from 'react';
import type {Runtime} from '@/commerce/components/commerce-agent/runtime-ui';
import type {SoundInput} from './agent-sound';
import {parseSubtitles,renderSrt} from '@/commerce/shared/member-captions';

type Props={
 attachments:SoundInput[];runtime:Runtime;selected:string;setSource:(id:string)=>void;
 disabled?:boolean;allowAudio?:boolean;prompt?:string;setSubtitles?:(v:string)=>void;
};

export function ChatSource({attachments,runtime,selected,setSource,disabled,allowAudio,prompt,setSubtitles}:Props){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const guard=useRef<AbortController|null>(null);
 const [uploads,setUploads]=useState<Record<string,string>>({});
 const compatible=attachments.filter(item=>item.type.startsWith('video/')||(allowAudio&&item.type.startsWith('audio/')));
 const ids=attachments.map(a=>a.id).join(',');
 useEffect(()=>{
  const scope=new AbortController();
  guard.current=scope;setBusy(false);setError('');
  return()=>scope.abort();
 },[ids,selected]);
 async function choose(item:SoundInput){
  if(busy||disabled||!runtime.ready)return;
  const scope=guard.current;
  if(!scope||scope.signal.aborted)return;
  setError('');setBusy(true);
  try{
   let id=item.serverId||uploads[item.id];
   if(!id){
    if(!item.blob?.size)throw Error('该附件已失效，请重新添加。');
    const uploaded=await runtime.upload(new File([item.blob],item.name,{type:item.type}));
    id=uploaded.id;
    if(!scope.signal.aborted)setUploads(old=>({...old,[item.id]:uploaded.id}));
   }
   if(!scope.signal.aborted)setSource(id);
  }catch(e){if(!scope.signal.aborted)setError((e as Error).message);}
  finally{if(!scope.signal.aborted)setBusy(false);}
 }
 function applyText(){
  try{const srt=renderSrt(parseSubtitles(prompt??''));setError('');setSubtitles?.(srt);}
  catch(e){setError((e as Error).message);}
 }
 const canImport=setSubtitles&&prompt?.includes('-->');
 if(!attachments.length&&!canImport)return null;
 return <div className="cs-chat-source">
  {compatible.map(item=>{
   const applied=!!selected&&(item.serverId||uploads[item.id])===selected;
   return <button type="button" key={item.id} aria-pressed={applied} disabled={applied||disabled||busy||!runtime.ready} onClick={()=>void choose(item)}>
    {applied?'已选用':busy?'正在读取':'使用附件'} · {item.name}
   </button>;
  })}
  {attachments.length!==compatible.length&&<small>此工具只能使用{allowAudio?'音频或视频':'视频'}附件。</small>}
  {canImport&&<button type="button" disabled={disabled||busy} onClick={applyText}>从聊天输入读取 SRT</button>}
  {error&&<small role="alert">{error}</small>}
 </div>;
}
