'use client';
import {useEffect,useState} from 'react';
import {Copy,ExternalLink,X} from 'lucide-react';
import type {CanvasShareOwnerView} from '../../shared/canvas-sharing';
import './canvas-share.css';
const states={preparing:'正在准备快照',failed:'发布未完成，可继续重试',active:'链接有效',cancelled:'链接已撤销',expired:'链接已过期','source-deleted':'原画布已删除'};
async function request<T>(url:string,method='GET',body?:unknown):Promise<T>{const response=await fetch(url,{method,cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok)throw Error(data.error||'分享请求失败');return data;}
export function CanvasShareDialog({canvasId,revision,title,onClose}:{canvasId:string;revision:number;title:string;onClose:()=>void}){
 const [share,setShare]=useState<CanvasShareOwnerView|null>(null),[ttl,setTtl]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');const endpoint='/api/commerce/v1/canvases/'+canvasId+'/share-link';
 useEffect(()=>{let cancelled=false;request<{share:CanvasShareOwnerView|null;ttlSeconds:number}>(endpoint).then(data=>{if(!cancelled){setShare(data.share);setTtl(data.ttlSeconds);}}).catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setBusy(false);});return()=>{cancelled=true;};},[endpoint]);
 async function publish(){setBusy(true);setError('');setNotice('');try{const data=await request<{share:CanvasShareOwnerView}>(endpoint,'POST',{expected_revision:revision});setShare(data.share);setNotice('已发布此版本的只读快照。');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function revoke(){setBusy(true);setError('');setNotice('');try{await request(endpoint,'DELETE');if(share)setShare({...share,status:'cancelled'});setNotice('已撤销链接，后续预览和媒体请求立即失效。已接收的独立副本保留。');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 useEffect(()=>{
   if(share?.status!=='active')return;
   let timer:ReturnType<typeof setTimeout>;
   function checkExpiry(){
     const remaining=share!.expiresAt-Date.now();
     if(remaining>0){timer=setTimeout(checkExpiry,Math.min(remaining,86400000));return;}
     setNotice('');setShare(current=>current===share?{...share!,status:'expired'}:current);
   }
   checkExpiry();return()=>clearTimeout(timer);
 },[share]);
 async function copyLink(){
   setError('');setNotice('');
   if(!share||share.status!=='active'||share.expiresAt<=Date.now()){setError('链接已失效，请重新创建。');return;}
   try{await navigator.clipboard.writeText(share.url);setNotice('链接已复制');}
   catch{setError('未能自动复制，请选中上面的链接手动复制。');}
 }
 const effective=share?.status,active=effective==='active';
 return <div className="ca-share-overlay" onClick={e=>e.stopPropagation()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&!busy)onClose();}}><section className="ca-share-dialog" role="dialog" aria-modal="true" aria-label="分享画布"><header><h2>分享画布</h2><button aria-label="关闭分享" onClick={onClose}><X size={18}/></button></header><h3>{title}</h3><p>分享已保存的第 {revision} 版完整画布，包括节点文字、连线、分组与其中引用的图片、视频、音频。链接持有人可查看，登录后可复制到自己的账号。</p><p>分享为固定快照。之后修改画布，需要重新发布；复制到其他账号的素材会独立保存。</p>{ttl>0&&<p>本项目链接有效期：{ttl>=3600?`${ttl/3600} 小时`:`${ttl} 秒`}，从发布准备时开始计算。</p>}
 {share&&<div className="ca-share-state"><strong>{states[effective!]}</strong><span>分享版本：{share.revision} · 失效时间：{new Date(share.expiresAt).toLocaleString('zh-CN')}</span>{share.revision!==revision&&<span>当前保存版本与分享版本不同，更新链接后旧链接将失效。</span>}<label>分享链接<input aria-label="画布分享链接" readOnly value={share.url} onFocus={e=>e.target.select()}/></label>{active&&<div><button disabled={busy} onClick={()=>void copyLink()}><Copy size={15}/>复制链接</button><a href={share.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/>查看只读预览</a></div>}</div>}
 {error&&<p className="ca-share-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}<footer><button disabled={busy||active&&share?.revision===revision} className="ca-share-primary" onClick={()=>void publish()}>{busy?'处理中…':active?'发布当前版本并替换链接':share&&['failed','preparing'].includes(share.status)?'继续发布此版本':'创建分享链接'}</button>{share&&share.status!=='cancelled'&&<button disabled={busy} onClick={()=>void revoke()}>撤销链接</button>}</footer><small>链接会开放上述分享范围，请仅发给需要查看的人。本机地址只适用于能访问本服务的设备。</small></section></div>;
}
