'use client';
import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {COMMERCE_SESSION_READY_EVENT} from '../../../app/commerce/commerce-auth-bridge';
import {ReactFlow,Background,Controls,Handle,Position,type Node,type NodeProps} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type {CanvasNodeData} from '../../shared/canvas-schema';
import type {CanvasSharePreview as Preview,CanvasShareAcceptance,SharedMedia} from '../../shared/canvas-sharing';
import './canvas-share.css';
function shareRequestError(error:unknown,networkMessage:string){const message=error instanceof Error?error.message:'';return error instanceof TypeError||error instanceof SyntaxError||/failed to fetch|networkerror|network request failed|load failed/i.test(message)?networkMessage:message||networkMessage;}
const MediaContext=createContext<SharedMedia[]>([]);
function SharedNode({data}:NodeProps<Node<CanvasNodeData>>){const assets=useContext(MediaContext),ids=[...(data.assetIds||[]),...(data.resultAssetIds||[])],unique=[...new Set(ids)];return <article className="ca-share-node"><Handle position={Position.Left} type="target" isConnectable={false}/><header><strong>{data.label}</strong><small>{data.kind==='text'?'文本':data.kind==='image'?'图片':data.kind==='video'?'视频':'音频'}</small></header>{data.prompt&&<p>{data.prompt}</p>}{data.resultText&&<pre>{data.resultText}</pre>}{unique.map(id=>{const asset=assets.find(a=>a.assetRef===id);if(!asset)return <p key={id}>素材未包含在此分享中</p>;return <div className="ca-share-node-media" key={id}>{asset.type.startsWith('image/')?<img src={asset.previewUrl} alt={asset.name} referrerPolicy="no-referrer"/>:asset.type.startsWith('video/')?<video controls preload="metadata" poster={assets.find(a=>a.assetRef===data.thumbnailAssetId)?.previewUrl} src={asset.previewUrl}/>:<audio controls preload="metadata" src={asset.previewUrl}/>}<a className="nodrag nowheel" href={asset.downloadUrl} download rel="noreferrer">下载 {asset.name}</a></div>;})}{data.mention_document?.mentions.map((m,i)=>{const asset=assets.find(a=>a.assetRef===m.assetId);return <div className="ca-share-mention" key={i}>{m.status==='resolved'?'引用：':'引用待重新绑定：'}@{m.label}{asset&&<a href={asset.previewUrl} target="_blank" rel="noreferrer">查看素材</a>}</div>;})}<Handle position={Position.Right} type="source" isConnectable={false}/></article>;}
function SharedGroup({data}:NodeProps<Node<{label:string}>>){return <div className="ca-share-group">{data.label}</div>;}
const nodeTypes={commerce:SharedNode,canvasGroup:SharedGroup};
export function CanvasSharePreview({token}:{token:string}){
 const endpoint='/api/commerce/v1/canvas-shares/'+encodeURIComponent(token),[snapshot,setSnapshot]=useState<Preview|null>(null),[loading,setLoading]=useState(true),[unavailable,setUnavailable]=useState(false),[error,setError]=useState(''),[readError,setReadError]=useState(''),[auth,setAuth]=useState<'checking'|'anonymous'|'signed-in'>('checking'),[acceptance,setAcceptance]=useState<CanvasShareAcceptance|null>(null),[busy,setBusy]=useState(false);const running=useRef(false);
 useEffect(()=>{
   let stopped=false;
   let controller:AbortController|undefined;
   async function readAcceptance(){
     if(running.current)return;
     controller?.abort();controller=new AbortController();
     const {signal}=controller;
     try{
       const response=await fetch(endpoint+'/acceptance',{cache:'no-store',signal});
       const data=await response.json();
       if(stopped||signal.aborted||running.current)return;
       if(response.status===401){setAuth('anonymous');setAcceptance(null);return;}
       if(!response.ok&&response.status!==404)throw Error(data.error||'无法读取接收记录');
       setAuth('signed-in');setAcceptance(response.ok?data:null);
     }catch(e){
       if(!stopped&&!signal.aborted&&!running.current){
         setAuth('anonymous');setAcceptance(null);
         setError(shareRequestError(e,'暂时无法核对接收记录，请刷新后查看是否已有副本。'));
       }
     }
   }
   const refresh=()=>{void readAcceptance();};
   refresh();window.addEventListener(COMMERCE_SESSION_READY_EVENT,refresh);
   return()=>{stopped=true;controller?.abort();window.removeEventListener(COMMERCE_SESSION_READY_EVENT,refresh);};
 },[endpoint]);
 const loginHref='/login?redirect='+encodeURIComponent('/commerce/canvas-share/'+encodeURIComponent(token));
 useEffect(()=>{let stopped=false,pending=false;async function read(){if(pending)return;pending=true;try{const response=await fetch(endpoint,{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});const data=await response.json();if(stopped)return;if(!response.ok){setSnapshot(null);setUnavailable(true);setReadError(data.error||'分享已失效');}else{setSnapshot(data);setUnavailable(false);setReadError('');}}catch{if(!stopped){setSnapshot(null);setUnavailable(true);setReadError('暂时无法核验链接状态，请稍后重试。');}}finally{pending=false;if(!stopped)setLoading(false);}}void read();const timer=setInterval(()=>void read(),5000);return()=>{stopped=true;clearInterval(timer);};},[endpoint]);
 useEffect(()=>{if(!snapshot)return;const timeout=setTimeout(()=>{setSnapshot(null);setUnavailable(true);setReadError('分享链接已过期');},Math.min(2147483647,Math.max(0,snapshot.expiresAt-Date.now())));return()=>clearTimeout(timeout);},[snapshot?.expiresAt]);
 async function accept(){if(running.current)return;running.current=true;setBusy(true);setError('');try{const response=await fetch(endpoint+'/accept',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const data=await response.json();if(response.status===401){setAuth('anonymous');setAcceptance(null);throw Error('请登录后复制到自己的画布');}if(!response.ok)throw Error(data.error||'复制未完成，可重试继续');setAcceptance(data);}catch(e){setError(shareRequestError(e,'复制请求的结果暂未确认。请再次点击复制，核对并继续同一份副本。'));}finally{running.current=false;setBusy(false);}}
 const nodes:Node[]=snapshot?[...snapshot.graph.groups.map(g=>({id:g.id,type:'canvasGroup',position:g.position,width:g.size.width,height:g.size.height,style:{width:g.size.width,height:g.size.height,zIndex:0},data:{label:g.title},selectable:false})),...snapshot.graph.nodes.map(n=>({...n,zIndex:2}))]:[];
 return <main className="ca-share-page"><header className="ca-share-page-header"><div><h1>{snapshot?.title||'画布分享'}</h1><p>只读快照{snapshot?` · 第 ${snapshot.revision} 版 · ${new Date(snapshot.expiresAt).toLocaleString('zh-CN')} 失效`:''}</p></div><div>{acceptance?.status==='accepted'?<a className="ca-share-primary" href={acceptance.openUrl}>打开我的副本</a>:acceptance?.status==='deleted'?<p>已接收的副本已被你删除</p>:auth==='signed-in'?<button className="ca-share-primary" disabled={busy||!snapshot||unavailable} onClick={()=>void accept()}>{busy?'正在复制素材…':acceptance?.status==='pending'?'继续复制到我的画布':'复制到我的画布'}</button>:auth==='checking'?<span>核对登录状态…</span>:<a className="ca-share-primary" href={loginHref} referrerPolicy="no-referrer">登录后复制</a>}</div></header>
 {(error||readError)&&<div className="ca-share-error" role="alert">{error||readError}</div>}{acceptance?.status==='accepted'&&<p className="ca-share-notice" role="status">独立副本已保存到你的账号。原分享撤销或过期不会删除这份副本及其素材。</p>}
 {loading?<div className="ca-share-empty">正在读取分享快照…</div>:snapshot&&!unavailable?<MediaContext.Provider value={snapshot.public_assets}><div className="ca-share-flow"><ReactFlow nodes={nodes} edges={snapshot.graph.edges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} elementsSelectable={false} deleteKeyCode={null} minZoom={.1} maxZoom={3} fitView fitViewOptions={{maxZoom:1,padding:.15}}><Background/><Controls showInteractive={false}/></ReactFlow></div></MediaContext.Provider>:<div className="ca-share-empty"><h2>分享暂不可用</h2><p>请向分享者获取有效链接。已经接收的副本仍可通过上方入口打开。</p></div>}
 </main>;
}
