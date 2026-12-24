'use client';
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {Download,PencilLine,Redo2,Undo2,Plus,Minus,X} from 'lucide-react';
import {ReferenceZoom} from './director-reference-line';
import type {UIJob,UIAsset,Runtime} from './runtime-ui';
import {AssetPicker} from './asset-picker';
import {regionInstruction,removeRegionReference} from './image-region-input';
import {DETAIL_QUALITY_OPTIONS} from '../../shared/detail-image-quality';

export type ApplyRegion=(id:string,guide:File,request:string,extras:UIAsset[],active:()=>boolean)=>Promise<void>;

export function PendingImage({createdAt,status}:{createdAt:number;status:string}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[]);
  const elapsed=Math.max(0,Math.floor((now-createdAt)/1000));
  const pad=(n:number)=>String(n).padStart(2,'0');
  return <div className="ca-img-loading" role="status" aria-label="图片预览加载中">
    <span>{status} · 已用 {pad(Math.floor(elapsed/60))}:{pad(elapsed%60)}</span>
  </div>;
}

export function ImageResult({id,job,asset,runtime,onRegion,actions}:{actions?:React.ReactNode;id:string;runtime?:Runtime;job:UIJob;asset?:UIAsset;onRegion?:ApplyRegion}){
  const src='/api/commerce/assets/'+encodeURIComponent(id);
  const [size,setSize]=useState<[number,number]>();
  const [broken,setBroken]=useState(false),[retry,setRetry]=useState(0),[painting,setPainting]=useState(false);
  const [width,height]=size||[0,0];
  const format=asset?.type?.split('/')[1]?.toUpperCase()||job.input.format;
  const quality=DETAIL_QUALITY_OPTIONS.find(q=>q.value===job.input.imageQuality)?.label;
  const gcd=(a:number,b:number):number=>b?gcd(b,a%b):a;
  const unit=gcd(width,height)||1;
  const ratio=width/unit<=32&&height/unit<=32?(width/unit)+':'+(height/unit):(width/height).toFixed(2)+':1';
  const bytes=asset?.size;
  const file={url:src,type:asset?.type||'image/png',name:asset?.name||'生成图片'};
  if(painting&&onRegion)return <RegionGuide src={src} width={width} height={height} original={asset} id={id} runtime={runtime} apply={onRegion} close={()=>setPainting(false)}/>;
  return <><div className="ca-image-output">
    {width>0&&!broken&&<div className="ca-output-tools">
      {onRegion&&<button type="button" disabled={!width||broken} onClick={()=>setPainting(true)}><PencilLine size={14}/>局部编辑</button>}
      <a href={src+'?download=1'} download><Download size={14}/>下载</a>
    </div>}
    {broken?<button type="button" onClick={()=>{setBroken(false);setRetry(t=>t+1);}}>图片已失效或暂时无法读取，点击重试</button>:
      <div className="ca-output-frame">
        {width>0&&<img src={src} alt="" aria-hidden="true"/>}
        <ReferenceZoom file={file} label="生成图片"><img key={retry} src={src} alt="生成图片" onLoad={e=>setSize([e.currentTarget.naturalWidth,e.currentTarget.naturalHeight])} onError={()=>{setSize(undefined);setBroken(true)}}/></ReferenceZoom>
      </div>}
    <div className="ca-output-metadata">
      {size&&<span>尺寸 {width}×{height}</span>}{format&&<span>格式 {format}</span>}
      {job.input.resolution&&<span>分辨率 {job.input.resolution}</span>}{quality&&<span>图片画质 {quality}</span>}
      {size&&<span>比例 {ratio}</span>}{!!bytes&&<span>大小 {bytes>1048576?(bytes/1048576).toFixed(2)+' MB':(bytes/1024).toFixed(1)+' KB'}</span>}
    </div>
  </div>{width>0&&!broken&&actions}</>;
}

type Stroke={points:[number,number][];radius:number};
function RegionGuide({src,id,original,runtime,width,height,close,apply}:{src:string;id:string;original?:UIAsset;runtime?:Runtime;width:number;height:number;close:()=>void;apply:ApplyRegion}){
  const active=useRef(true),field=useRef<HTMLTextAreaElement>(null),submitting=useRef(false);
  const [extras,setExtras]=useState<UIAsset[]>([]),[choosing,choose]=useState(false),[zoom,setZoom]=useState(1);
  const [at,mention]=useState<number|null>(null),[highlight,highlightItem]=useState(0);
  const refs=[{id,url:src,type:original?.type||'image/png',name:'原图',size:original?.size||0},...extras];
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  function insert(index:number){
    if(at===null)return;
    const label='@图片'+(index+1)+' ';
    if(text.length-1+label.length>500){setError('选区修改要求最多 500 字');return;}
    setText(text.slice(0,at)+label+text.slice(at+1));mention(null);setError('');
    requestAnimationFrame(()=>{field.current?.focus();field.current?.setSelectionRange(at+label.length,at+label.length);});
  }
  function dropReference(i:number){
    try{
      setText(removeRegionReference(text,i+2));setExtras(items=>items.filter((_,index)=>i!==index));
      mention(null);setError('');
    }catch(error){setError((error as Error).message);}
  }
  const canvas=useRef<HTMLCanvasElement>(null),image=useRef<HTMLImageElement>(null),redo=useRef<Stroke[]>([]);
  const strokes=useRef<Stroke[]>([]),pointer=useRef<number|null>(null);
  const [radius,setRadius]=useState(20),[undoCount,setUndoCount]=useState(0),[count,setCount]=useState(0),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const scale=Math.min(1,1536/Math.max(width,height)),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||busy||choosing||document.querySelector('dialog[open]'))return;
      if(at!==null)mention(null);else close();
    };
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[close,busy,choosing,at]);
  function draw(){
    const g=canvas.current?.getContext('2d');if(!g)return;
    g.clearRect(0,0,w,h);g.strokeStyle=g.fillStyle='#236aea';g.lineJoin=g.lineCap='round';
    for(const {points,radius} of strokes.current){
      g.beginPath();g.lineWidth=radius*2;
      if(points.length===1){g.arc(points[0][0],points[0][1],radius,0,Math.PI*2);g.fill();}
      else{for(const [x,y] of points)g.lineTo(x,y);g.stroke();}
    }
    setCount(strokes.current.length);setUndoCount(redo.current.length);
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    if(pointer.current!==e.pointerId||busy)return;
    const rect=e.currentTarget.getBoundingClientRect();
    strokes.current.at(-1)?.points.push([(e.clientX-rect.left)*w/rect.width,(e.clientY-rect.top)*h/rect.height]);draw();
  }
  async function submit(){
    if(submitting.current||busy||!count||!text.trim())return;
    submitting.current=true;
    setBusy(true);setError('');
    try{
      regionInstruction(text,extras.length);
      const output=document.createElement('canvas');output.width=w;output.height=h;
      const g=output.getContext('2d');
      if(!g||!image.current?.naturalWidth||!canvas.current)throw Error('请等待原图加载完成。');
      g.drawImage(image.current,0,0,w,h);g.globalAlpha=.52;g.drawImage(canvas.current,0,0);
      const blob=await new Promise<Blob|null>(done=>output.toBlob(done,'image/png'));
      if(!blob)throw Error('选区保存失败，请重新涂抹。');
      if(!active.current)return;
      await apply(id,new File([blob],'局部编辑范围.png',{type:'image/png'}),text.trim(),extras,()=>active.current);
      if(active.current)close();
    }catch(err){if(active.current){setError((err as Error).message);setBusy(false);}}
    finally{submitting.current=false;}
  }
  return <section className="ca-local-paint" aria-label="局部编辑">
    <div className="ca-region-stage">
      <div className="ca-region-scroll">
      <div className="ca-region-paint" style={{aspectRatio:w+'/'+h,width:'min('+zoom*100+'%, '+w/h*zoom*44+'dvh)'}}>
        <img ref={image} src={src} alt="待编辑原图" draggable={false}/>
        <canvas width={w} height={h} ref={canvas} aria-label="涂抹修改区域" onPointerDown={e=>{
          if(busy||!e.isPrimary||e.button!==0||!image.current?.naturalWidth)return;
          redo.current=[];
          e.currentTarget.setPointerCapture(e.pointerId);pointer.current=e.pointerId;
          strokes.current.push({points:[],radius:radius*w/e.currentTarget.getBoundingClientRect().width});move(e);
        }} onPointerMove={move} onLostPointerCapture={()=>{pointer.current=null;}}/>
      </div>
      </div>
      <div className="ca-region-scale" role="group" aria-label="图片缩放比例">
        <button type="button" aria-label="缩小图片" disabled={busy||zoom<=1} onClick={()=>setZoom(zoom-.5)}><Minus size={14}/></button>
        <button type="button" aria-label="重置图片缩放" disabled={busy} onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
        <button type="button" aria-label="放大图片" disabled={busy||zoom>=3} onClick={()=>setZoom(zoom+.5)}><Plus size={14}/></button>
      </div>
      <label className="ca-pen-width" title={'笔宽 '+radius*2}>
        <input aria-label="笔宽" type="range" min={6} max={120} step={2} value={radius*2} disabled={busy} onChange={e=>setRadius(+e.target.value/2)}/>
      </label>
      <div className="ca-pen-tools" role="toolbar" aria-label="绘制操作">
        {!count&&!undoCount?<span>在要编辑的内容上涂抹</span>:<>
          <button type="button" aria-label="撤销" title="撤销" disabled={busy||!count} onClick={()=>{const stroke=strokes.current.pop();if(stroke)redo.current.push(stroke);draw();}}><Undo2 size={16}/></button>
          <button type="button" aria-label="重做" title="重做" disabled={busy||!undoCount} onClick={()=>{const stroke=redo.current.pop();if(stroke)strokes.current.push(stroke);draw();}}><Redo2 size={16}/></button>
        </>}
        <button type="button" disabled={busy} onClick={close} aria-label="退出编辑" title="退出编辑"><X size={16}/></button>
      </div>
    </div>
    <div className="ca-pen-request">
      <div className="ca-region-refs">
        {refs.map((a,i)=><div key={a.id} className="ca-region-ref">
          <ReferenceZoom file={a} label={i?'参考图'+(i+1):'原图'}><img src={a.url} alt={a.name}/></ReferenceZoom>
          <span>{i+1}</span>
          {i>0&&<button type="button" aria-label={'移除参考图'+(i+1)} disabled={busy} onClick={()=>dropReference(i-1)}><X size={12}/></button>}
        </div>)}
        {runtime&&extras.length<7&&<button type="button" className="ca-region-add" aria-label="添加参考素材" disabled={busy} onClick={()=>choose(true)}><Plus size={16}/>参考素材</button>}
      </div>
      {runtime&&choosing&&<AssetPicker runtime={runtime} slot={{id:'reference',label:'添加参考素材',min:0,max:8,kinds:['image']}}
        existing={refs.map(a=>({...a,serverId:a.id,slot:'reference'}))} onClose={()=>choose(false)} onSelect={items=>{setExtras(last=>[...last,...items]);choose(false);setError('');}}/>}
      <div className="ca-region-input">
       {at!==null&&<div role="listbox" aria-label="引用图片" onMouseDown={e=>e.preventDefault()}>
        {refs.map((a,i)=><button type="button" role="option" aria-selected={i===highlight} key={a.id} onClick={()=>insert(i)}>
         <img src={a.url} alt=""/>@图片{i+1} <small>{a.name}</small>
        </button>)}
       </div>}
       <textarea ref={field} aria-label="选区修改要求" placeholder="描述你希望如何修改图片，输入 @ 引用参考素材…" maxLength={500} disabled={busy} value={text}
         onChange={e=>{
           const value=e.target.value,pos=e.target.selectionStart;setText(value);setError('');
           const last=value[pos-1];
           mention(!((e.nativeEvent as InputEvent).isComposing)&&(last==='@'||last==='＠')?pos-1:null);highlightItem(0);
         }}
         onBlur={()=>mention(null)} onClick={()=>mention(null)}
         onKeyDown={e=>{
          if(at===null||e.nativeEvent.isComposing)return;
          if(e.key==='Escape'){e.preventDefault();e.stopPropagation();mention(null);}
          else if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();highlightItem((highlight+(e.key==='ArrowDown'?1:-1)+refs.length)%refs.length);}
          else if(e.key==='Enter'){e.preventDefault();insert(highlight);}
          else if(['Home','End','ArrowLeft','ArrowRight'].includes(e.key))mention(null);
         }}/>
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer><small>带入原图与蓝色标记图，确认后再生成。</small>
        <button type="button" disabled={busy||!count||!text.trim()} onClick={()=>void submit()}>{busy?'正在准备…':'带入编辑区'}</button>
      </footer>
    </div>
  </section>;
}
