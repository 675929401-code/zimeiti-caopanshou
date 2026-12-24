'use client';
import {useState} from 'react';
import {referenceShotRanges,type ShotRevision} from '../../shared/reference-shot';
import type {VideoSettings} from '../../server/prompt-assist-schema';

const approaches=[['shots','分镜复刻','沿用原片的镜头节奏、景别和动作顺序。'],['original','超越复刻','沿用原片的叙事节奏，重新设计开场、机位和动作。']] as const;

export function RemixSettings({original,video,disabled,change}:{
  original:boolean;video:VideoSettings;disabled:boolean;
  change:(delta:{approach?:'shots'|'original';targetVideo?:VideoSettings})=>void;
}){
  const settings=(patch:Partial<VideoSettings>)=>change({targetVideo:{...video,...patch}});
  return <fieldset className="ca-remix-settings" disabled={disabled}>
    <legend>复刻方式</legend>
    <div>{approaches.map(([id,name],i)=><button type="button" key={id}
      aria-pressed={i===Number(original)} className={i===Number(original)?'selected':''}
      onClick={()=>{if(i!==Number(original))change({approach:id})}}>{name}</button>)}</div>
    <p>{approaches[Number(original)][2]} 切换方式可沿用本次拆解和商品分析。</p>
    <div className="ca-remix-output">
      <label>成片时长<select value={video.duration} onChange={e=>settings({duration:Number(e.target.value)})}>
        {Array.from({length:27},(_,i)=><option key={i} value={i+4}>{i+4} 秒</option>)}</select></label>
      <label>画幅<select value={video.aspectRatio} onChange={e=>settings({aspectRatio:e.target.value})}>
        {['9:16','16:9','1:1','4:3','3:4','21:9','3:2','2:3'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>清晰度<select value={video.resolution} onChange={e=>settings({resolution:e.target.value})}>
        {['480p','720p','1080p','2k','4k'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>声音<select aria-label="成片声音" value={video.generateAudio?'on':'off'} onChange={e=>settings({generateAudio:e.target.value==='on'})}>
        <option value="on">设计声音</option><option value="off">静音</option></select></label>
    </div>
  </fieldset>;
}

export function ShotEditor({script,versionId,disabled,onQuote}:{
  script:string;versionId:string;disabled:boolean;onQuote:(request:ShotRevision)=>void;
}){
  const [index,select]=useState(0),[notes,write]=useState<Record<number,string>>({});
  const shots=referenceShotRanges(script),current=shots[index];
  if(!shots.some(shot=>shot.picture))return null;
  const instruction=notes[index]||'';
  return <details className="ca-shot-revise">
    <summary>单镜改画面</summary>
    <fieldset disabled={disabled}>
      <select aria-label="选择要修改的镜头" value={index} onChange={e=>select(Number(e.target.value))}>
        {shots.map(shot=><option key={shot.index} disabled={!shot.picture} value={shot.index}>第 {shot.index+1} 镜 · {shot.start}–{shot.end} 秒</option>)}
      </select>
      <p>{current?.picture}</p>
      <textarea rows={2} aria-label="单镜画面要求" placeholder="例如，让侧光落在商品边缘，镜头保持静止" value={instruction}
        maxLength={600} onChange={e=>write({...notes,[index]:e.target.value})}/>
      <div><small>仅改本镜画面，保留其余镜头、时长、素材和声音。原稿可恢复。</small>
        <button disabled={!instruction.trim()||!current?.picture} onClick={()=>onQuote({index,instruction,versionId})}>查看改写费用</button></div>
    </fieldset>
  </details>;
}
