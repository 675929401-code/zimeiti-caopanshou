'use client';
import {useEffect,useRef,useState} from 'react';
import {AssetPicker} from './asset-picker';
import type {Runtime} from './runtime-ui';
import type {MaterialReference} from './material-recovery';
import {referenceKind,type Replacement,type Replacements} from './reference-repair';

const labels={image:'图片',video:'视频',audio:'音频'};
export function ReferenceRepairPanel({runtime,refs,missing,apply}:{
 runtime:Runtime;refs:MaterialReference[];missing:number[];apply:(choices:Replacements,signal:AbortSignal)=>Promise<void>;
}){
 const [choices,setChoices]=useState(new Map<number,Replacement>());
 const [index,setIndex]=useState<number>();
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const checking=useRef<AbortController|null>(null);
 useEffect(()=>()=>checking.current?.abort(),[]);
 if(!missing.length||missing.some(i=>!referenceKind(refs[i])))return null;
 const target=index===undefined?undefined:refs[index],kind=target&&referenceKind(target);
 async function commit(){
  if(checking.current)return;
  const controller=new AbortController();
  checking.current=controller;setBusy(true);setError('');
  try{await apply(choices,controller.signal);}
  catch(e){if(!controller.signal.aborted)setError((e as Error).message||'补选失败，请重试。');}
  finally{checking.current=null;if(!controller.signal.aborted)setBusy(false);}
 }
 return <div>
  <p>已保留 {refs.length-missing.length} 份可用素材。补选后请核对脚本与费用。</p>
  {missing.map(i=><div className="ca-actions" key={i}>
   <button type="button" disabled={busy} onClick={()=>{setIndex(i);setError('');}}>
    {choices.has(i)?'更换':'补选'}第 {i+1} 份{labels[referenceKind(refs[i])!]} · {choices.get(i)?.name||refs[i].name}
   </button>
  </div>)}
  {error&&<p role="alert">{error}</p>}
  <div className="ca-actions"><button type="button" disabled={busy||choices.size!==missing.length} onClick={commit}>
   {busy?'正在核对素材…':'完成补选'}
  </button></div>
  {index!==undefined&&target&&kind&&<AssetPicker runtime={runtime} slot={{id:target.slot,label:'补选'+labels[kind],min:1,max:1,kinds:[kind]}}
   existing={[]} subtitle={'替换第 '+(index+1)+' 份素材「'+target.name+'」'} onClose={()=>setIndex(undefined)}
   onSelect={items=>{if(items.length!==1)return;setChoices(prev=>new Map(prev).set(index,items[0]));setIndex(undefined);}}/>}
 </div>;
}
