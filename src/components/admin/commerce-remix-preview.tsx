'use client';

import {useEffect,useRef,useState} from 'react';
import {depthMemberIssues,depthMemberModels,depthMemberUrl,type DepthMemberModel} from '@/commerce/shared/depth-member-catalog';
import {depthOptionHint} from '@/commerce/shared/depth-model-choice';
import {COMMERCE_REFERENCE_MAX_DURATION} from '@/commerce/shared/video-generation-capabilities';
import {depthDuration} from '@/commerce/server/depth-video-clone-schema';

type Catalog={models:DepthMemberModel[];depthFundingPendingIds?:string[];depthRefreshPending?:boolean;
  settingsOptions?:{resolutionOptions?:string[];nativeDurations?:number[]};releaseVersion?:number};
const field='mt-1 block w-full rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-sm text-[var(--foreground)] focus-visible:outline-blue-600';
const start={width:'720',height:'1280',seconds:'15',duration:'10',images:'2',audio:'voice',aspectRatio:'9:16',resolution:'720p'};

export function CommerceRemixPreview({token}:{token:string}){
 const [form,setForm]=useState(start);
 const [result,setResult]=useState<{models:DepthMemberModel[];alternatives:string;version?:number;time:string}>();
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 function change(key:keyof typeof start,value:string){
   pending.current?.abort();setBusy(false);setError('');setResult(undefined);
   setForm(f=>({...f,[key]:value}));
 }
 async function check(){
   pending.current?.abort();
   const ac=new AbortController();pending.current=ac;
   setBusy(true);setError('');setResult(undefined);
   try{
     const source={width:Number(form.width),height:Number(form.height),durationSeconds:Number(form.seconds)};
     const duration=depthDuration(source.durationSeconds,Number(form.duration));
     const input={source,duration,images:Number(form.images),voice:form.audio==='voice',resolution:form.resolution,aspectRatio:form.aspectRatio};
     const optionsForRead={headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',
       signal:AbortSignal.any([ac.signal,AbortSignal.timeout(20000)])} as const;
     const session=await fetch('/api/commerce/session',optionsForRead);
     if(!session.ok)throw Error('请重新登录后核对会员模型。');
     const res=await fetch(depthMemberUrl(input),optionsForRead);
     if(!res.ok)throw Error('无法读取会员模型，请刷新并核对登录状态。');
     const catalog:Catalog=await res.json();
     if(ac.signal.aborted)return;
     const models=depthMemberModels(catalog).filter(model=>{
       const {material,settings}=depthMemberIssues(model,input,form.audio!=='silent');
       return !material&&!settings;
     });
     const options=catalog.settingsOptions;
     const durations=options?.nativeDurations||[];
     const range=durations.length>2&&durations.every((d,i)=>d===durations[0]+i)
       ?durations[0]+'–'+durations[durations.length-1]:durations.join('、');
     const alternatives=[options?.resolutionOptions?.join(' / '),range&&range+' 秒'].filter(Boolean).join(' · ');
     setResult({models,alternatives,version:catalog.releaseVersion,time:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
   }catch(e){if(!ac.signal.aborted)setError(e instanceof Error&&e.name==='Error'?e.message:'读取超时或连接中断，请重试。');}
   finally{if(!ac.signal.aborted)setBusy(false);}
 }
 function number(key:'width'|'height'|'seconds'|'duration',label:string,min:number,max:number,step=1){
   return <label className="w-[90px]">{label}<input type="number" className={field} value={form[key]} min={min} max={max} step={step} required onChange={e=>change(key,e.target.value)}/></label>;
 }
 function select(key:'aspectRatio'|'resolution'|'images'|'audio',label:string,values:string[],labels=values){
   return <label>{label}<select aria-label={label} className={field} value={form[key]} onChange={e=>change(key,e.target.value)}>
     {values.map((v,i)=><option key={v} value={v}>{labels[i]}</option>)}</select></label>;
 }
 return <section aria-label="复刻模型核对" className="rounded-2xl border border-[var(--border)] bg-white p-5">
   <h3 className="font-semibold">核对会员可选模型</h3>
   <p className="mt-1 text-sm text-[var(--muted-foreground)]">深度复刻、分镜复刻、元素替换和超越复刻共用这套筛选条件。只查目录，不提交任务或扣费。</p>
   <form onSubmit={e=>{e.preventDefault();void check();}} className="mt-3 flex flex-wrap items-end gap-3 text-xs text-[var(--muted-foreground)]">
     {number('width','原片宽度',1,32768)}{number('height','原片高度',1,32768)}
     {number('seconds','原片秒数',4,COMMERCE_REFERENCE_MAX_DURATION+0.4,0.001)}
     {select('images','参考图数量',Array.from({length:10},(_,i)=>String(i)))}
     {select('audio','声音',['voice','generate','silent'],['参考音色','生成声音','无声'])}
     {select('aspectRatio','输出画幅',['9:16','16:9','1:1','3:4','4:3','21:9'])}
     {select('resolution','分辨率',['480p','720p','1080p','2k','4k'])}
     {number('duration','成片秒数',4,COMMERCE_REFERENCE_MAX_DURATION)}
     <button type="submit" disabled={busy} className="rounded-lg bg-[#075eb4] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{busy?'核对中…':'核对可选模型'}</button>
   </form>
   {error&&<p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
   {result&&<div role="status" className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-3 text-sm">
     <span className="text-[var(--muted-foreground)]">{result.time} {result.version?' · 配置 v'+result.version:''} · {result.models.length} 个匹配</span>
     {result.models.map(model=><span key={model.id} className="rounded-lg bg-[#edf6ff] px-3 py-2 text-[#07569f]">
       <b>{model.displayName}</b>　{depthOptionHint(model,form.resolution,'','')}</span>)}
     {!result.models.length&&<span>当前组合没有可选模型。{result.alternatives?'可分别核对 '+result.alternatives:'请调整素材或稍后重查。'}</span>}
   </div>}
 </section>;
}
