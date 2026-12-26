'use client';
import {useCommerceQuoteCash,QuoteCashNotice} from './commerce-wallet';
import {useEffect,useId,useRef,useState} from 'react';
import {BaseEdge,EdgeLabelRenderer,getBezierPath,type EdgeProps} from '@xyflow/react';
import {ArrowRight,Check,ChevronRight,CircleAlert,Film,FileText,Image as Picture,Layers3,Package,Play,Plus,ScanLine,Sparkles,UploadCloud,Video,WandSparkles,X} from 'lucide-react';
import {canvasStoredVideoSettings,palette,videoChoices,videoPatch,type Recipe,type StudioDirectory,type StudioModel} from '../../shared/canvas-studio';
import type {CanvasNodeData} from '../../shared/canvas-schema';
import {api} from './runtime-ui';
import './canvas-studio.css';

export type CanvasExecutionQuote={id:string;canvasId:string;graphFingerprint:string;executionMode:'generation'|'materialized-snapshot';currency:'CNY';payableTotal:number;expiresAt:number;items:{referenceCount?:number;pendingReferenceCount?:number;nodeId:string;label:string;kind:'agent'|'image'|'video';model:{id?:string;displayName:string};billingUnit:'per_use'|'output_second';quantity:number;payableTotal:number}[]};
const recipes=[
 {id:'hero',title:'商品主图',note:'实物图 + 卖点 → 主图',icon:Package},
 {id:'reel',title:'商品短片',note:'商品图 → 首帧 → 视频',icon:Film},
 {id:'story',title:'脚本成片',note:'一句话 → 脚本 → 视频',icon:FileText}
] as const;
export function CanvasStart({busy,start,add,pick,upload}:{busy:boolean;start:(id:Recipe,prompt:string)=>void;add:()=>void;pick:()=>void;upload:()=>void}){
 const [brief,setBrief]=useState(''),[choice,choose]=useState<Recipe>('reel');
 return <section className="cc-start" aria-label="创作起点">
  <div className="cc-motif" aria-hidden="true"><i><Picture/></i><svg viewBox="0 0 68 36" fill="none"><path d="M0 26 C32 26,30 10,68 10"/></svg><i><WandSparkles/></i><svg viewBox="0 0 68 36" fill="none"><path d="M0 10 C38 10,36 26,68 26"/></svg><i><Video/></i></div>
  <h2>这次想做什么？</h2>
  <div className="cc-recipes">{recipes.map(({id,title,note,icon:Icon})=><button key={id} aria-pressed={choice===id} disabled={busy} onClick={()=>choose(id)}><Icon size={19}/><b>{title}</b><small>{note}</small>{choice===id&&<Check size={15}/>}</button>)}</div>
  <div className="cc-brief"><textarea aria-label="描述创作目标" maxLength={5000} disabled={busy} placeholder={choice==='story'?'描述人物、地点和一个小冲突，也可以稍后填写…':'写下商品、受众和想呈现的画面，也可以先搭好流程…'} value={brief} onChange={e=>setBrief(e.target.value)}/>
   <footer><span>创建后可逐步修改，确认报价才会生成</span><button disabled={busy} onClick={()=>start(choice,brief)}><Sparkles size={16}/>搭建流程<ArrowRight size={15}/></button></footer>
  </div>
  <nav><button disabled={busy} onClick={add}><Plus/>自由添加文本</button><button disabled={busy} onClick={pick}><Layers3/>从资产开始</button><button disabled={busy} onClick={upload}><UploadCloud/>本地上传</button></nav>
 </section>;
}

export function StudioEdge(p:EdgeProps){
 const id='cc-edge-'+useId().replace(/[^A-Za-z0-9_-]/g,'');
 const [path,x,y]=getBezierPath(p),state=String(p.data?.phase||'idle'),tone=String(p.data?.tone||'text');
 const active=p.selected||p.data?.focus===true,flowing=state==='running'||state==='queued';
 return <g className="cc-wire" data-tone={tone} data-live={flowing||undefined} data-focus={active||undefined} data-state={state}>
  <defs><linearGradient id={id} x1={p.sourceX} y1={p.sourceY} x2={p.targetX} y2={p.targetY} gradientUnits="userSpaceOnUse"><stop stopColor="var(--wire)"/><stop offset="1" stopColor="var(--end)"/></linearGradient></defs>
  <BaseEdge id={p.id} path={path} style={{stroke:'url(#'+id+')',strokeWidth:active||flowing?2.8:2.1}} interactionWidth={24}/>
  {(active||flowing)&&<path d={path} className="cc-pulse" fill="none" pointerEvents="none"/>}
  <EdgeLabelRenderer><span style={{transform:'translate(-50%, -50%) translate('+x+'px,'+y+'px)'}} className="cc-wire-label" data-tone={tone} data-live={flowing||undefined}>{String(p.label||'参考')}<ChevronRight size={11}/></span></EdgeLabelRenderer>
 </g>;
}
export const studioEdges={studio:StudioEdge};
export const statuses:Record<string,string>={pending:'等待依赖',running:'生成中',waiting:'等待结果',queued:'排队中',succeeded:'已完成',failed:'失败',unknown:'结果待查',save_failed:'保存失败',blocked:'待处理',paused:'已暂停',saved:'已保存'};
export function NodeFoot({data,pick,branch,run,disabled,name}:{data:CanvasNodeData;pick:()=>void;branch:(kind:'image'|'video')=>void;run:()=>void;disabled:boolean;name?:string}){
 const upload=data.mode==='input'&&data.kind!=='text'&&!data.assetIds?.length;
 return <div className="cc-node-foot nodrag nopan">
  {upload?<button disabled={disabled} onClick={e=>{e.stopPropagation();pick();}}><UploadCloud/>添加{palette[data.kind]}</button>:
    data.mode==='input'?<span>{data.kind==='text'?data.prompt.length+' 字':(data.assetIds?.length||0)+' 份素材'}</span>:
    <button disabled={disabled} title={name||'运行此节点'} aria-label={'运行节点 '+data.label} onClick={e=>{e.stopPropagation();run();}}><Play/>{name||'查看报价'}</button>}
  {(data.kind==='image'||data.kind==='text')&&<button disabled={disabled} aria-label={data.label+' 接图片节点'} onClick={e=>{e.stopPropagation();branch('image');}}><Plus/>图片</button>}
  <button disabled={disabled} aria-label={data.label+' 接视频节点'} onClick={e=>{e.stopPropagation();branch('video');}}><Plus/>视频</button>
 </div>;
}
export function NodeTools({data,video,videoIssues,loading,patch,retry}:{data:CanvasNodeData;video:StudioDirectory;videoIssues?:Map<string,string>;loading:boolean;patch:(v:Partial<CanvasNodeData>)=>void;retry:()=>void}){
 const [catalog,setCatalog]=useState<StudioDirectory>(),[fail,setFail]=useState(false),[tick,bump]=useState(0);
 const kind=data.kind;
 const query=kind==='image'?'kind=image&operationId='+encodeURIComponent('image.'+(data.skillId||'default')):kind==='text'?'kind=agent&operationId=agent.chat':'';
 useEffect(()=>{
  setCatalog(undefined);setFail(false);
  if(!query)return;
  let live=true;
  api<StudioDirectory>('/api/commerce/models?'+query).then(r=>{if(live)setCatalog(r);}).catch(()=>{if(live)setFail(true);});
  return ()=>{live=false;};
 },[query,tick]);
 const dir=kind==='video'?video:catalog;
 const current=dir?.models.find(m=>m.id===data.modelId),v=videoChoices(kind==='video'?current:undefined);
 const stored=canvasStoredVideoSettings(data);
 const title=kind==='text'?'文本模型':palette[kind]+'模型';
 const select=(m?:StudioModel)=>{if(!m){patch({modelId:undefined,generateAudio:undefined});return;}
  patch(kind==='video'?videoPatch(m,data):{modelId:m.id});};
 const reading=kind==='video'?loading:!dir&&!fail;
 const issue=kind==='video'?!loading&&!video.models.length:fail||dir?.models.length===0;
 const pendingLabel=reading?'读取中…':kind!=='video'&&fail?'读取失败':null;
 const field=(label:string,options:string[],value:string,update:(value:string)=>void)=><label>{label}<select aria-label={'节点'+label} value={value} onChange={e=>update(e.target.value)}>{!options.includes(value)&&<option disabled value={value}>{value} · 请重选</option>}{options.map(x=><option key={x} value={x}>{x}</option>)}</select></label>;
 const imageRes=Array.isArray(current?.capabilities.resolutionOptions)?current.capabilities.resolutionOptions.map(String):['1K','2K','4K'];
 return <div className="cc-models">
  <label>{title}<select aria-label={'节点'+title} disabled={reading||!dir?.models.length||dir.userSelectable===false&&kind!=='video'&&!data.modelId} value={data.modelId||''} onChange={e=>select(dir?.models.find(m=>m.id===e.target.value))}>
   <option value="">{pendingLabel??(kind==='video'?'选择模型':'平台默认模型')}</option>
   {data.modelId&&!current&&<option disabled value={data.modelId}>{pendingLabel??'原模型暂不可选'}</option>}
   {dir?.models.filter(m=>kind!=='video'||m.memberBilling?.unit==='output_second').map(m=><option key={m.id} value={m.id} disabled={m.capabilities.available===false||!!videoIssues?.get(m.id)}>{m.displayName}{videoIssues?.get(m.id)?' · '+videoIssues.get(m.id):m.memberPrice?' · '+m.memberPrice:''}</option>)}
  </select></label>
  {issue&&<div role="alert">暂无可用模型 <button type="button" onClick={()=>kind==='video'?retry():bump(n=>n+1)}>重新读取</button></div>}
  {kind==='image'&&<>{field('画幅',['1:1','9:16','16:9','3:4','4:3','4:5'],data.aspectRatio||'1:1',aspectRatio=>patch({aspectRatio}))}{field('分辨率',imageRes.length?imageRes:['1K','2K','4K'],data.resolution||'2K',resolution=>patch({resolution}))}</>}
  {kind==='video'&&current&&<>
   {field('画幅',v.ratios,stored.aspectRatio,aspectRatio=>patch({aspectRatio}))}
   {field('分辨率',v.resolutions.length?v.resolutions:[v.defaultResolution],stored.resolution,resolution=>patch({resolution}))}
   {field('时长（秒）',(v.durations.length?v.durations:[v.defaultDuration]).map(String),String(stored.duration),s=>patch({duration:Number(s)}))}
   {v.audio&&<label>声音<select aria-label="节点声音" value={data.generateAudio===undefined?'':String(data.generateAudio)} onChange={e=>patch({generateAudio:e.target.value===''?undefined:e.target.value==='true'})}><option value="">模型默认</option><option value="true">含音频</option><option value="false">静音</option></select></label>}
  </>}
 </div>;
}

export function RunCheck({nodes,issues,focus,close,message}:{nodes:{id:string;data:CanvasNodeData}[];issues:{id:string;reason:string}[];focus:(id:string)=>void;close:()=>void;message?:string}){
 const list=issues.length?issues:nodes.map(n=>({id:n.id,reason:palette[n.data.kind]+(n.data.mode==='input'?'输入':'生成')}));
 return <section className="cc-check" aria-label="运行检查"><header><ScanLine size={18}/><b>{issues.length?issues.length+' 项待补充':'运行顺序'}</b><button aria-label="关闭运行检查" onClick={close}><X size={16}/></button></header>
 {message&&<p role="alert">{message}</p>}
 {list.map((item,i)=><button key={item.id} onClick={()=>focus(item.id)}>{issues.length?<CircleAlert size={15}/>:<span>{i+1}</span>}<b>{nodes.find(n=>n.id===item.id)?.data.label}</b><small>{item.reason}</small><ChevronRight size={13}/></button>)}</section>;
}

export function StudioQuote({quote,cancel,confirm}:{quote:CanvasExecutionQuote;cancel:()=>void;confirm:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [expired,setExpired]=useState(quote.expiresAt<=Date.now());
 useEffect(()=>{const d=ref.current!;d.showModal();const t=window.setTimeout(()=>setExpired(true),Math.max(0,quote.expiresAt-Date.now()));return()=>{clearTimeout(t);d.close();};},[quote]);
 const free=quote.executionMode==='materialized-snapshot';
 const quoteCash=useCommerceQuoteCash(free?undefined:quote.id,quote.payableTotal);
 return <dialog ref={ref} className="cc-quote" onCancel={e=>{e.preventDefault();cancel();}} aria-label="画布运行报价">
  <header><span><Layers3 size={17}/>运行确认</span><button aria-label="关闭报价" onClick={cancel}><X size={17}/></button></header>
  <h2>{free?'恢复已有素材':quote.items.length+' 个生成步骤'}</h2>
  <p>{free?'恢复已认证的素材和连线，不调用模型。':'报价含上游生成步骤。每步成功交付后单独扣款，失败或未执行的步骤不扣款。'}</p>
  <ol>{quote.items.map((item,i)=><li key={item.nodeId}><i>{i+1}</i><div><b>{item.label}</b><small>{item.model.displayName}{item.billingUnit==='output_second'?' · '+item.quantity+' 秒':''}{item.referenceCount?' · '+item.referenceCount+' 份参考':''}{item.pendingReferenceCount?'（待生成 '+item.pendingReferenceCount+'）':''}</small></div><strong>¥{item.payableTotal.toFixed(4)}</strong></li>)}</ol>
  <QuoteCashNotice state={quoteCash}/>
  <footer><span>{expired?'报价已过期，请重新运行':'合计 ¥'+quote.payableTotal.toFixed(4)}</span><button onClick={cancel}>返回编辑</button><button className="cc-primary" disabled={expired||quoteCash.blocked} onClick={()=>{quoteCash.markAttempt();confirm();}}>{free?'确认恢复':'确认报价并运行'}</button></footer>
 </dialog>;
}
