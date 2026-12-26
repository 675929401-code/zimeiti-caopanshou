import {remapNamedReferences,type TaggedFile} from '../../shared/director-reference-names';

// Explicitly opened copies can have identical contents. Prefer the clicked ID
// while its contents still match, without reordering the user's history.
export function matchingEditorDraft<T extends {id:string}>(items:readonly T[],selectedId:string,matches:(draft:T)=>boolean){
  const selected=selectedId?items.find(item=>item.id===selectedId):undefined;
  return selected&&matches(selected)?selected:items.find(matches);
}

// In a plain director conversation the script duration is the authored value.
// The video catalog can refresh its suggested route and native clip length
// while the user is typing. Those fields only become authoritative in production.
type DirectorNote={
  kind:string; helperMode?:boolean; director?:string; helperConversationId?:string;
  prompt:string; helperPrompt?:string; scriptLanguage?:string; scriptDuration?:number;
  generateAudio?:boolean; aspectRatio:string; resolution:string;
  materials:ReadonlyArray<{id:string;serverId?:string;slot:string}>;
  creation?:unknown; assistApplication?:unknown; directorApplication?:unknown; scriptSourceJobId?:string;
};
export function isPlainDirectorNote(d:DirectorNote){
  return d.kind==='video'&&!!d.helperMode&&!!d.helperConversationId&&!d.prompt&&
    !d.creation&&!d.assistApplication&&!d.directorApplication&&!d.scriptSourceJobId;
}
export function sameDirectorNote(a:DirectorNote,b:DirectorNote){
  return isPlainDirectorNote(a)&&isPlainDirectorNote(b)&&a.helperConversationId===b.helperConversationId&&
    a.director===b.director&&a.helperPrompt===b.helperPrompt&&a.scriptLanguage===b.scriptLanguage&&
    a.scriptDuration===b.scriptDuration&&a.generateAudio===b.generateAudio&&
    a.aspectRatio===b.aspectRatio&&a.resolution===b.resolution&&a.materials.length===b.materials.length&&
    a.materials.every((f,i)=>f.id===b.materials[i].id&&f.slot===b.materials[i].slot&&
      (f.serverId||f.id)===(b.materials[i].serverId||b.materials[i].id));
}

// Chromium may represent a pasted line as a DIV or BR. Keep line breaks
// in the stored text itself and reject oversized edits without losing a selection.
export function scriptInsertion(value:string,start:number,end:number,clipboard:string,limit:number){
  const plain=clipboard.replace(/\r\n?/g,'\n');
  if(value.length-(end-start)+plain.length>limit)return null;
  return {text:value.slice(0,start)+plain+value.slice(end),cursor:start+plain.length};
}

type TextHistory={past:string[];future:string[];last:string;files:TaggedFile[]};
export function scriptHistory(value:string,files:TaggedFile[]):TextHistory{
  return {past:[],future:[],last:value,files};
}

// Undo operates on words. A file reorder must also move every surviving
// undo/redo entry, or an old number would silently point to a different face.
export function syncScriptHistory(log:TextHistory,value:string,files:TaggedFile[]):TextHistory{
  if(log.files.length!==files.length)return scriptHistory(value,files);
  if(files.some((file,i)=>file.id!==log.files[i].id||file.tag!==log.files[i].tag)){
    const keys=new Set(files.map(f=>f.id));
    if(keys.size!==files.length||log.files.some(f=>!keys.has(f.id)))return scriptHistory(value,files);
    const map=(s:string)=>remapNamedReferences(s,log.files,files);
    if(map(log.last)!==value)return scriptHistory(value,files);
    return {past:log.past.map(map),future:log.future.map(map),last:value,files};
  }
  if(log.last===value)return log;
  return {past:[...log.past.slice(-79),log.last],future:[],last:value,files};
}
