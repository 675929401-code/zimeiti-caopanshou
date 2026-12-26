'use client';

import {useEffect,useRef,useState} from 'react';
import {Search,FileWarning,CheckCircle2} from 'lucide-react';
import {placements,type Placement,type DiscoveryDisplayRow,type DiscoveryDisplayDetail,type DiscoveryDisplayOverview} from '@/commerce/shared/discovery-display';
import styles from './commerce-discovery.module.css';

const kinds={video:'视频',image:'图片',canvas:'画布'};
const endpoint='/api/admin/commerce/discovery';

async function request<T>(token:string,path='',body?:unknown,signal?:AbortSignal):Promise<T>{
 const res=await fetch(endpoint+path,{method:body?'POST':'GET',cache:'no-store',redirect:'error',
   headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});
 const json=await res.json().catch(()=>null);
 if(!res.ok||!json)throw Error(json?.error||'目录读取失败，请重新读取。');
 return json;
}
const thumb=(url:string)=>url+'?preview=480-v1';
function Thumbnail({url}:{url:string}){
 const [attempt,setAttempt]=useState(0);
 return attempt===2?<FileWarning size={18} aria-label="图片载入失败"/>:
   <img loading="lazy" alt="" src={attempt?url:thumb(url)} onError={()=>setAttempt(n=>Math.min(n+1,2))}/>;
}
function metadata(row:DiscoveryDisplayRow){
 return [kinds[row.kind],row.seconds&&Number(row.seconds.toFixed(1))+' 秒',row.width&&row.height&&row.width+' × '+row.height,
   row.kind==='canvas'?row.referenceCount+' 个节点':row.referenceCount+' 份参考'].filter(Boolean).join(' · ');
}

function CaseDetail({row,token,revision}:{row:DiscoveryDisplayRow;token:string;revision:string}){
 const [detail,setDetail]=useState<DiscoveryDisplayDetail>();
 const [error,setError]=useState('');
 const [mediaError,setMediaError]=useState(false);
 useEffect(()=>{
   if(row.issue)return;
   const ac=new AbortController();
   const params=new URLSearchParams({id:row.id,revision});
   void request<DiscoveryDisplayDetail>(token,'?'+params,undefined,ac.signal)
     .then(data=>{if(!ac.signal.aborted)setDetail(data);})
     .catch(e=>{if(!ac.signal.aborted)setError(e.message);});
   return ()=>ac.abort();
 },[token,row.id,row.issue,revision]);
 if(row.issue)return <p className={styles.warning} role="alert">{row.issue}</p>;
 return <>
   {mediaError?<p role="alert" className={styles.warning}>预览载入失败，请刷新后重试。</p>:
     row.kind==='video'?<video className={styles.preview} aria-label={row.title} controls playsInline preload="none" poster={thumb(row.cover)} src={row.preview} onError={()=>setMediaError(true)}/>:
     <a href={row.preview||row.cover} target="_blank" rel="noreferrer" aria-label="查看原图"><img className={styles.preview} src={row.preview||row.cover} alt={row.title} onError={()=>setMediaError(true)}/></a>}
   {error?<p role="alert">{error}</p>:!detail?<p role="status">正在核对资料…</p>:row.kind==='canvas'?
     <p>画布包含 {detail.nodes} 个节点、{detail.edges} 条连线。</p>:<>
       {detail.references.length>0&&<div><h4>参考素材</h4>
         <div className={styles.refs}>{detail.references.map(ref=><a key={ref.label} href={ref.url} target="_blank" rel="noreferrer">
           {ref.kind==='image'&&<Thumbnail key={ref.url} url={ref.url}/>}{ref.label}
         </a>)}</div></div>}
       <div><h4>公开提示词</h4><p className={styles.prompt} tabIndex={0}>{detail.prompt}</p></div>
     </>}
 </>;
}

export function CommerceDiscoveryPanel({token,canManage,refresh}:{token:string;canManage:boolean;refresh:number}){
 const [data,setData]=useState<DiscoveryDisplayOverview>();
 const [kind,setKind]=useState('all'),[filter,setFilter]=useState('all'),[query,setQuery]=useState('');
 const [selected,setSelected]=useState('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [notice,setNotice]=useState(''),[error,setError]=useState('');
 const [reload,setReload]=useState(0);
 const active=useRef(false),locked=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
   const ac=new AbortController();setLoading(true);setError('');
   void request<DiscoveryDisplayOverview>(token,'',undefined,ac.signal).then(o=>{
     if(!ac.signal.aborted)setData(o);
   }).catch(e=>{if(!ac.signal.aborted){setError(e.message);setData(undefined);}})
     .finally(()=>{if(!ac.signal.aborted)setLoading(false);});
   return ()=>ac.abort();
 },[token,refresh,reload]);
 const rows=data?.rows??[];
 const visible=rows.filter(r=>(kind==='all'||kind===r.kind)&&(filter==='all'||(filter==='issue'?!!r.issue:r.placement===filter))
   &&r.title.toLowerCase().includes(query.trim().toLowerCase()));
 const row=visible.find(r=>r.id===selected)??visible[0];
 async function update(item:DiscoveryDisplayRow,placement:Placement){
   if(!canManage||!data||loading||locked.current||placement===item.placement)return;
   const effect=placement==='hidden'?'会员刷新后将看不到该案例，原文件、收藏记录和已有草稿会保留。':
     placement==='listed'?'会员可从分类和搜索中找到该案例，发现推荐不展示。':'会员可从发现推荐、分类和搜索中找到该案例。';
   if(!window.confirm('将「'+item.title+'」调整为“'+placements[placement]+'”？\n'+effect))return;
   locked.current=true;setSaving(true);setError('');setNotice('');
   try{
     await request(token,'',{id:item.id,placement,revision:data.revision});
     if(active.current){
       setNotice('已保存「'+item.title+'」的展示设置。');
       setSelected(item.id);
     }
   }catch(e){
     if(active.current)setNotice('未确认保存结果。'+(e instanceof Error?e.message:'请核对列表。'));
   }finally{
     if(active.current){setLoading(true);setSaving(false);setReload(n=>n+1);}
     locked.current=false;
   }
 }
 return <section className={styles.panel} aria-label="发现案例管理">
   <header><div><h3>发现案例</h3>
     {data&&<p>共 {rows.length} 个 · 推荐 {rows.filter(r=>r.placement==='featured').length} · 仅分类 {rows.filter(r=>r.placement==='listed').length} · 隐藏 {rows.filter(r=>r.placement==='hidden').length}</p>}</div>
     <div className={styles.filters}>
       <label><Search size={15} aria-hidden/><input type="search" aria-label="搜索案例" placeholder="搜索案例名称" value={query} onChange={e=>setQuery(e.target.value)}/></label>
       <select aria-label="展示位置" value={filter} onChange={e=>setFilter(e.target.value)}>
         <option value="all">全部状态</option>{Object.entries(placements).map(([value,label])=><option key={value} value={value}>{label}</option>)}
         <option value="issue">需检查（{rows.filter(r=>r.issue).length}）</option>
       </select>
     </div>
   </header>
   {notice&&<p role="status">{notice}</p>}
   {error&&<p role="alert" className={styles.warning}>{error} <button type="button" onClick={()=>setReload(n=>n+1)}>重新读取</button></p>}
   {loading&&!data&&<p role="status">正在核对案例和本地素材…</p>}
   {data&&<div className={styles.split} aria-busy={loading||saving}>
     <div className={styles.list}>
       <div className={styles.tabs}>{Object.entries({all:'全部',...kinds}).map(([value,label])=>
         <button type="button" key={value} aria-pressed={value===kind} onClick={()=>setKind(value)}>{label} {rows.filter(r=>value==='all'||r.kind===value).length}</button>)}</div>
       <div className={styles.scroll} key={kind+':'+filter+':'+query} aria-label="案例列表">
         {visible.map(r=><button type="button" key={r.id} className={styles.row} aria-pressed={row?.id===r.id} onClick={()=>setSelected(r.id)}>
           {r.cover?<Thumbnail key={r.cover} url={r.cover}/>:<FileWarning size={22}/>}
           <span><b>{r.title}</b><small>{metadata(r)}</small></span>
           <span className={r.issue?styles.warning:r.placement==='featured'?styles.blue:''}>{r.issue?'需检查':placements[r.placement]}</span>
         </button>)}
         {!row&&<p>没有符合条件的案例。</p>}
       </div>
     </div>
     {row?<article className={styles.detail} aria-label="案例详情" key={row.id+data.revision}>
       <div><h3>{row.title}</h3><p>{metadata(row)}</p></div>
       <div className={styles.actions}>
         {canManage?(Object.keys(placements) as Placement[]).map(value=>
           <button type="button" aria-pressed={value===row.placement} key={value}
             disabled={loading||saving||value===row.placement||!!row.issue&&value!=='hidden'}
             onClick={()=>void update(row,value)}>{value===row.placement&&<CheckCircle2 aria-hidden size={14}/>}{value==='hidden'&&row.placement!=='hidden'?'隐藏':placements[value]}</button>):
           <span>当前展示位置 · {placements[row.placement]}（只读）</span>}
       </div>
       <CaseDetail row={row} token={token} revision={data.revision}/>
     </article>:<div className={styles.detail}><p>切换分类或清空筛选后再试。</p></div>}
   </div>}
 </section>;
}
