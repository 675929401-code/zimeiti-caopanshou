'use client';
import {useId,useRef,useState} from 'react';
import {ChevronDown,ChevronRight,Folder,FolderInput,MoreHorizontal,Plus,Search,SquarePen,Trash2,X} from 'lucide-react';
import type {MemberChatProject} from '../../shared/member-conversation';
import {conversationLabel} from './reply-presentation';
import './chat-projects.css';

type DialogState={mode:'create'|'manage'|'delete'|'rename-chat'|'delete-chat';id:string;name:string}|{mode:'move';id:string;name:string;from:string|null};
export type ThreadActions={
  onRenameChat:(id:string,title:string)=>Promise<void>;
  onDeleteChat:(id:string)=>Promise<void>;
};
type Props=ThreadActions & {
  current:string;
  open:(id:string)=>void;
  history:{id:string;title:string}[];
  projects:MemberChatProject[];
  apply:(input:Record<string,unknown>)=>Promise<{opened?:string}>;
};
export function ChatProjects({current,open,history,projects,apply,onRenameChat,onDeleteChat}:Props){
  const heading=useId(),menuId=useId();
  const [recent,setRecent]=useState(true);
  const [expanded,setExpanded]=useState(false);
  const [query,setQuery]=useState('');
  const [searching,setSearching]=useState(false);
  const searchToggle=useRef<HTMLButtonElement>(null);
  const canSearch=history.length>12||!!query||searching;
  const [target,setTarget]=useState<{id:string;name:string;from:string|null;trigger:HTMLButtonElement}>();
  const menu=useRef<HTMLDivElement>(null);
  function more(button:HTMLButtonElement,thread:{id:string;title:string},from:string|null){
    const el=menu.current;
    if(!el)return;
    if(el.matches(':popover-open')){el.hidePopover();if(target?.trigger===button)return;}
    setTarget({id:thread.id,name:thread.title,from,trigger:button});
    el.showPopover();
    const box=button.getBoundingClientRect();
    el.style.left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,box.right-el.offsetWidth))+'px';
    el.style.top=Math.max(8,box.bottom+el.offsetHeight+12>innerHeight?box.top-el.offsetHeight-4:box.bottom+4)+'px';
    el.querySelector('button')?.focus({preventScroll:true});
  }
  function choose(mode:'move'|'rename-chat'|'delete-chat'){
    if(!target)return;
    menu.current?.hidePopover();
    target.trigger.focus({preventScroll:true});
    show({id:target.id,name:target.name,from:target.from,mode});
  }
  const [folded,setFolded]=useState(false),[closed,setClosed]=useState<string[]>([]);
  const [editing,setEditing]=useState<DialogState>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
  const retry=useRef<{project:string;id:string}|null>(null);
  function show(next:DialogState){setError('');setEditing(next);dialog.current?.showModal();}
  function close(){if(lock.current)return;dialog.current?.close();setEditing(undefined);setError('');}
  async function commit(input:Record<string,unknown>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      const result=await apply(input);
      retry.current=null;
      if(input.action!=='delete'){
        setFolded(false);setClosed(values=>values.filter(v=>v!==input.id));
      }
      dialog.current?.close();setEditing(undefined);
      if(result.opened)open(result.opened);
    }catch(e){setError((e as Error).message||'项目更新失败，请稍后重试');}
    finally{lock.current=false;setBusy(false);}
  }
  async function changeThread(entry:DialogState){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      if(entry.mode==='delete-chat')await onDeleteChat(entry.id);
      else await onRenameChat(entry.id,entry.name.trim());
      dialog.current?.close();setEditing(undefined);
    }catch(e){setError((e as Error).message||'会话更新失败，请重试');}
    finally{lock.current=false;setBusy(false);}
  }
  function newThread(project:string){
    if(retry.current?.project!==project)retry.current={project,id:crypto.randomUUID()};
    void commit({action:'new-thread',id:project,requestId:retry.current.id});
  }
  const grouped=new Map<string,string>();
  for(const project of projects)for(const id of project.threads)grouped.set(id,project.id);
  const titles=new Map(history.map(c=>[c.id,conversationLabel(c.title)]));
  const totals=new Map<string,number>(),repeats=new Map<string,number>();
  for(const c of history.slice().reverse()){
    const key=JSON.stringify([grouped.get(c.id),titles.get(c.id)]);
    const ordinal=(totals.get(key)||0)+1;
    totals.set(key,ordinal);
    if(ordinal>1)repeats.set(c.id,ordinal);
  }
  const needle=query.trim().toLocaleLowerCase();
  const recentItems=history.filter(c=>!grouped.has(c.id)&&(!needle||c.title.toLocaleLowerCase().includes(needle)));
  const preview=recentItems.slice(0,12);
  const activeItem=recentItems.find(c=>c.id===current);
  if(activeItem&&!preview.includes(activeItem))preview.splice(11,1,activeItem);
  const threads=(id:string|null)=>(id===null?(expanded||needle?recentItems:preview):history.filter(c=>grouped.get(c.id)===id)).map(c=>
    <div className={'cp-line cp-thread'+(current===c.id?' is-selected':'')} key={c.id}>
      <button className="cp-name" title={c.title} aria-current={current===c.id?'page':undefined} onClick={()=>open(c.id)}><span>{titles.get(c.id)}</span>{repeats.has(c.id)&&<small aria-label={'同名会话 '+repeats.get(c.id)}>{repeats.get(c.id)}</small>}</button>
      <button className="cp-action" disabled={busy} aria-label={c.title+' 的更多操作'} aria-haspopup="menu" aria-controls={menuId} aria-expanded={target?.id===c.id} title="更多操作"
        onClick={e=>more(e.currentTarget,c,id)}><MoreHorizontal size={17}/></button>
    </div>);
  return <div className="cs-projects">
    <div className="cp-line cp-heading">
      <button className="cp-name" aria-expanded={!folded} onClick={()=>setFolded(!folded)}>项目{folded?<ChevronRight size={14}/>:<ChevronDown size={14}/>}</button>
      <button className="cp-quick" disabled={busy} title="新建项目" aria-label="新建项目" onClick={()=>show({mode:'create',id:crypto.randomUUID(),name:''})}><Plus size={17}/></button>
    </div>
    {!editing&&error&&<p role="alert">{error}</p>}
    {!folded&&projects.map(p=><div key={p.id}>
      <div className="cp-line">
        <button className="cp-name" aria-expanded={!closed.includes(p.id)} onClick={()=>setClosed(v=>v.includes(p.id)?v.filter(id=>id!==p.id):[...v,p.id])}><Folder size={16}/><span>{p.name}</span></button>
        <button className="cp-action" title="新聊天" aria-label={'在 '+p.name+' 中新建聊天'} disabled={busy} onClick={()=>newThread(p.id)}><SquarePen size={15}/></button>
        <button className="cp-action" title="管理项目" aria-label={'管理项目 '+p.name} disabled={busy} onClick={()=>show({mode:'manage',id:p.id,name:p.name})}><MoreHorizontal size={16}/></button>
      </div>
      {!closed.includes(p.id)&&<div className="cp-children">{threads(p.id)}</div>}
    </div>)}
    <div className="cp-line cp-heading">
      <button className="cp-name" aria-expanded={recent} onClick={()=>setRecent(!recent)}>最近{recent?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</button>
      {canSearch&&<button type="button" className="cp-quick" ref={searchToggle} title="搜索最近聊天" aria-label="搜索最近聊天" aria-expanded={recent&&searching} onClick={()=>{
        if(recent&&searching){setQuery('');setSearching(false);}
        else{setRecent(true);setSearching(true);}
      }}><Search size={15}/></button>}
    </div>{recent&&<>
      {searching&&<div className="cp-find"><input autoFocus type="search" aria-label="搜索最近聊天" placeholder="搜索最近聊天" value={query} onChange={e=>setQuery(e.target.value)}
        onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();setQuery('');setSearching(false);searchToggle.current?.focus();}}}/></div>}
      {threads(null)}
      {needle&&!recentItems.length&&<p className="cp-empty">没有匹配的聊天</p>}
      {!needle&&recentItems.length>12&&<button className="cp-expand" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>
        {expanded?'收起':'查看全部聊天'}{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
      </button>}
    </>}
    <div className="cp-thread-menu" ref={menu} popover="auto" role="menu" id={menuId} aria-label="会话操作"
      onToggle={e=>{if(!e.currentTarget.matches(':popover-open'))setTarget(undefined);}}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node)&&e.currentTarget.matches(':popover-open'))e.currentTarget.hidePopover();}}
      onKeyDown={e=>{
        e.stopPropagation();
        if(e.key==='Escape'){e.preventDefault();menu.current?.hidePopover();target?.trigger.focus();return;}
        if(!['Home','End','ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();
        const buttons=Array.from(e.currentTarget.querySelectorAll('button'));
        const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(buttons.length+index+(e.key==='ArrowUp'?-1:1))%buttons.length]?.focus();
      }}>
      <button role="menuitem" onClick={()=>choose('rename-chat')}><SquarePen size={16}/>重命名</button>
      <button role="menuitem" onClick={()=>choose('move')}><FolderInput size={16}/>移动到</button>
      <hr/>
      <button role="menuitem" className="cp-danger" onClick={()=>choose('delete-chat')}><Trash2 size={16}/>删除</button>
    </div>
    <dialog className="cp-dialog" aria-labelledby={heading} ref={dialog} onKeyDown={e=>e.stopPropagation()} onCancel={event=>{event.preventDefault();close();}}>
      {editing&&<form onSubmit={event=>{
        event.preventDefault();
        if(editing.mode==='move')return;
        if(editing.mode==='rename-chat'||editing.mode==='delete-chat'){void changeThread(editing);return;}
        void commit({id:editing.id,action:editing.mode==='manage'?'rename':editing.mode,name:editing.name.trim()});
      }}>
        <div className="cp-line"><strong id={heading}>{editing.mode==='delete-chat'?'删除会话':editing.mode==='rename-chat'?'重命名会话':editing.mode==='create'?'创建项目':editing.mode==='manage'?'管理项目':editing.mode==='delete'?'删除项目':'移动会话'}</strong>
          <button type="button" disabled={busy} aria-label="关闭弹窗" onClick={close}><X size={18}/></button></div>
        {editing.mode==='move'?<div className="cp-options">{[...projects,{id:null,name:'最近（移出项目）'}].map(p=>
          <button type="button" disabled={busy||editing.from===p.id} key={p.id||'recent'} onClick={()=>void commit({action:'move',id:p.id,thread:editing.id,previous:editing.from})}>{p.name}</button>)}</div>
        :editing.mode==='delete-chat'?<p>确认删除「{editing.name}」？删除后无法恢复会话，已生成的作品仍保留在资产中。</p>
        :editing.mode==='delete'?<p>删除「{editing.name}」后，里面的聊天会回到最近列表，聊天内容和附件都会保留。</p>
        :<input autoFocus aria-label={editing.mode==='rename-chat'?'会话名称':'项目名称'} placeholder={editing.mode==='rename-chat'?'会话名称':'项目名称'} maxLength={60} value={editing.name} disabled={busy} onChange={event=>setEditing({...editing,name:event.target.value})}/>}
        {error&&<p role="alert">{error}</p>}
        <footer>{editing.mode==='manage'&&<button type="button" className="cp-remove" disabled={busy} onClick={()=>setEditing({...editing,name:projects.find(p=>p.id===editing.id)?.name||editing.name,mode:'delete'})}>删除项目</button>}
          <button type="button" disabled={busy} onClick={close}>取消</button>
          {editing.mode!=='move'&&<button className={'cp-submit'+(editing.mode==='delete-chat'?' cp-danger':'')} type="submit" disabled={busy||(editing.mode!=='delete-chat'&&!editing.name.trim())}>{editing.mode==='create'?'创建项目':editing.mode==='delete-chat'||editing.mode==='delete'?'确认删除':'保存'}</button>}
        </footer>
      </form>}
    </dialog>
  </div>;
}
