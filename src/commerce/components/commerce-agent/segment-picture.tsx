'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {api,type Runtime,type UIAsset} from './runtime-ui';
import {videoModelCatalogUrl} from './model-selection';
import {memberVideoBillingText,memberModelTitle,type MemberVideoBilling} from '../../shared/video-picker-catalog';
import {resolveCommerceVideoDurationPlan} from '../../shared/video-generation-capabilities';
import type {ClipRange} from '@/features/commerce-studio/clip-sequence';

type Model={id:string;selectionId?:string;displayName:string;memberPrice?:string;memberBilling?:MemberVideoBilling;modeCompatible?:boolean;
 selectionCompatible?:boolean;generationReady:boolean;capabilities:Record<string,unknown>};
type Props={source:UIAsset;runtime:Runtime;range:ClipRange;metadata:{duration:number;width:number;height:number};
  locked:boolean;initialNote?:string;replace:(id:string)=>void;ownerKey:string};

async function referenceFrame(source:UIAsset,seconds:number){
 const video=document.createElement('video');
 video.muted=true;video.preload='auto';video.playsInline=true;
 try{
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('读取原片超时，请检查素材')),18000);
   const stop=(error?:string)=>{clearTimeout(timer);if(error)reject(Error(error));else resolve();};
   video.onerror=()=>stop('无法读取原片，请重新选择');
   video.onloadedmetadata=()=>{video.currentTime=seconds;};
   video.onseeked=()=>stop();
   video.src=source.url;
  });
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('浏览器不能读取参考帧');
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  const photo=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));
  if(!photo)throw Error('未能读取所选画面');
  return new File([photo],'片段参考-'+seconds+'秒.jpg',{type:photo.type});
 }finally{video.removeAttribute('src');video.load();}
}

function directableModels(list:Model[],duration:number){
 return list.filter(model=>{
   if(!model.generationReady||model.modeCompatible===false||model.selectionCompatible===false||
      model.memberBilling?.unit!=='output_second')return false;
   try{return resolveCommerceVideoDurationPlan(model.capabilities,duration).native;}catch{return false;}
 });
}

export function SegmentPicture({runtime,source,range,metadata,locked,initialNote,replace,ownerKey}:Props){
 const {start,end}=range,span=Number((end-start).toFixed(3));
 const [method,choose]=useState<'asset'|'generate'>(initialNote?'generate':'asset');
 const [note,write]=useState(initialNote||''),[existing,pick]=useState(''),[modelId,select]=useState('');
 const [catalog,setCatalog]=useState<{key:string;models:Model[];error?:string}>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const name='commerce-segment:'+ownerKey+':'+source.id+':'+start+':'+end;
 const [record,setRecord]=useState<{name:string;jobId:string}>();
 const frame=useRef<{id:string;time:number}|null>(null);
 const guard=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
   try{setRecord({name,jobId:sessionStorage.getItem(name)||''});}catch{setRecord(undefined);}
   setError('');
 },[name]);
 const job=record?.name===name?runtime.jobs.find(j=>j.id===record.jobId):undefined;
 const saveFailed=job?.status==='save_failed';
 const processing=!!job&&!saveFailed&&!['succeeded','failed'].includes(job.status);
 const unsaved=runtime.jobs.filter(j=>j.input.kind==='video'&&j.status==='save_failed'
    &&j.input.prompt.includes('为原片起始构图')&&j.id!==job?.id);
 async function recover(id:string){
   if(guard.current||locked)return;
   guard.current=true;setBusy(true);setError('');
   try{
     const {job:result}=await api<{job:{status:string;error?:string}}>('/api/commerce/jobs',{action:'retry-save',id});
     await runtime.refresh();
     if(result.status!=='succeeded')throw Error(result.error||'正在核对原任务，请稍后在任务记录查看。');
     if(job?.id!==id&&active.current)choose('asset');
   }catch(e){if(active.current)setError((e as Error).message);}
   finally{guard.current=false;if(active.current)setBusy(false);}
 }
 const disabled=locked||busy||processing;
 const resolution='720p',aspectRatio=metadata.width===metadata.height?'1:1':metadata.width<metadata.height?'9:16':'16:9';
 const duration=Math.max(4,Math.ceil(span));
 const valid=start>=0&&end<=metadata.duration+.01&&end<=300&&span>=.1;
 const query=valid&&method==='generate'&&duration<=15?videoModelCatalogUrl({referenceImages:1,sourceVideos:0,
    referenceAudios:0,duration,aspectRatio,resolution,requireAudioToggle:true}):'';
 useEffect(()=>{
   if(!query)return;
   let live=true;
   const id=setTimeout(()=>void api<{models:Model[];userSelectable:boolean}>(query).then(data=>{
     if(!live)return;
     const models=directableModels(data.models,duration);
     setCatalog({key:query,models:data.userSelectable?models:[],error:data.userSelectable?undefined:'未开放可选视频模型'});
   }).catch(()=>{if(live)setCatalog({key:query,models:[],error:'读取模型失败，请切换后重试'});}),180);
   return()=>{live=false;clearTimeout(id);};
 },[query,duration]);
 const available=query&&catalog?.key===query?catalog.models:[];
 const selection=(m:Model)=>m.selectionId||m.id;
 const chosen=available.find(m=>selection(m)===modelId)||available[0];
 const replacement=method==='asset'?existing:job?.status==='succeeded'?job.assetIds[0]:'';
 const focus=/背景|场景|环境|地点/.test(note)?'场景与背景':/走位|动作|转身|手势/.test(note)?'动作与走位':
   /服装|衣服|发型|妆/.test(note)?'服装与造型':/镜头|机位|运镜|景别/.test(note)?'镜头与机位':'主体与道具';
 const direction='只修改'+focus+'。'+note.trim()+'。以@图片1为原片起始构图，保留未指定改变的主体外观、空间关系和光向。'+
   '一个连续镜头，动作在前 '+span+' 秒内完成，结尾自然收稳。无字幕、无配音，不加文字。';
 const current=useRef('');
 const signature=JSON.stringify([name,direction,method,chosen&&selection(chosen)]);
 useLayoutEffect(()=>{current.current=signature;},[signature]);
 async function generate(){
   if(guard.current||!chosen||!valid||disabled||!note.trim())return;
   guard.current=true;setBusy(true);setError('');
   const matches=()=>active.current&&current.current===signature;
   try{
     if(frame.current?.time!==start){
       const file=await referenceFrame(source,start);
       if(!matches())return;
       const stored=await runtime.upload(file);
       frame.current={id:stored.id,time:start};
     }
     if(!matches())return;
     const res=await runtime.submit({kind:'video',prompt:direction,modelId:selection(chosen),duration,aspectRatio,resolution,
       generateAudio:false,references:[{id:frame.current.id,slot:'reference'}]},matches);
     setRecord({name,jobId:res.id});
     try{sessionStorage.setItem(name,res.id);}catch{/* The result remains in the asset library. */}
   }catch(e){if(matches())setError((e as Error).message);}
   finally{guard.current=false;if(active.current)setBusy(false);}
 }
 return <section className="ca-picture-patch" aria-label="片段修改">
   <div><button type="button" disabled={disabled} aria-pressed={method==='asset'} onClick={()=>choose('asset')}>已有视频</button>
     <button type="button" disabled={disabled} aria-pressed={method==='generate'} onClick={()=>choose('generate')}>按要求重拍</button></div>
   <p>替换 {start}–{end} 秒的画面，保留前后内容和整条原声。新画面按原片比例居中裁切，另存成片。</p>
   {!valid?<p role="alert">请在原片内选择至少 0.1 秒。</p>:method==='asset'?<>
     <label>替换视频<select value={existing} disabled={disabled} onChange={e=>pick(e.target.value)}>
       <option value="">选择不少于 {span} 秒的视频</option>
       {runtime.assets.filter(a=>a.type.startsWith('video/')&&a.id!==source.id).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
     </select></label>
     <label>上传替换片段<input type="file" accept="video/*" disabled={disabled} onChange={async e=>{
       const file=e.target.files?.[0];e.target.value='';if(!file)return;
       setBusy(true);setError('');
       try{pick((await runtime.upload(file)).id);}catch(err){setError((err as Error).message);}finally{setBusy(false);}
     }}/></label>
   </>:duration>15?<p>请将重拍范围缩短到 15 秒以内，或选已有视频。</p>:<>
     <label>修改要求<textarea disabled={disabled} rows={3} maxLength={600} value={note} onChange={e=>write(e.target.value)} placeholder="例如，把背景换成明亮的客厅，商品位置保持不变"/></label>
     {note.trim()&&<details><summary>核对分段提示词</summary><p>{direction}</p></details>}
     <p>按原片第 {start} 秒的画面重拍 {duration} 秒，{aspectRatio} · {resolution}。{duration>span?'合成时只取前 '+span+' 秒。':''}</p>
     {chosen?<label>重拍模型<select value={selection(chosen)} disabled={disabled} onChange={e=>select(e.target.value)}>
       {available.map(m=><option key={selection(m)} value={selection(m)}>{memberModelTitle(m.displayName)} · {m.memberPrice||memberVideoBillingText(m.memberBilling,resolution)}</option>)}
     </select></label>:<p>{catalog?.key===query?catalog.error||'当前没有支持该时长的单段模型，请调整范围或选择已有视频。':'正在核对可用模型…'}</p>}
     {saveFailed&&job?<><p role="alert">片段已生成，保存未完成。重试只取回这条成片。</p>
        <button type="button" disabled={disabled} onClick={()=>void recover(job.id)}>{busy?'正在保存…':'重试保存原结果'}</button></>:
        processing?<p role="status">{job?.status==='unknown'?'正在核对原任务，请勿重复生成。':job?.status==='saving'?'正在保存成片…':'正在重拍，完成后可在下方预览。'}</p>:<button type="button" disabled={disabled||!note.trim()||!chosen} onClick={()=>void generate()}>{busy?'正在准备…':job?'重新查看重拍报价':'查看重拍报价'}</button>}
     {job?.status==='failed'&&<p role="alert">重拍失败，已保留原片。请查看任务详情。</p>}
     {job?.status==='succeeded'&&<p>上次重拍结果 · {job.input.prompt.slice(0,65)}</p>}
   </>}
   {!!unsaved.length&&<details><summary>待保存的重拍结果（{unsaved.length}）</summary>
      {unsaved.map(item=><div key={item.id}><p>{item.input.prompt.slice(0,75)}</p>
        <button type="button" disabled={disabled} onClick={()=>void recover(item.id)}>重试保存原结果</button></div>)}
      <p>保存后在已有视频中选择，不会再次扣费。</p></details>}
    {error&&<p role="alert">{error}</p>}
   {valid&&replacement&&<><video controls muted playsInline src={'/api/commerce/assets/'+encodeURIComponent(replacement)} aria-label="替换画面预览"/>
     <button type="button" className="ca-primary" disabled={disabled} onClick={()=>replace(replacement)}>合成并另存 · 不另收费</button></>}
 </section>;
}
