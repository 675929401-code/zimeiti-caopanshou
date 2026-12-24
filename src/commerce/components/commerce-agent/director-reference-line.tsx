'use client';

import {Children,useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Volume2} from 'lucide-react';
import {ReferenceZoom} from './reference-preview';
import type {DirectorReference} from '../../server/director-conversation-schema';
import {insertReference,missingReference,referenceMentions,referenceNames} from '../../shared/director-reference-names';
import {placeCursor,promptBox,readPromptBox,type PromptBox} from './script-editor';
import './director-reference-line.css';

type FileView={id:string;type:string;url:string;name:string};
function RefThumb({file,tag}:{file:FileView;tag:string}){
  return file.type.startsWith('image/')?<img src={file.url} alt="" title={tag}/>:<span>{file.type.startsWith('audio/')?<Volume2 size={17} strokeWidth={1.6} aria-hidden="true"/>:'▶'}</span>;
}

export {ReferenceZoom} from './reference-preview';
// Match the textarea's wrapped lines, including its current scroll offset. A
// long applied script may occupy most of the viewport, unlike the chat box.
function caretMenuPosition(box:PromptBox):{left:number;top?:number;bottom?:number;maxHeight:number}{
  const rect=box.getBoundingClientRect(),style=getComputedStyle(box);
  if(!(box instanceof HTMLTextAreaElement)){
    const selection=window.getSelection();
    const active=selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():null;
    const line=parseFloat(style.lineHeight)||24;
    return position(rect,active?.height?active.left:rect.left,active?.height?active.top:rect.top,line);
  }
  const mirror=document.createElement('div'),mark=document.createElement('span');
  Object.assign(mirror.style,{position:'fixed',pointerEvents:'none',visibility:'hidden',left:'0',top:'0',
    width:box.clientWidth+'px',boxSizing:'border-box',font:style.font,letterSpacing:style.letterSpacing,
    lineHeight:style.lineHeight,padding:style.padding,textIndent:style.textIndent,wordBreak:style.wordBreak,
    whiteSpace:'pre-wrap',overflowWrap:'break-word',tabSize:style.tabSize});
  mirror.textContent=box.value.slice(0,box.selectionStart);
  mark.textContent='\u200b';mirror.append(mark,document.createTextNode(box.value.slice(box.selectionStart)));
  document.body.appendChild(mirror);
  const cursor=mark.getBoundingClientRect();
  mirror.remove();
  const line=parseFloat(style.lineHeight)||22;
  const y=Math.max(8,Math.min(innerHeight-line-8,rect.bottom-line,rect.top+box.clientTop+cursor.top-box.scrollTop));
  const x=rect.left+box.clientLeft+cursor.left-box.scrollLeft;
  return position(rect,x,y,line);
}
function position(rect:DOMRect,x:number,caretY:number,line:number){
  const y=Math.min(innerHeight-line-8,rect.bottom-line,Math.max(8,rect.top,caretY));
  const below=innerHeight-y-line-12,above=y-12,preferred=352;
  return {left:Math.max(8,Math.min(x,rect.right-216,innerWidth-224)),
    ...(above>=preferred||above>below?{bottom:innerHeight-y+4,maxHeight:Math.min(preferred,above)}:
      {top:y+line+4,maxHeight:Math.min(preferred,below)})};
}

export function DirectorReferenceLine({files,names,select,disabled,helper=false,preview=false,repair=false,requestOpen=false,onOpened}:{requestOpen?:boolean;onOpened?:()=>void;repair?:boolean;files:FileView[];names:string[];select:(id:string)=>void;disabled:boolean;helper?:boolean;preview?:boolean}){
  const [menu,setMenu]=useState<(ReturnType<typeof caretMenuPosition>&{index:number})|null>(null);
  const popup=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(disabled||preview){setMenu(null);return;}
    const box=promptBox(helper);
    if(!box)return;
    if(requestOpen){
      box.focus({preventScroll:true});
      setMenu({...caretMenuPosition(box),index:0});
      onOpened?.();
    }
    let frame=0;
    const sync=(event?:Event)=>{
      if(event instanceof InputEvent&&event.isComposing)return;
      if(box instanceof HTMLTextAreaElement&&(box.readOnly||box.disabled)){setMenu(null);return;}
      const {value,start:pos,end}=readPromptBox(box);
      if(!/[@＠]/u.test(value[pos-1]||'')||pos!==end){setMenu(null);return;}
      setMenu({...caretMenuPosition(box),index:0});
    };
    const onSelection=(e:Event)=>{if(e instanceof KeyboardEvent&&['ArrowRight','ArrowLeft','Home','End'].includes(e.key))sync();};
    const scroll=()=>{
      if(!popup.current)return;
      cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
        const next=caretMenuPosition(box);
        setMenu(previous=>previous?{...next,index:previous.index}:null);
      });
    };
    box.addEventListener('scroll',scroll);
    box.addEventListener('keyup',onSelection);window.addEventListener('resize',scroll);
    const close=(e:Event)=>{if(!popup.current?.contains(e.target as Node)&&e.target!==box)setMenu(null);};
    box.addEventListener('input',sync);box.addEventListener('click',sync);
    document.addEventListener('pointerdown',close);document.addEventListener('focusin',close);
    return ()=>{cancelAnimationFrame(frame);box.removeEventListener('scroll',scroll);box.removeEventListener('keyup',onSelection);window.removeEventListener('resize',scroll);box.removeEventListener('input',sync);box.removeEventListener('click',sync);document.removeEventListener('pointerdown',close);document.removeEventListener('focusin',close);};
  },[disabled,helper,preview,files.length,requestOpen,onOpened]);
  useEffect(()=>{
    if(!menu)return;
    const active=menu.index;
    const box=promptBox(helper);
    if(!box||document.activeElement!==box){setMenu(null);return;}
    box.setAttribute('aria-controls','director-reference-choices');
    if(names[active])box.setAttribute('aria-activedescendant','director-choice-'+active);
    const onKey=(e:KeyboardEvent)=>{
      if(e.target!==box||e.isComposing||!['ArrowUp','ArrowDown','Enter','Escape'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape'){setMenu(null);return;}
      if(e.key==='Enter'){if(names[active])select(names[active]);setMenu(null);return;}
      if(!names.length)return;
      const index=(active+(e.key==='ArrowDown'?1:-1)+names.length)%names.length;
      setMenu({...menu,index});popup.current?.querySelectorAll('button')[index]?.scrollIntoView({block:'nearest'});
    };
    document.addEventListener('keydown',onKey,true);
    return ()=>{document.removeEventListener('keydown',onKey,true);box.removeAttribute('aria-activedescendant');box.removeAttribute('aria-controls');};
  },[menu,names,select,helper]);
  if(!menu&&(!repair||preview||!files.length))return null;
  return <>{menu&&createPortal(<div ref={popup} id="director-reference-choices" className="ca-ref-dropdown" style={{bottom:menu.bottom,top:menu.top,left:menu.left,maxHeight:menu.maxHeight}} role="listbox" aria-label="引用已添加的素材">
    {!files.length&&<p>请先添加图片、角色或声音。</p>}
    {files.map((file,i)=><button key={file.id} id={"director-choice-"+i} tabIndex={-1} type="button" role="option" aria-label={names[i]+' '+file.name+' (@'+(i+1)+')'} aria-selected={i===menu.index} onMouseDown={e=>e.preventDefault()} onClick={()=>{select(names[i]);setMenu(null);}}>
      <RefThumb file={file} tag={names[i]}/><span><b>{names[i]}</b><em>{names[i]?.replace(/[@0-9]/g,'')}</em><small title={file.name}>{file.name}</small></span><small>(@{i+1})</small>
    </button>)}
  </div>,document.body)}
  {repair&&!preview&&!!files.length&&<div className="ca-ref-line" role="group" aria-label="点击编号引用素材">
    {files.map((file,i)=><button type="button" key={file.id} disabled={disabled} title={'引用 '+names[i]+' · '+file.name}
      aria-label={'引用 '+names[i]} onClick={()=>select(names[i])}><RefThumb file={file} tag={names[i]}/>{names[i]}</button>)}
  </div>}</>;
}

export function putReference(tag:string,helper:boolean,current:string,update:(text:string)=>void){
  const box=promptBox(helper);
  if(!box||(box instanceof HTMLTextAreaElement&&(box.disabled||box.readOnly)))return;
  const {start,end}=readPromptBox(box);
  const index=current.search(missingReference(tag)),missing=index>=0&&!/[@＠]/.test(current[start-1]||'');
  const before=missing?insertReference(current,tag):current.slice(0,start).replace(/[@＠]$/u,'')+tag+' ';
  const next=before+(missing?'':current.slice(end));
  const cursor=missing?index+tag.length:before.length;
  if(!helper&&next.length>12000)return;
  update(next);
  requestAnimationFrame(()=>{if(box.isConnected){box.focus();placeCursor(box,cursor);}});
}

export function referenceLinks(children:ReactNode,refs?:DirectorReference[]){
  if(!refs?.length)return children;
  const names=referenceNames(refs);
  return Children.map(children,child=>{
    if(typeof child!=='string')return child;
    const nodes:ReactNode[]=[];
    let start=0;
    for(const match of referenceMentions(child)){
      const {tag}=match,ref=refs[names.indexOf(tag)];
      if(!ref)continue;
      const src='/api/commerce/assets/'+ref.id;
      const file={type:ref.type||'image/png',name:ref.name||tag,url:src};
      nodes.push(child.slice(start,match.index),<ReferenceZoom key={match.index} inline file={file} label={tag}>
        {file.type.startsWith('image/')?<img src={src} alt="" loading="lazy"/>:<span aria-hidden="true">{file.type.startsWith('audio/')?'♫':'▶'}</span>}{tag.slice(1)}
      </ReferenceZoom>);
      start=match.end;
    }
    return nodes.length?[...nodes,child.slice(start)]:child;
  });
}
