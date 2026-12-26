'use client';
import {useEffect,useRef,useState} from 'react';
import type {DepthConfig,DepthPrepared,DepthReference} from '../../server/depth-video-clone-schema';
import {depthDirection,numberedDepthImages} from '../../shared/depth-direction';
import css from './depth-frame-review.module.css';

type Props={clip:DepthPrepared;source:string;config:DepthConfig;references:DepthReference[];onSeek:(time:number)=>void};
const role={product:'商品',person:'人物',background:'背景',voice:'声音'};

export function DepthFrameReview({clip,source,config,references,onSeek}:Props){
 const [open,setOpen]=useState(false);
 const strip=useRef<HTMLDivElement>(null);
 const timeline=clip.facts.timeline;
 const guide=depthDirection(config,clip);
 const images=numberedDepthImages(references);
 useEffect(()=>{
   if(!open||!timeline||!strip.current)return;
   // Decode a single same-origin stream only on demand, independent of playback.
   const video=document.createElement('video');
   const frames=strip.current.querySelectorAll('canvas');
   let index=0;
   video.muted=true;video.preload='auto';video.playsInline=true;
   const seek=()=>{
     const sample=timeline.samples[index];
     if(!sample||!Number.isFinite(video.duration))return;
     video.currentTime=Math.min(video.duration-.001,sample.at+.001);
   };
   video.onloadedmetadata=seek;
   video.onseeked=()=>{
     const canvas=frames[index],ctx=canvas?.getContext('2d');
     if(!ctx||video.readyState<2)return;
     const scale=Math.min(canvas.width/video.videoWidth,canvas.height/video.videoHeight);
     const w=video.videoWidth*scale,h=video.videoHeight*scale;
     ctx.drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
     canvas.dataset.ready='true';
     index++;seek();
   };
   video.src=source;
   return ()=>{video.onloadedmetadata=null;video.onseeked=null;video.removeAttribute('src');video.load();};
 },[open,source,timeline]);
 if(!timeline)return null;
 return <details className={css.review} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>查看抽帧与复刻方案 · {clip.range.end} 秒 · {timeline.samples.length} 帧</summary>
  <p>{timeline.cutCount?'检测到 '+timeline.cutCount+' 处画面变化，可能包含镜内动作。':'未检测到明显切换，已按动作过程取样。'}点击画面可定位原片。</p>
  <div ref={strip} className={css.strip}>
   {timeline.samples.map(({at,reason})=><button type="button" key={at} onClick={()=>onSeek(at)} aria-label={'定位原片 '+at.toFixed(2)+' 秒，'+reason}>
    <canvas width="172" height="150" aria-hidden="true"/><span>{at.toFixed(2)}s</span><small>{reason}</small>
   </button>)}
  </div>
  <p>{guide.direction}{guide.timing}</p>
  {!!images.length&&<ul>{images.map(({id,slot},i)=>{
    const target=config.elementMode&&config.targets?.find(t=>t.id===id);
    return <li key={id}>@图片{i+1} · {role[slot]}{target&&target.source?' → '+target.source:''}</li>;
  })}</ul>}
  <p>{guide.audio}{config.generateAudio&&references.some(r=>r.slot==='voice')?' 参考声音只用于音色。':''}</p>
 </details>;
}
