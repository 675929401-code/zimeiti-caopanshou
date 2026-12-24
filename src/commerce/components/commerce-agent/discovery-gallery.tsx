'use client';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {Copy,Heart,Eye,Image as ImageIcon,Video,Grid2X2,X,ZoomIn,ZoomOut,Maximize} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {DiscoveryCatalog,DiscoveryCopyResult,DiscoveryDraft,DiscoveryItem,DiscoveryKind} from '../../shared/discovery-catalog-types';
import {outfitTemplateId,outfitSourceNode} from '../../shared/discovery-template-slots';
import {AssetPicker} from './asset-picker';
import type {Runtime} from './runtime-ui';
import './discovery-gallery.css';

type Catalog=DiscoveryCatalog&{likedIds:string[]};
type Obj=Record<string,any>;
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const localUrl=(v:unknown)=>typeof v==='string'&&/^\/commerce\/discovery\/media\/[a-f0-9]{64}\.[a-z0-9]+$/.test(v)?v:'';
const icons={image:ImageIcon,video:Video,canvas:Grid2X2};
function DiscoveryMediaFallback({label,className,style}:{label:string;className?:string;style?:CSSProperties}){
 return <span className={`cd-media-fallback${className?` ${className}`:''}`} style={style} role="img" aria-label={`${label}暂不可预览`}><ImageIcon size={24}/><small>预览准备中</small></span>;
}
export function SafeDiscoveryImage({src,alt,className,style,loading='lazy',preview=false,priority=false}:{src:string;preview?:boolean;priority?:boolean;alt:string;className?:string;style?:CSSProperties;loading?:'eager'|'lazy'}){
 const [failedSrc,setFailedSrc]=useState(''),[originalSrc,setOriginalSrc]=useState('');
 const thumbnail=preview&&originalSrc!==src;
 return !src||failedSrc===src?<DiscoveryMediaFallback label={alt} className={className} style={style}/>:<img src={thumbnail?src+'?preview=480-v1':src} alt={alt} className={className} style={style} loading={loading} fetchPriority={priority?'high':'auto'} onError={()=>thumbnail?setOriginalSrc(src):setFailedSrc(src)}/>;
}
export function SafeDiscoveryVideo({src,poster,className}:{src:string;poster?:string;className?:string}){
 const [failure,setFailure]=useState({src,count:0});
 const attempt=failure.src===src?failure.count:0;
 if(!src)return <DiscoveryMediaFallback label="视频" className={className}/>;
 if(attempt>=2)return <button type="button" className={`cd-media-fallback ${className||''}`} onClick={()=>setFailure({src,count:0})}>视频加载失败，点击重试</button>;
 // Existing immutable responses predate byte-range support. Retry once on a fresh URL.
 const stream=src+(attempt?'?stream=v2-retry':'?stream=v2');
 return <video key={stream} src={stream} poster={poster||undefined} className={className} controls preload="metadata" playsInline onError={event=>{
  if(event.currentTarget.isConnected)setFailure({src,count:attempt+1});
 }}/>;
}
class DiscoveryRequestError extends Error {constructor(message:string,public issues:unknown[]=[]){super(message);}}
async function request<T>(url:string,owner:string,body?:unknown,signal?:AbortSignal):Promise<T>{
  const response=await fetch(url,{method:body?'POST':'GET',cache:'no-store',signal,headers:{'x-commerce-owner-key':owner,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let data;try{data=await response.json();}catch{throw new DiscoveryRequestError('网络响应不完整，操作结果尚未确认；请重试继续同一次操作。');}if(!response.ok)throw new DiscoveryRequestError(data.error||'案例暂时无法读取，请重试',data.issues||[]);return data;
}
function message(error:unknown){return error instanceof TypeError?'网络暂时中断，操作结果尚未确认；请重试继续同一次操作。':error instanceof Error?error.message:'操作暂时未完成，请重试';}
type CardBox = {left:number; top:number; width:number; height:number};
const galleryGap = 8;
function DiscoveryCover({item,eager,priority,onSettled,onFailure}:{item:DiscoveryItem;eager:boolean;priority:boolean;onSettled:(id:string)=>void;onFailure:()=>void}){
 const src=localUrl(item.coverUrl);
 const [attempt,setAttempt]=useState(0),[visible,setVisible]=useState(false);
 const image=useRef<HTMLImageElement>(null);
 useEffect(()=>{if(!src||attempt>=2)onFailure();},[attempt,src,onFailure]);
 // A lazy image can wait offscreen for minutes. Start its timeout only near the viewport.
 useEffect(()=>{
  const node=image.current;
  if(!node||!src||visible||attempt>=2)return;
  const fail=()=>{if(image.current===node&&!node.naturalWidth)setAttempt(attempt+1);};
  let timer:number|undefined;
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.isIntersecting){
    observer.disconnect();
    timer=window.setTimeout(fail,attempt?12000:6000);
   }
  },{rootMargin:'320px'});
  observer.observe(node);
  return ()=>{observer.disconnect();window.clearTimeout(timer);};
 },[src,attempt,visible]);
 if(!src||attempt>=2)return <span className="cd-card-media cd-media-fallback" role="img" aria-label={item.title+'封面不可用'}><ImageIcon size={22}/><small>暂无封面</small></span>;
 return <img key={attempt} ref={image} src={attempt?src:src+'?preview=480-v1'} className="cd-card-media"
   alt={item.title} decoding="async" loading={eager?'eager':'lazy'} fetchPriority={priority?'high':'auto'}
   data-decoded={visible}
   onError={e=>{if(e.currentTarget===image.current)setAttempt(attempt+1)}}
   onLoad={async e=>{
    const target=e.currentTarget;
    try{await target.decode();}catch{if(!target.naturalWidth){if(image.current===target)setAttempt(attempt+1);return;}}
    if(image.current!==target)return;
    setVisible(true);
    onSettled(item.id);
   }}/>;
}

function useGalleryReveal(active:boolean,grid:React.RefObject<HTMLDivElement|null>,count:number){
 const [settled,setSettled]=useState<ReadonlySet<string>>(()=>new Set());
 const [enabled,setEnabled]=useState(false),[reduced,setReduced]=useState(false);
 const queue=useRef(new Set<string>());
 const timer=useRef<number|undefined>(undefined);
 const done=useRef(new Set<string>());
 // Defer the first layout change until the compact cards have painted. Even
 // memory-cache hits arrive in groups and must not all snap into place at once.
 const drain=useCallback(function reveal(){
   const next=queue.current.values().next().value;
   if(next===undefined){timer.current=undefined;return;}
   queue.current.delete(next);
   done.current.add(next);
   setSettled(new Set(done.current));
   timer.current=window.setTimeout(reveal,done.current.size<12?48:16);
 },[]);
 const ready=useCallback((id:string)=>{
   if(done.current.has(id))return;
   queue.current.add(id);
   if(enabled&&timer.current===undefined)timer.current=window.setTimeout(drain,48);
 },[enabled,drain]);
 useLayoutEffect(()=>{
   const node=grid.current;
   if(!node||!active||!count)return;
   const motion=matchMedia('(prefers-reduced-motion: reduce)');
   const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){observer.disconnect();setEnabled(!motion.matches);}});
   const change=()=>{setReduced(motion.matches);setEnabled(!motion.matches);};
   setReduced(motion.matches);
   motion.addEventListener('change',change);
   if(!motion.matches)observer.observe(node);
   return ()=>{observer.disconnect();motion.removeEventListener('change',change);setEnabled(false);};
 },[grid,active,count]);
 useEffect(()=>{
   if(enabled&&queue.current.size&&timer.current===undefined)timer.current=window.setTimeout(drain,48);
   return ()=>{clearTimeout(timer.current);timer.current=undefined;};
 },[enabled,drain]);
 return {settled,ready,enabled,reduced};
}


function arrangeCards(items:DiscoveryItem[], gridWidth:number, columns:number, decoded?:ReadonlySet<string>) {
 const width = Math.max(1, (gridWidth - (columns - 1) * galleryGap) / columns);
 const heights:number[] = Array(columns).fill(0);
 const positions = new Map<string,CardBox>();
 for (const item of items) {
  const column = heights.indexOf(Math.min(...heights));
  const height = decoded&&!decoded.has(item.id) ? (item.videoCover?150:128) : item.coverWidth && item.coverHeight ? width * item.coverHeight / item.coverWidth : width;
  positions.set(item.id, {left:column * (width + galleryGap), top:heights[column], width, height});
  heights[column] += height + galleryGap;
 }
 return {positions, height:Math.max(0, Math.max(...heights) - galleryGap)};
}
export function DiscoveryGallery({runtime,ownerKey,onApply,onNavigateCanvas,onNotice,favoritesOnly=false,fixedKind,hasOtherFavorites=false}:{runtime:Runtime;fixedKind?:'image'|'video';hasOtherFavorites?:boolean;favoritesOnly?:boolean;ownerKey:string;onApply:(draft:DiscoveryDraft,signal?:AbortSignal)=>Promise<void>;onNavigateCanvas:(id:string)=>Promise<unknown>;onNotice:(text:string)=>void}){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[tab,setTab]=useState('发现'),[selected,setSelected]=useState<DiscoveryItem|null>(null),[liked,setLiked]=useState<string[]>([]);
 const [search,setSearch]=useState('');
 const busyLikes=useRef(new Set<string>()),pendingLikes=useRef(new Map<string,boolean>()),alive=useRef(true),grid=useRef<HTMLDivElement>(null),[gridWidth,setGridWidth]=useState(0),[columnCount,setColumnCount]=useState(5);
 useLayoutEffect(() => {
  const element = grid.current;
  if (!element) return;
  const observer = new ResizeObserver(([entry]) => {
   const width = entry.contentRect.width;
   setGridWidth(width);
   setColumnCount(fixedKind ? (width < 340 ? 1 : 2) : Math.max(1, Math.min(5, Math.floor((width + galleryGap) / (155 + galleryGap)))));
  });
  observer.observe(element);
  return () => observer.disconnect();
 }, [catalog, fixedKind]);
 useEffect(()=>{alive.current=true;const ac=new AbortController();setError('');request<Catalog>('/api/commerce/v1/discover/home?view=cards',ownerKey,undefined,ac.signal).then(data=>{if(!ac.signal.aborted){setCatalog(data);setLiked(data.likedIds);if(!fixedKind&&!favoritesOnly&&new URLSearchParams(window.location.search).get('case')==='outfit-storyboard'){const example=data.items.find(i=>i.id===outfitTemplateId);if(example)setSelected(example);}}}).catch(e=>{if(!ac.signal.aborted)setError(message(e));});return()=>{alive.current=false;ac.abort();};},[ownerKey,retry,fixedKind,favoritesOnly]);
 const items=useMemo(()=>{
  if(!catalog)return [];const kind=fixedKind||({'视频':'video','图片':'image','画布':'canvas'} as Record<string,DiscoveryKind>)[tab];
  const query=search.trim();
  const featured=!kind&&!query&&!favoritesOnly;
  const order=featured&&catalog.homeOrder?catalog.homeOrder:catalog.order;
  const ranks = new Map<string,number>();
  for (const ids of Object.values(order)) ids.forEach((id,index)=>ranks.set(id,index));
  return catalog.items.filter(item=>ranks.has(item.id)&&(!kind||item.kind===kind)&&(!favoritesOnly||liked.includes(item.id))&&(!query||(item.title+' '+item.description).includes(query)))
   .sort((a,b)=>(ranks.get(a.id)??-1)-(ranks.get(b.id)??-1)||(b.sourceCreatedAt||'').localeCompare(a.sourceCreatedAt||''));
 },[catalog,tab,search,favoritesOnly,liked,fixedKind]);
 const [failures,setFailures]=useState<Record<string,number>>({});
 const animate=!favoritesOnly&&!fixedKind&&!search;
 const {ready,settled,enabled,reduced}=useGalleryReveal(animate,grid,items.length);
 const layout=useMemo(()=>arrangeCards(items,gridWidth,columnCount,animate&&!reduced?settled:undefined),[items,gridWidth,columnCount,animate,reduced,settled]);
 async function like(item:DiscoveryItem){
  if(busyLikes.current.has(item.id))return;busyLikes.current.add(item.id);const desired=pendingLikes.current.get(item.id)??!liked.includes(item.id);pendingLikes.current.set(item.id,desired);
  try{const result=await request<{liked:boolean}>('/api/commerce/v1/discover/items/'+item.id+'/events',ownerKey,{liked:desired});if(!alive.current)return;pendingLikes.current.delete(item.id);setLiked(current=>result.liked?[...new Set([...current,item.id])]:current.filter(id=>id!==item.id));}
  catch(e){if(alive.current)onNotice(message(e));}finally{busyLikes.current.delete(item.id);}
 }
 return <section className="ca-discovery-gallery" aria-label={fixedKind?'收藏的发现案例':'发现案例'}>{!fixedKind&&<div className="ca-tabs" role="tablist" aria-label="发现分类">{['发现','视频','图片','画布'].map(name=><button key={name} role="tab" aria-selected={tab===name} className={tab===name?'selected':''} onClick={()=>setTab(name)}>{name}</button>)}<input type="search" aria-label="搜索发现作品" value={search} placeholder="搜索作品" onChange={e=>setSearch(e.target.value)}/></div>}
  {catalog&&!items.length&&!error&&!hasOtherFavorites&&(fixedKind?<div className="cs-favorites-empty" role="status"><ImageIcon aria-hidden size={56}/><p>{fixedKind==='image'?'还没有收藏的图片任务。收藏右侧任务后会出现在这里。':'暂无收藏的视频'}</p></div>:<p role="status">{favoritesOnly?'暂无符合条件的收藏案例':'没有符合条件的作品'}</p>)}
  {error?<div role="alert">{error}<button onClick={()=>setRetry(v=>v+1)}>重新加载案例</button></div>:!catalog?<div className="cd-skeleton" role="status" aria-label="正在加载案例">{Array.from({length:5},(_,n)=><i key={n}/>)}</div>:
   <div ref={grid} className="cd-gallery-grid" data-flow={animate&&enabled} style={{height:layout.height}}>
    {gridWidth>0&&items.map((item,index)=>{
     const Icon=icons[item.kind],pos=layout.positions.get(item.id)!;
     const state=failures[item.id]||0;
     return <article className="cd-card" key={item.id} data-discovery-id={item.id} data-kind={item.kind}
       style={{width:pos.width,height:pos.height,transform:'translate3d('+pos.left+'px,'+pos.top+'px,0)'}}>
       <button className="cd-card-open" onClick={()=>setSelected(item)} aria-label={'查看案例：'+item.title}>
        <DiscoveryCover key={item.coverUrl+'-'+Math.floor(state/2)} item={item} eager={index<columnCount*2} priority={!favoritesOnly&&index<columnCount}
          onSettled={ready} onFailure={()=>{if(!state||state%2===0)setFailures(list=>({...list,[item.id]:state+1}));}}/>
        <span><Icon size={13}/><b>{item.title}{item.description&&' | '+item.description}</b></span>
       </button>
       {state%2===1&&localUrl(item.coverUrl)&&<button className="cd-cover-retry" aria-label={'重试封面：'+item.title}
         onClick={()=>setFailures(list=>({...list,[item.id]:state+1}))}>重试</button>}
       <button className={'cd-like '+(liked.includes(item.id)?'selected':'')} aria-label={(liked.includes(item.id)?'取消收藏：':'收藏：')+item.title} onClick={()=>void like(item)}>
        <Heart size={14} fill={liked.includes(item.id)?'currentColor':'none'}/>{item.sourceLikes+(liked.includes(item.id)?1:0)}
       </button>
     </article>;
    })}
   </div>}
  {selected&&<DiscoveryDialog runtime={runtime} key={selected.id} initial={selected} ownerKey={ownerKey} liked={liked.includes(selected.id)} onLike={()=>void like(selected)} onClose={()=>{setSelected(null);const u=new URL(window.location.href);if(u.searchParams.get('case')==='outfit-storyboard'){u.searchParams.delete('case');window.history.replaceState(window.history.state,'',u.href);}}} onApply={onApply} onNavigateCanvas={onNavigateCanvas} onNotice={onNotice}/>}
 </section>;
}

function DiscoveryDialog({runtime,initial,ownerKey,liked,onLike,onClose,onApply,onNavigateCanvas,onNotice}:{runtime:Runtime;initial:DiscoveryItem;ownerKey:string;liked:boolean;onLike:()=>void;onClose:()=>void;onApply:(draft:DiscoveryDraft,signal?:AbortSignal)=>Promise<void>;onNavigateCanvas:(id:string)=>Promise<unknown>;onNotice:(text:string)=>void}){
 const [item,setItem]=useState(initial),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[errorPhase,setErrorPhase]=useState<'load'|'copy'>('load'),[issues,setIssues]=useState<unknown[]>([]),[refresh,setRefresh]=useState(0),[reference,setReference]=useState<Obj|null>(null);
 const dialog=useRef<HTMLDivElement>(null),alive=useRef(true),copying=useRef(false),applyAbort=useRef<AbortController|null>(null),closeRef=useRef(onClose);useLayoutEffect(()=>{closeRef.current=onClose;},[onClose]);
 useEffect(()=>{alive.current=true;applyAbort.current=new AbortController();const old=document.activeElement as HTMLElement|null,previous=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();return()=>{alive.current=false;applyAbort.current?.abort();document.body.style.overflow=previous;old?.focus();};},[]);
 useEffect(()=>{const ac=new AbortController();setLoading(true);setError('');setErrorPhase('load');request<{item:DiscoveryItem}>('/api/commerce/v1/discover/items/'+initial.id,ownerKey,undefined,ac.signal).then(data=>{if(!ac.signal.aborted){setItem(data.item);setLoading(false);}}).catch(e=>{if(!ac.signal.aborted){setLoading(false);setError(message(e));}});return()=>ac.abort();},[initial.id,ownerKey,refresh]);
 const [pickSource,setPickSource]=useState(false);
 const [outfitImages,setOutfitImages]=useState<string[]>([]);
 const outfit=item.id===outfitTemplateId;
 async function copy(replacement=outfitImages){
  if(copying.current||loading)return;copying.current=true;setBusy(true);setError('');setErrorPhase('copy');setIssues([]);const key='commerce:discovery-copy:'+ownerKey+':'+item.id+':'+(outfit?'garments:'+replacement.join(','):'');
  try{let operationId=sessionStorage.getItem(key);if(!operationId){operationId=crypto.randomUUID();sessionStorage.setItem(key,operationId);}const result=await request<DiscoveryCopyResult>('/api/commerce/v1/discover/items/'+item.id+'/copy',ownerKey,{operationId,...(outfit?{outfitImages:replacement}:{})});if(!alive.current)return;
   if(result.kind==='canvas'){onNotice(result.warnings.join(' '));await onNavigateCanvas(result.canvasId);}else await onApply(result.draft,applyAbort.current?.signal);
   sessionStorage.removeItem(key);if(alive.current)closeRef.current();
  }catch(e){if(alive.current){setError(message(e));setIssues(e instanceof DiscoveryRequestError?e.issues:[]);}}finally{copying.current=false;if(alive.current)setBusy(false);}
 }
 const media=obj(item.snapshot.media),prompt=obj(item.snapshot.prompt),generation=obj(item.snapshot.generation),refs=Array.isArray(item.snapshot.references)?item.snapshot.references as Obj[]:[],canvas=item.kind==='canvas';
 const copyButton=<button className="cd-copy" disabled={loading||busy} onClick={()=>void copy()}><Copy size={12}/>{busy?'正在复制…':outfit?(outfitImages.length?'用所选服装重试':'一键同款'):canvas?'复制到我的画布':'一键同款'}</button>;
 const closeButton=<button className="cd-close" aria-label="关闭案例" disabled={busy} onClick={onClose}><X size={16}/></button>;
 if(pickSource)return <AssetPicker runtime={runtime} slot={{id:'outfit',kinds:['image'],label:'服装参考图',min:1,max:5}} existing={[]} limits={{total:5,byKind:{image:5}}} onSelect={items=>{const ids=items.map(i=>i.id);if(ids.length){setOutfitImages(ids);setPickSource(false);void copy(ids);}}} onClose={()=>setPickSource(false)}/>;
 return createPortal(<div className="cd-overlay cs-discovery" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div ref={dialog} tabIndex={-1} className={'cd-dialog '+(canvas?'cd-canvas-dialog':'')} role="dialog" aria-modal="true" aria-label={item.title} onKeyDown={event=>{if(event.key==='Escape'&&!busy){event.stopPropagation();if(reference)setReference(null);else onClose();}if(event.key==='Tab'){const buttons=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],video[controls],audio[controls],[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);const first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}}>
   {canvas?<><header className="cd-canvas-header"><strong>{item.title}</strong><span>{item.description}</span>{outfit&&<button className="cd-outfit-use" type="button" title="选 1–5 张正面、背面或细节图，替换案例服装并创建画布" disabled={loading||busy} onClick={()=>setPickSource(true)}>选服装图并使用</button>}{outfit&&<span className="cd-views"><Eye size={14}/>{item.sourceViews??0}</span>}{copyButton}<button className="cd-stat" onClick={onLike} aria-label="收藏案例"><Heart size={14} fill={liked?'currentColor':'none'}/>{item.sourceLikes+(liked?1:0)}</button>{closeButton}</header><DiscoveryCanvasPreview item={item}/></>:<><div className="cd-result" style={{backgroundImage:`url("${localUrl(item.coverUrl)}")`}}><div className="cd-result-blur"/>{item.kind==='image'?<SafeDiscoveryImage src={localUrl(media.preview_url)||localUrl(item.coverUrl)} alt={item.title} className="cd-result-media" loading="eager"/>:<SafeDiscoveryVideo src={localUrl(media.preview_url)} poster={localUrl(item.coverUrl)} className="cd-result-media"/>}</div><div className="cd-detail"><div className="cd-toolbar">{copyButton}{closeButton}</div><div className="cd-title"><strong>{item.title}</strong><span className="cd-views"><Eye size={13}/>{item.sourceViews??0}</span><button className="cd-stat" onClick={onLike} aria-label="收藏案例"><Heart size={14} fill={liked?'currentColor':'none'}/>{item.sourceLikes+(liked?1:0)}</button></div><p className="cd-description">{item.description}</p><div className="cd-parameters">{[generation.output_format,generation.resolution,generation.aspect_ratio,generation.duration_seconds&&generation.duration_seconds+'秒'].filter(Boolean).map((text,index)=><span key={index}>{String(text)}</span>)}</div><div className="cd-section-title"><strong>参考素材</strong><span>{refs.length}</span></div><div className="cd-references">{refs.map((ref,index)=>{const asset=item.assets.find(a=>a.assetRef===ref.asset_ref),url=localUrl(ref.preview_url)||localUrl(asset?.url);return <button key={index} aria-label={'查看参考素材 '+(ref.mention_label||index+1)} onClick={()=>setReference({...ref,url,mimeType:asset?.mimeType})}>{ref.media_type==='image'?<SafeDiscoveryImage src={url} alt={String(ref.mention_label||`参考素材 ${index+1}`)} className="cd-reference-media"/>:ref.media_type==='video'?<Video size={28}/>:<span>♪</span>}<small>@{ref.mention_label}</small></button>;})}</div><div className="cd-section-title"><strong>提示词</strong>{prompt.visible&&<button onClick={()=>void navigator.clipboard.writeText(String(prompt.text||'')).then(()=>onNotice('提示词已复制')).catch(()=>onNotice('复制失败，请选中提示词手动复制'))}><Copy size={12}/>复制</button>}</div><div className="cd-prompt" tabIndex={0}>{prompt.visible?<ReactMarkdown remarkPlugins={[remarkGfm]} components={{img:()=>null,a:({children})=><span>{children}</span>}}>{String(prompt.text||'')}</ReactMarkdown>:<p>这个案例未公开提示词</p>}</div></div></>}
  {loading&&<div className="cd-loading" role="status">正在读取案例…</div>}{error&&<div className="cd-error" role="alert"><span>{error}</span>{issues.length>0&&<details><summary>查看需要核对的内容（{issues.length}项）</summary><ul>{issues.map((v,i)=><li key={i}>{String(obj(v).message||obj(v).description||obj(v).code||v)}</li>)}</ul></details>}<button disabled={busy} onClick={()=>errorPhase==='copy'?void copy():setRefresh(v=>v+1)}>重新核对</button></div>}
   {reference&&<div className="cd-reference-preview"><button aria-label="关闭参考预览" onClick={()=>setReference(null)}><X size={20}/></button>{reference.media_type==='image'?<SafeDiscoveryImage src={String(reference.url||'')} alt={String(reference.mention_label||'参考素材')} className="cd-reference-preview-media" loading="eager"/>:reference.media_type==='video'?<SafeDiscoveryVideo src={String(reference.url||'')} className="cd-reference-preview-media"/>:<audio src={reference.url} controls/>}</div>}
 </div></div>,document.body);
}

/** Read-only rendering of the published graph; never mounts a workflow executor. */
export function DiscoveryCanvasPreview({item}:{item:DiscoveryItem}){
 const area=useRef<HTMLDivElement>(null),scroller=useRef<HTMLDivElement>(null),viewer=useRef<HTMLDialogElement>(null);
 const [size,setSize]=useState({width:1,height:1}),[zoom,setZoom]=useState(1);
 const [detail,setDetail]=useState<{title:string;dimensions:string;url?:string;text?:string}|null>(null);
 const [naturalSize,setNaturalSize]=useState(false);
 const pan=useRef<{pointer:number;x:number;y:number;left:number;top:number}|null>(null);
 const focus=useRef<{x:number;y:number}|null>(null);
 useLayoutEffect(()=>{
  const observer=new ResizeObserver(([entry])=>setSize({width:entry.contentRect.width,height:entry.contentRect.height}));
  if(area.current)observer.observe(area.current);
  return()=>observer.disconnect();
 },[]);
 useLayoutEffect(()=>{
  if(detail&&viewer.current&&!viewer.current.open)viewer.current.showModal();
 },[detail]);
 const nodes=(Array.isArray(item.snapshot.nodes)?item.snapshot.nodes:[]) as Obj[],edges=(Array.isArray(item.snapshot.edges)?item.snapshot.edges:[]) as Obj[],groups=(Array.isArray(item.snapshot.groups)?item.snapshot.groups:[]) as Obj[];
 const rects=nodes.map(node=>({node,x:Number(node.position?.x)||0,y:Number(node.position?.y)||0,w:Math.max(80,Number(node.size?.width)||320),h:Math.max(60,Number(node.size?.height)||240)}));
 const groupRects=groups.map((group,index)=>{const members=rects.filter(r=>(group.node_local_ids||group.member_node_local_ids||[]).includes(r.node.local_id));const x=Number.isFinite(group.position?.x)?group.position.x:members.length?Math.min(...members.map(r=>r.x))-20:0,y=Number.isFinite(group.position?.y)?group.position.y:members.length?Math.min(...members.map(r=>r.y))-40:0,w=Number(group.size?.width)||(members.length?Math.max(...members.map(r=>r.x+r.w))-x+20:320),h=Number(group.size?.height)||(members.length?Math.max(...members.map(r=>r.y+r.h))-y+20:240);return {group,index,x,y,w,h};});
 // A graph can be offset arbitrarily in the editor. Fit its content, including the node labels, not the origin.
 const bounds=[...rects,...groupRects];
 const x0=bounds.length?Math.min(...bounds.map(r=>r.x))-8:0,y0=bounds.length?Math.min(...bounds.map(r=>r.y))-32:0;
 const width=bounds.length?Math.max(...bounds.map(r=>r.x+r.w))-x0+8:1,height=bounds.length?Math.max(...bounds.map(r=>r.y+r.h))-y0+8:1;
 const scale=Math.max(.001,Math.min((size.width-32)/width,(size.height-32)/height))*zoom;
 const stageWidth=Math.max(size.width,Math.round(width*scale)+32),stageHeight=Math.max(size.height,Math.round(height*scale)+32);
 const offsetX=(stageWidth-width*scale)/2,offsetY=(stageHeight-height*scale)/2;
 function changeZoom(next:number,fit=false){
  const el=scroller.current;
  if(el){
   focus.current=fit?null:{x:(el.scrollLeft+el.clientWidth/2-offsetX)/scale,y:(el.scrollTop+el.clientHeight/2-offsetY)/scale};
   if(fit)el.scrollTo(0,0);
  }
  setZoom(next);
 }
 useLayoutEffect(()=>{
  const el=scroller.current,anchor=focus.current;
  if(!el||!anchor)return;
  el.scrollTo(offsetX+anchor.x*scale-el.clientWidth/2,offsetY+anchor.y*scale-el.clientHeight/2);
  focus.current=null;
 },[scale,offsetX,offsetY]);
 const outfitTitles:Record<string,string>={
  node_0:'原片',node_1:'分镜 · 逐秒拆分',node_2:'脚本拆解',node_3:'帽檐细节',node_4:'服装正面',
  node_5:'拉链细节',node_6:'口袋细节',node_7:'服装背面',node_8:'换装脚本',node_9:'换装分镜图',
  [outfitSourceNode]:'人物参考图（可选）',node_11:'示例成片',
 };
 const markdown=(text:string)=><ReactMarkdown remarkPlugins={[remarkGfm]} components={{img:()=>null,a:({children})=><span>{children}</span>}}>{text}</ReactMarkdown>;
 return <div ref={area} className="cd-canvas-preview" data-node-count={nodes.length} data-edge-count={edges.length} data-group-count={groups.length}>
  <div ref={scroller} className="cd-canvas-scroll" tabIndex={0} role="region" aria-label="案例画布，放大后可拖动空白处或使用方向键浏览"
   onPointerDown={event=>{
    const el=event.currentTarget;
    if(!event.isPrimary||event.button!==0||(event.target as Element).closest('button,video,audio,.cd-canvas-text')||(el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight))return;
    pan.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,left:el.scrollLeft,top:el.scrollTop};
    el.setPointerCapture(event.pointerId);
    el.dataset.panning='true';
    event.preventDefault();
   }}
   onPointerMove={event=>{
    const p=pan.current;
    if(p?.pointer===event.pointerId)event.currentTarget.scrollTo(p.left+p.x-event.clientX,p.top+p.y-event.clientY);
   }}
   onLostPointerCapture={event=>{if(pan.current?.pointer===event.pointerId){pan.current=null;delete event.currentTarget.dataset.panning;}}}>
   <div className="cd-canvas-stage" style={{width:stageWidth,height:stageHeight}}>
    <div className="cd-canvas-world" style={{width,height,left:offsetX,top:offsetY,transform:'scale('+scale+')'}}>
     {groupRects.map(({group,index,x,y,w,h})=><div className="cd-canvas-group" data-group-id={group.local_id} data-empty-group={(group.node_local_ids||[]).length===0?'true':'false'} key={index} style={{left:x-x0,top:y-y0,width:w,height:h,zIndex:Number.isFinite(group.z_index)?group.z_index:0}}>{group.title||group.name}{!(group.node_local_ids||[]).length&&<small> · 原空框</small>}</div>)}
     <svg className="cd-canvas-edges" width={width} height={height}>{edges.map((edge,index)=>{const a=rects.find(r=>r.node.local_id===edge.source_node_local_id),b=rects.find(r=>r.node.local_id===edge.target_node_local_id);if(!a||!b)return null;const ax=a.x+a.w-x0,ay=a.y+a.h/2-y0,bx=b.x-x0,by=b.y+b.h/2-y0;return <path key={index} data-edge-type={edge.edge_type} d={'M'+ax+','+ay+' C'+(ax+100)+','+ay+' '+(bx-100)+','+by+' '+bx+','+by} fill="none" stroke={edge.edge_type==='instruction'?'#8885cc':edge.edge_type==='reference'?'#b7bac8':'#779cde'} strokeWidth={2}/>;})}</svg>
     {rects.map(({node,x,y,w,h})=>{
      const payload=obj(node.current_payload),asset=item.assets.find(a=>a.assetRef===payload.asset_ref);
      const url=node.type==='image'?localUrl(payload.preview_url)||localUrl(asset?.url):localUrl(asset?.url)||localUrl(payload.download_url);
      const text=String(payload.markdown||payload.text||payload.content||node.editor_state?.prompt||'').replace(/<br\s*\/?>/gi,'\u2028').trim();
      const outfit=item.id===outfitTemplateId;
      const title=String((outfit&&outfitTitles[node.local_id])||node.title||node.type);
      const dimensions=asset?.width&&asset.height?asset.width+' × '+asset.height:asset?.duration?Number(asset.duration.toFixed(2))+' 秒':'';
      return <article className="cd-canvas-node" key={node.local_id} data-node-id={node.local_id} style={{left:x-x0,top:y-y0,width:w,height:h,zIndex:Number.isFinite(node.z_index)?node.z_index:1}}>
       <strong title={title}><span>{title}</span>{dimensions&&<small>{dimensions}</small>}</strong>
       {url&&node.type==='image'?<button type="button" className="cd-node-media cd-open-image" aria-label={'查看大图 '+title} onClick={()=>{setNaturalSize(false);setDetail({title,dimensions,url:localUrl(asset?.url)||url});}}>
        <SafeDiscoveryImage src={url} alt={title} className="cd-node-media"/>
       </button>:url&&node.type==='video'?<SafeDiscoveryVideo src={url} poster={localUrl(payload.preview_url)!==url?localUrl(payload.preview_url):undefined} className="cd-node-media"/>:url&&node.type==='audio'?<audio src={url} controls preload="metadata"/>:text?<div className="cd-canvas-text">
        <button type="button" className="cd-read-script" aria-label={'阅读全文 '+title} onClick={()=>setDetail({title,dimensions,text})}><Maximize size={14}/>全文</button>
        {markdown(text)}
       </div>:<div className="cd-canvas-missing">{outfit&&node.local_id===outfitSourceNode?'原案例未提供人物图':payload.asset_ref?'原案例未提供该素材':'暂无内容'}</div>}
      </article>;
     })}
    </div>
   </div>
  </div>
  <div className="cd-canvas-zoom">
   <button type="button" aria-label="缩小案例画布" disabled={zoom<=.3} onClick={()=>changeZoom(Math.max(.3,zoom/1.25))}><ZoomOut size={17}/></button>
   <span>{Math.round(scale*100)}%</span>
   <button type="button" aria-label="放大案例画布" disabled={zoom>=10} onClick={()=>changeZoom(Math.min(10,zoom*1.25))}><ZoomIn size={17}/></button>
   <button type="button" aria-label="适应案例画布" title="适应画布" onClick={()=>changeZoom(1,true)}><Maximize size={16}/></button>
  </div>
  {detail&&<dialog className="cd-canvas-viewer" ref={viewer} aria-label={detail.title} onClose={()=>setDetail(null)} onKeyDown={event=>event.stopPropagation()} onClick={event=>{if(event.target===event.currentTarget)viewer.current?.close();}}>
   <header><strong>{detail.title}</strong><small>{detail.dimensions}</small>
    {detail.url&&<button type="button" onClick={()=>setNaturalSize(v=>!v)}>{naturalSize?'适应窗口':'原始尺寸'}</button>}
    <button type="button" aria-label="关闭节点预览" onClick={()=>viewer.current?.close()}><X size={18}/></button>
   </header>
   {detail.url?<div className="cd-canvas-full-image" data-natural={naturalSize}><SafeDiscoveryImage src={detail.url} alt={detail.title} className="cd-node-media" loading="eager"/></div>:<div className="cd-canvas-text" tabIndex={0}>{markdown(detail.text||'')}</div>}
  </dialog>}
 </div>;
}
