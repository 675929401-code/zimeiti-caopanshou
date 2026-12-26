'use client';
import {useCallback,useEffect,useEffectEvent,useRef,useState} from 'react';import {api,type UIAsset} from './runtime-ui';
import {composeFrameGrid,orderedGridFrames} from './canvas-frame-grid';
import {frameInput,MAX_FRAME_RESULTS,type FrameInput,type FrameMode,type ExtractedFrame,type FrameExtractionJob} from '../../frame-extraction-types';
import {COMMERCE_REFERENCE_MAX_DURATION} from '../../shared/video-generation-capabilities';
type Reply={ownerId:string;job:FrameExtractionJob|null};
type Pending={ownerId:string;input:FrameInput};
const active=(job:FrameExtractionJob|null)=>!!job&&['queued','running'].includes(job.status);
export function CanvasFrameTools({assetId,contextKey='',remainingSlots=0,appliedTaskIds=[],gridNodeIds,revealGrid,onFrames,uploadGrid,onGrid,onNotice}:{assetId:string;contextKey?:string;remainingSlots?:number;appliedTaskIds?:string[];gridNodeIds?:string[];revealGrid?:(taskId:string)=>void;onFrames?:(frames:ExtractedFrame[],taskId:string)=>void|Promise<void>;
 uploadGrid?:(file:File)=>Promise<UIAsset>;
 onGrid?:(asset:UIAsset,taskId:string,frames:ExtractedFrame[])=>void|Promise<void>;
 onNotice:(s:string)=>void}){
 const gridEnabled=!!(onGrid&&uploadGrid);
 const gridContext=contextKey+':grid';
 const accepts=useCallback((key:string)=>key===contextKey||gridEnabled&&key===gridContext,[contextKey,gridEnabled,gridContext]);
 const notifyRestore=useEffectEvent((message:string)=>onNotice(message));
 const [mode,setMode]=useState<FrameMode>(gridEnabled?'seconds':'shot-starts'),[job,setJob]=useState<FrameExtractionJob|null>(null),[pending,setPending]=useState<Pending|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[applying,setApplying]=useState(false),[applied,setApplied]=useState(''),[error,setError]=useState('');
 const [timestamp,setTimestamp]=useState('0');
 const [gridDone,setGridDone]=useState(''),[composing,setComposing]=useState(false);
 const preview=useRef<{jobId:string;asset:UIAsset}|null>(null);
 const inFlight=useRef<AbortController|null>(null);
 const state=useRef({ownerId:'',key:'',generation:0,sending:false,applying:false,autoAttempted:''});
 const validScope=useCallback((reply:Reply)=>{if(reply.ownerId!==state.current.ownerId)throw Error('登录账号已变化，请刷新画布后核对原任务');if(reply.job&&(reply.job.sourceAssetId!==assetId||!accepts(reply.job.input.contextKey)))throw Error('原抽帧任务不属于当前视频节点');},[assetId,accepts]);
 useEffect(()=>{
  const scope=state.current,generation=++scope.generation;let cancelled=false;setReady(false);setJob(null);setPending(null);setApplied('');setGridDone('');setError('');state.current.autoAttempted='';
  preview.current=null;state.current.sending=false;state.current.applying=false;setComposing(false);setApplying(false);setBusy(false);
  if(!contextKey){setError('请先保存画布，确定视频节点后再抽帧');return;}
  void api<Reply>('/api/commerce/frame-extraction?assetId='+encodeURIComponent(assetId)+'&contextKey='+encodeURIComponent(contextKey)).then(async reply=>{
   if(cancelled||generation!==state.current.generation)return;if(!reply.ownerId)throw Error('无法确认当前抽帧账号');state.current.ownerId=reply.ownerId;state.current.key='ca-frame-request-v1:'+encodeURIComponent(reply.ownerId)+':'+encodeURIComponent(contextKey)+':'+assetId;
   let stored:Pending|null=null;try{const raw=localStorage.getItem(state.current.key);if(raw){const value=JSON.parse(raw) as Pending;const input=frameInput(value.input);if(value.ownerId===reply.ownerId&&input.assetId===assetId&&accepts(input.contextKey))stored={ownerId:value.ownerId,input};}}catch{notifyRestore('原抽帧请求记录无法读取，当前只查询服务器已有任务。');}
   if(!stored&&gridEnabled){
    const sheet=await api<Reply>('/api/commerce/frame-extraction?assetId='+encodeURIComponent(assetId)+'&contextKey='+encodeURIComponent(gridContext));
    if(cancelled||generation!==state.current.generation)return;
    validScope(sheet);
    if(sheet.job&&(!reply.job||sheet.job.createdAt>reply.job.createdAt))reply=sheet;
   }
   if(stored){reply=await api<Reply>('/api/commerce/frame-extraction?requestId='+encodeURIComponent(stored.input.requestId));if(cancelled||generation!==state.current.generation)return;validScope(reply);if(!reply.job)setPending(stored);}
   validScope(reply);setJob(reply.job);if(reply.job){setMode(reply.job.input.mode);if(reply.job.input.requestedMs!==undefined)setTimestamp(String(reply.job.input.requestedMs/1000));try{if(localStorage.getItem(state.current.key+':applied:'+reply.job.id)==='1')setApplied(reply.job.id);if(localStorage.getItem(state.current.key+':grid:'+reply.job.id)==='1')setGridDone(reply.job.id);}catch{}}
   setReady(true);
  }).catch(e=>{if(!cancelled)setError(e.message);});return()=>{cancelled=true;scope.generation++;inFlight.current?.abort();};
 },[assetId,contextKey,gridEnabled,gridContext,accepts,validScope]);
 const liveId=active(job)?job?.id:undefined;
 useEffect(()=>{if(!liveId)return;let cancelled=false;const id=liveId,generation=state.current.generation;const timer=setInterval(()=>{void api<Reply>('/api/commerce/frame-extraction?id='+encodeURIComponent(id)).then(reply=>{if(cancelled||generation!==state.current.generation)return;validScope(reply);if(!reply.job)throw Error('原抽帧任务不存在');setJob(reply.job);setError('');}).catch(e=>{if(!cancelled)setError('原任务查询失败：'+e.message);});},1000);return()=>{cancelled=true;clearInterval(timer);};},[liveId,validScope]);
 async function send(value:Pending){
  if(state.current.sending)return;state.current.sending=true;setBusy(true);setError('');const generation=state.current.generation;
  try{const reply=await api<Reply>('/api/commerce/frame-extraction',{...value.input,ownerId:value.ownerId});if(generation!==state.current.generation)return;validScope(reply);if(!reply.job)throw Error('抽帧任务未返回');setJob(reply.job);setPending(null);onNotice('抽帧请求已保存，可以关闭后查询原任务。');}
  catch(e){if(generation!==state.current.generation)return;try{const reply=await api<Reply>('/api/commerce/frame-extraction?requestId='+encodeURIComponent(value.input.requestId));validScope(reply);if(reply.job){setJob(reply.job);setPending(null);return;}}catch{}setPending(value);setError((e as Error).message+'。请先核对原请求；重试使用同一个请求号。');}
  finally{state.current.sending=false;if(generation===state.current.generation)setBusy(false);}
 }
 function start(asGrid=false){if(!ready||active(job)||state.current.sending||state.current.applying||pending||remainingSlots<1)return;
  if(asGrid&&!gridEnabled)return;
  if(asGrid&&job?.status==='succeeded'&&mode===job.input.mode){void applyGrid(job);return;}
  const requestedMs=Math.round(Number(timestamp)*1000);
  if(mode==='timestamp'&&(!/^\d+(\.\d{1,3})?$/.test(timestamp)||requestedMs<0||requestedMs>=60000)){setError('请输入 0 至 60 秒以内的截帧时间，最多三位小数');return;}
  const value:Pending={ownerId:state.current.ownerId,input:{requestId:crypto.randomUUID(),assetId,mode,contextKey:asGrid?gridContext:contextKey,remainingSlots:asGrid?MAX_FRAME_RESULTS:Math.min(MAX_FRAME_RESULTS,remainingSlots),...(mode==='timestamp'?{requestedMs}:{})}};try{localStorage.setItem(state.current.key,JSON.stringify(value));}catch{onNotice('浏览器无法保留请求号，刷新后将按此视频节点查询服务器记录。');}state.current.autoAttempted='';setPending(value);void send(value);}
 async function applyGrid(target:FrameExtractionJob){
  if(!uploadGrid||!onGrid||target.status!=='succeeded'||state.current.applying||!remainingSlots)return;
  const generation=state.current.generation;
  const storageKey=state.current.key+':grid:'+target.id;
  const controller=new AbortController();
  inFlight.current=controller;
  state.current.applying=true;setComposing(true);setError('');
  const check=async()=>{
   controller.signal.throwIfAborted();
   const reply=await api<Reply>('/api/commerce/frame-extraction?id='+encodeURIComponent(target.id));
   controller.signal.throwIfAborted();validScope(reply);
   if(reply.job?.status!=='succeeded'||reply.job.id!==target.id||reply.job.input.contextKey!==target.input.contextKey||
      reply.job.sourceSha256!==target.sourceSha256)throw Error('原片或抽帧记录已变更，请重新选择。');
  };
  try{
   // If adding the node previously failed, reuse the uploaded image on retry.
   const frames=orderedGridFrames(target);
   if(preview.current?.jobId!==target.id){
    const {file}=await composeFrameGrid(target,controller.signal);
    await check();
    const asset=await uploadGrid(file);
    controller.signal.throwIfAborted();preview.current={jobId:target.id,asset};
   }
   await check();
   await onGrid(preview.current.asset,target.id,frames);
   // The parent can select the new grid, unmounting this inspector during save.
   try{localStorage.setItem(storageKey,'1');}catch{}
   controller.signal.throwIfAborted();
   setGridDone(target.id);
   onNotice('已按时间顺序将 '+frames.length+' 帧拼成一张分镜图。');
  }catch(e){
   if(generation===state.current.generation)setError((preview.current?.jobId===target.id?'分镜图已保存到资产库，放入画布未完成。':'生成分镜图未完成。')+(e as Error).message);
  }finally{
   if(generation===state.current.generation){state.current.applying=false;inFlight.current=null;setComposing(false);}
  }
 }
 async function applyResult(){
  if(!onFrames||!job||job.status!=='succeeded'||state.current.applying)return;
  const target=job,generation=state.current.generation;state.current.applying=true;setApplying(true);setError('');
  try{await onFrames(target.frames,target.id);if(generation!==state.current.generation)return;setApplied(target.id);try{localStorage.setItem(state.current.key+':applied:'+target.id,'1');}catch{}onNotice(`已把 ${target.frames.length} 帧保存到画布。`);}catch(e){if(generation===state.current.generation)setError('图片资产已保留，放入画布未完成：'+(e as Error).message);}finally{state.current.applying=false;if(generation===state.current.generation)setApplying(false);}
 }
 const alreadyApplied=!!job&&(applied===job.id||appliedTaskIds.includes(job.id));
 const gridJob=job?.input.contextKey===gridContext;
 // A removed grid can be added back explicitly without replaying extraction on open.
 const gridSaved=!!job&&(gridNodeIds?gridNodeIds.includes('grid:'+job.id):job.id===gridDone);
 const reused=job?.status==='succeeded'&&mode===job.input.mode;
 const locked=!ready||busy||active(job)||!!pending||applying||composing;
 const insertFinished=useEffectEvent((target:FrameExtractionJob)=>{
  if(gridJob){if(!gridSaved&&gridDone!==target.id)void applyGrid(target);}
  else if(!alreadyApplied)void applyResult();
 });
 useEffect(()=>{
  if(!ready||job?.status!=='succeeded'||state.current.autoAttempted===job.id)return;
  state.current.autoAttempted=job.id;
  insertFinished(job);
 },[ready,job]);
 async function checkOriginal(){if(!pending)return;try{const reply=await api<Reply>('/api/commerce/frame-extraction?requestId='+encodeURIComponent(pending.input.requestId));validScope(reply);if(reply.job){setJob(reply.job);setPending(null);setError('');}else setError('服务器尚未收到这个请求。可以使用原请求号重试提交。');}catch(e){setError((e as Error).message);}}
 return <section className="ca-frame-tools"><label>视频抽帧<select aria-label="视频抽帧方式" value={mode} disabled={locked} onChange={e=>setMode(e.target.value as FrameMode)}>{!onFrames&&<option value="timestamp">指定时间截帧</option>}<option value="seconds">逐秒抽帧</option><option value="shot-starts">分镜首帧</option><option value="shot-boundaries">分镜首尾帧</option><option value="first">截取首帧</option><option value="last">截取尾帧</option></select></label>
  {mode==='timestamp'&&<label>截帧时间（秒）<input aria-label="截帧时间（秒）" type="number" min="0" max="59.999" step="0.001" value={timestamp} disabled={busy||active(job)||!!pending} onChange={e=>setTimestamp(e.target.value)}/></label>}
  <small>视频画面最长 {COMMERCE_REFERENCE_MAX_DURATION} 秒 · {onFrames?'当前可用 '+remainingSlots+' 个图片位置':'单次最多 '+remainingSlots+' 张图片'}</small>
  {gridEnabled&&['seconds','shot-starts','shot-boundaries'].includes(mode)&&<>
   {reused&&gridSaved&&revealGrid&&job?
    <button type="button" disabled={locked} onClick={()=>revealGrid(job.id)}>查看已保存的分镜图</button>:
    <button type="button" disabled={locked||remainingSlots<1||reused&&gridSaved} onClick={()=>start(true)}>
    {composing?'正在拼接分镜图…':gridJob&&active(job)?'正在提取分镜…':reused&&gridSaved?'分镜图已保存':reused?'用已提取画面拼成分镜图':'提取分镜图'}</button>}
   <small>按时间顺序拼成一张宫格图。选中宫格后点「用这张分镜图换装」。单帧图片保留在资产库。</small>
  </>}
  <button type="button" disabled={locked||remainingSlots<1} onClick={()=>start()}>{busy?'正在提交…':active(job)?'正在提取…':onFrames?'提取到画布':'提取并保存'}</button>
  {pending&&<div role="status"><p>已保留原请求号，尚待服务器核对。</p><button disabled={busy} onClick={()=>void checkOriginal()}>核对原抽帧请求</button><button disabled={busy} onClick={()=>void send(pending)}>使用原请求号重试提交</button></div>}
  {job&&<div role="status"><p>{job.status==='succeeded'?`已提取 ${job.frames.length} 帧`:(job.status==='failed'||job.status==='interrupted')?job.error:`${job.phase==='saving'?'正在保存图片':'正在分析或提取画面'} · 已保存 ${job.frames.length}/${job.plannedCount??'—'} 帧`}</p>{job.status==='succeeded'&&!onFrames&&<ul aria-label="抽取图片">{job.frames.map(frame=><li key={frame.assetId}><a href={'/api/commerce/assets/'+frame.assetId+'?download=1'}>下载第 {frame.index} 帧 · {frame.time.toFixed(job.input.mode==='timestamp'?3:2)} 秒</a></li>)}</ul>}{job.status==='succeeded'&&onFrames&&!gridJob&&(alreadyApplied?<p>已保存到当前画布</p>:<><p>图片资产已保存。放入画布时会核对实际缺失的节点与可用位置。</p><button disabled={applying} onClick={()=>void applyResult()}>{applying?'正在保存画布…':'将已提取图片放入画布'}</button></>)}{['failed','interrupted'].includes(job.status)&&!!job.frames.length&&<p>已有 {job.frames.length} 张图片保存在资产库，原任务不会重放。</p>}<small>任务 {job.id.slice(0,8)} · 来源 {job.sourceAssetId.slice(0,8)}</small></div>}
  {error&&<p role="alert">{error}</p>}
  {mode.startsWith('shot')&&<small>镜头检测采用本地画面变化分析，复杂运动与渐变可能需要人工核对。</small>}
 </section>;
}
