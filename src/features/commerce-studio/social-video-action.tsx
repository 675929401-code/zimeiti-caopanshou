'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from '@/commerce/components/commerce-agent/runtime-ui';
import {SocialDownloads,SocialCandidates} from './social-video-details';
import type {SocialVideoResult} from '@/commerce/shared/social-video';

const endpoint='/api/commerce/studio/social-video';
const captions:Record<string,string>={quoted:'待确认',charging:'核对扣款',dispatching:'正在提交',polling:'正在解析',unknown:'原单待核对',saving:'正在保存原片',settling:'正在结算',done:'已完成',refunding:'正在退款',failed:'未交付'};
const running=['polling','saving','settling','refunding'];
function payment(job:SocialVideoResult){
 if(job.price===0)return '免费';
 const amount='¥'+job.price.toFixed(2);
 if(job.refunded)return '已退回 '+amount;
 if(job.charged)return '已扣 '+amount;
 return (job.status==='quoted'?'报价 ':'原单金额 ')+amount;
}
async function lookup(id:string){
 const {job}=await api<{job:SocialVideoResult}>(endpoint+'?id='+encodeURIComponent(id));
 if(job.id!==id)throw Error('原单编号不一致，请稍后再查');
 return job;
}

export function SocialVideoAction({skill}:{skill:string}){
 const [source,setSource]=useState(''),[job,setJob]=useState<SocialVideoResult>(),[history,setHistory]=useState<SocialVideoResult[]>([]);
 const [error,setError]=useState(''),[historyFailed,setHistoryFailed]=useState(false),[busy,setBusy]=useState(false);
 const [uncertain,setUncertain]=useState(false);
 const lock=useRef(false),alive=useRef(true),loadId=useRef(0);
 const reload=useCallback(async()=>{
  const n=++loadId.current;
  try{
   const r=await api<{jobs:SocialVideoResult[]}>(endpoint);
   if(alive.current&&n===loadId.current){
    setHistory(r.jobs.filter(j=>skill==='multi-download'||j.platform!=='xiaohongshu'));
    setHistoryFailed(false);
   }
  }catch{if(alive.current&&n===loadId.current)setHistoryFailed(true);}
 },[skill]);
 useEffect(()=>{alive.current=true;void reload();return()=>{alive.current=false;};},[reload]);

 const act=useCallback(async(action:'quote'|'confirm'|'refresh'|'lookup',prior?:SocialVideoResult)=>{
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   let next:SocialVideoResult;
   if(action==='quote'){
    next=(await api<{job:SocialVideoResult}>(endpoint,{action,source,skill})).job;
   }else{
    if(!prior)return;
    const id=prior.id;
    if(action==='lookup'){
     next=await lookup(id);
    }else{
     try{
      next=(await api<{job:SocialVideoResult}>(endpoint,{action,id})).job;
      if(next.id!==id)throw Error('原单编号不一致');
     }catch(e){
      if(!alive.current)return;
      // Reconcile a lost POST response with a read. Never repeat the POST here.
      next=await lookup(id);
      if(next.status===prior.status){
       setError(next.status==='quoted'?'尚未查到确认结果，请先查询原单。'+(e as Error).message:(e as Error).message);
      }
     }
    }
   }
   if(!alive.current)return;
   setJob(next);
   setUncertain(action==='confirm'&&next.status==='quoted');
   if(next.status!=='quoted')void reload();
  }catch(e){
   if(!alive.current)return;
   if(prior){
    setJob(prior);setUncertain(true);
    setError('暂时查不到原单状态。请稍后查询原单，避免重复提交。');
   }else setError((e as Error).message);
  }finally{lock.current=false;if(alive.current)setBusy(false);}
 },[source,reload,skill]);
 useEffect(()=>{
  if(!job||busy||error||uncertain||!running.includes(job.status))return;
  const t=setTimeout(()=>void act('refresh',job),3500);
  return()=>clearTimeout(t);
 },[job,busy,error,uncertain,act]);
 function changeSource(value:string){
  if(lock.current)return;
  setSource(value);setJob(undefined);setError('');setUncertain(false);
 }
 const checkOnly=uncertain||job?.status==='unknown';
 return <section className="cs-document-action cs-work-import" aria-label="作品解析工作区" aria-busy={busy}>
  <label>{skill==='multi-download'?'抖音作品、小红书笔记或原视频链接':'抖音作品链接或作品号'}
   <input value={source} disabled={busy} onChange={e=>changeSource(e.target.value)} placeholder="粘贴你有权使用的作品链接"/>
  </label>
  {skill==='douyin-collect'&&<SocialCandidates history={history} choose={changeSource}/>}
  <button disabled={busy||!source.trim()||checkOnly} onClick={()=>void act('quote')}>获取解析报价</button>
  {!job&&!error&&<small>先获取报价，确认后才开始解析。完成后可在此下载原片，或到资产中找回。</small>}
  {job&&<div className="cs-import-receipt" aria-live="polite">
   <p>{uncertain?'状态待核对':captions[job.status]||job.status} · {job.mediaLink?'小红书媒体文件':(job.platform==='xiaohongshu'?'小红书笔记 ':'作品 ')+job.workId} · {uncertain?'原单金额 ¥'+job.price.toFixed(2):payment(job)}</p>
   {(uncertain||job.status!=='quoted')&&<small style={{overflowWrap:'anywhere'}}>解析单号 {job.id}</small>}
   {checkOnly?<div><button disabled={busy} onClick={()=>void act('lookup',job)}>查询原单</button> 请勿重复支付。需要协助时请提供解析单号。</div>:<>
    {job.status==='quoted'&&<button disabled={busy} onClick={()=>void act('confirm',job)}>{job.price===0?'免费解析原片':'确认解析并支付 ¥'+job.price.toFixed(2)}</button>}
    {job.status==='charging'&&<><button disabled={busy} onClick={()=>void act('lookup',job)}>查询原单</button>
     <button disabled={busy} onClick={()=>void act('confirm',job)}>继续原单支付 ¥{job.price.toFixed(2)}</button></>}
    {(running.includes(job.status)||job.status==='dispatching')&&<button disabled={busy} onClick={()=>void act('refresh',job)}>刷新原单</button>}
   </>}
   {!uncertain&&job.error&&<p role="status">{job.error}</p>}
   {!uncertain&&job.asset&&<><video controls preload="metadata" src={job.asset.url} style={{maxWidth:'100%',maxHeight:260}}/><p>{job.title}</p><a href={job.asset.url+'?download=1'} download={job.asset.name}>下载原片 MP4</a>
    {skill==='douyin-download'&&<SocialDownloads key={job.id} job={job}/>}
    {typeof job.likes==='number'&&<p>采集时点赞数 {job.likes}</p>}
    {job.caption&&<details open={skill==='douyin-collect'}><summary>口播文案</summary>{job.caption}</details>}
   </>}
  </div>}
  {error&&<p role="alert">{error}</p>}
  {historyFailed&&<p role="alert">暂时无法读取作品解析记录。<button disabled={busy} onClick={()=>void reload()}>重新读取记录</button></p>}
  {history.length>0&&<details><summary>作品解析记录</summary>{history.map(h=><button key={h.id} disabled={busy} onClick={()=>void act('lookup',h)}>{h.title||h.workId} · {captions[h.status]} · {payment(h)}</button>)}</details>}
 </section>;
}
