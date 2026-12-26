'use client';
import { useState, useRef, useId, useLayoutEffect, type ReactNode, type RefObject } from 'react';
import { ArrowUp, Plus, Mic, X } from 'lucide-react';
import {HomeGuide,quickToolTip,sceneTip} from './home-guide';
import {remixMethods} from '@/commerce/components/commerce-agent/remix-start';
import {HomeWallet} from '@/commerce/components/commerce-agent/rail-account';
import { baselineHomeCatalog, type HomeCatalog, type HomeQuickTool, type HomeScenario } from '@/commerce/components/commerce-agent/use-home-catalog';
import {ComposerAddMenu} from './composer-add-menu';
import type {MemberSkill,SkillLibrary} from './member-skills';
const sceneClips = new Map<string, string[]>([
  ['replicate', ['replicate-left', 'replicate-right']],
  ['detail', ['detail']], ['ecommerce', ['ecommerce']], ['local', ['local']],
  ['brand', ['brand']], ['drama', ['drama']], ['image-create', ['image-create']],
]);

function SceneMedia({id,image,playing}:{id:string;image?:string;playing:boolean}){
  // Keep a publisher's custom cover in place even when hovering the card.
  const clips = image ? undefined : sceneClips.get(id);
  return <span className="cs-scene-media" aria-hidden="true">
    {clips ? clips.map(clip=>{
      const path = '/commerce/scene-previews/atelier/'+clip;
      return <span className="cs-scene-shot" key={clip}>
        <img src={path+'.webp'} alt="" />
        {playing && <video src={path+'.mp4'} muted loop autoPlay playsInline
          onPlaying={e=>{e.currentTarget.style.opacity='1';}}
          onError={e=>{e.currentTarget.style.opacity='0';}} />}
      </span>;
    }) : <img src={image || '/commerce/scene-previews/'+id+'.webp'} alt="" />}
  </span>;
}
type Props={openRemix:()=>void;ready:boolean;saveFailed:boolean;restoreError:string;retry:()=>void;images:{id:string;name:string;url:string;slot:string}[];missing:boolean;prompt:string;change:(v:string)=>void;chosen:MemberSkill|null;chooseSkill:(item:MemberSkill|null)=>void;upload:()=>void;manage:(tab?:'installed-experts')=>void;connector:(name:string)=>void;loadLibrary:()=>Promise<SkillLibrary>;attachments:ReactNode;hasAssets:boolean;attach:()=>void;pickRole:(at:number)=>void;submit:()=>void;mic:()=>void;listening:boolean;choose:(id:string,method?:'depth'|'shots'|'elements'|'original')=>void;quick:(item:HomeQuickTool)=>void;children:ReactNode};
export function StudioHome(p:Props & {cashBalance:Parameters<typeof HomeWallet>[0]['amount'];catalog:HomeCatalog}) {
  const [open,setOpen]=useState(false),[at,setAt]=useState<number|null>(null);
  function chooseScene(id:string){
    if(id==='replicate'&&(p.prompt.trim()||p.hasAssets)){
      p.openRemix();
      return;
    }
    p.choose(id);
  }
  const [preview,setPreview]=useState('');
  function previewEvents(id:string){
    const start=()=>{if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)setPreview(id);};
    const stop=()=>setPreview('');
    return {onMouseEnter:start,onMouseLeave:stop,onFocus:start,onBlur:stop};
  }
  const input=useRef<HTMLTextAreaElement>(null);
  const [active,highlight]=useState(0);
  const listId=useId();
  const composer=useRef<HTMLDivElement>(null);
  // Measure against the compact line even after expanding, so deleting or resizing collapses the editor.
  useLayoutEffect(()=>{
    const field=input.current,box=composer.current;
    if(!field||!box)return;
    function size(){
      if(!field||!box)return;
      const y=field.scrollTop;
      box.classList.remove('is-expanded');
      field.style.height='';
      const multi=field.scrollHeight>field.clientHeight+1||field.value.includes('\n');
      if(multi){
        box.classList.add('is-expanded');
        field.style.height=Math.min(190,Math.max(60,field.scrollHeight))+'px';
      }
      field.scrollTop=y;
    }
    size();
    let width=box.clientWidth;
    const observer=new ResizeObserver(()=>{if(width!==box.clientWidth){width=box.clientWidth;size();}});
    observer.observe(box);
    return ()=>observer.disconnect();
  },[p.prompt,p.chosen,p.ready]);
  const selected=Math.min(active,p.images.length);
  const optionId=(index:number)=>listId+'-'+index;
  function insertImage(i:number){
    if(at===null||!['@','＠'].includes(p.prompt[at]))return;
    if(i===p.images.length){p.pickRole(at);setAt(null);return;}
    const token='@图片'+(i+1)+' ', end=at+token.length;
    p.change(p.prompt.slice(0,at)+token+p.prompt.slice(at+1));setAt(null);
    requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(end,end);});
  }
  const {scenarios,quickTools}=p.catalog;
  const [lead,...cards]=scenarios;
  // 只有后台改过的图片才覆盖默认分镜预览；基线 image 字段服务于收藏弹窗，不用于首页缩略图。
  const baselineImage=new Map(baselineHomeCatalog().scenarios.map(item=>[item.id,(item as {image?:string}).image||'']));
  const sceneImage=(item:HomeScenario)=>{const custom=item.image;return custom&&custom!==baselineImage.get(item.id)?custom:undefined;};
  return <main className="cs-home"><div className="cs-home-backdrop" aria-hidden="true">
    <div className="cs-speedway">
      <div className="cs-race-car" />
      <div className="cs-light-trails" />
    </div>
  </div><header className="cs-hero">
    <HomeWallet amount={p.cashBalance}/>
    <h1><span>自媒体操盘手，</span>懂带货业务场景的 AI 创作工具</h1>
    <div className="cs-composer" ref={composer} aria-busy={!p.ready} inert={!p.ready}><div className="cs-plus"><button title="添加素材、专家、技能或连接器" aria-label="添加素材、专家、技能或连接器" data-popover-trigger aria-expanded={open} onClick={()=>setOpen(!open)}><Plus size={20}/></button>{open&&<ComposerAddMenu close={()=>setOpen(false)} upload={p.upload} assets={p.attach} loadLibrary={p.loadLibrary} manage={p.manage} connector={p.connector} pick={skill=>{p.chooseSkill(skill);requestAnimationFrame(()=>input.current?.focus())}}/>}</div>
      {p.chosen&&<button className="cs-home-skill" aria-label={'移除技能 '+p.chosen.name} onClick={()=>p.chooseSkill(null)}>{p.chosen.name}<X size={12}/></button>}
      <textarea ref={input} aria-label="首页创作要求" rows={1} value={p.prompt} maxLength={10000}
        aria-autocomplete="list" aria-controls={at===null?undefined:listId}
        aria-activedescendant={at===null?undefined:optionId(selected)}
        onChange={e=>{
          const {selectionStart:end,value}=e.target;
          p.change(value);
          highlight(0);
          setAt(!open&&['@','＠'].includes(value[end-1])?end-1:null);
        }}
        onClick={()=>setAt(null)} onBlur={()=>setAt(null)}
        placeholder="结合参考、输入文字或 @ 主体，说说今天想做什么。"
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||e.keyCode===229)return;
          if(at!==null){
            if(e.key==='Escape'){e.preventDefault();setAt(null);return;}
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault();
              const count=p.images.length+1;
              const next=(selected+(e.key==='ArrowDown'?1:-1)+count)%count;
              highlight(next);
              document.getElementById(optionId(next))?.scrollIntoView({block:'nearest'});
              return;
            }
            if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();insertImage(selected);return;}
            if(['ArrowLeft','ArrowRight','Home','End','Tab'].includes(e.key))setAt(null);
          }
          if(e.key==='Enter'&&!e.shiftKey){
            e.preventDefault();
            if(p.ready&&!p.missing&&(p.prompt.trim()||p.hasAssets||p.chosen))p.submit();
          }
        }}/>
      <button aria-label={p.listening?'停止语音输入':'语音输入'} title={p.listening?'停止语音输入':'语音输入'} aria-pressed={p.listening} onClick={p.mic}><Mic size={19}/></button><button className="cs-send" aria-label="开始创作" disabled={!p.ready||p.missing||(!p.prompt.trim()&&!p.hasAssets&&!p.chosen)} onClick={p.submit}><ArrowUp size={18}/></button>
    {at!==null&&<div className="cs-home-mentions" role="listbox" id={listId} aria-label="选择引用图片">
      {p.images.map((item,i)=><button type="button" key={item.id} tabIndex={-1} role="option"
        id={optionId(i)} aria-selected={i===selected} onMouseDown={e=>e.preventDefault()}
        onMouseEnter={()=>highlight(i)} onClick={()=>insertImage(i)}>
        <img src={item.url} alt=""/><b>@图片{i+1}</b><span>{item.slot==='character'?'角色 · ':''}{item.name}</span>
      </button>)}
      <button type="button" role="option" id={optionId(p.images.length)} tabIndex={-1}
        aria-selected={selected===p.images.length} onMouseDown={e=>e.preventDefault()}
        onMouseEnter={()=>highlight(p.images.length)} onClick={()=>insertImage(p.images.length)}>
        <Plus size={16}/>从角色库选择
      </button>
    </div>}</div>{p.restoreError&&<p role="alert">{p.restoreError} <button onClick={p.retry}>重新读取首页草稿</button></p>}{p.missing&&<p role="alert">引用的图片已移除，请删除对应的 @图片 标记并重新选择。</p>}{p.hasAssets&&<div className="cs-home-attachments">{p.attachments}</div>}
    {p.saveFailed&&<p className="cs-home-save-error" role="alert">暂时无法在浏览器保存草稿，刷新或离开前请先复制文案。</p>}
    {quickTools.length>0&&<nav className="cs-shortcuts" aria-label="快捷工具">{quickTools.map(item=><button key={item.icon} title={quickToolTip(item)} onClick={()=>p.quick(item)}><img width={20} height={20} alt="" src={item.icon}/>{item.name}</button>)}</nav>}
    </header>{lead&&<section className="cs-scenes"><h2>你想做什么？ <small>选择创作目标快速开始</small></h2><HomeGuide catalog={p.catalog}/><div className="cs-scene-grid">
    <button className="cs-lead" title={sceneTip(lead.id)} disabled={!p.ready} {...previewEvents(lead.id)} onClick={()=>chooseScene(lead.id)}><SceneMedia id={lead.id} image={sceneImage(lead)} playing={preview===lead.id}/><span><b>{lead.name}</b><small>{lead.description}</small></span></button>
    <div className="cs-mini-grid">{cards.map(item=><button key={item.id} title={sceneTip(item.id)} disabled={!p.ready} {...previewEvents(item.id)} onClick={()=>chooseScene(item.id)}><SceneMedia id={item.id} image={sceneImage(item)} playing={preview===item.id}/><span><b>{item.name}</b><small>{item.description}</small></span></button>)}</div></div></section>}
    <div className="cs-feed">{p.children}</div></main>;
}

export function RemixChoiceDialog(p:{chooser:RefObject<HTMLDialogElement|null>;choose:Props['choose']}){
  const {chooser}=p;
  return <dialog aria-label="选择复刻方式" className="cs-home-methods" ref={chooser}
      onClick={e=>{if(e.target===e.currentTarget)chooser.current?.close();}}>
      <div>
        <header><strong>选择复刻方式</strong><button aria-label="关闭" onClick={()=>chooser.current?.close()}><X size={18}/></button></header>
        {remixMethods.map(([name,description,img,path])=>{
          const mode=path.includes('elements')?'elements':path.includes('original')?'original':path.includes('shots')?'shots':'depth';
          return <button type="button" key={path} aria-label={name} onClick={()=>{
            chooser.current?.close();
            p.choose('replicate',mode);
          }}><img src={'/commerce/'+img} alt=""/><span><b>{name}</b><small>{description}</small></span></button>;
        })}
      </div>
    </dialog>;
}
