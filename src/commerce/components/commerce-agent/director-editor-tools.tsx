'use client';

import {Children, isValidElement, type ReactNode, useState} from 'react';
import {ArrowDown, ArrowUp, Ellipsis, Music, Plus, Video, X} from 'lucide-react';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '@/components/ui/dropdown-menu';

export function DirectorMore({enabled,children}:{enabled:boolean;children:ReactNode}){
  if(!enabled)return <>{children}</>;
  const items=Children.toArray(children).filter(child=>isValidElement<{disabled?:boolean}>(child));
  if(!items.length)return null;
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger type="button" className="ca-director-more" title="更多" aria-label="更多编导操作">
      <Ellipsis size={18} aria-hidden/>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-40">
      {items.map((child,i)=><DropdownMenuItem key={i} asChild disabled={child.props.disabled} className="w-full justify-start gap-2 px-3 py-2 text-sm">{child}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

import {ReferenceZoom} from './director-reference-line';

type Attachment={id:string;name:string;url:string;type:string};
function Thumb({file}:{file:Attachment}){
  if(file.type.startsWith('image/'))return <img alt={file.name} className="size-full rounded-[inherit] object-cover" src={file.url}/>;
  return file.type.startsWith('video/')?<Video size={19}/>:<Music size={19}/>;
}

export function DirectorAttachments({label,files,maximum,add,remove,swap,disabled}:{
  label:string;files:Attachment[];maximum:number;add:()=>void;remove:(id:string)=>void;
  swap:(a:string,b:string)=>void;disabled:boolean;
}){
  const [open,setOpen]=useState(false);
  const top=files.at(-1);
  if(!top)return null;
  const option='grid size-7 place-items-center rounded-md hover:bg-accent disabled:opacity-30';
  const canAdd=files.length<maximum;
  return <div className="ca-picked-group">
    <Popover open={open&&!disabled} onOpenChange={setOpen}>
      <div className="ca-picked-cover">
        <span className="ca-director-thumb">
          {files.slice(-3,-1).map(file=><span key={file.id} className="ca-stack-layer" aria-hidden="true"><Thumb file={file}/></span>)}
          <span className="ca-stack-face"><ReferenceZoom key={top.id} file={top} label={'@'+label+files.length}><Thumb file={top}/></ReferenceZoom></span>
        </span>
        <PopoverTrigger type="button" className="ca-picked-manage" disabled={disabled} aria-label={'管理'+label+'，已选'+files.length+'项'} title={'查看、排序或移除'+label}>
          <b className="ca-attachment-count">{files.length}</b>{label==='声音'?'声音参考':'添加'+label}{(label==='角色'||label==='声音')&&<span className="cs-director-optional"> (可选)</span>}
        </PopoverTrigger>
      </div>
      <PopoverContent side="top" align="start" sideOffset={8} className="w-80 max-w-[92vw] p-3" aria-label={label+'素材顺序'}>
        <div className="mb-2 flex items-center justify-between gap-3 text-sm">
          <strong>{label} · {files.length} / {maximum}</strong>
          {canAdd&&<button type="button" onClick={()=>{setOpen(false);add();}}>继续添加</button>}
        </div>
        <ol className="max-h-[42vh] space-y-2 overflow-y-auto">
          {files.map((file,i)=><li key={file.id} className="flex items-center gap-1 text-xs">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-muted"><ReferenceZoom file={file} label={label+(i+1)}><Thumb file={file}/></ReferenceZoom></span>
            <span className="min-w-0 flex-1 truncate pl-1" title={file.name}>@{label}{i+1} · {file.name}</span>
            <button type="button" className={option} aria-label={'上移 '+label+(i+1)+' '+file.name} disabled={i===0} onClick={()=>swap(file.id,files[i-1].id)}><ArrowUp size={15}/></button>
            <button type="button" className={option} aria-label={'下移 '+label+(i+1)+' '+file.name} disabled={i===files.length-1} onClick={()=>swap(file.id,files[i+1].id)}><ArrowDown size={15}/></button>
            <button type="button" className={option} aria-label={'移除 '+label+(i+1)+' '+file.name} onClick={()=>remove(file.id)}><X size={14}/></button>
          </li>)}
        </ol>
      </PopoverContent>
    </Popover>
    {canAdd&&<button type="button" disabled={disabled} className="ca-picked-add" aria-label={'添加'+label} title={'添加'+label} onClick={add}><Plus size={13}/></button>}
  </div>;
}
