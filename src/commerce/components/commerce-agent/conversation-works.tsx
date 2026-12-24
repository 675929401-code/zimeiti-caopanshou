'use client';
import {cashReceiptText} from './cash-receipt-text';
import {useEffect,useRef,useState} from 'react';
import {ChevronDown,Download,FileText,Film,RefreshCw} from 'lucide-react';
import {scriptAt,shotParts,workCost,type WorkRow,type ShotChange,type ShotEdit} from '../../shared/conversation-works';
import {api,statusLabel} from './runtime-ui';
import {workspaceOwnerKey} from './workspace-storage';
import {saveReply} from './conversation-files';
import s from './conversation-works.module.css';

const endpoint='/api/commerce/conversation-works';
type Apply=(text:string,kind:'video',assets:string[],job:string)=>void;
type Props={owner:string;thread:string;updated:number;use:Apply};
type Draft={parent:string;index:number;value:string;id:string};
const name={script:'脚本',image:'图片',video:'新片',clip:'剪辑',mix:'混剪'};
const when=(at:number)=>new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});

function ScriptVersions({row,owner,thread,use:apply,saved}:Omit<Props,'updated'>&{row:WorkRow;saved:()=>void}){
  const script=row.script!;
  const total=script.changes.length;
  const [chosen,choose]=useState<number>();
  const version=chosen??total;
  const text=scriptAt(script,version);
  const parts=shotParts(text);
  const key=owner+':shot:'+thread+':'+row.id+':'+script.digest;
  const [draft,edit]=useState<Draft|undefined>(()=>{
    try{
      const item=JSON.parse(sessionStorage.getItem(key)||'null');
      if(item&&typeof item.value==='string'&&typeof item.id==='string'&&Number.isInteger(item.index)&&!script.changes.some(v=>v.id===item.id))return item;
    }catch{}
  });
  const [busy,setBusy]=useState(false),[notice,tell]=useState('');
  const parent=script.changes.at(-1)?.id||'original';
  const stale=draft&&parent!==draft.parent;
  const part=draft&&parts[draft.index];
  function update(value?:Draft){
    edit(value);tell('');
    try{
      if(value)sessionStorage.setItem(key,JSON.stringify(value));
      else sessionStorage.removeItem(key);
    }catch{if(value)tell('此浏览器无法暂存，请先保存再离开。');}
  }
  function select(index:number){
    const p=parts[index];
    if(!p)return;
    update({index,value:text.slice(p.start,p.end),parent,id:crypto.randomUUID()});
  }
  async function save(){
    if(!draft||busy||stale)return;
    setBusy(true);tell('');
    const {parent:base,...change}=draft;
    const payload:ShotEdit={thread,jobId:row.id,digest:script.digest,parent:base,change};
    try{
      const result=await api<{ownerId:string;change:ShotChange}>(endpoint,{...payload,ownerKey:owner});
      if(workspaceOwnerKey(result.ownerId)!==owner||result.change.id!==change.id)throw Error('无法核对版本，请刷新作品。');
      update();choose(undefined);tell('已另存，原稿保留。');saved();
    }catch(e){tell((e as Error).message);}finally{setBusy(false);}
  }
  const change=version?script.changes[version-1]:undefined;
  const prior=change?scriptAt(script,version-1):'';
  const before=change&&shotParts(prior)[change.index];
  const dirty=!!part&&draft.value!==text.slice(part.start,part.end);
  return <div className={s.script}>
    <div className={s.line}>
      <select aria-label="脚本版本" disabled={!!draft} value={version} onChange={e=>choose(Number(e.target.value))}>
        <option value={0}>原稿</option>
        {script.changes.map((v,i)=><option key={v.id} value={i+1}>第 {i+2} 版 · {when(v.at)}</option>)}
      </select>
      <button type="button" onClick={()=>saveReply('脚本-'+row.id.slice(0,8)+'-V'+(version+1)+'.md',text)}><Download size={14}/>下载此版</button>
      {!draft&&<>
        {version===total&&parts.length>0&&text.length<=60000&&<button type="button" onClick={()=>select(0)}>局部修改</button>}
        <button type="button" onClick={()=>apply(text,'video',script.referenceIds,row.id)}>带到视频草稿</button>
      </>}
    </div>
    {change&&before&&!draft&&<details><summary>查看改动 · {before.label}</summary>
      <del>{prior.slice(before.start,before.end)}</del><ins>{change.value}</ins></details>}
    {!draft&&<details><summary>查看完整脚本</summary><pre>{text}</pre></details>}
    {draft&&<div className={s.editor}>
      <div className={s.line}>
        <select aria-label="修改位置" disabled={busy||dirty||!!stale} value={draft.index} onChange={e=>select(Number(e.target.value))}>
          {parts.map((p,i)=><option key={i} value={i}>{p.label} · {text.slice(p.start,p.end).trim().replace(/^(?:镜头|分镜|镜)\s*\d+\s*[｜|:：、.]?\s*/,'').slice(0,22)}</option>)}
        </select>
        <span>{stale?'版本已更新，请复制修改后重新选择。':'只替换选中内容，其他文字不变。'}</span>
      </div>
      <textarea aria-label="修改这一段" maxLength={8000} rows={4} disabled={busy} value={draft.value}
        onChange={e=>update({...draft,id:crypto.randomUUID(),value:e.target.value})}/>
      <div className={s.line}>
        <button className={s.primary} type="button" disabled={busy||!dirty||!draft.value.trim()||!!stale} onClick={()=>void save()}>{busy?'保存中…':'另存新版'}</button>
        <button type="button" disabled={busy} onClick={()=>update()}>取消修改</button>
        <span>手动修订免费，保存后可下载。</span>
      </div>
    </div>}
    {notice&&<span role="status">{notice}</span>}
  </div>;
}

export function ConversationWorks({owner,thread,updated,use:apply}:Props){
  const [rows,setRows]=useState<WorkRow[]>([]),[error,setError]=useState(''),[attempt,retry]=useState(0);
  const [all,showAll]=useState(false);
  const box=useRef<HTMLElement>(null);
  const arrived=useRef(false);
  const refresh=()=>retry(n=>n+1);
  useEffect(()=>{
    let current=true,timer:ReturnType<typeof setTimeout>|undefined;
    async function read(){
      try{
        const result=await api<{ownerId:string;thread:string;rows:WorkRow[]}>(endpoint+'?thread='+encodeURIComponent(thread));
        if(!current)return;
        if(result.thread!==thread||workspaceOwnerKey(result.ownerId)!==owner){
          setRows([]);throw Error('登录账号已变化，请重新打开对话。');
        }
        setRows(result.rows);setError('');
        if(result.rows.some(r=>['queued','running','processing','saving'].includes(r.status)))
          timer=setTimeout(()=>void read(),5000);
      }catch(e){if(current)setError((e as Error).message);}
    }
    void read();
    return()=>{current=false;clearTimeout(timer);};
  },[thread,owner,updated,attempt]);
  useEffect(()=>{
    if(!arrived.current&&rows.length&&box.current){
      arrived.current=true;
      box.current.scrollIntoView({block:'nearest'});
    }
  },[rows.length]);
  if(!rows.length&&!error)return null;
  return <section className={s.works} aria-label="本对话作品" ref={box}>
    <div className={s.head}><strong>本对话作品{rows.length?' · '+rows.length:''}</strong>
      <button type="button" onClick={refresh} aria-label="刷新作品"><RefreshCw size={14}/>刷新</button></div>
    {error&&<span role="alert">{error}{rows.length?' · 以下为上次读取结果':''}</span>}
    {rows.slice(0,all?undefined:3).map(row=><article key={row.id} className={s.work} data-kind={row.kind}>
      <div className={s.line}>
        {row.kind==='script'?<FileText size={16}/>:<Film size={16}/>}
        <strong>{name[row.kind]}</strong><span>{when(row.createdAt)} · {row.model}</span>
        {row.status!=='succeeded'&&<b>{statusLabel[row.status]||'待核对'}</b>}
        <details className={s.bill}><summary>{row.billing==='awaiting_result'?(cashReceiptText({status:row.billing,amount:row.amount},row.status)||workCost(row)):workCost(row)} <ChevronDown size={13}/></summary>
          <div>任务号 {row.id}</div>{row.quoteId&&<div>报价号 {row.quoteId}</div>}{row.taskId&&<div>来源编号 {row.taskId}</div>}
        </details>
      </div>
      {row.missing&&<span>原文件不可用，请按任务号核对。</span>}
      {row.script&&<ScriptVersions row={row} owner={owner} thread={thread} use={apply} saved={refresh}/>}
      {row.files.map(file=>{
        const url='/api/commerce/assets/'+encodeURIComponent(file.id);
        return <div key={file.id} className={s.line}>
          <a href={url} target="_blank" rel="noopener noreferrer">{file.name}</a>
          {/* The authenticated response supplies the attachment name and streams the file. */}
          <a href={url+'?download=1'}><Download size={14}/>下载作品</a>
        </div>;
      })}
      {row.status==='unknown'&&<span>请先核对原任务，避免重复下单。</span>}
    </article>)}
    {rows.length>3&&<button type="button" onClick={()=>showAll(!all)}>{all?'收起较早作品':'查看其余 '+(rows.length-3)+' 项'}</button>}
  </section>;
}
