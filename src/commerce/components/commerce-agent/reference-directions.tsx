'use client';

import {useState} from 'react';
import {Check,Download} from 'lucide-react';
import {angleBriefs,angleKeys,angleTitles,rewriteAngles,type RewriteAngle} from '../../shared/reference-copy';
import {referenceShotRanges} from '../../shared/reference-shot';
import type {AssistScriptVersion} from '../../server/reference-video-schema';
import './reference-directions.css';

export function downloadSet(drafts:AssistScriptVersion[]) {
  const text=drafts.map((v,index)=>{
    const title=v.rewriteAngle?angleTitles[v.rewriteAngle]:'脚本';
    return [`第 ${index+1} 版 · ${title} · ${v.videoSettings.duration} 秒`,v.script].join('\n\n');
  }).join('\n\n————————————————————\n\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF',text.replace(/\r?\n/g,'\r\n')],{type:'text/plain;charset=utf-8'}));
  link.download=`创意脚本-${drafts.length}版-${new Date(drafts[0].createdAt).toLocaleDateString('sv-SE')}.txt`;
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export function DirectionPicker({active,selected,disabled,onSingle,onSelect,hasSellingPoint,onCheckFacts}:{
  active:RewriteAngle;
  selected:RewriteAngle[];
  disabled:boolean;
  hasSellingPoint:boolean;
  onCheckFacts:()=>void;
  onSingle:(angle:RewriteAngle)=>void;
  onSelect:(angles:RewriteAngle[])=>void;
}) {
  const multiple=selected.length>0;
  return <fieldset className="ca-directions" disabled={disabled}>
    <legend>本版脚本从哪里切入</legend>
    <div className="ca-direction-mode">
      <button type="button" aria-pressed={!multiple} onClick={()=>onSelect([])}>单版创作</button>
      <button type="button" aria-pressed={multiple} onClick={()=>{
        if(!multiple)onSelect([active,...angleKeys.filter(angle=>angle!==active)]);
      }}>多版对比</button>
    </div>
    <div className="ca-direction-options">
      {angleKeys.map(angle=>{
        const checked=multiple?selected.includes(angle):active===angle;
        return <button type="button" key={angle} aria-pressed={checked} aria-label={rewriteAngles[angle]}
          onClick={()=>{
            if(!multiple){if(!checked)onSingle(angle);return;}
            onSelect(checked&&selected.length>1?selected.filter(item=>item!==angle):
              checked?selected:[...selected,angle]);
          }}>
          <span>{angleTitles[angle]}{checked&&<Check size={16} aria-hidden/>}</span>
          <small>{angleBriefs[angle]}</small>
        </button>;
      })}
    </div>
    {multiple&&<p role="status">{selected.length<2?'再选一个角度，或切回单版创作。':
      '已选 '+selected.length+' 个角度，共用商品资料和原片节奏。整组单独报价，选稿后再决定是否生成视频。'}</p>}
    {!hasSellingPoint&&(multiple?selected.includes('problem'):active==='problem')&&
      <div className="ca-direction-evidence">
        <small>还没有确认核心卖点。只靠外观很难讲清顾客的困扰，建议补充一条真实使用经验。</small>
        <button type="button" onClick={onCheckFacts}>去核对商品</button>
      </div>}
  </fieldset>;
}

export function DirectionComparison({versions,current,disabled,onUse}:{
  versions:AssistScriptVersion[];
  current:string;
  disabled:boolean;
  onUse:(id:string)=>void;
}) {
  const [index,setIndex]=useState(0);
  const active=versions.find(v=>v.id===current);
  if(!active||active.reason!=='generated'||active.revisedShot!==undefined)return null;
  const drafts=versions.filter(v=>v.reason==='generated'&&v.scriptJobId===active.scriptJobId&&v.validated);
  if(drafts.length<2)return null;
  const ranges=drafts.map(v=>referenceShotRanges(v.script));
  const shotIndex=index<ranges[0].length?index:0;
  return <section className="ca-direction-compare" aria-label="同组脚本对比">
    <header><strong>同组 {drafts.length} 版</strong>
      <select aria-label="对比镜头" value={shotIndex} onChange={e=>setIndex(Number(e.target.value))}>
        {ranges[0].map(shot=><option key={shot.index} value={shot.index}>第 {shot.index+1} 镜 · {shot.start}–{shot.end} 秒</option>)}
      </select>
      <button type="button" disabled={disabled} onClick={()=>downloadSet(drafts)}>
        <Download size={15} aria-hidden/>下载整组脚本
      </button>
    </header>
    <div className="ca-compare-options">
      {drafts.map((v,i)=>{
        const chosen=v.id===current;
        return <article key={v.id} data-active={chosen}>
          <strong>{v.rewriteAngle&&angleTitles[v.rewriteAngle]}</strong>
          <p>{ranges[i][shotIndex]?.picture||'请在历史版本中查看全文'}</p>
          <button type="button" disabled={disabled||chosen} onClick={()=>onUse(v.id)}>
            {chosen?'当前使用':'选用此版'}
          </button>
        </article>;
      })}
    </div>
    <small>切换和下载免费。选中后，下方显示这版的分镜。</small>
  </section>;
}
