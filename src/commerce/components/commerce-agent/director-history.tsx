'use client';
import {useRef,useState} from 'react';
import {History,X} from 'lucide-react';
import type {DirectorPage} from '../../server/director-conversation-schema';
import {conversationLabel} from './reply-presentation';
import styles from './director-history.module.css';

type Row={id:string;title:string;time:number;status:string};
type Props={name:string;skill:string;scene?:string;workflowKey?:string;current:string;disabled:boolean;onResume:(page:DirectorPage)=>boolean};
const endpoint='/api/commerce/director-conversations?';
const date=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
async function read<T>(params:Record<string,string>,signal:AbortSignal):Promise<T>{
  const res=await fetch(endpoint+new URLSearchParams(params),{cache:'no-store',signal});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'无法读取对话，请稍后再试。');
  return data;
}
function status(row:Row){
  if(row.status==='completed')return '';
  if(row.status==='failed')return '未完成';
  if(row.status==='unknown')return '待核对';
  return '生成中';
}
export function DirectorHistory({name,skill,scene='',workflowKey='',current,disabled,onResume}:Props){
  const dialog=useRef<HTMLDialogElement>(null),active=useRef<AbortController|null>(null);
  const [rows,setRows]=useState<Row[]>([]),[busy,setBusy]=useState(false),[more,setMore]=useState(false),[error,setError]=useState('');
  const load=async(offset:number,id?:string)=>{
    active.current?.abort();const op=new AbortController();active.current=op;
    setError('');setBusy(true);
    try{
      if(id){
        const {conversation}=await read<{conversation:DirectorPage}>({id},op.signal);
        if(op.signal.aborted||!dialog.current?.open)return;
        if(conversation.id!==id||conversation.settings.skillKey!==skill||(conversation.settings.sceneTask||'')!==scene||(conversation.workflowKey||'')!==workflowKey)throw Error('会话与当前编导不一致。');
        if(onResume(conversation))dialog.current?.close();
        else setError('请先保存或清空当前草稿，再打开另一段对话。');
      }else{
        const result=await read<{items:Row[];more:boolean}>({history:'1',skill,scene,workflow:workflowKey,offset:String(offset)},op.signal);
        if(op.signal.aborted||!dialog.current?.open)return;
        setRows(last=>offset?[...last,...result.items.filter(r=>!last.some(v=>v.id===r.id))]:result.items);
        setMore(result.more);
      }
    }catch(e){if(!op.signal.aborted)setError((e as Error).message);}
    finally{if(op===active.current)setBusy(false);}
  };
  return <>
    <button type="button" aria-label="编导历史" title="编导历史" className={styles.trigger} disabled={disabled}
      onClick={()=>{setRows([]);setMore(false);dialog.current?.showModal();void load(0);}}><History size={17}/><span>历史</span></button>
    <dialog className={styles.dialog} ref={dialog} aria-label={name+'的对话记录'} onClose={()=>active.current?.abort()}>
      <div className={styles.head}><strong>{name} · 对话记录</strong><button type="button" aria-label="关闭对话记录" onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
      <div className={styles.body}>
        {rows.map(row=><button type="button" key={row.id} className={styles.row} aria-current={current===row.id?'true':undefined}
          disabled={busy} onClick={()=>{if(current===row.id)dialog.current?.close();else void load(0,row.id);}}>
          <span>{conversationLabel(row.title||'素材创作')}</span>
          <small>{current===row.id?'当前 · ':''}{status(row)} {date.format(row.time)}</small>
        </button>)}
        {error&&<p role="alert">{error}</p>}
        {!busy&&!error&&!rows.length&&<p>这张卡还没有对话记录</p>}
        {busy?<p role="status">读取中…</p>:more&&<button type="button" className={styles.more} onClick={()=>void load(rows.length)}>更早的对话</button>}
      </div>
    </dialog>
  </>;
}
