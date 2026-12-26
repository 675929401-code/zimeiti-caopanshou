'use client';

import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowUp,ArrowUpRight,Check,ChevronDown,Clapperboard,Download,Film,GitCompareArrows,Layers3,MessageCircle,PenLine,Plus,ScanLine,Sparkles,X} from 'lucide-react';
import {angleTitles,type RewriteAngle} from '../../shared/reference-copy';
import {referenceShotRanges,type ShotRevision} from '../../shared/reference-shot';
import type {AssistScriptVersion} from '../../server/reference-video-schema';
import {workspaceInputs} from '../../shared/transient-workspace';
import {DirectionComparison,downloadSet} from './reference-directions';
import {ScriptContent} from './script-content';
import {dialogueIntent} from './reference-dialogue';
import './reference-conversation.css';

type Mode={step:number;disabled:boolean};
type VersionProps={versions:AssistScriptVersion[];current?:string};
type Focus={version:string;index?:number;compare?:boolean};

function groupOf({versions,current}:VersionProps){
 const v=versions.find(item=>item.id===current);
 return v?.validated&&v.reason==='generated'&&v.revisedShot===undefined&&v.scriptJobId?
    versions.filter(item=>item.reason==='generated'&&item.validated&&item.scriptJobId===v.scriptJobId):[];
}

export function ThreadIntro({step,brief,source,assets,product,shots,ready,go,disabled}:Mode&{
 brief:string;source?:string;assets:{id:string;name:string;url:string}[];product?:string;shots?:number;ready?:boolean;go:(n:number)=>void;
}){
 const intro=[
  ready?'原片已经拆好，可以开始核对商品了。':source?'先看看原片的画面和节奏。':'想借鉴哪条视频？',
  product?'这些商品信息准确吗？':'这次要展示什么商品？',
  product?'准备怎样介绍「'+product+'」？':'想用什么方式开场？',
  '这是你的脚本。'
 ][step];
 const detail=[
  ready?'可以检查各镜头、导出报告，或继续使用新的商品图片。':source?'先读取视频，拆解前会显示费用。':'添加一段参考视频，我会从中提取镜头和节奏，再结合你的商品写脚本。',
  product?'可以直接修改卖点，删除无法确认的信息。':'请选择自己的商品图片，分析后可以逐项核对。',
  '选一个角度写稿，或同时尝试不同的开场。你也可以在下方直接告诉我想法。',
  ''
 ][step];
 return <>
  {(source||brief||assets.length>0)&&<div className="rc-request">
    <div className="rc-user">
     {brief&&<div className="rc-user-text">{brief}</div>}
     <div className="rc-attachments">
      {source&&<button disabled={disabled} onClick={()=>go(0)} title={source}><Film size={15}/><span>{source}</span></button>}
      {!!assets.length&&<button disabled={disabled||!ready} onClick={()=>go(1)}>
        <img src={assets[0].url} alt={assets[0].name}/><span>{product||'商品图'}{assets.length>1?' · '+assets.length+' 张':''}</span>
      </button>}
     </div>
    </div>
  </div>}
  <div className="rc-agent"><div className="rc-avatar"><Sparkles size={18} aria-hidden/></div>
   <div><b>创作助手</b>{step===3&&!!shots&&<small>已整理 {shots} 个镜头</small>}</div></div>
  {step!==3&&<div className="rc-intro"><h2>{intro}</h2><p>{detail}</p></div>}
 </>;
}

type ReplyProps=VersionProps&{script:string;disabled:boolean;editing:boolean;dirty:boolean;
 focus:Focus;onFocus:(v:Focus)=>void;onVersion:(id:string)=>void;toggleRaw:()=>void;write:(text:string)=>void;onTarget:(i:number)=>void};
export function ScriptReply(props:ReplyProps){
 const {script,current,versions,disabled,focus,onFocus,onVersion,dirty,editing,toggleRaw,write,onTarget}=props;
 const group=groupOf(props), version=versions.find(v=>v.id===current);
 const shots=referenceShotRanges(script);
 const canRevise=!!current&&version?.validated&&script===version.script&&!dirty&&version.mode==='reference';
 const compare=focus.version===current&&focus.compare&&group.length>1;
 const heading=version?.revisedShot!==undefined?'第 '+(version.revisedShot+1)+' 镜已改好，其他镜头保留原稿。':
   group.length>1?'写好了 '+group.length+' 个版本，看看哪种开场更适合你的商品。':'脚本已就绪，看看画面和节奏。';
 const [style,tail]=[script.match(/(?:^|\n)## 全片风格\s*\n([^#]*?)(?=\n## |$)/)?.[1]?.trim(),script.trim().split(/\n## /).at(-1)];
 return <section className="rc-script" aria-label="预览脚本">
   <h2>{editing?'编辑脚本':dirty?'这是修改后的预览，保存后可以继续。':heading}</h2>
   {!editing&&!dirty&&group.length>1&&<div className="rc-versions">
    <div className="rc-tabs" aria-label="切换脚本">
     {group.map((v,i)=><button key={v.id} aria-pressed={v.id===current} disabled={disabled} onClick={()=>{if(v.id!==current)onVersion(v.id)}}>
       {v.id===current&&<Check size={14}/>}{v.rewriteAngle?angleTitles[v.rewriteAngle]:'第 '+(i+1)+' 版'}</button>)}
    </div>
    <button type="button" className="rc-quiet" aria-expanded={!!compare} onClick={()=>onFocus({version:current!,compare:!compare})}>
      <GitCompareArrows size={15}/>{compare?'收起对比':'逐镜对比'}</button>
   </div>}
   {compare&&!editing&&!dirty&&<DirectionComparison current={current!} versions={versions} disabled={disabled} onUse={onVersion}/>}
   {editing?<textarea className="rc-raw" aria-label="帮我写脚本编辑" disabled={disabled} value={script} onChange={e=>write(e.target.value)} maxLength={10000}/>:<>
    {shots.length>0&&shots.every(v=>v.picture.trim())?<div className="rc-scenes">
     <div className="rc-film-title"><Clapperboard size={16}/><strong>{version?.analysis?.product||'分镜脚本'}</strong>
       <span>{shots.at(-1)?.end} 秒</span><span>{version?.videoSettings.aspectRatio}</span>
       {version&&<span>{version.videoSettings.generateAudio?'含声音设计':'静音'}</span>}</div>
     {style&&<p className="rc-style">{style}</p>}
     <ol>{shots.map((shot,i)=>{
       const sound=script.slice(shot.to).match(/^\s*声音策略[：:]([^\n]*)/)?.[1]?.trim();
       return <li key={i} data-focused={focus.version===current&&focus.index===i}>
        <span className="rc-time">{shot.start}–{shot.end} 秒</span><div>
         <p>{shot.picture}</p>{sound&&sound!=='静音'&&<small>{sound}</small>}
        </div>
        {canRevise&&<button className="rc-quiet" disabled={disabled} aria-label={'修改第 '+(i+1)+' 镜'} onClick={()=>onTarget(i)}><PenLine size={14}/><span>改这镜</span></button>}
       </li>
     })}</ol>
     <details><summary>查看完整脚本与素材说明<ChevronDown size={15}/></summary><ScriptContent text={script}/></details>
     {tail&&!/^\d/.test(tail)&&!tail.startsWith('全片风格')&&<small>请在完整脚本中核对结尾要求。</small>}
    </div>:<ScriptContent text={script}/>}
   </>}
   <div className="rc-reply-tools">
    <button disabled={disabled} onClick={toggleRaw}><PenLine size={15}/>{editing?'预览排版':'编辑脚本'}</button>
    {!editing&&!dirty&&version&&!compare&&<button disabled={disabled} onClick={()=>downloadSet(group.length>1?group:[version])}><Download size={15}/>{group.length>1?'下载整组脚本':'下载脚本'}</button>}
   </div>
 </section>;
}

type ComposerProps=Mode&VersionProps&{id:string;script:string;editing:boolean;dirty:boolean;focus:Focus;onFocus:(v:Focus)=>void;
 onRevise:(revision:ShotRevision)=>void;onBrief:(text:string)=>void;onVersion:(id:string)=>void;children:ReactNode;go:(n:number)=>void;ready:boolean;canConfigure:boolean};
export function Composer(props:ComposerProps){
 const {id,step,current,script,disabled,dirty,editing,focus,onFocus,onRevise,onBrief,onVersion,children,go,ready,canConfigure}=props;
 const key='reference-message:'+id+':'+(step===3?current||'script':'brief');
 const [text,setText]=useState(()=>workspaceInputs.get(key)||'');
 const [help,setHelp]=useState(''),[menu,setMenu]=useState(false);
 const input=useRef<HTMLTextAreaElement>(null);
 const group=groupOf(props), shots=referenceShotRanges(script);
 const selected=step===3&&current===focus.version?focus.index:undefined;
 const version=props.versions.find(v=>v.id===current);
 const valid=step===3&&!editing&&!dirty&&version?.validated&&version.mode==='reference'&&version.script===script;
 const scene=valid&&selected!==undefined?shots[selected]:null;
 const message=text.trim();
 useEffect(()=>{if(selected!==undefined)input.current?.focus();},[selected]);
 useEffect(()=>{if(!disabled&&!workspaceInputs.has(key))setText('');},[disabled,key]);
 const update=(value:string)=>{setText(value);setHelp('');if(value)workspaceInputs.set(key,value);else workspaceInputs.delete(key)};
 const pick=(index?:number)=>{onFocus({version:current||'',index});setHelp('');input.current?.focus()};
 const brief=()=>{onBrief(message);setHelp('')};
 const send=()=>{
   if(disabled||!message)return;
   if(step!==3){brief();return}
   const intent=dialogueIntent(message,shots.length,selected);
   if(intent.kind==='compare'){
     if(group.length<2){setHelp('这份脚本没有同组稿件。可回到改写角度，选择多版对比。');return}
     onFocus({version:current!,compare:true});update('');return;
   }
   if(intent.kind==='version'){
     const target=intent.angle?group.find(v=>v.rewriteAngle===intent.angle):group[intent.index];
     if(!target){setHelp('没找到对应的同组稿件。可以在上方查看历史版本。');return}
     if(target.id===current){setHelp('当前已经是这版脚本。');return}
     update('');onVersion(target.id);return;
   }
   if(intent.kind==='brief'){brief();return}
   if(intent.kind==='clarify'){setHelp(intent.message);return}
   if(!valid||!shots[intent.index]?.picture){setHelp('这份稿件暂时无法单镜改写。请先保存或在历史版本中选择有效的分镜稿。');return}
   pick(intent.index);onRevise({versionId:current!,index:intent.index,instruction:message});
 };
 return <div className="rc-bottom">
   {help&&<div className="rc-followup" role="status">
    <MessageCircle size={15}/><span>{help}</span>
    {valid&&shots.map(s=>s.picture&&<button key={s.index} onClick={()=>pick(s.index)}>第 {s.index+1} 镜</button>)}
    {step===3&&canConfigure&&message&&<button onClick={brief} disabled={disabled}>带到整版改写</button>}
    <button aria-label="收起提示" onClick={()=>setHelp('')}><X size={14}/></button>
   </div>}
   <div className="rc-compose">
    {scene&&<div className="rc-target"><ScanLine size={14}/>只改第 {scene.index+1} 镜 · {scene.start}–{scene.end} 秒<button aria-label="取消指定镜头" onClick={()=>pick()}><X size={14}/></button></div>}
    <textarea aria-label="给创作助手发消息" ref={input} value={text} rows={1} maxLength={4000} disabled={disabled||editing}
     placeholder={editing?'先完成脚本编辑，再继续对话':scene?'说说这一镜的画面怎么改，其他镜头会保留':step===3?'说说想改哪里，例如「第二镜多拍领口细节」':'告诉我你的创作想法，例如「拍一条通勤穿搭，突出领口细节」'}
     onChange={e=>update(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();send()}}}/>
    <div className="rc-controls">
     <div className="rc-plus" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setMenu(false)}} onKeyDown={e=>{if(menu&&e.key==='Escape'){e.stopPropagation();setMenu(false)}}}>
      <button type="button" aria-label="素材和创作设置" className="rc-icon" disabled={disabled} onClick={()=>setMenu(!menu)} aria-expanded={menu}><Plus size={18}/></button>
      {menu&&<div className="rc-source-menu">{['拆解原片','核对商品','改写角度','可用脚本'].map((label,n)=>
        <button key={label} disabled={disabled||(n===1&&!ready)||(n===2&&!canConfigure)||(n===3&&!script)} onClick={()=>{setMenu(false);go(n)}}>{label}{n===step&&<Check size={14}/>}</button>)}</div>}
     </div>
     {valid&&shots.some(s=>s.picture)&&<label className="rc-shot-choice"><Layers3 size={15}/>
       <select aria-label="选择要修改的镜头" value={selected??''} disabled={disabled} onChange={e=>pick(e.target.value===''?undefined:Number(e.target.value))}>
        <option value="">单镜改画面</option>
        {shots.map(s=><option key={s.index} disabled={!s.picture} value={s.index}>第 {s.index+1} 镜</option>)}
       </select></label>}
     {message?<button className="rc-clear" type="button" disabled={disabled} onClick={()=>{update('');pick()}}>清空</button>:<div className="rc-actions">{children}</div>}
     {message&&<button type="button" className="rc-send" disabled={disabled||!message||editing} onClick={send}
      title={step===3?'提交修改意见，改写前会确认费用':'记入创作要求'} aria-label={step===3?'发送修改意见':'保存创作要求'}>
      {message&&<span>{step===3?'发送':'记下要求'}</span>}{step===3?<ArrowUp size={19}/>:<ArrowUpRight size={19}/>}
     </button>}
    </div>
   </div>
   <small className="rc-hint">{step===3?'可以直接选稿或按镜修改。改写先看报价，应用脚本只会带入视频创作。':'发送后记入创作要求。拆解、分析和生成均会单独确认费用。'}</small>
 </div>
}
