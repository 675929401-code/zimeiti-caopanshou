'use client';

import {useEffect,useRef,useState} from 'react';
import {ChevronDown,ChevronUp,ScrollText} from 'lucide-react';
import type {DirectorPage} from '../../server/director-conversation-schema';

type Turn={id:string;jobId:string;skill:string;scene?:string;workflowKey?:string;title:string;status:string;time:number};
type Props={revision:string;current:string;focusTurn:string;scope:string;disabled:boolean;name:(r:Turn)=>string;resume:(page:DirectorPage,job:string)=>boolean};
const endpoint='/api/commerce/director-conversations?';
const format=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const state=(s:string)=>s==='succeeded'?'已完成':s==='unknown'?'待核对':s==='failed'||s==='save_failed'?'未完成':'正在写';
export function DirectorRecent({revision,current,focusTurn,scope,disabled,name,resume}:Props){
  const [rows,setRows]=useState<Turn[]>([]),[count,setCount]=useState(3),[more,setMore]=useState(false);
  const [openIssue,setOpenIssue]=useState<{row:Turn;message:string}|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(''),[retry,setRetry]=useState(0);
  const pending=useRef<AbortController|null>(null);
  // Keep disclosure/scroll state while visiting a turn, but never let a late
  // response land in a different editor, draft or preview.
  useEffect(()=>{
    setBusy('');setOpenIssue(null);
    return ()=>pending.current?.abort();
  },[scope]);
  useEffect(()=>{
    const ctrl=new AbortController();
    let request=0;
    async function load(){
      const turn=++request;
      const all:Turn[]=[];
      try{
        for(let i=0;i<Math.ceil(count/12);i++){
          const res=await fetch(endpoint+'recent=1&offset='+i*12,{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(15000)])});
          if(!res.ok)throw Error('读取失败');
          const page:{items:Turn[];more:boolean}=await res.json();
          if(ctrl.signal.aborted||turn!==request)return;
          all.push(...page.items.filter(v=>!all.some(w=>w.jobId===v.jobId)));
          setMore(page.more);
          if(!page.more)break;
        }
        setRows(all);setError('');
      }catch{if(!ctrl.signal.aborted&&turn===request)setError('最近脚本读取失败');}
    }
    void load();window.addEventListener('focus',load);
    return ()=>{ctrl.abort();window.removeEventListener('focus',load);};
  },[revision,count,retry]);
  const activeResume=useRef(resume);
  useEffect(()=>{activeResume.current=resume;},[resume]);
  async function open(row:Turn){
    if(disabled||busy)return;
    setBusy(row.jobId);setOpenIssue(null);
    pending.current?.abort();const ctrl=new AbortController();pending.current=ctrl;
    try{
      const res=await fetch(endpoint+new URLSearchParams({id:row.id,turn:row.jobId}),{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(15000)])});
      if(!res.ok)throw Error('无法读取此脚本');
      const {conversation:page}:{conversation:DirectorPage}=await res.json();
      if(ctrl.signal.aborted)return;
      if(page.id!==row.id||page.settings.skillKey!==row.skill||(page.settings.sceneTask||'')!==(row.scene||'')||(page.workflowKey||'')!==(row.workflowKey||''))throw Error('原编导不匹配');
      if(!activeResume.current(page,row.jobId))throw Error('请先保存当前草稿或等待素材恢复');
    }catch(e){if(!ctrl.signal.aborted)setOpenIssue({row,message:e instanceof TypeError||e instanceof DOMException?'暂时无法打开此轮脚本':(e as Error).message});}
    finally{if(!ctrl.signal.aborted)setBusy('');}
  }
  const selected=rows.find(row=>row.id===current&&(!focusTurn||row.jobId===focusTurn));
  const shown=rows.slice(0,count);
  if(selected&&!shown.includes(selected))shown[shown.length-1]=selected;
  const selectedId=selected?.jobId;
  const chosen=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(selectedId)chosen.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[selectedId,count]);
  return <>
    {shown.map(row=>{
      const active=row===selected;
      const brief=row.title.replace(/^#+\s*/,'').replace(/\s+/g,' ').trim(),title=name(row);
      return <button ref={active?chosen:undefined} key={row.jobId} type="button" className={'ca-queue-card ca-turn-card'+(active?' active':'')} aria-label={'查看编导记录 '+title+' '+state(row.status)+' '+brief+' '+format.format(row.time)} title={title+' · '+state(row.status)+' · '+format.format(row.time)+' · '+brief} aria-pressed={active} disabled={!!busy||disabled} onClick={()=>void open(row)}>
        <span><ScrollText size={16}/><em>{state(row.status)}</em></span><div><strong>{busy===row.jobId?'正在打开':title}</strong><small>{brief}</small><time>{format.format(row.time)}</time></div>
      </button>;
    })}
    {openIssue&&<button type="button" className="ca-turn-more" disabled={disabled||!!busy} onClick={()=>void open(openIssue.row)}>{openIssue.message} · 再次打开</button>}
    {error&&<button className="ca-turn-more" type="button" onClick={()=>setRetry(x=>x+1)}>{error} · 重读</button>}
    {(more||rows.length>count||count>3)&&<div className="ca-turn-more">
      {(more||rows.length>count)&&<button type="button" title="更多脚本" aria-label="更多脚本" onClick={()=>setCount(x=>x+9)}><ChevronDown size={16} aria-hidden="true"/><span>更多脚本</span></button>}
      {count>3&&<button type="button" title="收起脚本" aria-label="收起" onClick={()=>setCount(3)}><ChevronUp size={16} aria-hidden="true"/><span>收起</span></button>}
    </div>}
  </>;
}
