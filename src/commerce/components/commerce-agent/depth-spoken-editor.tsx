'use client';

import {useId} from 'react';
import {DepthTranscript} from './depth-transcript';
import type {DepthConfig} from '../../server/depth-video-clone-schema';
import {DepthSpokenRewrite} from './depth-spoken-rewrite';
import {editSpokenScript,editSpokenSource,spokenLabels,spokenPace,type SpokenMode,type SpokenReview} from './depth-spoken-draft';

type Props={
  sessionId:string;
  sourceAssetId?:string;
  config:DepthConfig;
  disabled:boolean;
  canEnableSound:boolean;
  dirty:boolean;
  onSave:()=>void;
  onChange:(next:DepthConfig)=>void;
  onMode:(mode:SpokenMode)=>void;
  onApply:(text:string)=>void;
  onBusyChange:(busy:boolean)=>void;
};

export function DepthSpokenEditor({sessionId,sourceAssetId,config,disabled,canEnableSound,dirty,onSave,onChange,onMode,onApply,onBusyChange}:Props){
  const group=useId();
  const mode=config.spokenMode||'auto',script=config.spokenScript||'',source=config.spokenSource||'';
  const hasDraft=mode==='custom'||mode==='rewrite'&&config.spokenScript!==undefined;
  return <section className="ca-depth-spoken" aria-label="口播内容">
    <div className="ca-depth-spoken-title"><strong>口播内容</strong>
      {mode!=='auto'&&<button type="button" disabled={disabled||!dirty} onClick={onSave}>{dirty?'保存草稿':'草稿已保存'}</button>}
    </div>
    <div className="ca-depth-spoken-modes" role="group" aria-label="口播方式">
      {(Object.keys(spokenLabels) as SpokenMode[]).map(key=><button key={key} type="button" disabled={disabled}
        aria-pressed={mode===key} onClick={()=>onMode(key)}>{spokenLabels[key]}</button>)}
    </div>
    {mode==='rewrite'&&<>
      <label className="ca-depth-spoken-field">
        <span>改写原文<small>{source.length} / 2000</small></span>
        <textarea aria-label="改写原文" rows={3} maxLength={2000} disabled={disabled} value={source}
          placeholder="粘贴要改写的原文，例如原视频台词。"
          onChange={e=>onChange(editSpokenSource(config,e.target.value))}/>
      </label>
      {sourceAssetId&&<DepthTranscript key={sourceAssetId} type="source" assetId={sourceAssetId}
        hasText={!!(source||script)} disabled={disabled} onUse={text=>onChange(editSpokenSource(config,text))}/>}
      <DepthSpokenRewrite sessionId={sessionId} source={source} duration={config.duration??null}
        disabled={disabled} onApply={onApply} onBusyChange={onBusyChange}/>
      {hasDraft&&source&&<p>修改原文会清空下方改写稿，请先保留需要的内容。</p>}
      {!hasDraft&&<p>改写完成后，选用改写稿，再核对并确认用稿。</p>}
    </>}
    {hasDraft&&<>
      <label className="ca-depth-spoken-field">
        <span>{mode==='rewrite'?'改写终稿（可编辑）':'口播终稿'}<small>{script.length} / 2000</small></span>
        <textarea aria-label="口播终稿" aria-describedby={group} rows={4} maxLength={2000} disabled={disabled} value={script}
          placeholder="粘贴希望视频中说出的完整台词。"
          onChange={e=>onChange(editSpokenScript(config,e.target.value))}/>
      </label>
      <p id={group}>{spokenPace(script,config.duration)}</p>
      {mode==='rewrite'&&<label className="ca-depth-spoken-confirm">
        <input type="checkbox" disabled={disabled||!script.trim()} checked={!!config.spokenConfirmed}
          onChange={e=>onChange({...config,spokenConfirmed:e.target.checked})}/>
        我已核对，确认用稿
      </label>}
      {mode==='rewrite'&&!config.spokenConfirmed&&script.trim()&&<p className="ca-depth-spoken-hint" role="status">请确认终稿后再生成视频。修改终稿后需重新确认。</p>}
      {!script.trim()&&<p className="ca-depth-spoken-hint" role="status">请先填写口播终稿。</p>}
    </>}
    {mode!=='auto'&&!config.generateAudio&&<div className="ca-depth-spoken-hint" role="status">
      使用口播稿需要开启生成声音。
      {canEnableSound&&<button type="button" disabled={disabled} onClick={()=>onChange({...config,generateAudio:true})}>开启生成声音</button>}
    </div>}
    <p>{mode==='auto'&&(config.generateAudio?'根据画面和已确认的信息创作口播，不照搬原片对白。':'当前输出静音视频。')}识别稿需手动核对后使用，参考声音仅用于音色。{mode!=='auto'&&'模型生成的台词和口型可能与终稿有差异，无法保证逐字同步。'}</p>
  </section>;
}

export function DepthSpokenReview({review}:{review:SpokenReview}){
  return <section className="ca-depth-spoken-review" aria-label="口播与声音确认">
    <strong>{review.label}</strong><p>{review.sound}</p>
    {review.script&&<><b>本次口播终稿</b><pre>{review.script}</pre>
      <small>请核对台词。模型生成的口型无法保证逐字同步。</small></>}
  </section>;
}
