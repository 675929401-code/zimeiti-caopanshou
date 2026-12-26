'use client';

import {useEffect,useRef,useState,type RefObject,type ReactNode} from 'react';
import {ChevronDown, Film, Mic, RotateCw, SlidersHorizontal, X} from 'lucide-react';
import {DepthShotExample} from './depth-shot-example';
import {remixMethods} from './remix-start';

const samples={
  '深度复刻':{clip:'ecommerce',caption:'护肤品试用',frames:['取用精华','上脸演示','展示商品']},
  '元素替换':{clip:'replicate-left',caption:'同款手袋 · 换装与换景',frames:['街角风衣','海边衬衫','街头西装']},
  '超越复刻':{clip:'drama',caption:'雨夜短片 · 重构剧情',frames:['递出信封','人物反应','雨中同行']},
} as const;
export function RemixExample({title}:{title:keyof typeof samples|'分镜复刻'}){
 if(title==='分镜复刻')return <DepthShotExample/>;
 const {clip,caption,frames}=samples[title];
 const path='/commerce/scene-previews/atelier/'+clip;
 return <section className="ca-remix-example" aria-label={title+'参考示例'}>
  <h3>效果示例</h3><p>{remixMethods.find(v=>v[0]===title)?.[1]}</p>
  <div className="ca-remix-film" data-clip={clip}>
   <div>{frames.map((label,i)=><img key={label} src={'/commerce/scene-previews/remix/'+clip+'-'+i+'.webp'} alt={label}/>)}</div>
   <video key={clip} aria-label={caption} src={path+'.mp4'} poster={path+'.webp'} controls playsInline muted loop preload="none"/>
  </div>
  <small>{caption}</small>
 </section>;
}

type Source={name:string;url:string};
type Playhead={key:string;time:number};
export function RemixSource({source,videoRef,sourceKey,playhead}:{
 source:Source;videoRef:RefObject<HTMLVideoElement|null>;sourceKey:string;playhead:RefObject<Playhead>;
}){
 function remember(video:HTMLVideoElement){
   if(video.readyState>=2&&!video.seeking)playhead.current={key:sourceKey,time:video.ended?0:video.currentTime};
 }
 const [state,setState]=useState<'loading'|'ready'|'error'|'slow'>('loading');
 const [attempt,retry]=useState(0);
 useEffect(()=>{
   if(state!=='loading')return;
   const timer=setTimeout(()=>setState('slow'),12000);
   return ()=>clearTimeout(timer);
 },[state,attempt]);
 return <div className="ca-remix-player">
   <video key={attempt} ref={videoRef} src={source.url} aria-label={'原片预览 '+source.name} controls playsInline preload="metadata"
     onPause={e=>remember(e.currentTarget)} onTimeUpdate={e=>remember(e.currentTarget)}
     onSeeked={e=>remember(e.currentTarget)}
     onLoadedMetadata={event=>{
       const v=event.currentTarget;
       // A metadata-only preload can leave the native player without a decoded frame.
       const saved=playhead.current.key===sourceKey?playhead.current.time:0;
       if(saved>0&&saved<v.duration)v.currentTime=saved;
       else if(v.readyState<2&&v.paused&&!v.currentTime&&v.duration>0.1)v.currentTime=0.04;
     }}
     onLoadedData={()=>setState('ready')} onPlaying={()=>setState('ready')} onError={()=>setState('error')}/>
   {state!=='ready'&&<div role="status">
     {state==='loading'?<><Film size={22}/>正在读取原片…</>:<>
       {state==='slow'?'读取原片较慢，请检查连接。':'原片暂时无法播放，请重新加载或更换视频。'}
       <button type="button" onClick={()=>{setState('loading');retry(n=>n+1);}}><RotateCw size={14}/>重新加载原片</button>
     </>}
   </div>}
 </div>;
}

export function RemixSettings({summary,children}:{summary:string;children:ReactNode}){
 const root=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
   const close=(event:Event)=>{
     const el=root.current;
     if(el?.open&&event.target instanceof Node&&!el.contains(event.target))el.open=false;
   };
   document.addEventListener('pointerdown',close);
   document.addEventListener('focusin',close);
   return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('focusin',close);};
 },[]);
 function dismiss(){
   if(!root.current)return;
   root.current.open=false;
   root.current.querySelector('summary')?.focus();
 }
 return <details className="ca-remix-spec" ref={root} onKeyDown={e=>{
   if(e.key==='Escape'&&root.current?.open){e.stopPropagation();dismiss();}
 }}>
   <summary><SlidersHorizontal size={17}/><span>视频设置<b>{summary}</b></span><ChevronDown size={14}/></summary>
   <div className="ca-remix-options">
    <header><strong>视频设置</strong><button aria-label="关闭视频设置" type="button" onClick={dismiss}><X size={15}/></button></header>
    {children}
   </div>
 </details>;
}

type Recognition={
 lang:string;start:()=>void;stop:()=>void;abort:()=>void;
 onresult:(e:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void;
 onerror:()=>void;onend:()=>void;
};
export function RemixMic({disabled,onText,notify}:{disabled:boolean;onText:(v:string)=>void;notify:(v:string)=>void}){
 const recognition=useRef<Recognition|null>(null);
 const [listening,setListening]=useState(false);
 useEffect(()=>{
   if(disabled)setListening(false);
   return ()=>{const live=recognition.current;recognition.current=null;live?.abort();};
 },[disabled]);
 function toggle(){
   if(recognition.current){recognition.current.stop();return;}
   const browser=window as Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
   const Engine=browser.SpeechRecognition||browser.webkitSpeechRecognition;
   if(!Engine){notify('当前浏览器不支持语音输入，请直接输入补充说明。');return;}
   const mic=new Engine();
   mic.lang='zh-CN';
   mic.onresult=e=>{
     if(recognition.current===mic)onText(Array.from(e.results).map(row=>row[0]?.transcript||'').join(''));
   };
   mic.onend=()=>{if(recognition.current===mic){recognition.current=null;setListening(false);}};
   mic.onerror=()=>{if(recognition.current===mic){notify('语音输入未完成，请检查麦克风或直接输入。');mic.onend();}};
   recognition.current=mic;
   try{mic.start();setListening(true);}catch{mic.onerror();}
 }
 return <button className="ca-remix-mic" type="button" disabled={disabled} aria-pressed={listening}
   aria-label={listening?'停止语音输入':'语音输入补充说明'} onClick={toggle}><Mic size={16}/></button>;
}
