'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Check,ImageIcon,LoaderCircle,ShieldCheck,Plus,Video,Volume2,VolumeX} from 'lucide-react';
import type {UIAsset} from './runtime-ui';
import {readOwnedMedia} from './read-owned-media';
import './member-cast.css';

type Method='image'|'camera';
export type Portrait=UIAsset & {castCode:string;width:number;height:number;categories:string[];faceCategory?:string;previewUrl:string;voice:Pick<UIAsset,'id'|'type'|'name'|'size'|'sha256'>};
type CastProps={
  filter:string;search?:string;onVisible?:(items:Portrait[])=>void;face:boolean;busy:boolean;selected:UIAsset[];
  issue:(item:UIAsset)=>string;toggle:(item:UIAsset)=>void;
  onCreate?:(method:Method)=>void;
};
export function CastCreateCard({onCreate,disabled}:{onCreate:(method:Method)=>void;disabled:boolean}){
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  function choose(method:Method){
    // The option unmounts before showModal. Give the dialog a stable return target.
    trigger.current?.focus({preventScroll:true});setOpen(false);onCreate(method);
  }
  return <div className="ca-cast-create-card" onPointerEnter={e=>{if(e.pointerType==='mouse'&&!disabled)setOpen(true);}}
    onPointerLeave={e=>{if(e.pointerType==='mouse')setOpen(false);}}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}
    onKeyDown={e=>{if(e.key==='Escape'&&open){e.stopPropagation();setOpen(false);trigger.current?.focus();}}}>
    <div className="ca-cast-create-tile">
      <button type="button" ref={trigger} disabled={disabled} aria-label="选择角色创建方式" aria-expanded={open} onClick={()=>setOpen(true)}>
        <Plus size={23} strokeWidth={1.4}/><span>创建角色</span>
      </button>
      {open&&<div role="group" aria-label="创建方式" className="ca-cast-methods"><strong>创建方式</strong>
        <button type="button" disabled={disabled} onClick={()=>choose('image')}><ImageIcon size={13}/>选择图片创建</button>
        <button type="button" disabled={disabled} onClick={()=>choose('camera')}><Video size={13}/>录制视频创建</button>
      </div>}
    </div>
    <strong>创建角色</strong>
  </div>;
}

function Clip({url,audible,onError}:{url:string;audible:boolean;onError:()=>void}){
  const player=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const video=player.current;
    if(!video)return;
    return ()=>{video.pause();};
  },[]);
  useEffect(()=>{
    const video=player.current;
    if(!video)return;
    let active=true;
    video.muted=!audible;
    void video.play().catch(error=>{if(active&&error.name!=='AbortError')onError();});
    return ()=>{active=false;};
  },[audible,onError]);
  return <video ref={player} src={url} loop playsInline muted={!audible} disablePictureInPicture
    aria-hidden="true" onError={onError} onPlaying={e=>{e.currentTarget.style.opacity='1';}}/>;
}
function CastGrid({portraits,face,selected,busy,issue,toggle,onCreate,filter,search,onVisible}:CastProps & {portraits:Portrait[]}){
  useEffect(()=>{if(face&&onVisible)onVisible(portraits);},[onVisible,portraits,face]);
  const [playing,setPlaying]=useState<{id:string;sound:boolean}|null>(null);
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState<Set<string>>(()=>new Set());
  const [failedPhotos,setFailedPhotos]=useState<Set<string>>(()=>new Set());
  const grid=useRef<HTMLDivElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const stop=useCallback(()=>{
    if(timer.current!==null)clearTimeout(timer.current);
    timer.current=null;setPlaying(null);setError('');
  },[]);
  const failed=useCallback(()=>{setPlaying(current=>current&&{...current,sound:false});setError('未能播放，点击喇叭重试');},[]);
  useEffect(()=>{
    document.addEventListener('visibilitychange',stop);
    window.addEventListener('blur',stop);
    return ()=>{
      if(timer.current!==null)clearTimeout(timer.current);
      document.removeEventListener('visibilitychange',stop);
      window.removeEventListener('blur',stop);
    };
  },[stop]);
  function schedule(){
    stop();
    if(face||busy||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    timer.current=setTimeout(()=>{
      timer.current=null;
      if(document.hidden)return;
      const id=grid.current?.querySelector<HTMLElement>('[data-portrait]:hover')?.dataset.portrait;
      if(id)setPlaying({id,sound:false});
    },110);
  }
  const type=face?'人脸':'角色';
  const create=!face&&!search&&filter==='全部'&&onCreate;
  return <section className="ca-cast" data-focus={face?'face':'portrait'} aria-label={'公共'+type}>
    <div className="ca-cast-grid" ref={grid} tabIndex={0} aria-label={type+'列表'} onScroll={schedule} onPointerLeave={stop}>
      {create&&<CastCreateCard onCreate={create} disabled={busy}/>}
      {!portraits.length&&<p role="status" className="ca-library-hint ca-cast-empty">{search?"没有匹配的"+type:"该分类暂无公共"+type}</p>}
      {portraits.map(row=>{
        const index=selected.findIndex(asset=>asset.id===row.id);
        const reason=index<0?issue(row):'';
        const name=row.castCode;
        const included=reason==='此素材已添加';
        const missing=failedPhotos.has(row.id);
        const active=!missing&&!busy&&!face&&playing?.id===row.id;
        const loud=active&&playing.sound;
        return <div key={row.castCode} className="ca-cast-card" data-portrait={row.id}
          onPointerEnter={e=>{if(e.pointerType==='mouse')schedule();}}
          onPointerLeave={e=>{if(e.pointerType==='mouse')stop();}}
          onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))stop();}}>
          <button type="button" className="ca-cast-pick" title={missing?'重新加载头像':reason||undefined}
            aria-pressed={missing?undefined:index>=0} disabled={busy||(!missing&&!!reason)}
            aria-label={(missing?'重新加载':index>=0?'取消选择':'选择')+type+' '+name} onClick={()=>{
              if(!missing){toggle(row);return;}
              stop();setFailedPhotos(prev=>{const next=new Set(prev);next.delete(row.id);return next;});
            }}>
            <span className="ca-cast-photo" aria-label={face?'人脸 '+name:'预览系统角色 '+name}>
              {!missing&&!loaded.has(row.id)&&<span className="ca-cast-loading" aria-hidden="true"><LoaderCircle size={19}/></span>}
              {missing?<span className="ca-cast-retry">头像加载失败<br/>点击重试</span>:
                <img loading="lazy" decoding="async" src={row.url} alt="" width={720} height={1280}
                  onLoad={()=>setLoaded(prev=>new Set(prev).add(row.id))} onError={()=>setFailedPhotos(prev=>new Set(prev).add(row.id))}/>}
              {active&&!error&&<Clip url={row.previewUrl} audible={loud} onError={failed}/>}
              {active&&error&&<span className="ca-cast-failed" role="status">{error}</span>}
              <span className="ca-cast-mark" data-included={included||undefined} aria-hidden="true">
                {included?'已添加':<Check size={12}/>}
              </span>
            {face&&loaded.has(row.id)&&<span className="ca-face-verified" title="图片已通过完整性校验"><ShieldCheck size={15}/></span>}
            </span><strong>{face?'人脸 '+row.name:name}</strong>
            {face&&<span className="ca-cast-resolution"><span>{row.createdAt?new Date(row.createdAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'}):''}</span><span>{row.width}×{row.height}</span></span>}
          </button>
          {!face&&!missing&&<button type="button" className="ca-cast-sound" disabled={busy}
            aria-label={loud?'关闭视频声音':'开启视频声音'} aria-pressed={loud} title={loud?'静音':'开启视频声音'}
            onClick={()=>{stop();setPlaying({id:row.id,sound:!loud});}}>
            {loud?<Volume2 size={16}/>:<VolumeX size={16}/>}
          </button>}
        </div>;
      })}
    </div>
  </section>;
}

export function MemberCast(props:CastProps){
  const [rows,setRows]=useState<Portrait[]>();
  const [error,setError]=useState(''),[version,setVersion]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    readOwnedMedia<{portraits:Portrait[]}>('/api/commerce/cast',controller.signal)
      .then(data=>{if(!controller.signal.aborted)setRows(data.portraits);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[version]);
  const term=props.search?.trim().toLowerCase()||'';
  const group=props.filter;
  const visible=useMemo(()=>(rows||[]).filter(row=>{
    const labels=props.face&&row.faceCategory?[row.faceCategory]:row.categories;
    return (group==='全部'||labels.includes(group))&&(!term||[row.name,'人脸 '+row.name,...labels].some(value=>value.toLowerCase().includes(term)));
  }),[rows,group,term,props.face]);
  if(error)return <p className="ca-library-error" role="alert">{error}<button type="button" onClick={()=>{setError('');setVersion(n=>n+1);}}>重新读取</button></p>;
  if(!rows)return <p role="status">正在读取公共人物…</p>;
  return <CastGrid key={String(props.face)+props.filter+term} {...props} search={term} portraits={visible}/>;
}
