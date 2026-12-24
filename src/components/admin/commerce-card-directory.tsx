'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {moveDirectoryCard,type DirectoryGroup} from '@/commerce/shared/card-directory';
import { GripVertical, ChevronDown, ChevronLeft, ChevronRight, Plus, RefreshCw, Search, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export type EditorSection = 'display' | 'prompt' | 'model';
export type DirectoryCard = {
  key: string; name: string; category: string; icon: string; description: string; search: string;
  type: string; model: string; modelNote: string; prompt: string; visibility: string; status: string;
  listed?:boolean;listable?:boolean;hasVersion?:boolean;draftSummary?:string;
  detail: string; draft: boolean; live: boolean; shared: boolean; selectable: boolean;
};

const PAGE_SIZE = 24;
const muted = 'text-xs leading-4 text-[var(--muted-foreground)]';
const line = 'mt-0.5 block truncate ' + muted;
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';
const control = 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm hover:bg-[var(--accent)] disabled:opacity-50 ' + focus;
const cell = 'px-3 py-2.5 align-middle';
const label = 'px-3 py-2.5 text-left text-xs font-medium text-[var(--muted-foreground)]';
const action = 'rounded px-1 py-1 text-sm font-medium text-[var(--primary)] hover:underline ' + focus;

export function CardWorkspace({title, subtitle, busy, close, notice, children}:{
  title:string; subtitle:string; busy:boolean; close:()=>void; notice:string; children:ReactNode;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=document.activeElement;
    dialog.showModal();
    const original=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{
      dialog.close();
      document.body.style.overflow=original;
      if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} aria-labelledby="commerce-card-window-title" aria-describedby="commerce-card-window-description"
    className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,900px)] max-w-none overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] p-0 text-[var(--foreground)] shadow-xl backdrop:bg-black/35"
    onCancel={event=>{event.preventDefault();if(!busy)close();}}>
    <div className="flex max-h-[89dvh] min-w-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] px-6 py-4">
        <div className="min-w-0">
          <h3 id="commerce-card-window-title" className="truncate text-lg font-semibold" title={title}>{title}</h3>
          <p id="commerce-card-window-description" className={'mt-1 break-words '+muted}>{subtitle}</p>
        </div>
        <button type="button" aria-label="关闭卡片编辑" className={control+' size-9 p-0'} disabled={busy} onClick={close}><X aria-hidden className="size-4"/></button>
      </header>
      {notice&&<p role="status" className="shrink-0 bg-[var(--accent)] px-6 py-2 text-sm">{notice}</p>}
      <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
    </div>
  </dialog>;
}

export function CardDirectory({items, groups, saveDirectory, initialKey, openFields, busy, allowCreate, allowBatch, onNew, refresh, edit, selected, setSelected, batchBar}:{
  groups?:DirectoryGroup[];saveDirectory?:(groups:DirectoryGroup[],listing?:{key:string;remove:boolean})=>void;
  items:DirectoryCard[];initialKey:string;busy:boolean;allowCreate:boolean;allowBatch:boolean;
  openFields?:(key:string)=>void;onNew:()=>void;refresh:()=>Promise<void>;edit:(key:string,section:EditorSection)=>void;
  selected:string[];setSelected:(keys:string[])=>void;batchBar:ReactNode;
}){
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('');
  const [state,setState]=useState('');
  const [requestedPage,setPage]=useState(()=>Math.floor(Math.max(0,items.findIndex(item=>item.key===initialKey))/PAGE_SIZE));
  const searchInput=useRef<HTMLInputElement>(null);
  const top=useRef<HTMLDivElement>(null);
  const [moving,setMoving]=useState(''),[drop,setDrop]=useState('');
  const [manage,setManage]=useState(false),[newGroup,setNewGroup]=useState(''),[groupId,setGroupId]=useState('');
  const [renaming,setRenaming]=useState('');
  const [moveKey,setMoveKey]=useState('');
  const directory=useMemo(()=>{
    const result=(groups||[]).map(group=>({...group,keys:group.keys.filter(k=>items.some(item=>item.key===k))}));
    const known=new Set(result.flatMap(g=>g.keys));
    for(const item of items){
      if(known.has(item.key))continue;
      let group=result.find(g=>g.name===item.category);
      if(!group){group={id:'auto-'+item.key.replace(/[^a-z0-9-]/gi,'-').slice(0,52)+'-'+result.length,name:item.category,keys:[]};result.push(group);}
      group.keys.push(item.key);
    }
    return result;
  },[groups,items]);
  const current=directory.find(g=>g.id===groupId);
  const movingItem=items.find(item=>item.key===moveKey);
  function endDrag(){setMoving('');setDrop('');}
  function move(key:string,id:string,before?:string){
    endDrag();
    if(!saveDirectory||busy||!key||!id||key===before)return;
    const next=moveDirectoryCard(directory,key,id,before);
    if(JSON.stringify(next)!==JSON.stringify(directory))saveDirectory(next);
    if(category)setCategory(directory.find(g=>g.id===id)?.name||'');
    setMoveKey('');
  }
  function submitGroup(){
    const name=(current?renaming:newGroup).trim();
    if(!name||directory.some(g=>g.id!==current?.id&&g.name===name)||busy)return;
    const id=current?.id||crypto.randomUUID();
    saveDirectory?.(current?directory.map(g=>g.id===id?{...g,name}:g):[...directory,{id,name,keys:[]}]);
    if(current?.name===category)setCategory(name);
    setGroupId('');setNewGroup('');setRenaming('');
  }
  function shift(step:number){
    const index=directory.findIndex(g=>g.id===groupId);
    if(index<0||!directory[index+step])return;
    const updated=directory.slice();
    updated.splice(index+step,0,...updated.splice(index,1));saveDirectory?.(updated);
  }
  const matches=useMemo(()=>{
    const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(c=>(!category||category===c.category)&&
      (!state||state==='draft'&&c.draft||state==='live'&&c.live||state==='shared'&&c.shared||c.visibility===state)&&
      words.every(word=>c.search.includes(word)));
  },[items,category,state,query]);
  const pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE));
  const page=Math.min(requestedPage,pages-1);
  const visible=matches.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  const selectable=matches.filter(item=>item.selectable).map(item=>item.key);
  const checked=selectable.filter(key=>selected.includes(key)).length;
  function resetScope(){
    setPage(0);
    if(selected.length)setSelected([]);
  }
  function reset(){
    setCategory('');setQuery('');setState('');resetScope();searchInput.current?.focus();
  }
  function changePage(next:number){
    setPage(next);
    top.current?.focus({preventScroll:true});
    top.current?.scrollIntoView({block:'start',behavior:'instant'});
  }
  const categoryButton=(id:string,title:string,count:number)=>{
    const key=id?title:'';
    return <button key={id||'all'} type="button" aria-pressed={category===key} data-group-id={id}
      onDragOver={event=>{if(moving&&id&&!busy){event.preventDefault();event.dataTransfer.dropEffect='move';setDrop(id);}}}
      onDragLeave={()=>setDrop('')}
      onDrop={event=>{if(moving&&id){event.preventDefault();move(moving,id);}}}
      className={'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs '+focus+
        (drop===id&&moving&&id?' border-[var(--primary)] bg-[var(--primary)] text-white ring-2 ring-[var(--primary)]/20':category===key?' border-[var(--primary)]/40 bg-[var(--primary)]/10 font-semibold text-[var(--primary)]':' border-[var(--border)] bg-[var(--card)] hover:bg-[var(--accent)]')}
      onClick={()=>{if(category!==key){setCategory(key);resetScope();}}}>{title}<span className="tabular-nums opacity-75">{count}</span></button>;
  };
  return <div className="min-w-0 space-y-4">
    <div className={'space-y-2 bg-[var(--card)] '+(moving?'sticky top-0 z-20 border-b border-[var(--border)] py-2 shadow-sm':'')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">前台分类 <span className={muted+' ml-1 font-normal'}>{moving?'松开放入目标分类':saveDirectory?'拖动卡片到分类或另一张卡片前':''}</span></h4>
        {saveDirectory&&<button type="button" className={action} aria-expanded={manage} onClick={()=>setManage(!manage)}>{manage?'收起管理':'管理分类'}</button>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="前台分组">
        {categoryButton('','全部',items.length)}
        {directory.map(group=>categoryButton(group.id,group.name,group.keys.length))}
      </div>
      {manage&&saveDirectory&&<div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--muted)]/50 p-2">
        <select aria-label="要管理的分类" className={control} value={groupId} onChange={e=>{setGroupId(e.target.value);setRenaming(directory.find(g=>g.id===e.target.value)?.name||'');}}>
          <option value="">新建分类</option>{directory.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <input aria-label="分类名称" maxLength={36} value={current?renaming:newGroup} placeholder="输入分类名称" className={control+' w-40'}
          onChange={e=>current?setRenaming(e.target.value):setNewGroup(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)submitGroup();}}/>
        <button type="button" className={action} disabled={busy||!(current?renaming:newGroup).trim()||directory.some(g=>g.name===(current?renaming:newGroup).trim())} onClick={submitGroup}>{current?'重命名':'添加分类'}</button>
        {current&&<>
          <button type="button" className={control} disabled={busy||directory[0]===current} onClick={()=>shift(-1)}>前移</button>
          <button type="button" className={control} disabled={busy||directory.at(-1)===current} onClick={()=>shift(1)}>后移</button>
          {!current.keys.length&&<button type="button" className={action} disabled={busy} onClick={()=>{saveDirectory(directory.filter(g=>g!==current));setGroupId('');if(category===current.name)setCategory('');}}>删除空分类</button>}
        </>}
      </div>}
      {movingItem&&<div className="flex flex-wrap items-center gap-2 text-sm">将「{movingItem.name}」移至
        <select aria-label="目标分类" className={control} disabled={busy} value="" onChange={event=>move(moveKey,event.target.value)}>
          <option value="" disabled>选择目标分类</option>{directory.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select><button type="button" className={action} onClick={()=>setMoveKey('')}>取消</button>
      </div>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
      <h3 className="text-base font-semibold">卡片列表</h3>
      {allowCreate&&<button type="button" className={control+' font-semibold'} data-testid="commerce-card-new" disabled={busy} onClick={onNew}><Plus aria-hidden className="size-4"/>新建卡片</button>}
    </div>
    <div className="ca-card-filters">
      <div className="relative min-w-0 flex-1">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"/>
        <input aria-label="搜索卡片" type="text" ref={searchInput} value={query} placeholder="搜索名称、分组或模型"
          aria-describedby="commerce-directory-count" className={'w-full rounded-lg border border-[var(--border)] bg-[var(--card)] py-2 pl-9 pr-10 text-sm '+focus}
          onChange={event=>{setQuery(event.target.value);resetScope();}}
          onKeyDown={event=>{if(event.key==='Escape'&&query&&!event.nativeEvent.isComposing){setQuery('');resetScope();}}}/>
        {query&&<button aria-label="清空搜索" type="button" className={'absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 '+focus} onClick={()=>{setQuery('');resetScope();searchInput.current?.focus();}}><X aria-hidden className="size-4"/></button>}
      </div>
      <label className="flex items-center gap-2 text-sm">展示状态
        <select className={'rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-sm '+focus} value={state} onChange={event=>{setState(event.target.value);resetScope();}}>
          <option value="">全部状态</option><option value="draft">有待发布草稿</option><option value="live">已生效</option>{(state==='shared'||items.some(c=>c.shared))&&<option value="shared">沿用通用编导</option>}
          <option value="members">会员可见</option><option value="admins">仅管理员</option><option value="hidden">已隐藏</option>
        </select>
      </label>
      {(category||state||query)&&<button type="button" className={action} onClick={reset}>清空筛选</button>}
      <button className={control} type="button" disabled={busy} onClick={()=>void refresh()}><RefreshCw aria-hidden className="size-4"/>刷新列表</button>
      <p className={'ml-auto tabular-nums '+muted} role="status" id="commerce-directory-count">{matches.length===items.length?`共 ${items.length} 张`:`找到 ${matches.length} / ${items.length} 张`}</p>
    </div>
    {allowBatch&&batchBar}
    <div ref={top} tabIndex={-1} className="scroll-mt-24 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)] outline-none">
      <table className="w-full min-w-[786px] table-fixed border-collapse text-left" aria-label="带货卡片列表">
        <colgroup>{allowBatch&&<col className="w-14"/>}<col/><col className="w-[13%]"/><col className="w-[18%]"/><col className="w-[19%]"/><col className="w-[155px]"/></colgroup>
        <thead className="border-b border-[var(--border)] bg-[var(--muted)]/40"><tr>
          {allowBatch&&<th className="px-2 py-3" scope="col"><label className="flex items-center gap-1 text-xs font-normal text-[var(--muted-foreground)]" title="全选筛选结果中可单独配置的编导，含其他页">
            <input type="checkbox" data-testid="commerce-card-select-all" aria-label="全选匹配的独立编导卡（含其他页）" ref={el=>{if(el)el.indeterminate=checked>0&&checked<selectable.length;}}
              checked={checked>0&&checked===selectable.length} disabled={busy||!selectable.length} onChange={()=>setSelected(checked===selectable.length?[]:selectable)}/>批量</label></th>}
          {['卡片','分类','模型与计费','状态','操作'].map(text=><th scope="col" key={text} className={label}>{text}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-[var(--border)]">
          {visible.map(row=>{
            const chosen=selected.includes(row.key);
            const open=(section:EditorSection)=>edit(row.key,section);
            return <tr key={row.key} draggable={!!saveDirectory&&!busy}
              onDragStart={event=>{if(!saveDirectory||busy){event.preventDefault();return;}event.dataTransfer.setData('text/plain',row.key);event.dataTransfer.effectAllowed='move';setMoving(row.key);}}
              onDragEnd={endDrag}
              onDragOver={event=>{if(moving&&moving!==row.key){event.preventDefault();setDrop('row:'+row.key);}}}
              onDrop={event=>{if(moving){event.preventDefault();move(moving,directory.find(g=>g.keys.includes(row.key))?.id||'',row.key);}}}
              className={drop==='row:'+row.key?'border-t-2 border-[var(--primary)] bg-[var(--accent)]':moving===row.key?'opacity-50':chosen?'bg-[var(--primary)]/5':'hover:bg-[var(--muted)]/45'} data-card-key={row.key}>
              {allowBatch&&<td className="pl-3"><input type="checkbox" data-testid={'commerce-card-select-'+row.key} aria-label={'选择卡片 '+row.name}
                checked={chosen} disabled={!row.selectable||busy} title={row.selectable?'批量设置对话模型':row.shared?'保存为独立编导后可批量选模':'此卡不使用独立对话模型'}
                onChange={()=>setSelected(chosen?selected.filter(key=>key!==row.key):[...selected,row.key])} className="disabled:opacity-30"/></td>}
              <td className={cell}>
                <button type="button" className={'flex w-full min-w-0 items-center gap-2.5 rounded-lg text-left '+focus} onClick={()=>open('display')} aria-label={'打开卡片 '+row.name} title={row.name+' · '+row.key}>
                  {saveDirectory&&<GripVertical aria-hidden className="size-4 shrink-0 cursor-grab text-[var(--muted-foreground)]/65"/>}
                  <img draggable={false} src={row.icon} alt="" width={36} height={36} loading="lazy" decoding="async" className="size-9 shrink-0 rounded-lg border border-[var(--border)] object-cover"/>
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{row.name}</span><span title={row.description} className={line}>{row.description||row.key}</span></span>
                </button>
              </td>
              <td className={cell}><span className="block truncate text-sm" title={row.category}>{row.category}</span><span className={line}>{row.type}</span></td>
              <td className={cell} title={row.detail}><button type="button" aria-label={'当前模型 '+row.name} className={'block max-w-full truncate rounded text-left text-sm hover:underline '+focus} onClick={()=>open('model')}>{row.model}</button><span className={line}>{row.modelNote}</span></td>
              <td className={cell} title={row.detail}>
                <div className="flex items-center gap-1.5 overflow-hidden whitespace-nowrap">
                  <span className={'shrink-0 rounded-md border px-1.5 py-0.5 text-xs '+(row.draft&&!row.live&&!row.shared?'border-amber-500/35 bg-amber-500/5 text-amber-800 dark:text-amber-300':row.live?'border-sky-500/30 text-sky-700 dark:text-sky-300':'border-[var(--border)]')}>{row.status}</span>
                  <span className={'truncate '+muted}>{({members:'会员可见',admins:'仅管理员',hidden:'已隐藏'} as Record<string,string>)[row.visibility]||row.visibility}</span>
                </div>
                <span className={line}>{row.prompt}</span>
                {row.draftSummary&&<span className="block truncate text-xs text-amber-800" title={row.draftSummary}>{row.draftSummary}</span>}
              </td>
              <td className="pr-2 pl-2 whitespace-nowrap">
                <button type="button" className={action} onClick={()=>open('prompt')} aria-label={'提示词 '+row.name}>提示词</button>
                <button type="button" className={action} onClick={()=>open('model')} aria-label={'模型配置 '+row.name}>模型</button>
                <button type="button" className={action} onClick={()=>open('display')} aria-label={'编辑 '+row.name}>编辑</button>
                {saveDirectory&&<DropdownMenu modal={false}><DropdownMenuTrigger aria-label={'更多操作 '+row.name} className={'inline-flex items-center gap-0.5 rounded px-1 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--accent)] '+focus} title="更多操作"><ChevronDown aria-hidden className="size-3"/></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" onCloseAutoFocus={event=>{if(document.querySelector('dialog[open]'))event.preventDefault();}}>
                    <DropdownMenuItem onSelect={()=>{setMoveKey(row.key);top.current?.parentElement?.scrollIntoView({block:'start'});}}>移动到分类</DropdownMenuItem>
                    {openFields&&row.hasVersion&&<DropdownMenuItem onSelect={()=>openFields(row.key)}>字段与素材</DropdownMenuItem>}
                    {(row.listable||row.listed)&&<DropdownMenuItem onSelect={()=>saveDirectory(directory,{key:row.key,remove:!!row.listed})}>{row.listed?'撤下待启用展示':'在前台展示为待启用'}</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      {!matches.length&&<div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--muted-foreground)]">没有匹配的卡片。{(state||query||category)&&<button type="button" className={action} onClick={reset}>显示全部</button>}</div>}
    </div>
    {pages>1&&<nav aria-label="卡片分页" className="flex items-center justify-end gap-2">
      <span className={'mr-auto '+muted}>第 {page*PAGE_SIZE+1}–{page*PAGE_SIZE+visible.length} 条，共 {matches.length} 条</span>
      <button type="button" aria-label="上一页" disabled={page===0} className={control} onClick={()=>changePage(page-1)}><ChevronLeft aria-hidden className="size-4"/></button>
      <span className="px-1 text-sm tabular-nums">{page+1} / {pages}</span>
      <button type="button" aria-label="下一页" disabled={page===pages-1} className={control} onClick={()=>changePage(page+1)}><ChevronRight aria-hidden className="size-4"/></button>
    </nav>}
  </div>;
}
