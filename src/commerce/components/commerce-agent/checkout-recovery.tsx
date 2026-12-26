'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {ClipboardCheck,LoaderCircle,RotateCw} from 'lucide-react';
import type {UIJob} from './runtime-ui';
import type {CheckoutRequest} from '../../server/checkout-receipt';
import s from './checkout-recovery.module.css';

type Kind='agent'|'image'|'video';
export type ReceiptPointer={quoteId:string;requestId:string;taskId:string;kind:Kind;createdAt:number};
type Result={state:'open'|'closed'}|{state:'submitted';job:UIJob;blocked:boolean};
type Row={pointer:ReceiptPointer;result?:Result;busy?:boolean;error?:string};
const prefix=(owner:string)=>owner+':checkout:v1:';
const valid=(value:unknown)=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
const changed='commerce-checkout-changed';
const failure='暂时无法核实原提交，请返回原账号查原任务。不会自动再次提交。';
const labels={agent:'对话',image:'图片',video:'视频'};
const states:Record<string,string>={queued:'排队中',running:'执行中',processing:'处理中',saving:'正在保存',
  succeeded:'已完成',failed:'失败',unknown:'结果待核对',save_failed:'已有结果，待保存'};

function read(owner:string){
  const list:ReceiptPointer[]=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(!key?.startsWith(prefix(owner)))continue;
    const item=JSON.parse(localStorage.getItem(key)||'null') as ReceiptPointer;
    if(!item||!valid(item.quoteId)||!valid(item.requestId)||!valid(item.taskId)||!Object.hasOwn(labels,item.kind)||
      key!==prefix(owner)+item.quoteId||!Number.isFinite(item.createdAt))throw Error('原提交记录无法读取，请先核对任务记录。');
    list.push(item);
  }
  return list.sort((a,b)=>a.createdAt-b.createdAt);
}

export function checkoutRequest(owner:string,kind:Kind,creation:string,requestId:string){
  const [id,revision]=creation.split('/');
  const taskId=valid(id)?id:requestId;
  const request:CheckoutRequest={requestId,taskId,revision:revision||'0'};
  if(read(owner).some(p=>p.kind===kind&&(p.taskId===taskId||p.requestId===p.taskId||!valid(id))))
    throw Error('上次提交结果尚未核实，请先查原任务。');
  return request;
}

// Keep only a scoped pointer, never the request text, model credentials,
// uploaded media, quote details or a replayable confirmation payload.
export function recordPending(owner:string,kind:Kind,quoteId:string,request:CheckoutRequest){
  const pointer:ReceiptPointer={quoteId,requestId:request.requestId,taskId:request.taskId,kind,createdAt:Date.now()};
  const key=prefix(owner)+quoteId;
  const text=JSON.stringify(pointer);
  try{
    localStorage.setItem(key,text);
    if(localStorage.getItem(key)!==text)throw Error();
  }catch{throw Error('无法保存原提交编号，已停止提交。请检查浏览器存储空间。');}
  return pointer;
}
export function releasePointer(owner:string,pointer:ReceiptPointer){
  const key=prefix(owner)+pointer.quoteId;
  if(JSON.parse(localStorage.getItem(key)||'null')?.requestId===pointer.requestId)localStorage.removeItem(key);
  window.dispatchEvent(new Event(changed));
}
export function signalPending(){window.dispatchEvent(new Event(changed));}

const originalUrl=(id:string,close:boolean)=>'/api/commerce/quotes?id='+encodeURIComponent(id)+(close?'&action=withdraw':'&recovery=1');
export async function withdrawUnused(owner:string,id:string,requestId:string){
  // A cancelled confirmation never sends a job request. If offline, this
  // unconfirmed quote will also be invalidated on expiry or new pricing.
  try{
    await fetch(originalUrl(id,true),{method:'POST',cache:'no-store',signal:AbortSignal.timeout(15000),
      headers:{'x-commerce-owner-key':owner,'x-commerce-request-id':requestId}});
  }catch{/* No automatic replay. */}
}

async function readOriginal(owner:string,pointer:ReceiptPointer,withdraw:boolean){
  const url=originalUrl(pointer.quoteId,withdraw);
  const response=await fetch(url,{method:withdraw?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{'x-commerce-owner-key':owner,'x-commerce-request-id':pointer.requestId}});
  if(!response.ok)throw Error(failure);
  const data:Result=await response.json();
  if(data.state==='submitted'){
    if(!data.job?.id||data.job.configuration?.quoteId!==pointer.quoteId||data.job.input.kind!==pointer.kind||
      typeof data.blocked!=='boolean')throw Error(failure);
  }else if(data.state!=='open'&&data.state!=='closed')throw Error(failure);
  return data;
}

export function CheckoutRecovery({owner,open,refresh}:{owner:string;open:(job:UIJob)=>void;refresh:()=>Promise<void>}){
  const [rows,setRows]=useState<Row[]>([]);
  const [error,setError]=useState('');
  const active=useRef(new Set<string>());
  const sync=useCallback(()=>{
    try{
      const list=read(owner);setError('');
      setRows(previous=>list.map(pointer=>previous.find(v=>v.pointer.quoteId===pointer.quoteId)||{pointer}));
    }catch{setError('提交记录暂时无法读取，请先在原账号的任务记录中核对。');}
  },[owner]);
  useEffect(()=>{
    sync();
    window.addEventListener('storage',sync);window.addEventListener(changed,sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener(changed,sync);};
  },[sync]);
  const check=useCallback(async(pointer:ReceiptPointer,withdraw=false)=>{
    const key=pointer.quoteId;
    if(active.current.has(key))return;
    if(withdraw&&!window.confirm('只放弃尚未确认的这份报价？如果任务已经建立，将保留原任务。'))return;
    active.current.add(key);
    const update=(value:Partial<Row>)=>setRows(list=>list.map(row=>row.pointer.quoteId===key?{...row,...value}:row));
    update({busy:true,error:''});
    try{
      const result=await readOriginal(owner,pointer,withdraw);
      update({result,busy:false});
      if(result.state==='submitted')void refresh();
    }catch{update({error:failure,result:undefined,busy:false});}
    finally{active.current.delete(key);}
  },[owner,refresh]);
  useEffect(()=>{
    for(const row of rows)if(!row.busy&&!row.error&&!row.result)void check(row.pointer);
  },[rows,check]);
  if(!rows.length&&!error)return null;
  return <section aria-label="原提交核对" data-testid="checkout-recovery" className={s.recovery}>
    {error&&<p role="alert">{error}</p>}
    {rows.map(({pointer,result,busy,error})=>{
      const record=result?.state==='submitted'?result:null;
      const resolved=result?.state==='closed'||record?.blocked===false;
      const label=record?states[record.job.status]||'待核对':'';
      return <div key={pointer.quoteId} className={s.row} data-state={result?.state||'pending'}>
        {busy?<LoaderCircle size={17} aria-hidden/>:<ClipboardCheck size={17} aria-hidden/>}
        <div className={s.text} role="status">
          <strong>{labels[pointer.kind]} · {record?'原任务 '+record.job.id.slice(0,8):'原报价 '+pointer.quoteId.slice(0,8)}</strong>
          <span>{busy?'正在查询原记录…':error||(record?
            label+' · '+record.job.model.displayName+(record.blocked?
              ['failed','succeeded'].includes(record.job.status)?'。结果或费用待核对，请先查看原任务。':'。请跟进原任务，暂不重复提交。':
              '。已找到原任务，无需再次提交。'):
            result?.state==='closed'?'这份报价已失效，未创建任务。保留了草稿。':
            '尚未查到已确认的任务。可以继续查询，或先放弃未确认报价再重新报价。')}</span>
        </div>
        {record&&<button type="button" disabled={busy} onClick={()=>open(record.job)}>查看原任务</button>}
        {!resolved&&<button type="button" disabled={busy} onClick={()=>void check(pointer)}><RotateCw size={13} aria-hidden/>查原任务</button>}
        {result?.state==='open'&&<button type="button" disabled={busy} onClick={()=>void check(pointer,true)}>放弃未确认报价</button>}
        {resolved&&<button type="button" disabled={busy} onClick={()=>releasePointer(owner,pointer)}>知道了</button>}
      </div>;
    })}
  </section>;
}
