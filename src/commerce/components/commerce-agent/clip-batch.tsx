'use client';

import {useRef,useState} from 'react';
import {api} from './runtime-ui';
import {clipSequence,splitAtPauses,type ClipRange} from '@/features/commerce-studio/clip-sequence';
import {parseSubtitles} from '../../shared/member-captions';
import {previewClipBrief} from '../../shared/clip-brief';
import type {EditJob} from '../../server/media-tools';

type Props={
 briefId?:string;assetId:string;duration:number;note:string;write:(v:string)=>void;
 segments:ClipRange[];change:(v:ClipRange[])=>void;applySelection:(v:ClipRange[])=>void;jobs:EditJob[];received:(jobs:EditJob[])=>void;locked:boolean;
};

export function ClipBatch({briefId,assetId,duration,note,write,segments,change,applySelection,jobs,received,locked}:Props){
 const [count,setCount]=useState('2'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,select]=useState('');
 const request=useRef<{id:string;key:string}|null>(null);
 const subtitleFile=useRef<HTMLInputElement>(null);
 const batches=new Map<string,EditJob[]>();
 for(const job of jobs){
  if(job.input.assetId!==assetId||!job.batch)continue;
  const rows=batches.get(job.batch.id)??[];
  rows.push(job);batches.set(job.batch.id,rows);
 }
 const groups=[...batches.values()].sort((a,b)=>b[0].createdAt-a[0].createdAt);
 const current=(batches.get(selected)??groups[0]??[]).sort((a,b)=>a.batch!.index-b.batch!.index);
 const outputs=current.filter(j=>j.status==='succeeded'&&j.assetId);
 const pending=jobs.some(j=>j.status==='running'||j.status==='queued');
 const disabled=locked||busy||!duration;
 const selection=previewClipBrief(note,duration);
 const applied=selection.cuts.length>0&&segments.length===selection.cuts.length&&
   selection.cuts.every((cut,i)=>cut.start===segments[i].start&&cut.end===segments[i].end);
 function useSelection(){
  if(disabled||pending||!selection.cuts.length||applied)return;
  if(segments.length&&!window.confirm('用要求中的时间段替换当前剪辑列表？原视频保持不变。'))return;
  setError('');
  applySelection(selection.cuts);
 }
 function split(){
  setError('');
  const n=Number(count);
  if(!Number.isInteger(n)||n<2||n>16){setError('请选择 2 至 16 段');return;}
  if(duration>300.01){setError('原片超过 5 分钟，请先选择不超过 5 分钟的视频');return;}
  const ms=Math.min(300000,Math.floor(duration*1000));
  if(ms<n*100){setError('每段至少 0.1 秒，请减少段数');return;}
  if(segments.length&&!window.confirm('按原片时长重新均分？当前剪辑列表将被替换。'))return;
  change(Array.from({length:n},(_,i)=>({start:Math.floor(i*ms/n)/1000,end:Math.floor((i+1)*ms/n)/1000})));
 }
 async function fromSubtitles(file?:File){
  if(!file)return;
  setBusy(true);setError('');
  try{
   if(file.size>500000)throw Error('请选择小于 500 KB 的 SRT 文件');
   const cuts=splitAtPauses(parseSubtitles(await file.text()),duration,Number(count));
   if(!segments.length||window.confirm('按字幕停顿重新切片？当前剪辑列表将被替换。'))change(cuts);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function submit(){
  if(disabled||pending||!segments.length)return;
  setBusy(true);setError('');
  try{
   const cuts=clipSequence(segments);
   if(cuts.some(c=>c.end>duration+.01||c.end-c.start<.09999))throw Error('请确认每段都在原片内且至少 0.1 秒');
   const key=JSON.stringify(cuts);
   if(request.current?.key!==key)request.current={id:crypto.randomUUID(),key};
   const reply=await api<{jobs:EditJob[]}>('/api/commerce/media-tools',{action:'export-clips',briefId,requestId:request.current.id,assetId,segments:cuts});
   if(reply.jobs.length!==cuts.length||!reply.jobs[0]?.batch)throw Error('未收到完整清单，请核对导出记录');
   select(reply.jobs[0].batch.id);received(reply.jobs);
  }catch(e){setError((e as Error).message+'。请先核对下方记录，再重试原请求。');}
  finally{setBusy(false);}
 }
 async function zip(){
  setBusy(true);setError('');
  try{
   const entries:Record<string,Uint8Array>={};
   let remaining=160*1024*1024;
   for(const row of outputs){
    const res=await fetch('/api/commerce/assets/'+encodeURIComponent(row.assetId!)+'?download=1',{cache:'no-store',redirect:'error'});
    if(!res.ok||!res.headers.get('content-type')?.startsWith('video/'))throw Error('片段无法读取，请核对资产库');
    if(Number(res.headers.get('content-length'))>remaining)throw Error('所选片段超过 160 MB，请分条下载');
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(!bytes.length||(remaining-=bytes.length)<0)throw Error('片段为空或总大小超过 160 MB，请分条下载');
    entries[String(row.batch!.index+1).padStart(2,'0')+'-'+row.input.start+'s-'+row.input.end+'s.mp4']=bytes;
   }
   const {zipSync}=await import('fflate');
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([new Uint8Array(zipSync(entries,{level:0}))],{type:'application/zip'}));
   link.download='内容切片.zip';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="ca-clip-batch" aria-label="内容切片">
  <textarea rows={2} aria-label="切片要求" maxLength={12000} placeholder="例如，保留 0–3 秒、6–9 秒" value={note} onChange={e=>{setError('');write(e.target.value);}}/>
  {selection.issue?<small role="status">{selection.issue}</small>:selection.cuts.length>0?<div data-testid="clip-brief-preview">
   <small role="status">{applied?'已填入时间线':'待选片段'}　{selection.cuts.map(c=>c.start+'–'+c.end+' 秒').join('、')}</small>
   {!applied&&<button type="button" disabled={disabled||pending} onClick={useSelection}>填入时间线</button>}
  </div>:note.trim()&&duration>0?<small>请在时间线上选段，或写明要保留的时间，如“取 0–3 秒、6–9 秒”。</small>:null}
  <div><input aria-label="均分段数" type="number" min={2} max={16} step={1} value={count} onChange={e=>setCount(e.target.value)}/>
   <button type="button" disabled={disabled} onClick={split}>均分原片</button>
   <button type="button" disabled={disabled} onClick={()=>subtitleFile.current?.click()}>按字幕停顿切片</button>
   <input hidden ref={subtitleFile} type="file" accept=".srt" aria-label="切片字幕文件" onChange={e=>{void fromSubtitles(e.target.files?.[0]);e.target.value='';}}/></div>
  <small>也可导入原片 SRT，优先在较长的句间停顿处分段。</small>
  <small>在时间线调整顺序。顶部导出合成一条，分别导出保留每段原声，每条 ¥0.00。</small>
  <button type="button" disabled={disabled||pending||!segments.length} onClick={()=>void submit()}>分别导出 {segments.length} 条</button>
  {error&&<small role="alert">{error}</small>}
  {groups.length>1&&<select aria-label="切片导出记录" value={current[0]?.batch?.id} onChange={e=>select(e.target.value)}>{groups.map(g=><option key={g[0].batch!.id} value={g[0].batch!.id}>{new Date(g[0].createdAt).toLocaleString('zh-CN')} · {g.length} 条</option>)}</select>}
  {!!current.length&&<small role="status">切片已完成 {outputs.length} / {current[0].batch!.count} · 费用 ¥0.00</small>}
  {outputs.length>1&&<button disabled={busy} onClick={()=>void zip()}>打包下载已完成的切片</button>}
  {current.map(j=>{
   const label='第 '+(j.batch!.index+1)+' 段 · '+j.input.start+'–'+j.input.end+' 秒';
   return j.status==='succeeded'&&j.assetId?<a key={j.id} href={'/api/commerce/assets/'+j.assetId+'?download=1'}>下载{label}</a>:
    <small key={j.id}>{label} · {j.status==='failed'?j.error:j.status==='queued'?'排队中':'处理中'}{j.status==='failed'&&<button disabled={disabled} onClick={()=>{change([{start:j.input.start,end:j.input.end}]);request.current=null;}}>仅载入此段</button>}</small>;
  })}
 </section>;
}
