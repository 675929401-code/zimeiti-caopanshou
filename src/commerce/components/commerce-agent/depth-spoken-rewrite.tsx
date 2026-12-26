'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from './runtime-ui';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';
import type {RewriteView} from '../../shared/depth-rewrite-contract';
import s from './depth-spoken-rewrite.module.css';

type Props={
  source:string;duration:number|null;sessionId?:string;disabled:boolean;
  onApply:(script:string)=>void;onBusyChange?:(value:boolean)=>void;
};
type Action='read'|'quote'|'confirm'|'withdraw';
type Saved={view:RewriteView;source:string;duration:number|null};
const similarHint='这版沿用了较多原句。可先取用，再在下方改换开场和说法，手动编辑不收费。';
const price=(n?:number)=>typeof n==='number'?'¥'+n.toFixed(2):'';
const label:Record<Action,string>={quote:'正在询价…',read:'正在核对原任务…',withdraw:'正在取消报价…',confirm:'正在提交改稿…'};

export function DepthSpokenRewrite(props:Props){
  return props.sessionId?<SpokenRequest key={props.sessionId} {...props} sessionId={props.sessionId}/>:
    <small>请先打开复刻工作区。</small>;
}

function SpokenRequest(props:Props&{sessionId:string}){
  const [saved,setSaved]=useState<Saved>();
  const [pending,setPending]=useState<Action>();
  const [error,setError]=useState('');
  const [hold,setHold]=useState(false);
  const latest=useRef(props);
  const active=useRef(false);
  const generation=useRef(0);
  const locked=useRef(false);
  useEffect(()=>{latest.current=props;});
  const request=useCallback(async(action:Action,old?:RewriteView)=>{
    if(locked.current||!active.current)return;
    const input=latest.current;
    const source=input.source.trim(),duration=input.duration;
    if(action!=='read'&&input.disabled)return;
    if(action==='confirm'&&!old?.matches)return;
    const token=++generation.current;
    locked.current=true;
    setPending(action);setError('');
    if(action==='confirm')input.onBusyChange?.(true);
    try{
      const {result}=await api<{result:RewriteView}>('/api/commerce/depth-video-clones/rewrite',{
        action,sessionId:input.sessionId,source,duration,quoteId:old?.quoteId,fingerprint:old?.fingerprint
      },'POST',{});
      if(!active.current||generation.current!==token)return;
      if(!result?.state)throw Error('无法读取改稿结果，请核对原任务。');
      setSaved({view:result,source,duration});
      setHold(false);
    }catch(err){
      if(!active.current||generation.current!==token)return;
      const reason=err instanceof Error?err.message:'改稿服务暂时不可用';
      setError(action==='confirm'?'本次提交状态需要核对，请先查询原任务。'+reason:reason);
      setHold(true);
    }finally{
      if(active.current&&generation.current===token){
        setPending(undefined);locked.current=false;
        if(action==='confirm')input.onBusyChange?.(false);
      }
    }
  },[]);
  useEffect(()=>{
    active.current=true;
    void request('read');
    return ()=>{
      active.current=false;
      if(locked.current)latest.current.onBusyChange?.(false);
      locked.current=false;
    };
  },[request]);

  const view=saved?.view;
  const previous=view?.previous;
  const receipt=view?.jobId&&(view.state==='ready'||view.state==='failed')
    ?[view.jobId,view.state,!!view.blocked].join('|'):'';
  useEffect(()=>{
    if(!receipt)return;
    try{invalidatePaymentWallet(localStorage.getItem('auth_token')||'');}
    catch{/* A wallet refresh is independent of the confirmed rewrite. */}
  },[receipt]);
  const fresh=view?.matches&&props.source.trim()===saved?.source&&props.duration===saved?.duration;
  // The first read may finish before a pasted draft is restored. Match the
  // existing receipt again after editing stops, never quote or submit here.
  const draftSource=props.source.trim();
  useEffect(()=>{
    if(!saved||hold||pending||!draftSource||
       (saved.view.state!=='ready'&&saved.view.state!=='quoted')||
       (draftSource===saved.source&&props.duration===saved.duration))return;
    const timer=window.setTimeout(()=>void request('read'),450);
    return ()=>window.clearTimeout(timer);
  },[draftSource,props.duration,saved,pending,hold,request]);
  const running=view?.state==='running';
  useEffect(()=>{
    if(!running||pending||hold)return;
    const id=window.setTimeout(()=>void request('read'),2600);
    return ()=>window.clearTimeout(id);
  },[running,pending,hold,request,saved]);

  const busy=props.disabled||!!pending;
  const open=view?.state==='quoted';
  const canQuote=saved&&!hold&&!running&&!view?.blocked&&!open;
  return <div className={s.rewrite} aria-label="改写口播">
    {open&&!hold&&<div className={s.box}>
      <strong>改写一次 {price(view.amount)}</strong>
      <div>{view.model} · 仅收本次文字改写费用，视频另行报价。</div>
      {!fresh&&<p>原文或时长已变，请取消原报价后重新询价。</p>}
      <div className={s.actions}>
        <button type="button" disabled={busy} onClick={()=>void request('withdraw',view)}>取消改稿报价</button>
        <button type="button" className={s.accept} disabled={busy||!fresh}
          onClick={()=>void request('confirm',view)}>确认改写 {price(view.amount)}</button>
      </div>
    </div>}
    {running&&<p role="status">正在改写口播，返回本项目可继续查看。</p>}
    {view?.message&&<p role="status">{view.message}</p>}
    {view?.state==='ready'&&view.script&&<div className={s.box}>
      <strong>{fresh?'改写建议':'上次改写建议'}</strong>
      <p className={s.copy}>{view.script}</p>
      {view.closeToSource&&<small role="status">{similarHint}</small>}
      {!fresh&&<p>当前原文或时长与上次不同，使用前请核对。</p>}
      <button type="button" className={s.accept} disabled={busy||hold}
        onClick={()=>props.onApply(view.script!)}>{fresh?'用这版作终稿':'取回上次改稿'}</button>
    </div>}
    {previous&&<details>
      <summary>{view?.state==='ready'?'查看上一版改写建议':'查看上次成功的改写'}</summary>
      <div className={s.box}>
        <p className={s.copy}>{previous.script}</p>
        {previous.closeToSource&&<small>{similarHint}</small>}
        <small>旧稿可能与当前原文或时长不同。取回后会替换下方终稿，请核对并确认。</small>
        <button type="button" className={s.accept} disabled={busy||hold}
          onClick={()=>props.onApply(previous.script)}>取回上一版改稿</button>
      </div>
    </details>}
    {error&&<div role="alert">{error}</div>}
    <div className={s.actions}>
      {canQuote&&<button type="button" className={s.price} disabled={busy||!props.source.trim()||props.source.length>2000}
        onClick={()=>void request('quote')}>{view?.state==='ready'?'查看再次改写费用':'查看改写费用'}</button>}
      {(hold||view?.blocked||view?.state==='unknown'||running)&&<button type="button" disabled={busy}
        onClick={()=>void request('read')}>查询原改稿任务</button>}
      {pending&&(!running||pending!=='read')&&<small role="status">{label[pending]}</small>}
    </div>
  </div>;
}
