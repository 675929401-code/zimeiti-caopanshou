'use client';
import {useEffect,useId,useRef,useState} from 'react';
import type {CanvasNodeData} from '../../shared/canvas-schema';
import {canvasReferenceOptions,canvasReferenceIssue,insertCanvasReference,type CanvasChoice} from '../../shared/canvas-reference-options';

type Props={
 graph:Parameters<typeof canvasReferenceOptions>[0];
 node:{id:string;data:CanvasNodeData};
 patch:(data:Partial<CanvasNodeData>)=>void;
 onNotice:(text:string)=>void;
};
export function CanvasReferencePrompt({graph,node,patch,onNotice}:Props){
 const id=useId(),field=useRef<HTMLTextAreaElement>(null),list=useRef<HTMLDivElement>(null);
 const [at,setAt]=useState(-1),[active,setActive]=useState(0);
 const choices=canvasReferenceOptions(graph,node);
 const {prompt,mention_document:document}=node.data;
 const open=at>=0&&prompt[at]==='@'&&choices.length>0;
 const index=active<choices.length?active:0;
 const issue=canvasReferenceIssue(graph,node);
 useEffect(()=>{if(open)list.current?.children[index]?.scrollIntoView({block:'nearest'});},[open,index]);
 function choose(choice:CanvasChoice){
  if(!open)return;
  try{
   const result=insertCanvasReference(prompt,document,at,at+1,choice);
   patch({prompt:result.text,mention_document:result.document});
   setAt(-1);
   requestAnimationFrame(()=>{
    const el=field.current;
    if(!el||el.value!==result.text)return;
    el.focus();el.setSelectionRange(result.caret,result.caret);
   });
  }catch(e){onNotice((e as Error).message);}
 }
 return <div className="cc-node-prompt">
  <label>创作要求<textarea aria-label="节点创作要求" ref={field} maxLength={20000} rows={6} value={prompt}
   aria-controls={open?id:undefined} aria-activedescendant={open?id+'-'+index:undefined}
   placeholder={choices.length?'输入 @ 引用已连接的素材':undefined}
   onChange={e=>{
    const value=e.target.value,pos=e.target.selectionStart;
    setAt(pos>0&&value[pos-1]==='@'?pos-1:-1);setActive(0);patch({prompt:value});
   }}
   onBlur={()=>setAt(-1)} onClick={()=>setAt(-1)}
   onKeyDown={e=>{
    if(!open||e.nativeEvent.isComposing)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();setActive((index+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length);
    }else if(e.key==='Enter'){e.preventDefault();choose(choices[index]);}
    else if(['Escape','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.stopPropagation();setAt(-1);}
   }}/></label>
  {open&&<div className="cc-reference-choices" id={id} ref={list} role="listbox" aria-label="已连接的素材">
   {choices.map((choice,i)=><button key={choice.label} type="button" role="option" id={id+'-'+i}
    aria-selected={i===index} tabIndex={-1} onMouseDown={e=>e.preventDefault()} onMouseEnter={()=>setActive(i)} onClick={()=>choose(choice)}>
    {choice.kind==='image'&&choice.preview&&<img alt="" src={'/api/commerce/assets/'+encodeURIComponent(choice.preview)}/>}
    <b>@{choice.label}</b><span title={choice.name}>{choice.name}</span>
   </button>)}
  </div>}
  {issue&&<p role="alert">{issue}</p>}
 </div>;
}
