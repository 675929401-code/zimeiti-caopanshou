"use client";
import {useRef,useState} from 'react';
import {CreatorReader} from './creator-reader';
import {toast} from 'sonner';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog';
import type {Agent,Message} from '@/types/coze';
import {BIP_STEPS} from '@/lib/business-ip/catalog';
import {combinedPost,PUBLISH_AGENT,PUBLISH_TASK,publishingFields,readyAnswer,REVIEW_AGENT,SCRIPT_AGENT,PLANNER_AGENT,usableCreator} from '@/lib/business-ip/creator';
import css from './creator-relay.module.css';

const steps=[
 [BIP_STEPS[0].id,BIP_STEPS[1].id,'用这个方向做主页','保留已确认的身份和限制，设计一套主页。'],
 [BIP_STEPS[1].id,PLANNER_AGENT,'从主页承诺选题','从主页承诺出发，推荐今天能拍的一题。'],
 [BIP_STEPS[2].id,PLANNER_AGENT,'按这个思路选题','只借鉴有证据的方法，用我自己的条件做原创选题。'],
 [PLANNER_AGENT,SCRIPT_AGENT,'选一题写成稿','有指定题目时按指定题目，否则用主推题写一条可直接朗读的口播。'],
 [SCRIPT_AGENT,PUBLISH_AGENT,'用这版做标题和封面',PUBLISH_TASK],
 [PUBLISH_AGENT,REVIEW_AGENT,'复盘这条作品','结合下面的实发数据复盘，实际采用版本优先。'],
 [BIP_STEPS[5].id,PLANNER_AGENT,'把问题变成选题','把疑问改成一条可拍的选题，不透露顾客信息。'],
 [REVIEW_AGENT,SCRIPT_AGENT,'按复盘改稿','只调整复盘中有依据的一处。没有原稿先问我要，不编造原文。'],
 [REVIEW_AGENT,PLANNER_AGENT,'策划下一条','保留有依据的优点，设计只改变一个因素的下一条选题。']
];
export type RelayChoice={target:string;request:string;choices:Message[];scope:string;fromInput?:boolean};
export function CreatorReply({msg,agents,onPick,disabled,onArchive}:{onArchive:()=>void;msg:Message;agents:Agent[];onPick:(target:string,request:string)=>void;disabled:boolean}){
 const [copied,setCopied]=useState('');
 if(!readyAnswer(msg))return null;
 const fields=msg.agentId===PUBLISH_AGENT?publishingFields(msg.content):[];
 const routes=steps.filter(([from,to])=>from===msg.agentId&&usableCreator(agents.find(a=>a.id===to)));
 const text=combinedPost(fields);
 async function copy(key:string,v:string){
  try{await navigator.clipboard.writeText(v);setCopied(key);setTimeout(()=>setCopied(c=>c===key?'':c),1400)}
  catch{toast.error('无法访问剪贴板，请选中文字复制')}
 }

 return <div className={css.actions} aria-label="接着做">
  {!!fields.length&&<details><summary>分项复制</summary><div className={css.tools}>
  {fields.map(({name,text},i)=><button type="button" key={name+i} onClick={()=>void copy(name,text)}>{copied===name?'已复制':name}</button>)}
  </div></details>}
  {text&&<button type="button" onClick={()=>void copy('合并',text)}>{copied==='合并'?'已复制':'复制发布文案'}</button>}
  <button type="button" onClick={onArchive}>存入作品</button>
  {routes.map(([,to,label,request])=><button type="button" key={to} disabled={disabled} className={css.next} onClick={()=>onPick(to,request)}>{label} →</button>)}
 </div>
}
export function RelayDialog({choice,agent,close,send}:{choice:RelayChoice;agent:Agent;close:()=>void;send:(source:Message,request:string)=>void}){
 const [pick,setPick]=useState(choice.choices.length===1?0:-1);
 const [extra,setExtra]=useState('');
 const source=choice.choices[pick];const locked=useRef(false);
 const reviewing=agent.id===REVIEW_AGENT;
 return <Dialog open onOpenChange={v=>{if(!v)close()}}><DialogContent className={css.modal}>
  <DialogHeader><DialogTitle>{choice.choices.length>1?'选择要用的版本':'交给'+agent.name}</DialogTitle>
  <DialogDescription>只发送选中的回答和本次要求，按「{agent.name}」原有规则计费。不会自动发布。</DialogDescription></DialogHeader>
  {choice.choices.length>1&&<div className={css.versions}>{choice.choices.map((m,i)=><button type="button" key={m.id} aria-pressed={pick===i} onClick={()=>setPick(i)}>{i===0?'最近一次':'版本 '+(choice.choices.length-i)}　{m.content.slice(0,55)}</button>)}</div>}
  {source&&<div className={css.paper} tabIndex={0}>{source.content}</div>}
  <div className={css.instruction}>{choice.request}</div>
  <label>{reviewing?'实际发布的标题、文案和数据':'补充要求（选填）'}
  <textarea rows={3} maxLength={10000} value={extra} onChange={e=>setExtra(e.target.value)} placeholder={reviewing?'例如，发出 2 小时，播放 320，转发 6，未投流。标题有改动也可以告诉我。':agent.id===SCRIPT_AGENT?'可以指定第几题，或者贴上要修改的原稿。':'比如，只调整开头，其他都保留。'}/></label>
  {reviewing&&<CreatorReader value={extra} onAdd={setExtra} limit={10000}/>}
  <DialogFooter><button type="button" onClick={close}>取消</button><button className={css.confirm} type="button" disabled={!source||reviewing&&!extra.trim()} onClick={()=>{if(source&&!locked.current){locked.current=true;send(source,[choice.request,extra.trim()].filter(Boolean).join('\n'));}}}>发送给{agent.name}</button></DialogFooter>
 </DialogContent></Dialog>
}
