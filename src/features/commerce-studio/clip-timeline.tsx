'use client';
import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {ChevronDown,ChevronUp,Keyboard,Magnet,Pause,Play,Plus,Redo2,Scissors,Trash2,Undo2,X,ZoomIn,ZoomOut} from 'lucide-react';
import {clipDragType,type ClipRange} from './clip-sequence';
import {clockParts,enteredTime,locateClip,makeTrack,snapPlayhead,splitClip,timelineRate} from './clip-transport';
import './clip-transport.css';

type Props={sourceId:string;segments:ClipRange[];change:(v:ClipRange[])=>void;add:()=>boolean;canAdd:boolean;locked:boolean;player:RefObject<HTMLVideoElement|null>};
const fieldLabels=['分钟','秒','帧'];
const clampZoom=(z:number)=>Math.min(5,Math.max(1,z));
function Position({time,total,seek}:{time:number;total:number;seek:(v:number)=>void}){
 const [editing,edit]=useState<string[]|null>(null);
 const [invalid,fail]=useState(false);
 function close(){edit(null);fail(false);}
 function finish(){
  if(!editing)return;
  const next=enteredTime(editing,total);
  if(next===null){fail(true);return;}
  seek(next);close();
 }
 const current=clockParts(time).join(':'),duration=clockParts(total).join(':');
 return <div className="cs-clip-position" aria-label={'当前时间 '+current+'帧，总时长 '+duration+'帧'}>
  {!editing?<button type="button" aria-label="点击输入播放位置，格式为分:秒:帧" title="输入播放位置（30 帧/秒）" onClick={()=>edit(clockParts(time))}>{current}帧</button>:
   <div role="group" aria-label="输入播放位置，依次为分、秒、帧" onBlur={e=>{
    if(!e.currentTarget.contains(e.relatedTarget as Node|null))close();
   }} onKeyDown={e=>{
    if(e.nativeEvent.isComposing)return;
    if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(e.key==='Escape')close();else finish();}
   }}>
    {editing.map((v,i)=><span key={fieldLabels[i]}>{i>0?':':''}<input inputMode="numeric" maxLength={2} autoFocus={i===1} disabled={!i&&total<60} value={v}
      aria-label={fieldLabels[i]} aria-invalid={invalid} onFocus={e=>e.currentTarget.select()} onChange={e=>{
       const part=e.target.value;if(!/^\d{0,2}$/.test(part))return;
       fail(false);edit(editing.map((s,j)=>i===j?part:s));
      }}/></span>)}帧
    <button type="button" aria-label="跳转到此处" onMouseDown={e=>e.preventDefault()} onClick={finish}>确定</button>
    {invalid&&<small role="alert">请输入轨道内的时间，秒为 0–59，帧为 0–29。</small>}
   </div>}
  <span> / {duration}帧</span>
 </div>;
}
export function ClipTimeline({sourceId,segments,change,add,canAdd,locked,player}:Props){
 const root=useRef<HTMLElement>(null),help=useRef<HTMLDialogElement>(null);
 const [magnet,setMagnet]=useState(true),[playing,playState]=useState(false),[problem,report]=useState('');
 const transport=useRef<{segment:number;frame:number}|null>(null);
 const track=useMemo(()=>makeTrack(segments),[segments]);
 const {total,clips}=track;
 const [height,setHeight]=useState(200),[open,setOpen]=useState(true),[cursor,setCursor]=useState(0),[zoom,setZoom]=useState(1);
 const [past,setPast]=useState<ClipRange[][]>([]),[future,setFuture]=useState<ClipRange[][]>([]);
 const drag=useRef<{y:number;height:number}|null>(null);
 const manualHeight=useRef(false);
 useEffect(()=>{
  const fit=()=>{if(!manualHeight.current)setHeight(Math.max(220,Math.min(360,window.innerHeight*.34)));};
  fit();window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit);
 },[]);
 const resize=(v:number)=>{manualHeight.current=true;setHeight(Math.max(140,Math.min(360,v)));};
 const time=Math.min(cursor,total),selected=locateClip(track,time),split=splitClip(track,time);
 const ticks=10,span=Math.max(5,Math.ceil(total));
 function stop(){
  const run=transport.current;
  if(run){cancelAnimationFrame(run.frame);transport.current=null;player.current?.pause();}
  playState(false);
 }
 function jump(value:number){
  stop();
  const t=Math.max(0,Math.min(total,value)),point=locateClip(track,t);
  setCursor(t);
  if(point&&player.current){player.current.pause();player.current.currentTime=point.source;}
 }
 function play(){
  if(transport.current){stop();return;}
  const video=player.current;
  if(!video||locked||!canAdd||!clips.length)return;
  report('');
  const point=locateClip(track,time>=total-1e-6?0:time)!;
  const run={segment:point.i,frame:0};
  transport.current=run;playState(true);
  function advance(){
   if(!video||transport.current!==run)return;
   if(!root.current?.getClientRects().length){stop();return;}
   const c=clips[run.segment];
   if(video.ended||(!video.seeking&&video.currentTime>=c.clip.end)){
    setCursor(c.end);
    const next=clips[++run.segment];
    if(!next){stop();video.currentTime=c.clip.end;return;}
    if(video.ended||Math.abs(next.clip.start-c.clip.end)>.0001){
     begin(next.clip.start);return;
    }
   }else if(video.paused){stop();return;}
   else if(!video.seeking){
    if(video.currentTime<c.clip.start-.04){stop();return;}
    setCursor(c.start+Math.max(0,video.currentTime-c.clip.start));
   }
   run.frame=requestAnimationFrame(advance);
  }
  function begin(source:number){
   if(!video)return;
   video.currentTime=source;
   void video.play().then(()=>{
    if(transport.current===run)run.frame=requestAnimationFrame(advance);
   }).catch(()=>{if(transport.current===run){stop();report('片段未能播放，请检查原片后重试。');}});
  }
  begin(point.source);
 }
 useLayoutEffect(()=>{
  const video=player.current;
  return ()=>{
   if(transport.current){cancelAnimationFrame(transport.current.frame);transport.current=null;video?.pause();}
  };
 },[track,player]);
 useEffect(()=>{playState(false);setCursor(t=>Math.min(t,total));},[track,total]);
 useEffect(()=>{
  const e=root.current;
  if(!e)return;
  const onWheel=(ev:WheelEvent)=>{
   if(!ev.ctrlKey&&!ev.metaKey)return;
   ev.preventDefault();setZoom(z=>clampZoom(z-Math.sign(ev.deltaY)*.25));
  };
  e.addEventListener('wheel',onWheel,{passive:false});
  return()=>e.removeEventListener('wheel',onWheel);
 },[]);
 function removeCurrent(){if(selected)commit(segments.filter((_,i)=>i!==selected.i));}
 const keyboard=useEffectEvent((e:KeyboardEvent)=>{
  const el=e.target;
  if(!open||e.defaultPrevented||e.isComposing||e.altKey||!(el instanceof HTMLElement)||!root.current?.getClientRects().length||
     document.querySelector('dialog[open], [aria-modal="true"]')||el.isContentEditable||el.closest('input,textarea,select,video,[role=textbox],[role=separator]'))return;
  if(el!==document.body&&!root.current.closest('.cs-clip-editor')?.contains(el))return;
  const cmd=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
  if(locked)return;
  if(cmd&&key==='z'&&!locked){e.preventDefault();if(e.shiftKey)redo();else undo();return;}
  if(!clips.length)return;
  if(cmd&&key==='b'&&!locked){e.preventDefault();if(split&&!e.repeat)commit(split);return;}
  if(cmd)return;
  if((key==='delete'||key==='backspace')&&!locked){e.preventDefault();if(!e.repeat)removeCurrent();}
  if(key===' '&&!el.closest('button,a')){e.preventDefault();if(!e.repeat)play();}
  if(key==='arrowleft'||key==='arrowright'){
   e.preventDefault();jump(time+(key==='arrowleft'?-1:1)*(e.shiftKey?1:1/timelineRate));
  }
 });
 useEffect(()=>{const handler=(e:KeyboardEvent)=>keyboard(e);window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[]);
 function remember(){setPast(p=>[...p.slice(-29),segments]);setFuture([]);}
 function commit(values:ClipRange[]){if(locked)return;remember();change(values);}
 function move(index:number,delta:number){const to=index+delta;if(to<0||to>=segments.length)return;const next=[...segments];[next[to],next[index]]=[next[index],next[to]];commit(next);}
 function undo(){const last=past.at(-1);if(!last||locked)return;setPast(p=>p.slice(0,-1));setFuture(f=>[...f,segments]);change(last);}
 function redo(){const next=future.at(-1);if(!next||locked)return;setFuture(f=>f.slice(0,-1));setPast(p=>[...p,segments]);change(next);}
 const canAppend=!locked&&canAdd&&segments.length<16&&!!sourceId;
 function append(){if(canAppend&&add())remember();}
 return <section ref={root} tabIndex={0}
 onDragOver={e=>{
  if(!canAppend||!e.dataTransfer.types.includes(clipDragType))return;
  e.preventDefault();e.dataTransfer.dropEffect='copy';
 }}
 onDrop={e=>{
  if(!e.dataTransfer.types.includes(clipDragType))return;
  e.preventDefault();
  if(e.dataTransfer.getData(clipDragType)===sourceId)append();
 }} className="cs-clip-timeline" aria-label="剪辑时间线" style={{height:open?height:42}}>
 {open&&<div className="cs-clip-separator" role="separator" aria-label="调整时间线高度" aria-orientation="horizontal" aria-valuemin={140} aria-valuemax={360} aria-valuenow={height} tabIndex={0}
 onPointerDown={e=>{drag.current={y:e.clientY,height};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(drag.current)resize(drag.current.height+drag.current.y-e.clientY);}}
 onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();resize(height+(e.key==='ArrowUp'?10:-10));}}}/>}
 <header className="cs-clip-tools"><button aria-label="撤销剪辑" title="撤销" disabled={locked||!past.length} onClick={undo}><Undo2/></button><button aria-label="重做剪辑" title="重做" disabled={locked||!future.length} onClick={redo}><Redo2/></button>
 <button aria-label="在播放头处分割片段" title="分割 (Ctrl+B)" disabled={locked||!split} onClick={()=>{if(split)commit(split);}}><Scissors/></button>
 <button aria-label="删除当前片段" title="删除 (Delete)" disabled={locked||!selected} onClick={removeCurrent}><Trash2/></button>
 <button aria-label="将所选时间加入剪辑列表" title="将所选时间加入剪辑列表" disabled={!canAppend} onClick={append}><Plus/></button>
 <button aria-label={playing?'暂停时间线':'播放时间线'} title="播放 / 暂停 (空格)" disabled={locked||!canAdd||!clips.length} onClick={play}>{playing?<Pause/>:<Play/>}</button>
 <Position time={time} total={total} seek={jump}/>
 <button title="查看快捷键" aria-label="查看快捷键" onClick={()=>{stop();help.current?.showModal()}}><Keyboard/></button>
 <button title="播放头靠近片段边界时自动吸附" aria-pressed={magnet} aria-label={magnet?'关闭磁吸':'开启磁吸'} onClick={()=>setMagnet(!magnet)}><Magnet/></button>
 <button title="缩小" aria-label="时间线缩小" disabled={zoom===1} onClick={()=>setZoom(clampZoom(zoom-.25))}><ZoomOut/></button>
 <input aria-label="时间线缩放" type="range" min={1} max={5} step={0.25} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/>
 <button title="放大" aria-label="时间线放大" disabled={zoom===5} onClick={()=>setZoom(clampZoom(zoom+.25))}><ZoomIn/></button>
 <button aria-expanded={open} aria-label={open?'收起时间线':'展开时间线'} onClick={()=>{stop();setOpen(!open)}}>{open?<ChevronDown/>:<ChevronUp/>}</button>
 </header>
 <dialog ref={help} className="cs-clip-keys" aria-label="快捷键" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}>
  <div>
   <button aria-label="关闭快捷键面板" onClick={()=>help.current?.close()}><X size={14}/></button>
   <section><h3>播放</h3><p>播放/暂停 <kbd>Space</kbd></p><p>前一帧<kbd>←</kbd></p><p>后一帧<kbd>→</kbd></p><p>前一秒 <kbd>⇧</kbd><kbd>←</kbd></p><p>后一秒 <kbd>⇧</kbd><kbd>→</kbd></p></section>
   <section><h3>编辑</h3><p>切点 <kbd>Ctrl</kbd><kbd>B</kbd></p><p>删除 <kbd>⌫</kbd></p><p>撤销 <kbd>Ctrl</kbd><kbd>Z</kbd></p><p>重做 <kbd>Ctrl</kbd><kbd>⇧</kbd><kbd>Z</kbd></p></section>
   <section><h3>时间线缩放</h3><p>触控板 <kbd>双指缩放</kbd></p><p>鼠标 <kbd>Ctrl</kbd><kbd>滚轮</kbd></p></section>
  </div>
 </dialog>
 {problem&&<p role="alert">{problem}</p>}
 {open&&<div className="cs-clip-scroll"><div className="cs-clip-track" style={{width:zoom*100+'%'}}><div className="cs-clip-ruler">{Array.from({length:ticks+1},(_,i)=><small key={i}>{Math.round(span*i/ticks*10)/10}s</small>)}</div>
 <input className="cs-clip-scrub" type="range" aria-label="时间线播放头" min={0} max={span} step={0.001} value={time} disabled={!segments.length}
   onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();jump(time+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:1/timelineRate));}}}
   onChange={e=>{const input=e.currentTarget;const next=Number(input.value);jump(magnet?snapPlayhead(track,next,input.clientWidth):next)}}/>
 <i className="cs-clip-playhead" style={{left:time/span*100+'%'}}/><ol>{clips.map(({clip,i,start,end})=><li key={i} data-selected={i===selected?.i} style={{width:(end-start)/span*100+'%'}}><button className="cs-clip-range" aria-label={'选择第 '+(i+1)+' 段'} onClick={()=>jump(start)}>第 {i+1} 段 · {clip.start}–{clip.end} 秒</button><div><button aria-label={'上移第 '+(i+1)+' 段'} disabled={locked||i===0} onClick={()=>move(i,-1)}>上移</button><button aria-label={'下移第 '+(i+1)+' 段'} disabled={locked||i===segments.length-1} onClick={()=>move(i,1)}>下移</button><button aria-label={'移除第 '+(i+1)+' 段'} disabled={locked} onClick={()=>commit(segments.filter((_,j)=>j!==i))}>移除</button></div></li>)}</ol>
 {!segments.length&&<p>选择视频和播放范围，将片段加入时间线。</p>}</div></div>}</section>;
}
