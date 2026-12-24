import type {DirectorApplication} from '../server/director-conversation-schema';
import {sceneCharacterSlot} from './director-scenarios';

// The chosen director identifies the conversation. The mode only changes
// which editor is visible. Never synthesize an application or send on exit.
export type VideoEditorMode='director'|'direct';

export function isVideoEditorMode(mode:string):mode is VideoEditorMode{
  return mode==='director'||mode==='direct';
}

export function videoEditorRoute(current:string,mode:VideoEditorMode){
  const url=new URL(current,'http://localhost');
  url.searchParams.set('mode',mode);
  return url.pathname+url.search+url.hash;
}

export function videoRouteState(search:URLSearchParams){
  const direct=search.get('mode')==='direct'||search.size===0;
  return {direct,resetDirector:direct&&!search.get('scene')};
}

// A generic editor can recover text, but another director cannot own the old thread.
export function directorThreadFor(previous:string,next:string,thread?:string){
  return previous===next&&thread?thread:crypto.randomUUID();
}

// Duration belongs to the whole video, including automatic multi-clip plans.
// An applied script keeps the timing it was authored with.
export function directorEntrySeconds(video:number,script:number,bound:boolean,range:{min:number;max:number}){
  if(bound)return script;
  return Math.min(range.max,Math.max(range.min,Math.round(video)));
}

// Only an explicit brief may populate chat. Direct video text stays in its own editor.
export function resumeDirectorText(chat:string,brief?:string|null){
  return brief??chat;
}

// A script can project one source image into the actor slot and another
// into the product slot. Only an unchanged source can recover its video slot.
export function applicationVideoSlots<T extends {slot:string;id:string;serverId?:string}>(
  current:T[],application:DirectorApplication,actorSlot?:string
){
  return current.map((item,index)=>{
    const source=application.sourceReferences[index],video=application.references[index];
    if(!source||!video||source.id!==(item.serverId||item.id)||source.id!==video.id)return item;
    const slot=source.sceneRole==='character'?(actorSlot||sceneCharacterSlot):source.slot;
    return item.slot===slot?{...item,slot:video.slot}:item;
  });
}
