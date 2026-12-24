'use client';

import {useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react';

import {scriptHistory,scriptInsertion,syncScriptHistory} from './script-history';
import {ReferencePreview} from './reference-preview';

const editorTag=/[@＠](?:角色|图片|声音|视频)\d+/gu;
const canonicalTag=(s:string)=>s.replace(/^＠/u,'@');

type EditorFile={id:string;url:string;type:string;name:string};
export type PromptBox=HTMLTextAreaElement|HTMLDivElement;
export function promptBox(helper:boolean){
  return document.querySelector<PromptBox>(helper?'textarea[aria-label="编导聊天输入"]':'[aria-label="视频创作要求"][contenteditable],textarea[aria-label="视频创作要求"]');
}

// Content is a plain string. Formatting and thumbnails add no characters.
// A range offset is a UTF-16 offset, just like the persisted script and textarea.
export function readPromptBox(box:PromptBox){
  if(box instanceof HTMLTextAreaElement)return {value:box.value,start:box.selectionStart,end:box.selectionEnd};
  const value=box.textContent||'',selection=window.getSelection();
  if(!selection?.rangeCount||!box.contains(selection.anchorNode)||!box.contains(selection.focusNode)){
    return {value,start:value.length,end:value.length};
  }
  const range=selection.getRangeAt(0),prefix=document.createRange();
  prefix.selectNodeContents(box);
  prefix.setEnd(range.startContainer,range.startOffset);
  const start=prefix.toString().length;
  return {value,start,end:start+range.toString().length};
}
export function placeCursor(box:PromptBox,offset:number){
  if(box instanceof HTMLTextAreaElement){box.setSelectionRange(offset,offset);return;}
  const walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT);
  let node=walker.nextNode();
  const range=document.createRange();
  range.selectNodeContents(box);
  range.collapse(false);
  while(node){
    const length=node.textContent?.length||0;
    if(offset<=length){
      const chip=node.parentElement?.closest('[data-mention]');
      if(chip){
        if(offset===0)range.setStartBefore(chip);
        else range.setStartAfter(chip);
      }else range.setStart(node,offset);
      range.collapse(true);
      break;
    }
    offset-=length;
    node=walker.nextNode();
  }
  const selection=window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  const rect=range.getBoundingClientRect(),panel=box.getBoundingClientRect();
  if(rect.height&&rect.bottom>panel.bottom-6)box.scrollTop+=rect.bottom-panel.bottom+6;
  if(rect.height&&rect.top<panel.top+6)box.scrollTop+=rect.top-panel.top-6;
}

function paint(box:HTMLDivElement,value:string,names:string[],files:EditorFile[]){
  const body=document.createDocumentFragment();
  // Format only recognised headings. No pasted or model-generated HTML is executed.
  const pattern=new RegExp(editorTag.source+'|^- (?=\\S)|^[^@＠#*\\n：]{2,12}：$|^#{1,4} [^@＠\\n]+$|^\\*\\*\\[镜头[^@＠\\n]+\\]\\*\\*$','gmu');
  let start=0;
  for(const match of value.matchAll(pattern)){
    const tag=match[0],idx=names.indexOf(canonicalTag(tag));
    if(/^[@＠]/u.test(tag)&&idx<0)continue;
    body.append(value.slice(start,match.index));
    const token=document.createElement('span');
    if(idx>=0){
      const file=files[idx];
      token.dataset.mention=tag;
      token.contentEditable='false';
      token.title=tag+' · '+file.name;
      token.setAttribute('role','button');
      token.setAttribute('aria-label','预览 '+tag);
      token.setAttribute('aria-haspopup','dialog');
      token.tabIndex=0;
      if(file.type.startsWith('image/')){
        const thumb=document.createElement('img');
        thumb.src=file.url;
        thumb.alt='';
        thumb.draggable=false;
        token.append(thumb);
      }else token.dataset.kind=file.type.startsWith('audio/')?'audio':'video';
      const prefix=document.createElement('span');
      prefix.className='ca-edit-prefix';
      prefix.textContent=tag[0];
      token.append(prefix,tag.slice(1));
      start=match.index+tag.length;
    }else{
      const markerLength=tag.startsWith('**')?2:tag.startsWith('#')?tag.indexOf(' ')+1:0;
      token.className=tag==='- '?'ca-edit-bullet':'ca-edit-heading';
      const marker=document.createElement('span');
      marker.textContent=tag.slice(0,markerLength);
      token.append(marker);
      if(tag.startsWith('**'))token.append(tag.slice(2,-2),marker.cloneNode(true));
      else token.append(tag.slice(markerLength));
      start=match.index+tag.length;
    }
    body.append(token);
  }
  body.append(value.slice(start));
  box.replaceChildren(body);
}

export function ScriptEditor({value,onChange,files,names,limit=12000,onNotice,onMention}:{value:string;onChange:(value:string)=>void;files:EditorFile[];names:string[];limit?:number;onNotice?:(message:string)=>void;onMention?:()=>void}){
  const root=useRef<HTMLDivElement>(null),ime=useRef(false),lastSignature=useRef('');
  const tagged=useMemo(()=>files.map((f,i)=>({id:f.id,tag:names[i]})),[files,names]);
  const history=useRef(scriptHistory(value,tagged));
  const [preview,setPreview]=useState('');
  const previewIndex=files.findIndex(f=>f.id===preview);
  const previewToken=(target:EventTarget|null)=>{
    const node=target instanceof Element?target.closest<HTMLElement>('[data-mention]'):null;
    const index=names.indexOf(canonicalTag(node?.dataset.mention||''));
    if(!node||!files[index])return false;
    node.focus({preventScroll:true});
    setPreview(files[index].id);
    return true;
  };
  const nextCaret=useRef<number|null>(null);
  const binding=JSON.stringify(files.map((file,i)=>[file.url,file.name,names[i]]));
  useLayoutEffect(()=>{
    const box=root.current;
    if(!box||ime.current)return;
    history.current=syncScriptHistory(history.current,value,tagged);
    const tags=[...value.matchAll(editorTag)].map(m=>m[0]).filter(tag=>names.includes(canonicalTag(tag)));
    const structure=value.match(/^- (?=\S)|^[^@＠#*\n：]{2,12}：$|^#{1,4} |^\*\*\[镜头/gmu);
    const signature=binding+JSON.stringify([tags,structure]);
    const chips=box.querySelectorAll<HTMLElement>('[data-mention]');
    const intact=chips.length===tags.length&&Array.from(chips).every((node,i)=>node.textContent===tags[i]&&node.dataset.mention===tags[i]);
    if(intact&&box.textContent===value&&signature===lastSignature.current)return;
    const cursor=nextCaret.current??(document.activeElement===box?readPromptBox(box).end:null);
    nextCaret.current=null;
    const scroll=box.scrollTop;
    paint(box,value,names,files);
    box.scrollTop=scroll;
    if(cursor!==null)placeCursor(box,Math.min(value.length,cursor));
    lastSignature.current=signature;
  },[value,binding,files,names,tagged]);
  function input(event:FormEvent<HTMLDivElement>){
    if(ime.current)return;
    const box=event.currentTarget;
    let next=box.textContent||'';
    if(next.length>limit){
      const end=readPromptBox(box).end;
      const pos=Math.max(0,end-(next.length-limit));
      next=next.slice(0,pos)+next.slice(end);
      paint(box,next,names,files);
      placeCursor(box,pos);
    }
    onChange(next);
  }
  return <><div className="ca-rich-script" ref={root} role="textbox" aria-label="视频创作要求" aria-multiline="true"
    contentEditable="plaintext-only" spellCheck={false} suppressContentEditableWarning onInput={input}
    onPaste={e=>{
      if(e.clipboardData.files.length)return;
      const plain=e.clipboardData.getData('text/plain');
      if(!plain)return;
      const box=e.currentTarget,{start,end}=readPromptBox(box);
      const next=scriptInsertion(value,start,end,plain,limit);
      if(!next){e.preventDefault();onNotice?.('粘贴后将超过 '+limit+' 字，已保留原稿。请缩短后再粘贴。');return;}
      // Ordinary single-line input continues through the native @ picker.
      if(!/[\r\n]/u.test(plain))return;
      e.preventDefault();
      if(next.text===value){placeCursor(box,next.cursor);return;}
      nextCaret.current=next.cursor;
      onChange(next.text);
      if(/[@＠]$/u.test(plain))onMention?.();
    }}
    onClick={e=>{if(window.getSelection()?.isCollapsed!==false)previewToken(e.target);}}
    onKeyDown={e=>{
      if(ime.current||e.nativeEvent.isComposing)return;
      if(e.target!==e.currentTarget&&(e.key==='Enter'||e.key===' ')&&previewToken(e.target)){e.preventDefault();return;}
      const box=e.currentTarget;
      if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
        e.preventDefault();
        const log=history.current,redo=e.shiftKey||e.key.toLowerCase()==='y';
        const previous=(redo?log.future:log.past).pop();
        if(previous===undefined)return;
        (redo?log.past:log.future).push(value);
        log.last=previous;
        let i=0;
        while(i<value.length&&i<previous.length&&value[i]===previous[i])i++;
        nextCaret.current=Math.min(previous.length,i+Math.max(0,previous.length-value.length));
        onChange(previous);
        return;
      }
      // Chromium inserts a second trailing LF as a caret placeholder. Treat
      // one Enter as one stored newline, including at the end of a script.
      if(e.key==='Enter'){
        e.preventDefault();
        const {start,end}=readPromptBox(box);
        if(value.length-(end-start)>=limit)return;
        nextCaret.current=start+1;
        onChange(value.slice(0,start)+'\n'+value.slice(end));
      }
    }}
    onCompositionStart={()=>{ime.current=true;}} onCompositionEnd={e=>{ime.current=false;input(e);}}
    onDrop={e=>{if(!e.dataTransfer.files.length)e.preventDefault();}}/>
    {previewIndex>=0&&<ReferencePreview file={files[previewIndex]} label={names[previewIndex]} close={()=>setPreview('')}/>}
  </>;
}
