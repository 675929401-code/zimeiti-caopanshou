"use client";
import {useEffect,useRef,useState} from 'react';
import {toast} from 'sonner';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {archiveText,profileChange,blankStudy,phases,studyText,trend,type Work,type WorkHead,type Phase,type Study} from '@/lib/business-ip/creator-work';
import {BIP_STEPS} from '@/lib/business-ip/catalog';
import {PUBLISH_AGENT,REVIEW_AGENT,SCRIPT_AGENT,PLANNER_AGENT} from '@/lib/business-ip/creator';
import {CreatorReader} from './creator-reader';
import css from './creator-archive.module.css';

export type SaveChoice={agent?:string;text?:string;scope:string};
const endpoint='/api/business-ip/works';
function suggestPhase(id?:string):Phase{
 if(id===PUBLISH_AGENT)return '发布资料';
 if(id===SCRIPT_AGENT)return '文案';
 if(id===PLANNER_AGENT)return '选题';
 if(id===REVIEW_AGENT||id===BIP_STEPS[5].id)return '评论与复盘';
 return '定位与主页';
}
const infoFields=[
 ['account','账号代称','例如 栗子的窗台'],['published','发布时间',''],['observed','统计时间',''],['play','累计播放次数','完整数字'],
 ['period','主页周期（按示例可比两期）','2026-12-01 至 2026-12-07'],['visits','主页访客人数','同周期去重人数'],['follows','由主页新增关注人数','请勿填账号总涨粉']
] as const;
export function CreatorArchive({token,start,close,useText:onInsert}:{token:string;start:SaveChoice;close:()=>void;useText:(value:string)=>void}){
 const [items,setItems]=useState<WorkHead[]>([]),[work,setWork]=useState<Work|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[more,setMore]=useState(false);
 const [title,setTitle]=useState(''),[mode,setMode]=useState<'view'|'record'|'write'>(start.text?'write':'view');
 const [phase,setPhase]=useState<Phase>(start.text?suggestPhase(start.agent):'实际发布');
 const [study,setStudy]=useState<Study>(blankStudy);
 const [body,setBody]=useState(start.text||''),[selected,setSelected]=useState<string[]>([]);
 const [search,setSearch]=useState('');
 const lock=useRef(false),version=useRef(0);
 const workId=useRef(''),entryId=useRef('');
 const [pendingChoice,setPendingChoice]=useState('');
 const current=work?archiveText(work,selected):'';
 const dirty=mode==='record'?Object.entries(study).some(([k,v])=>k!=='channel'&&!!v):body!== (start.text||'')&&!!body.trim();
 const resetKeys=()=>{workId.current='';entryId.current=''};
 async function call<T,>(params='',payload?:object):Promise<T>{
  const r=await fetch(endpoint+params,{method:payload?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(18000)});
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'无法访问作品，请重新登录后重试。');
  return data;
 }
 async function run(fn:()=>Promise<void>){
  if(lock.current)return;
  lock.current=true;setBusy(true);setNotice('');
  try{await fn()}catch(e){setNotice(e instanceof Error?e.message:'读取失败，请重试。')}
  finally{setBusy(false);lock.current=false}
 }
 const loadList=async()=>{
  const all:WorkHead[]=[];
  for(let p=0;p<=5000;p++){
   const page=await call<{items:WorkHead[];more:boolean}>('?page='+p);
   all.push(...page.items);if(!page.more)break;
  }
  const distinct=Array.from(new Map(all.map(row=>[row.id,row])).values());setItems(distinct);return distinct;
 };
 async function open(id:string,keep=false){
  const next=id?await call<Work>('?id='+id):null;
  setWork(next);setTitle(prev=>next?.title||(keep&&!id?prev:''));setSelected([]);setMore(false);setPendingChoice('');
  if(!keep){setMode(next?'view':'write');setBody('');setStudy(blankStudy);setPhase('实际发布');resetKeys()}
 }
 useEffect(()=>{
  const v=++version.current;
  const init=async()=>{
   setBusy(true);
   try{
    const all=await loadList();
    if(v!==version.current)return;
    if(!start.text&&all.length)await open(all[0].id);
    else if(!all.length)setMode('write');
   }catch{if(v===version.current)setNotice('暂时无法读取作品，请点击刷新。')}
   finally{if(v===version.current)setBusy(false)}
  };
  void init();return ()=>{version.current++};
  // The owner and conversation form the parent key.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[token]);
 const metric=studyText(study);
 const save=()=>void run(async()=>{
  const text=(mode==='record'?metric.text:body)?.trim();
  if(!text)throw Error(mode==='record'?metric.error:'请先填写内容。');
  if(!work&&!title.trim())throw Error('请先给作品起名。');
  if(text.length>16000)throw Error('请把正文缩短到 16000 字以内。');
  const id=work?.id||(workId.current ||=crypto.randomUUID());
  await call('',{id,title,action:'add',revision:work?.revision||0,key:entryId.current ||=crypto.randomUUID(),phase:mode==='record'?'效果记录':phase,text});
  toast.success('已存入作品档案');await open(id);await loadList();
 });
 function mutate(action:'rename'|'remove'|'delete',key?:string){
  if(!work)return;
  void run(async()=>{
   await call('',{id:work.id,revision:work.revision,action,title,key});
   const all=await loadList();
   await open(action==='delete'?all[0]?.id||'':work.id);
   toast.success(action==='rename'?'名称已修改':'已删除');
  });
 }
 const closeSafe=()=>{if(!busy&&(!dirty||window.confirm('关闭后本次未保存的输入会丢失，确定关闭？')))close()};
 const note=work?[trend(work.entries),profileChange(work.entries)].filter(Boolean).join('\n'):'';
 const saveMode=mode!=='view';
 return <Dialog open onOpenChange={v=>{if(!v)closeSafe()}}><DialogContent className={css.panel}>
 <div className={css.top}><DialogTitle>作品档案</DialogTitle><DialogDescription>每条视频一份档案。换个对话也能接着做，只有你勾选的内容会加入输入框。</DialogDescription></div>
 <div className={css.main}>
 <div className={css.bar}>
 <input type="search" aria-label="查找作品" placeholder="查找作品" value={search} onChange={e=>setSearch(e.target.value)}/>
 <select aria-label="选择作品" disabled={busy} value={work?.id||''} onChange={e=>{const id=e.target.value;if(mode==='record'&&dirty&&!window.confirm('切换后将清空未保存的效果记录，继续？'))return;void run(()=>open(id,mode==='write'))}}>
 <option value="">＋ 新作品</option>{items.filter(i=>i.id===work?.id||i.title.includes(search.trim())).map(i=><option key={i.id} value={i.id}>{i.title} · {new Date(i.updated_at).toLocaleDateString('zh-CN')}</option>)}</select>
 <button disabled={busy} type="button" onClick={()=>void run(async()=>{await loadList();await open(work?.id||'',true)})}>刷新</button>
 {work&&!saveMode&&<button type="button" disabled={busy} onClick={()=>setMore(!more)}>管理</button>}
 </div>
 {(!work||more)&&<div className={css.bar}><input aria-label="作品名称" maxLength={90} placeholder="作品名，例如 栗子换猫窝" value={title} onChange={e=>setTitle(e.target.value)}/>
 {work&&<><button type="button" disabled={busy||!title.trim()} onClick={()=>mutate('rename')}>改名</button><button type="button" className={css.danger} disabled={busy} onClick={()=>{if(window.confirm('永久删除《'+work.title+'》及全部档案记录？已发送的对话不受影响。'))mutate('delete')}}>删除作品</button></>}</div>}
 {work&&<div className={css.bar}>{(['view','write','record'] as const).map((x,i)=><button type="button" key={x} aria-pressed={mode===x} disabled={busy} onClick={()=>{setMode(x);setNotice('');setMore(false);entryId.current=''}}>{['版本记录','存入内容','记录效果'][i]}</button>)}</div>}
 {note&&<p className={css.note}>{note}</p>}
 {mode==='view'&&work&&<>
 <p className={css.help}>勾选本次要用的版本。发布时改过标题或文案，请在「存入内容」里补一份实际发布版。</p>
 {work.entries.slice().reverse().map(e=><div className={css.entry} key={e.key}>
 <div className={css.bar}><label><input type="checkbox" checked={selected.includes(e.key)} onChange={ev=>setSelected(ev.target.checked?[...selected,e.key]:selected.filter(k=>k!==e.key))}/> {e.phase}　{new Date(e.at).toLocaleString('zh-CN')}</label>
 {more&&work.entries.length>1&&<button type="button" className={css.danger} disabled={busy} onClick={()=>{if(pendingChoice===e.key)mutate('remove',e.key);else setPendingChoice(e.key)}}>{pendingChoice===e.key?'确认删除本版':'删除本版'}</button>}</div>
 <details><summary>{e.text.slice(0,75)}{e.text.length>75?'…':''}</summary><p>{e.text}</p></details>
 </div>)}
 {current.length>12000&&<p>已超过 12000 字，请减少勾选的版本。</p>}</>}
 {mode==='write'&&<>
 <div className={css.bar}><label>保存阶段</label><select aria-label="保存阶段" value={phase} onChange={e=>setPhase(e.target.value as Phase)}>{phases.map(x=><option key={x}>{x}</option>)}</select></div>
 <textarea aria-label="保存内容" rows={7} value={body} onChange={e=>setBody(e.target.value)} placeholder="粘贴实际发布的标题、封面字、文案及日期，或记录下一条想验证什么。"/>
 <p className={css.help}>保存在本人账号下，直到自行删除。每次新增一版，保留原稿。请先去掉联系方式和无关个人信息。</p>
 </>}
 {mode==='record'&&<>
 <div className={css.grid}>{infoFields.map(([key,label,hint])=><label key={key}>{label}<input type={key==='observed'||key==='published'?'datetime-local':'text'} placeholder={hint} maxLength={80} value={study[key]} onChange={e=>setStudy({...study,[key]:e.target.value})}/></label>)}
 <label>流量来源<select value={study.channel} onChange={e=>setStudy({...study,channel:e.target.value})}>{['自然','付费','混合','未知'].map(x=><option key={x}>{x}</option>)}</select></label></div>
 <textarea rows={3} aria-label="补充作品数据" placeholder="补充完播率、片长、原稿对应掉点或评论。请勿粘贴客户身份信息。" value={study.note} onChange={e=>setStudy({...study,note:e.target.value})}/>
 <CreatorReader value={study.note} onAdd={note=>setStudy({...study,note})}/>
 {metric.text?<p className={css.note}>{metric.text}</p>:<p className={css.help}>{metric.error}</p>}</>}
 </div>
 <div className={css.bottom}>{notice&&<p role="alert">{notice}</p>}<div className={css.bar}>
 <button type="button" disabled={busy} onClick={closeSafe}>关闭</button>
 {saveMode?<button className={css.primary} type="button" disabled={busy||mode==='record'&&!metric.text} onClick={save}>{busy?'处理中…':'保存到作品'}</button>:<button className={css.primary} type="button" disabled={busy||!selected.length||current.length>12000} onClick={()=>{onInsert(current);close()}}>加入当前对话草稿（{selected.length}）</button>}</div></div>
 </DialogContent></Dialog>
}
