'use client';

import {useEffect,useState} from 'react';
import {ArrowUpRight,Maximize2} from 'lucide-react';
import type {DiscoveryItem} from '../../shared/discovery-catalog-types';
import {outfitTemplateId} from '../../shared/discovery-template-slots';
import {SafeDiscoveryImage,SafeDiscoveryVideo} from './discovery-gallery';
import {ReferencePreview} from './reference-preview';
import css from './depth-shot-example.module.css';

const stages=[
 ['node_0','原片','video'],['node_1','逐秒分镜图','image'],
 ['node_9','换装分镜图','image'],['node_11','示例成片','video'],
] as const;
type SnapshotNode={local_id:string;current_payload?:{asset_ref?:string;preview_url?:string}};
const localMedia=/^\/commerce\/discovery\/media\/[a-f0-9]{64}\.[a-z0-9]+$/;

function exampleStages(item:DiscoveryItem){
 if(item.id!==outfitTemplateId||item.kind!=='canvas'||!Array.isArray(item.snapshot.nodes))throw Error();
 const nodes=item.snapshot.nodes as SnapshotNode[];
 return stages.map(([id,label,kind])=>{
  const data=nodes.find(n=>n.local_id===id)?.current_payload;
  const asset=item.assets.find(a=>a.assetRef===data?.asset_ref&&a.kind===kind);
  if(!asset||!localMedia.test(asset.url)||!asset.mimeType.startsWith(kind+'/'))throw Error();
  const poster=kind==='video'?item.assets.find(a=>a.mimeType.startsWith('image/')&&a.url===data?.preview_url&&localMedia.test(a.url))?.url:undefined;
  return {id,label,kind,url:asset.url,poster,type:asset.mimeType};
 });
}
type Stage=ReturnType<typeof exampleStages>[number];

export function DepthShotExample(){
 const [media,setMedia]=useState<Stage[]|null>(),[zoom,setZoom]=useState<Stage>(),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  void fetch('/api/commerce/v1/discover/items/'+outfitTemplateId,{
   cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),
  }).then(async res=>{
   if(!res.ok)throw Error();
   const {item}=await res.json() as {item:DiscoveryItem};
   if(!controller.signal.aborted)setMedia(exampleStages(item));
  }).catch(()=>{if(!controller.signal.aborted)setMedia(null);});
  return ()=>controller.abort();
 },[refresh]);
 return <section className={css.example} aria-label="分镜复刻参考示例">
  <div className={css.inner}>
   <header className={css.heading}>
    <h3>参考示例<span>服装分镜复刻</span></h3>
    <a href="/commerce?case=outfit-storyboard" target="_blank" rel="noopener noreferrer">查看画布示例<ArrowUpRight size={15} aria-hidden/></a>
   </header>
   {media?<div className={css.steps}>
    {media.map(stage=>{
     const caption=<><span>{stage.label}</span><Maximize2 size={13} aria-hidden/></>;
     return <figure key={stage.id} className={css.step}>
      {stage.kind==='video'?<>
       <SafeDiscoveryVideo src={stage.url} poster={stage.poster} className={css.media}/>
       <button type="button" aria-haspopup="dialog" aria-label={'放大查看'+stage.label} onClick={()=>setZoom(stage)}>{caption}</button>
      </>:<button type="button" className={css.still} aria-haspopup="dialog" aria-label={'放大查看'+stage.label} onClick={()=>setZoom(stage)}>
       <SafeDiscoveryImage className={css.media} src={stage.url} alt={stage.label} loading="eager"/>
       <span>{caption}</span>
      </button>}
     </figure>;
    })}
   </div>:<div className={css.loading} role="status">
    {media===null?<button type="button" onClick={()=>{setMedia(undefined);setRefresh(n=>n+1);}}>示例暂时无法加载，点击重试</button>:'正在加载参考示例…'}
   </div>}
   <div className={css.guide}>
    <p><strong>直接复刻</strong>在左侧添加参考视频和替换素材，按原片的镜头顺序与节奏生成视频。</p>
    <p><strong>画布复刻</strong>把原片逐秒抽帧拼成宫格，换上自己的服装，再把换装分镜图和改好的脚本连到视频节点。</p>
   </div>
  </div>
  {zoom&&<ReferencePreview label={zoom.label} file={{name:'服装分镜复刻.'+zoom.url.split('.').pop(),type:zoom.type,url:zoom.url+(zoom.kind==='video'?'?stream=v2':'')}} close={()=>setZoom(undefined)}/>}
 </section>;
}
