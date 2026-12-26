'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowLeft,ArrowUp,CheckCircle2,Clock3,Download,Film,FolderOpen,LoaderCircle,Music,Play,RefreshCw,Trash2,Video} from 'lucide-react';
import {ResultShare} from './result-share';
import {AssetPicker} from './asset-picker';
import {MixBriefs,type LoadedBrief} from './edit-brief';
import {CaptionAction} from '@/features/commerce-studio/caption-action';
import {api,type Runtime,type UIAsset} from './runtime-ui';
import type {MaterialSlot} from './catalog';
import {splitRemixSources,secondsText,remixCutLimit,type RemixCut} from '../../shared/remix-cut-list';
import './hot-video-remix.css';

type AspectRatio='9:16'|'16:9'|'1:1';
type ClipMode='automatic'|'manual';
type RemixStatus='queued'|'running'|'succeeded'|'failed';
type Snapshot={assetId:string;name:string;type:string;size:number;sha256:string;duration:number;hasAudio:boolean};
type Clip={assetId:string;start:number;duration:number;order:number};
type RemixSettings={targetDuration:number;aspectRatio:AspectRatio;preserveSourceAudio:boolean;bgmVolume:number;width:number;height:number;fps:number};
type ResultAsset={id:string;name:string;type:string;size:number;sha256:string;createdAt:string|number;source:string;jobId?:string;url?:string};
type RemixQuote={
 id:string;quoteId:string;requestId:string;createdAt:string|number;expiresAt:string|number;inputFingerprint:string;
 sourceSnapshots:Snapshot[];bgmSnapshot?:Snapshot;clipPlan:Clip[];settings:RemixSettings;
 pricing:{currency:'CNY';payableTotal:number;estimatedTotalCost:number;billingUnit:'local_free'};
 execution:{engine:'local-ffmpeg';networkRequired:false;walletRequired:false};
};
type RemixJob={
 id:string;quoteId:string;requestId:string;status:RemixStatus;createdAt:string|number;updatedAt:string|number;
 startedAt?:string|number;finishedAt?:string|number;progress:number;settings:RemixSettings;
 sourceSnapshots:Snapshot[];bgmSnapshot?:Snapshot;clipPlan:Clip[];events:{at:string|number;stage:string}[];
 resultAsset?:ResultAsset;error?:string;recoveryAttempts?:number;recoveredAt?:string|number;
};

const sourceSlot:MaterialSlot={id:'hot-remix-source',label:'二创源视频',min:1,max:3,kinds:['video']};
const bgmSlot:MaterialSlot={id:'hot-remix-bgm',label:'背景音乐',min:0,max:1,kinds:['audio']};
const statusText:Record<RemixStatus,string>={queued:'排队中',running:'处理中',succeeded:'已完成',failed:'处理失败'};

function dateText(value:string|number|undefined){if(value===undefined)return '';const date=new Date(value);return Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN');}
function sizeText(bytes:number){return bytes>=1024*1024?`${(bytes/1024/1024).toFixed(2)} MB`:`${Math.max(0,Math.round(bytes/1024))} KB`;}
function resultUrl(job:RemixJob){return job.resultAsset?.url||job.resultAsset&&`/api/commerce/assets/${encodeURIComponent(job.resultAsset.id)}`||'';}
function orderLabel(job:RemixJob){
 return job.clipPlan.map(c=>(job.sourceSnapshots.find(s=>s.assetId===c.assetId)?.name||'视频')+' '+c.start+'s').join(' → ');
}
function ResultCaptions({asset,runtime}:{asset:ResultAsset;runtime:Runtime}){
 const dialog=useRef<HTMLDialogElement>(null);
 return <div className="ca-mix-subtitles">
  <button type="button" onClick={()=>dialog.current?.showModal()}>添加字幕与高亮词</button>
  <dialog ref={dialog} aria-label="成片字幕">
   <header><strong>成片字幕</strong><button type="button" onClick={()=>dialog.current?.close()}>关闭</button></header>
   <p>识别原声或导入 SRT，校对后可下载字幕或另存带字幕的视频。原片保留。</p>
   <CaptionAction runtime={runtime} thread={asset.id} translation={false} onTranslate={()=>{}} fixedSource={asset}/>
  </dialog>
 </div>;
}
function clipNumber(value:string|undefined){return value?.trim()?Number(value):Number.NaN;}
function move<T>(items:T[],index:number,delta:number) {
 const to=index+delta;
 if(to<0||to>=items.length)return items;
 const next=[...items];[next[index],next[to]]=[next[to],next[index]];return next;
}
function equalClipDrafts(sources:UIAsset[],targetDuration:number):RemixCut[]{
 if(!sources.length)return [];
 const total=Math.round(targetDuration*1000),base=Math.floor(total/sources.length);
 return sources.map((asset,index)=>({assetId:asset.id,start:'0',duration:secondsText(index===sources.length-1?total-base*index:base)}));
}

export function HotVideoRemixStudio({runtime,onBack,onNotice,initial,ownerKey,openDraft,openThread}:{openThread?:(id:string)=>void;runtime:Runtime;ownerKey:string;initial?:LoadedBrief;openDraft:(id:string)=>void;onBack:()=>void;onNotice:(message:string)=>void}){
 const saved=initial?.settings;
 const [note,setNote]=useState(initial?.note||'');
 const [sources,setSources]=useState<UIAsset[]>(initial?.assets??[]),[bgm,setBgm]=useState<UIAsset|undefined>(initial?.bgm);
 const [targetDuration,setTargetDuration]=useState(saved?.targetDuration??30),[aspectRatio,setAspectRatio]=useState<AspectRatio>(saved?.aspectRatio??'9:16');
 const [clipMode,setClipMode]=useState<ClipMode>(saved?.clipMode??'automatic'),[clipDrafts,setClipDrafts]=useState<RemixCut[]>(saved?.clipDrafts??[]);
 const [durations,setDurations]=useState<Record<string,number>>({});
 const [preserveSourceAudio,setPreserveSourceAudio]=useState(saved?.preserveSourceAudio??true),[bgmVolume,setBgmVolume]=useState(saved?.bgmVolume??0.18);
 const firstDuration=useRef(!saved);
 useEffect(()=>{
  if(!firstDuration.current||!sources.length||sources.some(s=>!durations[s.id]))return;
  firstDuration.current=false;
  const total=Math.floor(sources.reduce((sum,v)=>sum+durations[v.id],0)*100)/100;
  if(total>=2&&total<30)setTargetDuration(v=>v===30?total:v);
 },[durations,sources]);
 const [picker,setPicker]=useState<'sources'|'bgm'|''>(''),[quote,setQuote]=useState<RemixQuote|null>(null);
 const [jobs,setJobs]=useState<RemixJob[]>([]),[selectedJob,setSelectedJob]=useState<RemixJob|null>(null);
 const [checked,setChecked]=useState<string[]>([]);
 const [alternate,setAlternate]=useState<RemixQuote|null>(null);
 const alternateId=useRef('');
 const finished=jobs.filter(job=>job.status==='succeeded'||job.status==='failed');
 const chosen=finished.filter(job=>checked.includes(job.id));
 const downloads=chosen.flatMap(job=>job.resultAsset?[job.resultAsset]:[]);
 const historyRevision=useRef(0);
 const [busy,setBusy]=useState<'quote'|'confirm'|'refresh'|'download'|'remove'|''>(''),[error,setError]=useState('');
 const [detached,setDetached]=useState(false);
 const linked=initial?.thread&&!detached&&initial.sources.length&&initial.sources.every(id=>sources.some(s=>s.id===id))?initial:undefined;
 const request=useRef<{fingerprint:string;id:string}>({fingerprint:'',id:''});
 const mounted=useRef(true);
 const manualClips=useMemo(()=>clipDrafts.map(clip=>({assetId:clip.assetId,start:clipNumber(clip.start),duration:clipNumber(clip.duration)})),[clipDrafts]);
 const manualTotal=useMemo(()=>manualClips.reduce((sum,clip)=>sum+(Number.isFinite(clip.duration)?clip.duration:0),0),[manualClips]);
 const manualClipError=useMemo(()=>{
  if(clipMode!=='manual'||!sources.length)return '';
  if(!manualClips.length)return '请选择视频旁的“添加片段”，或点击“自动拆分”。';
  const invalidStart=manualClips.findIndex(clip=>!Number.isFinite(clip.start)||clip.start<0);
  if(invalidStart>=0)return `第 ${invalidStart+1} 段开始秒必须是大于或等于 0 的数字。`;
  const invalidDuration=manualClips.findIndex(clip=>!Number.isFinite(clip.duration)||clip.duration<0.1);
  if(invalidDuration>=0)return `第 ${invalidDuration+1} 段片长必须是大于或等于 0.1 秒的数字。`;
  const outside=manualClips.findIndex(clip=>clip.start+clip.duration>durations[clip.assetId]+.02);
  if(outside>=0)return `第 ${outside+1} 段超出原视频时长，请调整开始时间或片长。`;
  if(Math.abs(manualTotal-targetDuration)>0.02)return `手动片段合计 ${manualTotal.toFixed(2)} 秒，必须等于目标时长 ${targetDuration.toFixed(2)} 秒。`;
  return '';
 },[clipMode,sources.length,manualClips,manualTotal,targetDuration,durations]);
 const settingsFingerprint=useMemo(()=>JSON.stringify({sourceAssetIds:sources.map(asset=>asset.id),bgmAssetId:bgm?.id||'',targetDuration,aspectRatio,preserveSourceAudio,bgmVolume,clipMode,clipDrafts}),[sources,bgm,targetDuration,aspectRatio,preserveSourceAudio,bgmVolume,clipMode,clipDrafts]);

 const loadJobs=useCallback(async(silent=false)=>{
  const revision=++historyRevision.current;
  if(!silent)setBusy('refresh');
  try{
   const result=await api<{jobs:RemixJob[]}>('/api/commerce/hot-video-remix');
   if(!mounted.current||historyRevision.current!==revision)return;
   const next=result.jobs||[];
   setJobs(next);
   setSelectedJob(current=>next.find(job=>job.id===current?.id)||next[0]||null);
   setChecked(current=>current.filter(id=>next.some(job=>job.id===id)));
   if(!silent)setError('');
  }catch(reason){if(mounted.current&&!silent)setError((reason as Error).message);}
  finally{if(mounted.current&&!silent)setBusy('');}
 },[]);

 useEffect(()=>{mounted.current=true;void loadJobs(true);return()=>{mounted.current=false;};},[loadJobs]);
 useEffect(()=>{request.current={fingerprint:'',id:''};setQuote(null);setAlternate(null);alternateId.current='';setError('');},[settingsFingerprint]);
 useEffect(()=>{
  if(busy||!jobs.some(job=>job.status==='queued'||job.status==='running'))return;
  const timer=setInterval(()=>void loadJobs(true),3000);
  return()=>clearInterval(timer);
 },[jobs,loadJobs,busy]);

 function addSources(items:UIAsset[]){
  const next=[...sources,...items.filter(item=>!sources.some(value=>value.id===item.id))].slice(0,3);
  setSources(next);setPicker('');
 }
 function removeSource(assetId:string){
  setSources(current=>current.filter(value=>value.id!==assetId));
  setClipDrafts(current=>current.filter(value=>value.assetId!==assetId));
 }
 function moveSource(index:number,direction:-1|1){setSources(current=>move(current,index,direction));}
 function updateClip(index:number,field:'start'|'duration',value:string){
  setClipDrafts(current=>current.map((clip,i)=>index===i?{...clip,[field]:value}:clip));
 }
 function chooseClipMode(mode:ClipMode){
  setClipMode(mode);
  if(mode==='manual'&&!clipDrafts.length)setClipDrafts(equalClipDrafts(sources,targetDuration));
 }
 function splitClips(){
  try{
   const parts=splitRemixSources(sources.map(asset=>({id:asset.id,duration:durations[asset.id]})),targetDuration);
   setClipMode('manual');setClipDrafts(parts.cuts);setTargetDuration(parts.target);setError('');
  }catch(reason){onNotice((reason as Error).message);}
 }
 function addClip(asset:UIAsset){
  if(clipDrafts.length>=remixCutLimit)return;
  const used=manualClips.filter(c=>c.assetId===asset.id&&Number.isFinite(c.start+c.duration));
  const previousEnd=Math.max(0,...used.map(c=>c.start+c.duration));
  const length=durations[asset.id]||targetDuration,start=previousEnd+.1<=length?previousEnd:0;
  const duration=Math.min(length-start,Math.max(.1,targetDuration-manualTotal||3),3);
  setClipMode('manual');setClipDrafts([...clipDrafts,{assetId:asset.id,start:String(+start.toFixed(3)),duration:String(+duration.toFixed(3))}]);
 }
 async function createQuote(){
  if(!sources.length){setError('请先选择 1–3 个源视频。');return;}
  if(clipMode==='manual'&&manualClipError){setError(manualClipError);return;}
  setBusy('quote');setError('');
  try{
   if(request.current.fingerprint!==settingsFingerprint)request.current={fingerprint:settingsFingerprint,id:crypto.randomUUID()};
   const result=await api<{quote:RemixQuote}>('/api/commerce/hot-video-remix',{action:'quote',briefId:linked?.id,requestId:request.current.id,sourceAssetIds:sources.map(asset=>asset.id),...(clipMode==='manual'?{clips:manualClips}:{}),...(bgm?{bgmAssetId:bgm.id}:{}),targetDuration,aspectRatio,preserveSourceAudio,bgmVolume});
   if(mounted.current&&request.current.fingerprint===settingsFingerprint)setQuote(result.quote);
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }
 async function secondPlan(){
  if(!quote||busy||request.current.fingerprint!==settingsFingerprint)return;
  const clips=quote.clipPlan.map(({assetId,start,duration})=>({assetId,start,duration}));
  if(clips.length<2)return;
  const first=clips.shift()!;
  clips.push(first);
  if(clips.every(c=>c.assetId===first.assetId&&c.start===first.start&&c.duration===first.duration)){
   setError('片段完全相同，请先选择不同片段。');return;
  }
  setBusy('quote');setError('');
  try{
   if(!alternateId.current)alternateId.current=crypto.randomUUID();
   const result=await api<{quote:RemixQuote}>('/api/commerce/hot-video-remix',{action:'quote',briefId:linked?.id,requestId:alternateId.current,
    sourceAssetIds:sources.map(v=>v.id),clips,bgmAssetId:bgm?.id,targetDuration,aspectRatio,preserveSourceAudio,bgmVolume});
   if(mounted.current&&request.current.fingerprint===settingsFingerprint)setAlternate(result.quote);
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }
 async function confirm(){
  if(!quote||settingsFingerprint!==request.current.fingerprint||busy)return;
  setBusy('confirm');setError('');
  try{
   type Confirmed={job:RemixJob;created:boolean};
   const url='/api/commerce/hot-video-remix';
   const results=alternate?(await api<{pair:Confirmed[]}>(url,{action:'confirm-pair',quoteIds:[quote.id,alternate.id]})).pair:
    [await api<Confirmed>(url,{action:'confirm',quoteId:quote.quoteId||quote.id})];
   if(!mounted.current)return;
   setQuote(null);setAlternate(null);alternateId.current='';request.current={fingerprint:'',id:''};
   setSelectedJob(results[0].job);setJobs(current=>[...results.map(v=>v.job),...current.filter(job=>!results.some(r=>r.job.id===job.id))]);
   onNotice(results.some(r=>r.created)?'已开始合成 '+results.length+' 条，可以在下方查看进度。':'已恢复合成进度。');
   void loadJobs(true);
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }
 async function removeChecked(){
  if(busy||!chosen.length||!window.confirm('从二创列表移除选中的 '+chosen.length+' 条记录？资产库里的成片会保留。'))return;
  ++historyRevision.current;
  setBusy('remove');setError('');
  try{
   const {removed}=await api<{removed:string[]}>('/api/commerce/hot-video-remix',{action:'remove',ids:chosen.map(job=>job.id)});
   if(!mounted.current)return;
   ++historyRevision.current;
   const next=jobs.filter(job=>!removed.includes(job.id));
   setJobs(next);setChecked([]);
   setSelectedJob(current=>current&&!removed.includes(current.id)?current:next[0]||null);
   onNotice('已从二创列表移除 '+removed.length+' 条记录。');
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }
 async function downloadChecked(){
  if(busy||!downloads.length)return;
  setBusy('download');setError('');
  try{
   const link=document.createElement('a');
   if(downloads.length===1){
    link.href='/api/commerce/assets/'+encodeURIComponent(downloads[0].id)+'?download=1';link.download=downloads[0].name;link.click();return;
   }
   const limit=160*1024*1024;
   if(downloads.reduce((size,asset)=>size+asset.size,0)>limit)throw Error('选中成片超过 160 MB，请分批下载。');
   const entries:Record<string,Uint8Array>={};
   for(const [index,asset] of downloads.entries()){
    const res=await fetch('/api/commerce/assets/'+encodeURIComponent(asset.id)+'?download=1',{cache:'no-store',redirect:'error'});
    if(!res.ok)throw Error('成片不可读取，请刷新后重试。');
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(!mounted.current)return;
    if(bytes.length!==asset.size||!bytes.length)throw Error('成片文件不完整，请重新下载。');
    entries[String(index+1).padStart(2,'0')+'-二创成片.mp4']=bytes;
   }
   const {zipSync}=await import('fflate');
   if(!mounted.current)return;
   const zip=new Uint8Array(zipSync(entries,{level:0}));
   link.href=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));link.download='二创成片.zip';link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 const selectedUrl=selectedJob?resultUrl(selectedJob):'';
 return <section className="ca-hot-remix" aria-label="爆款视频二创工作台">
  <div className="ca-hot-remix-layout">
   <div className="ca-hot-remix-compose">
    <header className="ca-hot-remix-head">
     <button type="button" aria-label="返回" title="返回" onClick={onBack}><ArrowLeft size={17}/></button>
     {linked?.thread&&openThread&&<button type="button" onClick={()=>openThread(linked.thread!)}>回原对话</button>}
     <h1>爆款裂变</h1>
     <div className="ca-hot-remix-free"><CheckCircle2 size={14}/><span><strong>¥0.00</strong>免费合成</span></div>
    </header>
    <section className="ca-hot-remix-card">
     <div className="ca-hot-remix-title"><span>1</span><div><h2>上传视频</h2><p>最多 3 个。可从同一视频选择多个片段。</p></div><button type="button" disabled={!!busy||(!sources.length&&!bgm&&!quote)} onClick={()=>{
      setNote('');firstDuration.current=true;
      setSources([]);setBgm(undefined);setClipDrafts([]);setDurations({});setClipMode('automatic');setTargetDuration(30);setAspectRatio('9:16');
      setDetached(true);setPreserveSourceAudio(true);setBgmVolume(.18);setSelectedJob(null);setChecked([]);setQuote(null);setError('');
     }}>新建</button><button type="button" disabled={sources.length>=3||!runtime.ready} onClick={()=>setPicker('sources')}><FolderOpen size={16}/>选择视频</button></div>
     <MixBriefs ownerKey={ownerKey} open={openDraft} locked={!runtime.ready||!!busy} change={setNote} onNotice={onNotice}
      value={{kind:'mix',thread:linked?.thread,note,sources:sources.map(s=>s.id),music:bgm?.id,settings:{clipMode,clipDrafts,aspectRatio,targetDuration,preserveSourceAudio,bgmVolume}}}/>
     <fieldset className="ca-hot-remix-clip-mode">
      <legend>视频片段</legend>
      <label className={clipMode==='automatic'?'active':''}><input type="radio" name="hot-remix-clip-mode" value="automatic" checked={clipMode==='automatic'} onChange={()=>chooseClipMode('automatic')}/><span><strong>自动均分</strong><small>从每个视频中部截取一段，按列表顺序拼接。</small></span></label>
      <label className={clipMode==='manual'?'active':''}><input type="radio" name="hot-remix-clip-mode" value="manual" checked={clipMode==='manual'} onChange={()=>chooseClipMode('manual')}/><span><strong>手动片段</strong><small>可自动拆分、添加片段，按片段顺序合成。</small></span></label>
     </fieldset>
     {sources.length?<><ol className="ca-hot-remix-sources">{sources.map((asset,index)=><li key={asset.id}>
      <video src={asset.url} preload="metadata" muted playsInline controls onLoadedMetadata={e=>{
       const duration=e.currentTarget.duration;
       if(Number.isFinite(duration)&&duration>0)setDurations(old=>({...old,[asset.id]:duration}));
      }}/>
      <div className="ca-hot-remix-source-main"><strong><b>{index+1}</b>{asset.name}</strong><small>{sizeText(asset.size)} {durations[asset.id]&&' · '+durations[asset.id].toFixed(2)+' 秒'}</small>
       <button type="button" className="ca-cut-add" disabled={clipDrafts.length>=remixCutLimit} onClick={()=>addClip(asset)}>添加片段</button>
      </div>
      <div className="ca-hot-remix-order">
       {clipMode==='automatic'&&<><button type="button" aria-label={`上移 ${asset.name}`} disabled={index===0} onClick={()=>moveSource(index,-1)}><ArrowUp size={15}/></button>
       <button type="button" aria-label={`下移 ${asset.name}`} disabled={index===sources.length-1} onClick={()=>moveSource(index,1)}><ArrowDown size={15}/></button></>}
       <button type="button" aria-label={`移除 ${asset.name}`} onClick={()=>removeSource(asset.id)}><Trash2 size={15}/></button>
      </div>
     </li>)}</ol>
     <div className="ca-hot-remix-clip-summary">
      <span>按时长拆分，交替排列，最多 {remixCutLimit} 段</span>
      <button type="button" onClick={splitClips}>自动拆分</button>
     </div>
     {clipMode==='manual'&&<>
      <ol className="ca-hot-remix-sources ca-cut-list" aria-label="视频片段">{clipDrafts.map((clip,index)=>
       <li key={index}>
        <div className="ca-hot-remix-source-main">
         <strong><b>{index+1}</b>{sources.find(asset=>asset.id===clip.assetId)?.name}</strong>
         <div className="ca-hot-remix-clip-fields">
          <label><span>开始秒</span><input aria-label={`第 ${index+1} 段开始秒`} type="number" min={0} step={0.001} inputMode="decimal" required value={clip.start} onChange={event=>updateClip(index,'start',event.target.value)}/></label>
          <label><span>片段秒数</span><input aria-label={`第 ${index+1} 段片段秒数`} type="number" min={0.1} step={0.001} inputMode="decimal" required value={clip.duration} onChange={event=>updateClip(index,'duration',event.target.value)}/></label>
         </div>
        </div>
        <div className="ca-hot-remix-order">
         <button type="button" aria-label={`上移第 ${index+1} 段`} disabled={index===0} onClick={()=>setClipDrafts(move(clipDrafts,index,-1))}><ArrowUp size={15}/></button>
         <button type="button" aria-label={`下移第 ${index+1} 段`} disabled={index===clipDrafts.length-1} onClick={()=>setClipDrafts(move(clipDrafts,index,1))}><ArrowDown size={15}/></button>
         <button type="button" aria-label={`移除第 ${index+1} 段`} onClick={()=>setClipDrafts(clipDrafts.filter((_,i)=>index!==i))}><Trash2 size={15}/></button>
        </div>
       </li>)}</ol>
      <div className={`ca-hot-remix-clip-summary ${manualClipError?'invalid':'valid'}`} aria-live="polite">
       <span>片段合计 <strong>{manualTotal.toFixed(2)} / {targetDuration.toFixed(2)} 秒</strong></span>
       <button type="button" onClick={()=>setClipDrafts(equalClipDrafts(sources,targetDuration))}>按素材均分</button>
       <button type="button" disabled={manualTotal<2||manualTotal>60} onClick={()=>setTargetDuration(+manualTotal.toFixed(3))}>使用合计时长</button>
      </div>
     </>}</>:<button type="button" className="ca-hot-remix-empty" onClick={()=>setPicker('sources')}><Film size={20}/><strong>选择源视频</strong><span>从带货创作资产库选择，也可上传新视频</span></button>}
     {clipMode==='manual'&&manualClipError&&sources.length>0&&<p className="ca-hot-remix-clip-error" id="hot-remix-clip-error" role="alert">{manualClipError}</p>}
    </section>

    <section className="ca-hot-remix-card">
     <div className="ca-hot-remix-title"><span>2</span><div><h2>画面与音频</h2><p>设置时长、画幅和声音。</p></div></div>
     <div className="ca-hot-remix-fields">
      <label><span>目标时长</span><div><input aria-label="二创目标时长" type="number" min={2} max={60} step={0.001} value={targetDuration} onChange={event=>setTargetDuration(Math.min(60,Math.max(2,Number(event.target.value)||2)))}/><em>秒</em></div></label>
      <label><span>成片比例</span><select aria-label="二创成片比例" value={aspectRatio} onChange={event=>setAspectRatio(event.target.value as AspectRatio)}><option value="9:16">9:16 竖屏</option><option value="16:9">16:9 横屏</option><option value="1:1">1:1 方形</option></select></label>
      <label className="ca-hot-remix-toggle"><input type="checkbox" checked={preserveSourceAudio} onChange={event=>setPreserveSourceAudio(event.target.checked)}/><span><strong>保留源视频声音</strong><small>关闭后只保留背景音乐；未选背景音乐时输出无声视频</small></span></label>
     </div>
     <div className="ca-hot-remix-bgm">
      <Music size={20}/><div><strong>背景音乐（可选）</strong>{bgm?<><span>{bgm.name} · {sizeText(bgm.size)}</span><audio src={bgm.url} controls preload="metadata"/></>:<span>未选择背景音乐</span>}</div>
      <button type="button" disabled={!runtime.ready} onClick={()=>setPicker('bgm')}>{bgm?'更换':'选择音乐'}</button>{bgm&&<button type="button" aria-label="移除背景音乐" onClick={()=>setBgm(undefined)}><Trash2 size={15}/></button>}
     </div>
     {bgm&&<label className="ca-hot-remix-volume"><span>背景音乐音量 <strong>{Math.round(bgmVolume*100)}%</strong></span><input aria-label="背景音乐音量" type="range" min={0} max={1} step={0.01} value={bgmVolume} onChange={event=>setBgmVolume(Number(event.target.value))}/></label>}
    </section>

    <section className="ca-hot-remix-card ca-hot-remix-quote">
     {quote&&<div className="ca-hot-remix-title"><span>3</span><div><h2>剪辑方案</h2><p>核对每段视频的起点和时长，再开始合成。</p></div></div>}
     {!quote?<button type="button" className="ca-hot-remix-primary" aria-describedby={clipMode==='manual'&&manualClipError?'hot-remix-clip-error':undefined} disabled={!runtime.ready||!sources.length||!!busy||(clipMode==='manual'&&!!manualClipError)} onClick={()=>void createQuote()}>{busy==='quote'?<LoaderCircle className="ca-spin" size={17}/>:<Clock3 size={17}/>}查看剪辑方案</button>:<div className="ca-hot-remix-quote-detail">
      <div><span>应付金额<strong>¥{quote.pricing.payableTotal.toFixed(2)}</strong></span><span>执行方式<strong>按顺序拼接</strong></span><span>成片规格<strong>{quote.settings.aspectRatio} · {quote.settings.width}×{quote.settings.height} · {quote.settings.targetDuration} 秒</strong></span></div>
      <ol>{quote.clipPlan.map(clip=><li key={`${clip.assetId}:${clip.order}`}><b>{clip.order+1}</b><span>{quote.sourceSnapshots.find(asset=>asset.assetId===clip.assetId)?.name||clip.assetId}</span><small>{clip.start.toFixed(1)}s → {(clip.start+clip.duration).toFixed(1)}s</small></li>)}</ol>
      <p>方案有效至 {dateText(quote.expiresAt)}。更换素材或调整设置后，请重新查看方案。</p>
      {quote.clipPlan.length>1&&<div className="ca-mix-brief">
       <button type="button" disabled={!!busy} onClick={()=>alternate?setAlternate(null):void secondPlan()}>{alternate?'取消第二版':'增加第二版，首段移到末尾'}</button>
       {alternate&&<><strong>第二版 · ¥{alternate.pricing.payableTotal.toFixed(2)} · 两条合计 ¥{(quote.pricing.payableTotal+alternate.pricing.payableTotal).toFixed(2)}</strong>
        <ol>{alternate.clipPlan.map(c=><li key={c.order}><b>{c.order+1}</b><span>{alternate.sourceSnapshots.find(a=>a.assetId===c.assetId)?.name}</span><small>{c.start.toFixed(1)}s → {(c.start+c.duration).toFixed(1)}s</small></li>)}</ol></>}
      </div>}
      <button type="button" className="ca-hot-remix-primary" disabled={!!busy} onClick={()=>void confirm()}>{busy==='confirm'?<LoaderCircle className="ca-spin" size={17}/>:<Play size={17}/>}{alternate?'合成两条视频':'开始合成'}</button>
     </div>}
     {error&&<p className="ca-hot-remix-error" role="alert">{error}</p>}
    </section>
   </div>

   <aside className="ca-hot-remix-history">
    <header><div><h2>裂变视频</h2><p>离开页面后仍会继续合成，回来即可查看结果。</p></div><button type="button" aria-label="刷新二创任务" disabled={!!busy} onClick={()=>void loadJobs()}><RefreshCw className={busy==='refresh'?'ca-spin':''} size={16}/></button></header>
    {selectedJob?<div className="ca-hot-remix-preview">
     <div className={`ca-hot-remix-status is-${selectedJob.status}`}><span>{statusText[selectedJob.status]}</span><em>{Math.max(0,Math.min(100,Math.round(selectedJob.progress||0)))}%</em></div>
     {selectedUrl?<video src={selectedUrl} controls playsInline preload="metadata"/>:<div className="ca-hot-remix-placeholder">{selectedJob.status==='failed'?<Film size={35}/>:<LoaderCircle className={selectedJob.status==='running'?'ca-spin':''} size={35}/>}<strong>{statusText[selectedJob.status]}</strong><span>{selectedJob.error||'正在合成，完成后可在这里预览和下载。'}</span></div>}
     {selectedJob.resultAsset&&<div className="ca-hot-remix-result"><span>{selectedJob.resultAsset.name}<small>{sizeText(selectedJob.resultAsset.size)}</small></span><a href={`${selectedUrl}?download=1`}><Download size={15}/>下载成片</a><ResultShare key={selectedJob.resultAsset.id} id={selectedJob.resultAsset.id}/></div>}
     <small>¥0.00 · {orderLabel(selectedJob)}</small>
     {selectedJob.resultAsset&&<ResultCaptions key={selectedJob.id} asset={selectedJob.resultAsset} runtime={runtime}/>}
     <dl><div><dt>画幅</dt><dd>{selectedJob.settings.aspectRatio}</dd></div><div><dt>时长</dt><dd>{selectedJob.settings.targetDuration} 秒</dd></div><div><dt>创建时间</dt><dd>{dateText(selectedJob.createdAt)}</dd></div></dl>
    </div>:<div className="ca-hot-remix-placeholder"><Video size={35}/><strong>暂无裂变视频</strong><span>开始合成后，可以在这里查看进度和成片。</span></div>}
    {finished.length>0&&<div className="ca-hot-remix-tools">
     <label><input type="checkbox" checked={chosen.length===Math.min(100,finished.length)&&finished.slice(0,100).every(row=>checked.includes(row.id))} disabled={!!busy} onChange={event=>setChecked(event.target.checked?finished.slice(0,100).map(job=>job.id):[])}/>{finished.length>100?'选前 100 条':'全选'}</label>
     <button type="button" disabled={!!busy||!downloads.length} onClick={()=>void downloadChecked()}>{busy==='download'?'正在打包':'下载成片 ('+downloads.length+')'}</button>
     <button type="button" disabled={!!busy||!chosen.length} onClick={()=>void removeChecked()}>移除 ({chosen.length})</button>
    </div>}
   </aside>
   <aside className="ca-hot-remix-recent" aria-label="最近裂变任务"><strong>最近</strong>
    <div className="ca-hot-remix-job-list">{!jobs.length&&<p>暂无任务</p>}{jobs.map(job=><div className="ca-hot-remix-row" key={job.id}>
     <input type="checkbox" aria-label={'选择 '+orderLabel(job)+' '+dateText(job.createdAt)} checked={checked.includes(job.id)}
       disabled={!!busy||!['succeeded','failed'].includes(job.status)||(!checked.includes(job.id)&&chosen.length>=100)}
       onChange={event=>setChecked(event.target.checked?[...checked,job.id]:checked.filter(id=>id!==job.id))}/>
     <button type="button" className={selectedJob?.id===job.id?'active':''} onClick={()=>setSelectedJob(job)}><span className={`is-${job.status}`}><Film size={17}/></span><div><strong title={orderLabel(job)}>{orderLabel(job)}</strong><small>{statusText[job.status]} · {job.settings.targetDuration} 秒 · {dateText(job.createdAt)}</small></div></button></div>)}</div>
   </aside>
  </div>

  {picker==='sources'&&<AssetPicker runtime={runtime} slot={sourceSlot} existing={sources.map(asset=>({...asset,slot:sourceSlot.id}))} limits={{total:3,byKind:{video:3}}} onSelect={addSources} onClose={()=>setPicker('')}/>}
  {picker==='bgm'&&<AssetPicker runtime={runtime} slot={bgmSlot} existing={[]} limits={{total:1,byKind:{audio:1}}} onSelect={items=>{if(items[0])setBgm(items[0]);setPicker('');}} onClose={()=>setPicker('')}/>}
 </section>;
}
