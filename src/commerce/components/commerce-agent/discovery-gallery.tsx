'use client';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {Copy,Heart,Eye,Image as ImageIcon,Video,Grid2X2,X,ZoomIn,ZoomOut,Maximize} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {DiscoveryCatalog,DiscoveryCopyResult,DiscoveryDraft,DiscoveryItem,DiscoveryKind} from '../../shared/discovery-catalog-types';
import './discovery-gallery.css';

type Catalog=DiscoveryCatalog&{likedIds:string[]};
type Obj=Record<string,any>;
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const localUrl=(v:unknown)=>typeof v==='string'&&/^\/commerce\/discovery\/media\/[a-f0-9]{64}\.[a-z0-9]+$/.test(v)?v:'';
const icons={image:ImageIcon,video:Video,canvas:Grid2X2};
function DiscoveryMediaFallback({label,className,style}:{label:string;className?:string;style?:CSSProperties}){
 return <span className={`cd-media-fallback${className?` ${className}`:''}`} style={style} role="img" aria-label={`${label}暂不可预览`}><ImageIcon size={24}/><small>预览准备中</small></span>;
}
function SafeDiscoveryImage({src,alt,className,style,loading='lazy',preview=false,priority=false}:{src:string;preview?:boolean;priority?:boolean;alt:string;className?:string;style?:CSSProperties;loading?:'eager'|'lazy'}){
 const [failedSrc,setFailedSrc]=useState(''),[originalSrc,setOriginalSrc]=useState('');
 const thumbnail=preview&&originalSrc!==src;
 return !src||failedSrc===src?<DiscoveryMediaFallback label={alt} className={className} style={style}/>:<img src={thumbnail?src+'?preview=480-v1':src} alt={alt} className={className} style={style} loading={loading} fetchPriority={priority?'high':'auto'} onError={()=>thumbnail?setOriginalSrc(src):setFailedSrc(src)}/>;
}
function SafeDiscoveryVideo({src,poster,className}:{src:string;poster?:string;className?:string}){
 const [failed,setFailed]=useState(!src);useEffect(()=>setFailed(!src),[src]);
 return failed?<DiscoveryMediaFallback label="视频" className={className}/>:<video src={src} poster={poster||undefined} className={className} controls preload="metadata" playsInline onError={()=>setFailed(true)}/>;
}
class DiscoveryRequestError extends Error {constructor(message:string,public issues:unknown[]=[]){super(message);}}
async function request<T>(url:string,owner:string,body?:unknown,signal?:AbortSignal):Promise<T>{
  const response=await fetch(url,{method:body?'POST':'GET',cache:'no-store',signal,headers:{'x-commerce-owner-key':owner,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  let data;try{data=await response.json();}catch{throw new DiscoveryRequestError('网络响应不完整，操作结果尚未确认；请重试继续同一次操作。');}if(!response.ok)throw new DiscoveryRequestError(data.error||'案例暂时无法读取，请重试',data.issues||[]);return data;
}
function message(error:unknown){return error instanceof TypeError?'网络暂时中断，操作结果尚未确认；请重试继续同一次操作。':error instanceof Error?error.message:'操作暂时未完成，请重试';}
type CardBox = {left:number; top:number; width:number; height:number};
const galleryGap = 8;
let homeEntrancePlayed = false;

function arrangeCards(items:DiscoveryItem[], gridWidth:number, columns:number, compact=false) {
 const width = Math.max(1, (gridWidth - (columns - 1) * galleryGap) / columns);
 const heights:number[] = Array(columns).fill(0);
 const positions = new Map<string,CardBox>();
 for (const item of items) {
  const column = heights.indexOf(Math.min(...heights));
  const height = compact ? Math.min(width, 144) : item.coverWidth && item.coverHeight ? width * item.coverHeight / item.coverWidth : width;
  positions.set(item.id, {left:column * (width + galleryGap), top:heights[column], width, height});
  heights[column] += height + galleryGap;
 }
 return {positions, height:Math.max(0, Math.max(...heights) - galleryGap)};
}
export function DiscoveryGallery({ownerKey,onApply,onNavigateCanvas,onNotice,favoritesOnly=false,fixedKind,hasOtherFavorites=false}:{fixedKind?:'image'|'video';hasOtherFavorites?:boolean;favoritesOnly?:boolean;ownerKey:string;onApply:(draft:DiscoveryDraft,signal?:AbortSignal)=>Promise<void>;onNavigateCanvas:(id:string)=>Promise<unknown>;onNotice:(text:string)=>void}){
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
 useEffect(()=>{alive.current=true;const ac=new AbortController();setError('');request<Catalog>('/api/commerce/v1/discover/home?view=cards',ownerKey,undefined,ac.signal).then(data=>{if(!ac.signal.aborted){setCatalog(data);setLiked(data.likedIds);}}).catch(e=>{if(!ac.signal.aborted)setError(message(e));});return()=>{alive.current=false;ac.abort();};},[ownerKey,retry]);
 const items=useMemo(()=>{
  if(!catalog)return [];const kind=fixedKind||({'视频':'video','图片':'image','画布':'canvas'} as Record<string,DiscoveryKind>)[tab];
  const ranks = new Map<string,number>();
  for (const ids of Object.values(catalog.order)) ids.forEach((id,index)=>ranks.set(id,index));
  const query=search.trim();
  return catalog.items.filter(item=>(!kind||item.kind===kind)&&(!favoritesOnly||liked.includes(item.id))&&(!query||(item.title+' '+item.description).includes(query)))
   .sort((a,b)=>(ranks.get(a.id)??-1)-(ranks.get(b.id)??-1)||(b.sourceCreatedAt||'').localeCompare(a.sourceCreatedAt||''));
 },[catalog,tab,search,favoritesOnly,liked,fixedKind]);
 const layout = useMemo(()=>arrangeCards(items,gridWidth,columnCount),[items,gridWidth,columnCount]);
 useLayoutEffect(()=>{
  const element = grid.current;
  if (!element || !gridWidth || !items.length || favoritesOnly || fixedKind || homeEntrancePlayed) return;
  if (tab !== '发现' || search || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
   homeEntrancePlayed = true;
   return;
  }
  const introItems = items.slice(0, columnCount * 4);
  const compact = arrangeCards(introItems, gridWidth, columnCount, true);
  const animations:Animation[] = [];
  let cancelled = false;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function stopAnimations() {
   cancelled = true;
   for (const animation of animations) animation.cancel();
  }
  function playEntrance() {
   if (homeEntrancePlayed) return;
   homeEntrancePlayed = true;
   if (motion.matches) return;
   const columns = new Map<number,Animation[]>();
   for (const [index,item] of introItems.entries()) {
    const card = element!.children[index];
    const start = compact.positions.get(item.id);
    const end = layout.positions.get(item.id);
    if (!(card instanceof HTMLElement) || !card.animate || !start || !end) continue;
    const animation = card.animate([
     { transform:`translate3d(${start.left-end.left}px,${start.top-end.top}px,0)`, height:`${start.height}px` },
     { transform:'translate3d(0,0,0)', height:`${end.height}px` },
    ], {duration:300, easing:'cubic-bezier(0.4, 0, 0.2, 1)'});
    animation.pause();
    animation.currentTime=0;
    animations.push(animation);
    const column = Math.round(end.left / (end.width + galleryGap));
    if (!columns.has(column)) columns.set(column, []);
    columns.get(column)!.push(animation);
   }
   for (const [column, cards] of columns) {
    const cover = element!.children[column]?.querySelector('img');
    let started=false;
    const settle=()=>{
     if(cancelled||started)return;
     started=true;
     for(const animation of cards)animation.play();
    };
    if(!cover||typeof cover.decode!=='function'||(cover.complete&&cover.naturalWidth>0))settle();
    else {
     void cover.decode().then(settle,settle);
    }
   }
  }
  const bounds=element.getBoundingClientRect();
  const observer = new IntersectionObserver(([entry])=>{
   if (entry.isIntersecting) {observer.disconnect();playEntrance();}
  });
  if (bounds.top < window.innerHeight && bounds.bottom > 0) playEntrance();
  else observer.observe(element);
  motion.addEventListener('change',stopAnimations);
  return ()=>{observer.disconnect();motion.removeEventListener('change',stopAnimations);stopAnimations();};
 },[items,gridWidth,columnCount,layout,favoritesOnly,fixedKind,tab,search]);
 async function like(item:DiscoveryItem){
  if(busyLikes.current.has(item.id))return;busyLikes.current.add(item.id);const desired=pendingLikes.current.get(item.id)??!liked.includes(item.id);pendingLikes.current.set(item.id,desired);
  try{const result=await request<{liked:boolean}>('/api/commerce/v1/discover/items/'+item.id+'/events',ownerKey,{liked:desired});if(!alive.current)return;pendingLikes.current.delete(item.id);setLiked(current=>result.liked?[...new Set([...current,item.id])]:current.filter(id=>id!==item.id));}
  catch(e){if(alive.current)onNotice(message(e));}finally{busyLikes.current.delete(item.id);}
 }
 return <section className="ca-discovery-gallery" aria-label={fixedKind?'收藏的发现案例':'发现案例'}>{!fixedKind&&<div className="ca-tabs" role="tablist" aria-label="发现分类">{['发现','视频','图片','画布'].map(name=><button key={name} role="tab" aria-selected={tab===name} className={tab===name?'selected':''} onClick={()=>setTab(name)}>{name}</button>)}<input type="search" aria-label="搜索发现作品" value={search} placeholder="搜索作品" onChange={e=>setSearch(e.target.value)}/></div>}
  {catalog&&!items.length&&!error&&!hasOtherFavorites&&(fixedKind?<div className="cs-favorites-empty" role="status"><ImageIcon aria-hidden size={56}/><p>{fixedKind==='image'?'还没有收藏的图片任务。收藏右侧任务后会出现在这里。':'暂无收藏的视频'}</p></div>:<p role="status">{favoritesOnly?'暂无符合条件的收藏案例':'没有符合条件的作品'}</p>)}
  {error?<div role="alert">{error}<button onClick={()=>setRetry(v=>v+1)}>重新加载案例</button></div>:!catalog?<p role="status">正在加载案例…</p>:<div ref={grid} className="cd-gallery-grid" style={{height:layout.height}}>{gridWidth>0&&items.map((item,index)=>{const Icon=icons[item.kind];return <article className="cd-card" style={layout.positions.get(item.id)} key={item.id} data-discovery-id={item.id} data-kind={item.kind}><button className="cd-card-open" onClick={()=>setSelected(item)} aria-label={'查看案例：'+item.title}><SafeDiscoveryImage src={localUrl(item.coverUrl)} alt={item.title} className="cd-card-media" preview priority={!favoritesOnly&&index<columnCount} style={{aspectRatio:item.coverWidth&&item.coverHeight?item.coverWidth/item.coverHeight:undefined}}/><span><Icon size={13}/><b>{item.title}{item.description&&' | '+item.description}</b></span></button><button className={'cd-like '+(liked.includes(item.id)?'selected':'')} aria-label={(liked.includes(item.id)?'取消收藏：':'收藏：')+item.title} onClick={()=>void like(item)}><Heart size={14} fill={liked.includes(item.id)?'currentColor':'none'}/>{item.sourceLikes+(liked.includes(item.id)?1:0)}</button></article>;})}</div>}
  {selected&&<DiscoveryDialog key={selected.id} initial={selected} ownerKey={ownerKey} liked={liked.includes(selected.id)} onLike={()=>void like(selected)} onClose={()=>setSelected(null)} onApply={onApply} onNavigateCanvas={onNavigateCanvas} onNotice={onNotice}/>}
 </section>;
}

function DiscoveryDialog({initial,ownerKey,liked,onLike,onClose,onApply,onNavigateCanvas,onNotice}:{initial:DiscoveryItem;ownerKey:string;liked:boolean;onLike:()=>void;onClose:()=>void;onApply:(draft:DiscoveryDraft,signal?:AbortSignal)=>Promise<void>;onNavigateCanvas:(id:string)=>Promise<unknown>;onNotice:(text:string)=>void}){
 const [item,setItem]=useState(initial),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[errorPhase,setErrorPhase]=useState<'load'|'copy'>('load'),[issues,setIssues]=useState<unknown[]>([]),[refresh,setRefresh]=useState(0),[reference,setReference]=useState<Obj|null>(null);
 const dialog=useRef<HTMLDivElement>(null),alive=useRef(true),copying=useRef(false),applyAbort=useRef<AbortController|null>(null),closeRef=useRef(onClose);closeRef.current=onClose;
 useEffect(()=>{alive.current=true;applyAbort.current=new AbortController();const old=document.activeElement as HTMLElement|null,previous=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();return()=>{alive.current=false;applyAbort.current?.abort();document.body.style.overflow=previous;old?.focus();};},[]);
 useEffect(()=>{const ac=new AbortController();setLoading(true);setError('');setErrorPhase('load');request<{item:DiscoveryItem}>('/api/commerce/v1/discover/items/'+initial.id,ownerKey,undefined,ac.signal).then(data=>{if(!ac.signal.aborted){setItem(data.item);setLoading(false);}}).catch(e=>{if(!ac.signal.aborted){setLoading(false);setError(message(e));}});return()=>ac.abort();},[initial.id,ownerKey,refresh]);
 async function copy(){
  if(copying.current||loading)return;copying.current=true;setBusy(true);setError('');setErrorPhase('copy');setIssues([]);const key='commerce:discovery-copy:'+ownerKey+':'+item.id;
  try{let operationId=sessionStorage.getItem(key);if(!operationId){operationId=crypto.randomUUID();sessionStorage.setItem(key,operationId);}const result=await request<DiscoveryCopyResult>('/api/commerce/v1/discover/items/'+item.id+'/copy',ownerKey,{operationId});if(!alive.current)return;
   if(result.kind==='canvas'){onNotice(result.warnings.join(' '));await onNavigateCanvas(result.canvasId);}else await onApply(result.draft,applyAbort.current?.signal);
   sessionStorage.removeItem(key);if(alive.current)closeRef.current();
  }catch(e){if(alive.current){setError(message(e));setIssues(e instanceof DiscoveryRequestError?e.issues:[]);}}finally{copying.current=false;if(alive.current)setBusy(false);}
 }
 const media=obj(item.snapshot.media),prompt=obj(item.snapshot.prompt),generation=obj(item.snapshot.generation),refs=Array.isArray(item.snapshot.references)?item.snapshot.references as Obj[]:[],canvas=item.kind==='canvas';
 const copyButton=<button className="cd-copy" disabled={loading||busy} onClick={()=>void copy()}><Copy size={12}/>{busy?(item.kind==='canvas'?'正在保存审查…':'正在复制…'):(item.kind==='canvas'?'保存为待适配画布':'一键同款')}</button>;
 const closeButton=<button className="cd-close" aria-label="关闭案例" disabled={busy} onClick={onClose}><X size={16}/></button>;
 return createPortal(<div className="cd-overlay cs-discovery" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div ref={dialog} tabIndex={-1} className={'cd-dialog '+(canvas?'cd-canvas-dialog':'')} role="dialog" aria-modal="true" aria-label={item.title} onKeyDown={event=>{if(event.key==='Escape'&&!busy){event.stopPropagation();if(reference)setReference(null);else onClose();}if(event.key==='Tab'){const buttons=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],video[controls],audio[controls],[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);const first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}}>
   {canvas?<><header className="cd-canvas-header"><strong>{item.title}</strong><span>{item.description}</span>{copyButton}<button className="cd-stat" onClick={onLike} aria-label="收藏案例"><Heart size={14} fill={liked?'currentColor':'none'}/>{item.sourceLikes+(liked?1:0)}</button>{closeButton}</header><DiscoveryCanvasPreview item={item}/></>:<><div className="cd-result" style={{backgroundImage:`url("${localUrl(item.coverUrl)}")`}}><div className="cd-result-blur"/>{item.kind==='image'?<SafeDiscoveryImage src={localUrl(media.preview_url)||localUrl(item.coverUrl)} alt={item.title} className="cd-result-media" loading="eager"/>:<SafeDiscoveryVideo src={localUrl(media.preview_url)} poster={localUrl(item.coverUrl)} className="cd-result-media"/>}</div><div className="cd-detail"><div className="cd-toolbar">{copyButton}{closeButton}</div><div className="cd-title"><strong>{item.title}</strong><span className="cd-views"><Eye size={13}/>{item.sourceViews??0}</span><button className="cd-stat" onClick={onLike} aria-label="收藏案例"><Heart size={14} fill={liked?'currentColor':'none'}/>{item.sourceLikes+(liked?1:0)}</button></div><p className="cd-description">{item.description}</p><div className="cd-parameters">{[generation.output_format,generation.resolution,generation.aspect_ratio,generation.duration_seconds&&generation.duration_seconds+'秒'].filter(Boolean).map((text,index)=><span key={index}>{String(text)}</span>)}</div><div className="cd-section-title"><strong>参考素材</strong><span>{refs.length}</span></div><div className="cd-references">{refs.map((ref,index)=>{const asset=item.assets.find(a=>a.assetRef===ref.asset_ref),url=localUrl(ref.preview_url)||localUrl(asset?.url);return <button key={index} aria-label={'查看参考素材 '+(ref.mention_label||index+1)} onClick={()=>setReference({...ref,url,mimeType:asset?.mimeType})}>{ref.media_type==='image'?<SafeDiscoveryImage src={url} alt={String(ref.mention_label||`参考素材 ${index+1}`)} className="cd-reference-media"/>:ref.media_type==='video'?<Video size={28}/>:<span>♪</span>}<small>@{ref.mention_label}</small></button>;})}</div><div className="cd-section-title"><strong>提示词</strong>{prompt.visible&&<button onClick={()=>void navigator.clipboard.writeText(String(prompt.text||'')).then(()=>onNotice('提示词已复制')).catch(()=>onNotice('复制失败，请选中提示词手动复制'))}><Copy size={12}/>复制</button>}</div><div className="cd-prompt" tabIndex={0}>{prompt.visible?<ReactMarkdown remarkPlugins={[remarkGfm]} components={{img:()=>null,a:({children})=><span>{children}</span>}}>{String(prompt.text||'')}</ReactMarkdown>:<p>这个案例未公开提示词</p>}</div></div></>}
  {loading&&<div className="cd-loading" role="status">正在读取案例…</div>}{error&&<div className="cd-error" role="alert"><span>{error}</span>{issues.length>0&&<details><summary>查看需要核对的内容（{issues.length}项）</summary><ul>{issues.map((v,i)=><li key={i}>{String(obj(v).message||obj(v).description||obj(v).code||v)}</li>)}</ul></details>}<button disabled={busy} onClick={()=>errorPhase==='copy'?void copy():setRefresh(v=>v+1)}>重新核对</button></div>}
   {reference&&<div className="cd-reference-preview"><button aria-label="关闭参考预览" onClick={()=>setReference(null)}><X size={20}/></button>{reference.media_type==='image'?<SafeDiscoveryImage src={String(reference.url||'')} alt={String(reference.mention_label||'参考素材')} className="cd-reference-preview-media" loading="eager"/>:reference.media_type==='video'?<SafeDiscoveryVideo src={String(reference.url||'')} className="cd-reference-preview-media"/>:<audio src={reference.url} controls/>}</div>}
 </div></div>,document.body);
}

/** Read-only rendering of the published graph; never mounts a workflow executor. */
export function DiscoveryCanvasPreview({item}:{item:DiscoveryItem}){
 const area=useRef<HTMLDivElement>(null),[size,setSize]=useState({width:1,height:1}),[zoom,setZoom]=useState(1);
 useLayoutEffect(()=>{const observer=new ResizeObserver(entries=>{const box=entries[0].contentRect;setSize({width:box.width,height:box.height});});if(area.current)observer.observe(area.current);return()=>observer.disconnect();},[]);
 const nodes=(Array.isArray(item.snapshot.nodes)?item.snapshot.nodes:[]) as Obj[],edges=(Array.isArray(item.snapshot.edges)?item.snapshot.edges:[]) as Obj[],groups=(Array.isArray(item.snapshot.groups)?item.snapshot.groups:[]) as Obj[];
 const rects=nodes.map(node=>({node,x:Number(node.position?.x)||0,y:Number(node.position?.y)||0,w:Math.max(80,Number(node.size?.width)||320),h:Math.max(60,Number(node.size?.height)||240)}));
 const groupRects=groups.map((group,index)=>{const members=rects.filter(r=>(group.node_local_ids||group.member_node_local_ids||[]).includes(r.node.local_id));const x=Number.isFinite(group.position?.x)?group.position.x:members.length?Math.min(...members.map(r=>r.x))-20:0,y=Number.isFinite(group.position?.y)?group.position.y:members.length?Math.min(...members.map(r=>r.y))-40:0,w=Number(group.size?.width)||(members.length?Math.max(...members.map(r=>r.x+r.w))-x+20:320),h=Number(group.size?.height)||(members.length?Math.max(...members.map(r=>r.y+r.h))-y+20:240);return {group,index,x,y,w,h};});
 const bounds=[...rects,...groupRects];const x0=Math.min(0,...bounds.map(r=>r.x-32)),y0=Math.min(0,...bounds.map(r=>r.y-48)),width=Math.max(1,...bounds.map(r=>r.x+r.w+32))-x0,height=Math.max(1,...bounds.map(r=>r.y+r.h+32))-y0,scale=Math.min((size.width-32)/width,(size.height-32)/height)*zoom;
 return <div ref={area} className="cd-canvas-preview" data-node-count={nodes.length} data-edge-count={edges.length} data-group-count={groups.length}><div className="cd-canvas-world" style={{width,height,transform:`translate(${Math.max(16,(size.width-width*scale)/2)}px,${Math.max(16,(size.height-height*scale)/2)}px) scale(${scale})`}}>
  {groupRects.map(({group,index,x,y,w,h})=><div className="cd-canvas-group" data-group-id={group.local_id} data-empty-group={(group.node_local_ids||[]).length===0?'true':'false'} key={index} style={{left:x-x0,top:y-y0,width:w,height:h,zIndex:Number.isFinite(group.z_index)?group.z_index:0}}>{group.title||group.name}{!(group.node_local_ids||[]).length&&<small> · 原空框</small>}</div>)}
  <svg className="cd-canvas-edges" width={width} height={height}>{edges.map((edge,index)=>{const a=rects.find(r=>r.node.local_id===edge.source_node_local_id),b=rects.find(r=>r.node.local_id===edge.target_node_local_id);if(!a||!b)return null;const ax=a.x+a.w-x0,ay=a.y+a.h/2-y0,bx=b.x-x0,by=b.y+b.h/2-y0;return <path key={index} data-edge-type={edge.edge_type} d={`M${ax},${ay} C${ax+100},${ay} ${bx-100},${by} ${bx},${by}`} fill="none" stroke={edge.edge_type==='instruction'?'#8885cc':edge.edge_type==='reference'?'#b7bac8':'#779cde'} strokeWidth={2}/>;})}</svg>
   {rects.map(({node,x,y,w,h})=>{const payload=obj(node.current_payload),asset=item.assets.find(a=>a.assetRef===payload.asset_ref),url=node.type==='image'?localUrl(payload.preview_url)||localUrl(asset?.url):localUrl(asset?.url)||localUrl(payload.download_url),text=String(payload.markdown||payload.text||payload.content||node.editor_state?.prompt||'');return <article className="cd-canvas-node" key={node.local_id} data-node-id={node.local_id} style={{left:x-x0,top:y-y0,width:w,height:h,zIndex:Number.isFinite(node.z_index)?node.z_index:1}}><strong>{node.title||node.type}</strong>{url&&node.type==='image'?<SafeDiscoveryImage src={url} alt={String(node.title||'图片节点')} className="cd-node-media"/>:url&&node.type==='video'?<SafeDiscoveryVideo src={url} poster={localUrl(payload.preview_url)!==url?localUrl(payload.preview_url):undefined} className="cd-node-media"/>:url&&node.type==='audio'?<audio src={url} controls preload="metadata"/>:text?<div className="cd-canvas-text"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{img:()=>null,a:({children})=><span>{children}</span>}}>{text}</ReactMarkdown></div>:<div className="cd-canvas-missing">{payload.asset_ref?'原案例未提供该素材':'暂无内容'}</div>}</article>;})}
 </div><div className="cd-canvas-zoom"><button aria-label="缩小案例画布" onClick={()=>setZoom(v=>Math.max(.3,v/1.25))}><ZoomOut size={17}/></button><span>{Math.round(Math.max(0,scale)*100)}%</span><button aria-label="放大案例画布" onClick={()=>setZoom(v=>Math.min(5,v*1.25))}><ZoomIn size={17}/></button><button aria-label="适应案例画布" onClick={()=>setZoom(1)}><Maximize size={16}/></button></div></div>;
}
