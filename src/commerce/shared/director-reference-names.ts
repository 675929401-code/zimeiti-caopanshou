/** The model uses the immutable order of all files. People see a separate sequence per kind. */
export type NamedReference = {
  id?: string; slot?: string; type?: string; name?: string; sceneRole?: string;
};
export function referenceKind(ref:NamedReference,actorSlot?:string){
  if(ref.sceneRole==='character'||ref.slot==='character'||ref.slot==='scene-character'||(actorSlot&&ref.slot===actorSlot))return '角色';
  if(ref.type?.startsWith('audio/')||(!ref.type&&/\.(mp3|wav|m4a|aac|flac)$/i.test(ref.name||'')))return '声音';
  if(ref.type?.startsWith('video/')||(!ref.type&&/\.(mp4|mov|webm|mkv)$/i.test(ref.name||'')))return '视频';
  return '图片';
}
export function referenceNames(refs:readonly NamedReference[],actorSlot?:string){
  const counts={角色:0,图片:0,声音:0,视频:0};
  return refs.map(ref=>{
    const kind=referenceKind(ref,actorSlot);
    return '@'+kind+(++counts[kind]);
  });
}
export const directorTagPattern=/@(角色|图片|声音|视频)([0-9]+)/gu;
// Accept the same participant labels when typed in plain Chinese. Avoid treating
// quantities such as "图片1张" or existing unresolved placeholders as a binding.
// An explicit mention takes precedence even in "@角色2人物造型". For
// unmarked prose keep the quantity guard, e.g. "图片1张" and "视频3秒".
// The alternate label @音频 is common in pasted editor text. Bare 音频1
// can also be a count, so accept that spelling only with an explicit @.
// Only explicit mentions allow horizontal spacing. Do not bind a number on
// another line, or turn an unmarked quantity such as “图片 1 张” into a file.
const explicitPrefix=String.raw`[@＠][^\S\r\n]*`;
const numberedTag=String.raw`(角色|图片|声音|视频|音频)[^\S\r\n]*([0-9０-９]+)`;
const explicitTag=new RegExp(explicitPrefix+numberedTag,'gu');
const typedTag=new RegExp(String.raw`(?<![@＠]|待补引用：)(?:`+explicitPrefix+String.raw`|(?=(?:角色|图片|声音|视频)[0-9]+(?![0-9张名条个秒分人]|[sS]\b)))`+numberedTag,'gu');
const canonicalKind=(kind:string)=>kind==='音频'?'声音':kind;
const canonicalTag=(_raw:string,kind:string,number:string)=>'@'+canonicalKind(kind)+number.normalize('NFKC');
export function normalizeExplicitReferences(text:string){
  return text.replace(explicitTag,canonicalTag);
}
// Highlight the exact text range the sender accepts, including Chinese @ and
// natural labels. Keep the original text intact for unknown or unbound files.
export function* referenceMentions(text:string){
  for(const match of text.matchAll(typedTag)){
    yield {index:match.index,end:match.index+match[0].length,tag:canonicalTag(match[0],match[1],match[2])};
  }
}
export function unmentionedReferences(text:string,refs:readonly NamedReference[]){
  const used=new Set(Array.from(referenceMentions(text),mention=>mention.tag));
  return referenceNames(refs).filter(tag=>!used.has(tag));
}
export function normalizeReferenceText(text:string){
  return text.replace(typedTag,canonicalTag);
}
// The structured director sometimes uses the global file position in prose,
// e.g. 参考4 for the first product after three portraits. Resolve against the
// original attachment list, before editing or converting to provider arrays.
export const directorPositionPattern=/参考([1-9]\d*)(?:至([1-9]\d*))?(?![\d至]|[.．]\d|[年月日秒分时张人个位组幅页元件款条倍折帧度块米套次集章%％]|[sS]\b|[-–—~～]\d)/gu;
export function bindDirectorPositions(text:string,labels:readonly string[]){
  if(!labels.length||!text.includes('参考'))return text;
  return text.replace(directorPositionPattern,
    (full,start:string,end?:string)=>{
      const a=Number(start),b=end?Number(end):a;
      if(a>b||b>labels.length)return full;
      return labels.slice(a-1,b).join('、');
    });
}
export function resolveAppliedPositions(text:string,labels:readonly string[]){
  return text.includes('## 素材与职责')&&text.includes('## 镜头 / 时间轴')?bindDirectorPositions(text,labels):text;
}
export function referenceProblem(text:string,names:readonly string[]){
  if(text.includes('【待补引用：'))return '有引用被移除，请点对应素材补回，或删去待补标记。';
  for(const match of normalizeReferenceText(text).matchAll(directorTagPattern)){
    if(!names.includes(match[0]))return '找不到 '+match[0]+'，请添加对应素材或修改编号。';
  }
  return '';
}
// Rewriting uses local occurrence IDs, never the file name or a duplicate server asset ID.
export function remapReferenceText<T extends NamedReference & {id:string}>(text:string,before:T[],after:T[],actorSlot?:string){
  const old=referenceNames(before,actorSlot),next=referenceNames(after,actorSlot);
  return remapNamedReferences(text,before.map((r,i)=>({id:r.id,tag:old[i]})),after.map((r,i)=>({id:r.id,tag:next[i]})));
}
export type TaggedFile={id:string;tag:string};
export function remapNamedReferences(text:string,before:TaggedFile[],after:TaggedFile[]){
  const old=before.map(r=>r.tag);
  const moved=new Map(after.map(r=>[r.id,r.tag]));
  const missing=new Map<string,string>();
  const used=new Set(Array.from(text.matchAll(/【待补引用：(角色|图片|声音|视频)(\d+)】/gu),m=>m[1]+m[2]));
  return resolveAppliedPositions(text,old).replace(typedTag,(tag:string,kind:string,number:string)=>{
    kind=canonicalKind(kind);
    number=number.normalize('NFKC');
    const i=old.indexOf('@'+kind+number);
    if(i<0)return tag;
    const id=before[i].id,next=moved.get(id);
    if(next)return /^[@＠]/u.test(tag)?next:next.slice(1);
    // Two successive removals of the first actor must never share a repair slot.
    if(!missing.has(id)){
      let index=Number(number);
      while(used.has(kind+index))index++;
      used.add(kind+index);missing.set(id,'【待补引用：'+kind+index+'】');
    }
    return missing.get(id)!;
  });
}
export function missingReference(tag:string){
  const kind=tag.match(/^@(角色|图片|声音|视频)\d+$/u)?.[1];
  return new RegExp('【待补引用：'+(kind||'无')+'\\d+】','u');
}
export function insertReference(text:string,tag:string){
  const missing=missingReference(tag);
  const slot=text.match(missing)?.[0];
  if(slot)return text.replaceAll(slot,tag);
  return text.replace(/[@＠]$/u,'')+tag+' ';
}
// Video providers receive three arrays. Cast portraits and product images
// share the same image array. Translate once, preserving the signed UI text.
export function orderedVideoReferences<T extends {slot?:string}>(refs:readonly T[]){
  return [...refs].sort((a,b)=>Number(a.slot==='last-frame')-Number(b.slot==='last-frame'));
}
export function videoReferencePlan(refs:readonly NamedReference[],text:string){
  const labels=referenceNames(refs);
  const native=Array<string>(refs.length);
  const counts={图片:0,视频:0,音频:0};
  const positions=orderedVideoReferences(refs.map(({slot},i)=>({slot,i})));
  for(const {i} of positions){
    const kind=labels[i].startsWith('@声音')?'音频':labels[i].startsWith('@视频')?'视频':'图片';
    native[i]='@'+kind+(++counts[kind]);
  }
  const visible=labels.filter((_,i)=>refs[i].slot!=='continuation');
  const prompt=normalizeReferenceText(resolveAppliedPositions(text,visible)).replace(directorTagPattern,tag=>native[labels.indexOf(tag)]??tag);
  return {labels,native,prompt};
}
export function directorBindingText(references:readonly NamedReference[]){
  return referenceNames(references).map((name,i)=>name+' = 参考'+(i+1)).join('，');
}
