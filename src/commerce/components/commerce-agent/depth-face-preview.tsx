'use client';

import {useEffect,useRef,useState,type RefObject} from 'react';
import type {FrameExtractionJob} from '../../frame-extraction-types';
import {workspaceInputs} from '../../shared/transient-workspace';
import type {publicDepthClone} from '../../server/depth-video-clones';
import {api,statusLabel,type Runtime,type UIJob} from './runtime-ui';
import './depth-face-preview.css';

type Session=ReturnType<typeof publicDepthClone>;
type Face=Session['assets'][number];
type Props={
  session:Session;
  runtime:Runtime;
  disabled:boolean;
  videoRef?:RefObject<HTMLVideoElement|null>;
  onApply:(faceId:string,assetId:string)=>Promise<void>;
};
type Frame={id:string;ms:number};
type FrameReceipt={ownerId:string;job:FrameExtractionJob|null};
const frames='/api/commerce/frame-extraction';
const assetUrl=(id:string)=>'/api/commerce/assets/'+encodeURIComponent(id);
const instruction='只生成一张与原片构图一致的定妆照。第一张模特图是原视频画面，只将其中唯一人物的面部五官、脸型和身份替换为第二张人脸图中的人物，保留原发型、发色、耳饰、妆容、服装、身体、动作、视线、表情与背景。保留原片商品、手部遮挡、镜头、光影和画幅。不要套用人脸图的发型、服装或背景，不要拼图或新增文字。';

export function facePreviewInput(frameId:string,faceId:string,width:number,height:number){
  if(!frameId||!faceId||frameId===faceId)throw Error('请选择不同的原片画面和人脸图。');
  const ratio=width/height;
  const options=['9:16','16:9','3:4','4:3','1:1'];
  const distance=(value:string)=>{const [w,h]=value.split(':').map(Number);return Math.abs(Math.log(ratio*h/w));};
  const aspectRatio=options.sort((a,b)=>distance(a)-distance(b))[0];
  return {kind:'image' as const,skillId:'change-face',prompt:instruction,aspectRatio,resolution:'1K',format:'PNG',
    references:[{slot:'model',id:frameId},{slot:'face',id:faceId}]};
}

// Only restore an order for this exact pair. Other image jobs can share either asset.
export function facePreviewJob(jobs:UIJob[],frameId:string,faceId:string){
  return jobs.filter(({input})=>input.kind==='image'&&input.skillId==='change-face'&&input.references?.length===2&&
    input.references[0].slot==='model'&&input.references[0].id===frameId&&
    input.references[1].slot==='face'&&input.references[1].id===faceId)
    .sort((a,b)=>b.createdAt-a.createdAt||b.updatedAt-a.updatedAt)[0] as UIJob|undefined;
}

export function faceFrameMs(seconds:string,duration:number){
  const ms=Number(seconds)*1000;
  if(!/^\d+(?:\.\d{1,3})?$/.test(seconds)||!Number.isFinite(ms)||Math.round(ms)>=Math.min(60000,duration*1000))
    throw Error('截帧时间须早于原片结尾，最多保留三位小数。');
  return Math.round(ms);
}

// The server timestamp extractor scans the full input and caps it at 60s.
// For longer clips, capture a decoded frame locally without sending the video to an image model.
async function pausedFrame(video:HTMLVideoElement|undefined|null,source:string){
  if(!video||video.readyState<2||video.seeking||!video.videoWidth||!video.videoHeight||
    video.currentSrc!==new URL(source,location.href).href)throw Error('请先播放原片，暂停在清晰的人脸画面后再截取。');
  video.pause();
  const ms=Math.round(video.currentTime*1000);
  const canvas=document.createElement('canvas');
  canvas.width=video.videoWidth;canvas.height=video.videoHeight;
  const context=canvas.getContext('2d');
  if(!context)throw Error('浏览器无法截取画面，请更换浏览器或使用 60 秒内的原片。');
  context.drawImage(video,0,0);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('当前画面未读取成功，请重新定位视频。');
  return {ms,file:new File([blob],'定妆原帧-'+ms+'.png',{type:'image/png'})};
}

export function DepthFacePreview(props:Props){
  const {session,disabled}=props;
  const people=session.assets.filter(a=>a.slot==='person'&&!a.missing&&a.type.startsWith('image/'));
  const [selection,select]=useState('');
  const [opened,setOpened]=useState(false);
  const face=people.find(a=>a.id===selection)||people[0];
  return <details className="ca-depth-face" onToggle={event=>{if(event.currentTarget.open)setOpened(true);}}>
    <summary>换脸定妆图 <span>先看换脸效果，再用于复刻</span></summary>
    {!session.sourceAsset||!face?
      <p>添加原视频，并在「人物/服装」放入一张已获授权的清晰人脸图。</p>:!session.sourceSnapshot?<p>请先点击下方「读取并准备原视频」，再选择清晰的原片画面。</p>:<>
      {people.length>1&&<label>目标人脸图
        <select disabled={disabled||props.runtime.sending} value={face.id} onChange={event=>select(event.target.value)}>
          {people.map((p,index)=><option key={p.id} value={p.id}>{index+1} · {p.name}</option>)}
        </select>
      </label>}
      {opened&&<FacePanel key={[session.id,session.sourceAsset.id,face.id].join(':')} {...props} face={face}/>}
    </>}
  </details>;
}

function FacePanel({session,face,disabled,videoRef,runtime,onApply}:Props&{face:Face}){
  const source=session.sourceAsset!,snapshot=session.sourceSnapshot!;
  const long=snapshot.durationSeconds>60;
  const contextKey='depth-face:'+session.id+':'+face.id;
  // A browser-captured frame has no extraction job. Keep just its asset pointer
  // in the account-scoped document so switching views can resume the same order.
  const localFrameKey=contextKey+':'+source.id;
  const [seconds,setSeconds]=useState('0');
  const [frame,setFrame]=useState<Frame|undefined>(()=>{
    const raw=long&&workspaceInputs.get(localFrameKey);
    if(!raw)return;
    try{
      const value=JSON.parse(raw) as Frame;
      if(typeof value.id==='string'&&value.id&&Number.isSafeInteger(value.ms)&&value.ms>=0)return value;
    }catch{/* A missing pointer only requires picking a new frame. */}
  });
  const [submitted,setSubmitted]=useState<UIJob>();
  const [error,setError]=useState('');
  const [action,setAction]=useState('');
  const [imageFailed,setImageFailed]=useState('');
  const busy=useRef(false),alive=useRef(false),canRun=useRef(false),revision=useRef(session.revision);
  const job=frame?facePreviewJob(submitted?[...runtime.jobs,submitted]:runtime.jobs,frame.id,face.id):undefined;
  const result=job?.status==='succeeded'?job.assetIds[0]:undefined;
  const waiting=!!job&&!['failed','succeeded'].includes(job.status);
  const blocked=disabled||!runtime.ready||runtime.sending||!!action||waiting;
  canRun.current=!disabled;revision.current=session.revision;
  const contextUrl=frames+'?'+new URLSearchParams({assetId:source.id,contextKey});

  async function run(label:string,work:()=>Promise<void>){
    if(busy.current||!alive.current)return;
    busy.current=true;setAction(label);setError('');
    try{await work();}
    catch(e){if(alive.current)setError(e instanceof Error?e.message:'操作失败，请核对原任务。');}
    finally{busy.current=false;if(alive.current)setAction('');}
  }

  async function readFrame(receipt:FrameReceipt){
    const {ownerId}=receipt;
    let task=receipt.job;
    if(!task)return;
    const id=task.id;
    for(let count=0;alive.current;count++){
      if(!task||task.id!==id||task.sourceAssetId!==source.id||task.input.contextKey!==contextKey||task.input.mode!=='timestamp')
        throw Error('原帧与当前视频不匹配，请重新选帧。');
      if(task.status==='succeeded'){
        const frameId=task.frames[0]?.assetId,ms=task.input.requestedMs;
        if(!frameId||ms===undefined||task.frames[0].sourceAssetId!==source.id)throw Error('未找到原片画面，请重新选帧。');
        setFrame({id:frameId,ms});setSeconds(String(ms/1000));setImageFailed('');
        return;
      }
      if(task.status==='failed'||task.status==='interrupted')throw Error(task.error||'截帧未完成，请重新截取。');
      if(count>=90)throw Error('正在截帧，请稍后再点截帧查询原任务。');
      await new Promise(resolve=>setTimeout(resolve,1300));
      if(!alive.current)return;
      const next:FrameReceipt=await api<FrameReceipt>(frames+'?id='+encodeURIComponent(id));
      if(next.ownerId!==ownerId)throw Error('账号已变化，请重新打开复刻页。');
      task=next.job;
    }
  }

  useEffect(()=>{
    alive.current=true;
    if(!long)void run('核对已选画面…',async()=>readFrame(await api<FrameReceipt>(contextUrl)));
    return ()=>{alive.current=false;};
  },[contextUrl,long]);

  async function extract(current:boolean){
    if(long){
      const capture=await pausedFrame(videoRef?.current,source.url);
      if(!alive.current||!canRun.current)return;
      if(capture.ms===frame?.ms&&imageFailed!==frame?.id)return;
      const uploaded=await runtime.upload(capture.file);
      if(!alive.current)return;
      const next={id:uploaded.id,ms:capture.ms};
      workspaceInputs.set(localFrameKey,JSON.stringify(next));
      setFrame(next);setImageFailed('');
      return;
    }
    const video=videoRef?.current;
    if(current&&(!video||video.seeking||video.readyState<2||video.currentSrc!==new URL(source.url,location.href).href))throw Error('请先播放原片并定位到清晰的人脸画面。');
    if(current)video?.pause();
    const ms=faceFrameMs(current?String(Math.floor(video!.currentTime*1000)/1000):seconds,snapshot.durationSeconds);
    const prior=await api<FrameReceipt>(contextUrl);
    if(!alive.current||!canRun.current)return;
    const task=prior.job;
    if(task&&task.input.requestedMs===ms&&!['failed','interrupted'].includes(task.status)&&
      (!imageFailed||imageFailed!==task.frames[0]?.assetId))return readFrame(prior);
    const requestId=crypto.randomUUID();
    const input={ownerId:prior.ownerId,requestId,assetId:source.id,contextKey,mode:'timestamp',remainingSlots:1,requestedMs:ms};
    let response:FrameReceipt;
    try{response=await api<FrameReceipt>(frames,input,'POST',{});}
    catch(e){
      response=await api<FrameReceipt>(frames+'?requestId='+requestId);
      if(!response.job)throw e;
    }
    if(response.ownerId!==prior.ownerId||response.job?.input.requestId!==requestId)throw Error('截帧回执与原请求不符，请重新核对。');
    await readFrame(response);
  }

  async function generate(){
    if(!frame||blocked||imageFailed===frame.id||imageFailed===face.id)return;
    const quotedRevision=session.revision;
    const input=facePreviewInput(frame.id,face.id,snapshot.width,snapshot.height);
    const received=await runtime.submit(input,()=>alive.current&&canRun.current&&revision.current===quotedRevision,session.id+'/'+quotedRevision,undefined,{rows:[
      {id:frame.id,label:'原片画面',destination:'模特底图',name:(frame.ms/1000)+' 秒',type:'image/png'},
      {id:face.id,label:'目标人脸',destination:'面部参考',name:face.name,type:face.type}
    ]});
    if(!facePreviewJob([received],frame.id,face.id))throw Error('已提交的任务与当前素材不符，请查原单。');
    setSubmitted(received);
  }

  const thumb=(id:string,label:string)=><figure>
    <a href={assetUrl(id)} target="_blank" rel="noreferrer" title={'查看'+label}>
      <img src={assetUrl(id)} alt={label} onError={()=>setImageFailed(id)}/>
    </a><figcaption>{label}</figcaption>
  </figure>;
  return <div className="ca-face-panel">
    <p>选只有一人、正脸清晰的画面。仅替换面部，保留原发型、衣着与场景。视频生成时仍可能出现差异。</p>
    <div className="ca-face-actions">
      {!long&&<><label>第<input type="number" step="0.001" min="0" max={Math.max(0,snapshot.durationSeconds-0.001)} disabled={blocked}
        aria-label="定妆截帧时间（秒）" value={seconds} onChange={e=>setSeconds(e.target.value)}/>秒</label>
        <button type="button" disabled={blocked} onClick={()=>void run('截取中…',()=>extract(false))}>按时间截帧</button></>}
      {videoRef&&<button type="button" disabled={blocked} onClick={()=>void run('截取中…',()=>extract(true))}>截取当前画面</button>}
    </div>
    {long&&<p>{videoRef?'长片将截取当前播放画面，保存到素材库。':'请使用 60 秒以内的原片截帧。'}</p>}
    <div className="ca-face-grid">
      {frame&&thumb(frame.id,'原片 '+frame.ms/1000+' 秒')}
      {thumb(face.id,'目标人脸')}
      {result&&thumb(result,'定妆图')}
    </div>
    {frame&&<p>将使用原片第 {frame.ms/1000} 秒的画面。出图单独计费，确认报价后才提交。采纳只更新人物参考，视频另行生成。</p>}
    {frame&&session.config.elementMode&&<p>元素替换会保留原范围，想增强人物相似度可手动改为整个人物。</p>}
    {job&&<p role="status">{job.model.displayName} · {statusLabel[job.status]||job.status} · {job.id.slice(0,8)} {job.error}</p>}
    {action&&<p role="status">{action}</p>}
    {error&&<p role="alert">{error}</p>}
    {imageFailed&&<p role="alert">图片暂时无法预览，请核对素材或重新截帧。</p>}
    <div className="ca-face-actions">
      {frame&&!waiting&&<button type="button" disabled={blocked||imageFailed===frame.id||imageFailed===face.id}
        onClick={()=>void run('核对出图报价…',generate)}>{job?'重新报价出图':'查看定妆图报价'}</button>}
      {waiting&&<button type="button" disabled={!!action} onClick={()=>void run('查询中…',runtime.refresh)}>刷新原任务</button>}
      {result&&<button type="button" className="ca-face-use" disabled={blocked||!!imageFailed}
        onClick={()=>void run('应用中…',()=>onApply(face.id,result))}>采纳为人物参考</button>}
    </div>
  </div>;
}
