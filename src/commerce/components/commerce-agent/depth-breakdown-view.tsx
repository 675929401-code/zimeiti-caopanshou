'use client';
import {useState} from 'react';
import {beatRoles,copyCueLabels} from '../../shared/reference-copy';
import type {ReferenceBreakdown} from '../../server/reference-video-schema';
import css from './depth-breakdown-view.module.css';

const motions={hold:'保持',hand_enters:'手入画',grasp:'握住',open:'打开',close:'合上',press:'按压',lift:'举起',place:'放下',rotate:'转动',slide:'滑动',unfold:'展开',fold:'折叠',use:'使用',release:'松手',hand_leaves:'手出画',reveal:'展示'};
const cameraMoves={fixed:'固定机位',push_in:'推近',pull_back:'拉远',pan:'横摇',follow:'跟拍',handheld:'手持',unspecified:''};
const time=(n:number)=>Number(n.toFixed(2));
const clean=(text:string)=>text.replace(/\bframe-(\d+)\b/gi,'第 $1 帧');
const range=(item:{start:number;end:number})=>time(item.start)+'–'+time(item.end)+' 秒';

export function DepthBreakdownView({breakdown:b}:{breakdown:ReferenceBreakdown}){
 const [copied,setCopied]=useState('');
 const shots=b.shots.map((s,i)=>{
  const cues=(b.confirmedCues||[]).filter(c=>c.start<s.end&&c.end>s.start);
  const words=cues.filter(c=>c.source==='spoken'||c.source==='subtitle');
  const sounds=cues.filter(c=>c.source==='music'||c.source==='effect');
  const beats=(b.semantics||[]).filter(t=>t.shotIndex===i);
  const rows:[string,string][]=[
   ['画面与人物',s.visualText],['动作与衔接',s.action],
   ['镜头',s.camera||s.staging&&cameraMoves[s.staging.camera]||''],
   ['动作顺序',s.staging?.beats.map(x=>motions[x.action]).join(' → ')||''],
   ['台词与字幕',words.map(c=>range(c)+' · '+copyCueLabels[c.source]+'  '+c.text).join('\n')],
   ['声音与配乐',sounds.map(c=>range(c)+' · '+copyCueLabels[c.source]+'  '+c.text).join('\n')],
   ['转场',s.transition],
   ...beats.map(t=>[beatRoles[t.role],t.explanation] as [string,string])
  ];
  return {title:'第 '+(i+1)+' 镜 · '+range(s),rows:rows.filter(([,value])=>!!value?.trim())};
 });
 const summary=[clean(b.script),...shots.map(s=>[s.title,...s.rows.map(([k,v])=>k+'  '+clean(v))].join('\n')),...b.uncertainties.map(t=>'待核对  '+clean(t))].join('\n\n');
 async function copy(){
   try{await navigator.clipboard.writeText(summary);setCopied('已复制原片脚本');}
   catch{setCopied('未能写入剪贴板，可选中文字手动复制。');}
 }
 return <details className={css.detail}>
  <summary>查看原片脚本 <span>{time(b.sourceDurationSeconds)} 秒 · {shots.length} 镜</span></summary>
  <div className={css.sheet}>
   <div className={css.tools}><strong>原片概览</strong><button type="button" onClick={()=>void copy()}>复制脚本</button></div>
   {copied&&<small role="status">{copied}</small>}
   <p>{clean(b.script)}</p>
   {b.audio.track==='missing'?<small>原片无音轨。</small>:!b.confirmedCues?.length&&<small>原片含音轨，尚无已核对的台词和声音标注。</small>}
   {shots.map(s=><article key={s.title}><h4>{s.title}</h4>
     <dl>{s.rows.map(([key,value],i)=><div key={key+i}><dt>{key}</dt><dd>{clean(value)}</dd></div>)}</dl>
   </article>)}
   {b.uncertainties.length>0&&<aside><strong>待核对</strong>{b.uncertainties.map((t,i)=><p key={i}>{clean(t)}</p>)}</aside>}
  </div>
 </details>;
}
