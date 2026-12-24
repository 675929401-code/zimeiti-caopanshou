'use client';
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Blocks,PanelLeft,PanelLeftClose,SquarePen} from 'lucide-react';
import {ChatProjects,type ThreadActions} from './chat-projects';
import type {MemberChatProject} from '../../shared/member-conversation';
type Props={label:string;panelTitle:string;children:ReactNode;content?:ReactNode;current:boolean;enabled:boolean;pinned:boolean;onPin:()=>void;chat?:ThreadActions&{current:string;history:{id:string;title:string}[];projects:MemberChatProject[];apply:(input:Record<string,unknown>)=>Promise<{opened?:string}>};go:()=>void;openChat?:(id?:string)=>void;openSkills?:()=>void};
export function RailNavigationPanel({children,label,panelTitle,content,current,enabled,pinned,onPin,chat,go,openChat,openSkills}:Props){
  const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [left,setLeft]=useState<number|null>(null);
  const [host,setHost]=useState<Element|null>(null);
  const attach=useCallback((el:HTMLButtonElement|null)=>{
    trigger.current=el;
    if(el)setHost(el.closest('.commerce-root')||document.body);
  },[]);
  function overlay(){return panel.current?.querySelector('dialog[open],:popover-open');}
  const scrollPosition=useRef(0);
  const visible=enabled&&(left!==null||pinned);
  const mediaPanel=Boolean(content);
  useLayoutEffect(()=>{
    if(!visible)return;
    const scroller=panel.current?.querySelector<HTMLElement>(mediaPanel?'.cs-scenes-nav > div':':scope > div');
    if(!scroller)return;
    scroller.scrollTop=scrollPosition.current;
    const remember=()=>{scrollPosition.current=scroller.scrollTop;};
    scroller.addEventListener('scroll',remember,{passive:true});
    return ()=>scroller.removeEventListener('scroll',remember);
  },[visible,mediaPanel]);
  const cancel=useCallback(()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;},[]);
  const close=useCallback(()=>{cancel();setLeft(null);},[cancel]);
  function open(){cancel();if(enabled&&window.innerWidth>=1024&&trigger.current){const rail=trigger.current.closest('aside');setLeft(rail?.getBoundingClientRect().right??52);}}
  function schedule(){cancel();if(!pinned)timer.current=setTimeout(()=>{timer.current=null;if(!overlay())close();},140);}
  useEffect(()=>{if(!enabled)close();return cancel;},[enabled,cancel,close]);
  useEffect(()=>{
    if(left===null)return;
    function outside(event:PointerEvent){
      if(pinned||overlay()||panel.current?.contains(event.target as Node)||trigger.current?.contains(event.target as Node))return;
      if(event.type==='pointerdown')close();
      else if(event.pointerType==='mouse'&&!timer.current)timer.current=setTimeout(()=>{timer.current=null;if(!overlay())close();},140);
    }
    function escape(event:KeyboardEvent){
      if(event.key==='Escape'&&!overlay()){if(pinned)onPin();close();trigger.current?.focus();}
    }
    // Closing a modal can place the pointer outside the flyout without firing pointerleave.
    document.addEventListener('pointerdown',outside);
    document.addEventListener('pointermove',outside);
    document.addEventListener('keydown',escape);
    window.addEventListener('resize',close);
    return()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('pointermove',outside);
      document.removeEventListener('keydown',escape);
      window.removeEventListener('resize',close);
    };
  },[left,pinned,onPin,close]);
  function select(action:()=>void){close();action();}
  return <><button ref={attach} title={label} aria-label={label} aria-expanded={enabled?(left!==null||pinned):undefined} aria-current={current?'page':undefined} className={current?'active':''}
    onPointerEnter={e=>{if(e.pointerType==='mouse')open();}} onPointerLeave={schedule} onKeyDown={e=>{if(enabled&&e.key==='ArrowRight'){e.preventDefault();open();requestAnimationFrame(()=>panel.current?.querySelector('button')?.focus());}}} onClick={()=>select(go)}>{children}</button>
    {(left!==null||pinned)&&enabled&&host&&createPortal(<aside ref={panel} aria-label={panelTitle+' 导航'} className={'cs-agent-flyout'+(content?' cs-media-flyout':'')+(pinned?' cs-flyout-pinned':'')} style={{left:left??52}} onKeyDown={e=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;const items=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]'));const index=items.indexOf(document.activeElement as HTMLElement);if(index<0)return;e.preventDefault();items[e.key==='Home'?0:e.key==='End'?items.length-1:Math.max(0,Math.min(items.length-1,index+(e.key==='ArrowDown'?1:-1)))]?.focus();}} onPointerEnter={cancel} onPointerLeave={schedule} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))schedule();}} onFocus={cancel}>
      <header>{panelTitle}<button aria-label={pinned?'取消固定面板':'固定面板'} aria-pressed={pinned} onClick={()=>{onPin();if(pinned)close();}}>{pinned?<PanelLeftClose size={16}/>:<PanelLeft size={16}/>}</button></header>
      <div>{content||<><button className="ca-chat-new" onClick={()=>select(()=>openChat?.())}><SquarePen size={16}/>新聊天</button>
      <button onClick={()=>select(()=>openSkills?.())}><Blocks size={16}/>技能·连接器</button>
      {chat&&<ChatProjects {...chat} open={id=>select(()=>openChat?.(id))}/>}
      </>}</div></aside>,host)}</>;
}
