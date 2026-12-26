'use client';

import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Download,ZoomIn,ZoomOut,X} from 'lucide-react';

type PreviewFile={type:string;name:string;url:string};
type View={label:string;file:PreviewFile};

export function ReferencePreview({file,label,close}:View & {close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),viewport=useRef<HTMLDivElement>(null);
  const [zoom,setZoom]=useState(100),[failed,setFailed]=useState(false);
  const image=file.type.startsWith('image/');
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    el.showModal();
    return ()=>{if(el.open)el.close();};
  },[]);
  function adjust(factor:number){
    const el=viewport.current;
    if(!el)return;
    const x=(el.scrollLeft+el.clientWidth/2)/el.scrollWidth,y=(el.scrollTop+el.clientHeight/2)/el.scrollHeight;
    setZoom(factor);
    requestAnimationFrame(()=>{if(el.isConnected){el.scrollLeft=el.scrollWidth*x-el.clientWidth/2;el.scrollTop=el.scrollHeight*y-el.clientHeight/2;}});
  }
  const error=()=>setFailed(true);
  return createPortal(<dialog ref={dialog} className="ca-zoom-dialog" data-image={image||undefined}
    aria-label={label+' 素材预览'} onCancel={e=>{e.preventDefault();e.stopPropagation();close();}}
    onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget||e.target===viewport.current)close();}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}}}>
    <header>
      <strong title={file.name}>{label} · {file.name}</strong>
      {image&&!failed&&<div className="ca-zoom-tools">
        <button type="button" aria-label="缩小" disabled={zoom<=50} onClick={()=>adjust(zoom-25)}><ZoomOut size={16}/></button>
        <button type="button" aria-label="还原缩放" onClick={()=>adjust(100)}>{zoom}%</button>
        <button type="button" aria-label="放大" disabled={zoom>=300} onClick={()=>adjust(zoom+25)}><ZoomIn size={16}/></button>
        <a aria-label="下载原图" download={file.name} href={file.url}><Download size={16}/></a>
      </div>}
      <button type="button" aria-label="关闭预览" onClick={close}><X size={19}/></button>
    </header>
    {failed?<p role="alert">暂时无法预览这份素材，请关闭后重试。</p>
      :file.type.startsWith('audio/')?<audio controls src={file.url} onError={error}/>
      :file.type.startsWith('video/')?<video controls playsInline src={file.url} onError={error}/>
      :<div ref={viewport} className="ca-zoom-viewport"><img alt={file.name} src={file.url} onError={error}
        style={{width:zoom+'%',height:zoom+'%'}} onClick={e=>{
          // The letterbox around an object-fit image is also part of the backdrop.
          const img=e.currentTarget,rect=img.getBoundingClientRect();
          if(!img.naturalWidth||!img.naturalHeight)return;
          const scale=Math.min(rect.width/img.naturalWidth,rect.height/img.naturalHeight);
          if(Math.abs(e.clientX-rect.left-rect.width/2)>img.naturalWidth*scale/2||
            Math.abs(e.clientY-rect.top-rect.height/2)>img.naturalHeight*scale/2)close();
        }} onDoubleClick={()=>adjust(zoom===100?200:100)}/></div>}
  </dialog>,document.body);
}

export function ReferenceZoom({file,label,children,inline=false}:View & {children:ReactNode;inline?:boolean}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className={inline?'ca-ref-preview':'ca-zoom-ref'} aria-label={(inline?'预览 ':'放大 ')+label}
    aria-haspopup="dialog" title={label+' · '+file.name} onClick={()=>setOpen(true)}>{children}</button>
    {open&&<ReferencePreview file={file} label={label} close={()=>setOpen(false)}/>}
  </>;
}
