import {bindDirectorPositions, referenceMentions, referenceNames} from '../shared/director-reference-names';
import type {DirectorReference, DirectorScript} from './director-conversation-schema';

export type DirectorMediaView = {id:string; slot:string; type:string; views:number};
type Message = {role:string; content:unknown};

// Keep the original file index, even if audio consumes no visual part or one
// video expands into multiple frames. The label travels beside its own bytes.
export function bindDirectorImages(
  messages:Message[], references:DirectorReference[], media:DirectorMediaView[],
  snapshot?:readonly {id:string; slot:string}[],
){
  const last=messages.at(-1);
  const mismatch=()=>{throw Error('编导附件与本轮素材顺序不一致，未提交。请重新选择素材。');};
  if(!last||last.role!=='user'||references.length!==media.length||
    (snapshot&&snapshot.length!==media.length))return mismatch();
  const labels=referenceNames(references);
  const parts=Array.isArray(last.content)?last.content:[{type:'text',text:last.content}];
  if(parts[0]?.type!=='text'||typeof parts[0].text!=='string')return mismatch();
  const content=[parts[0]];
  let cursor=1;
  for(const [index,file] of media.entries()){
    const ref=references[index], frozen=snapshot?.[index];
    if(file.id!==ref.id||file.slot!==ref.slot||file.type!==ref.type||
      (snapshot&&(frozen?.id!==file.id||frozen.slot!==file.slot)))return mismatch();
    const audio=file.type.startsWith('audio/'), video=file.type.startsWith('video/');
    if(!Number.isSafeInteger(file.views)||(audio?file.views!==0:video?file.views<1:
      !file.type.startsWith('image/')||file.views!==1))return mismatch();
    for(let frame=1; frame<=file.views; frame++){
      const part=parts[cursor++];
      if(part?.type!=='image_url'||typeof part.image_url?.url!=='string'||!part.image_url.url.trim())return mismatch();
      const suffix=video?'，第'+frame+'/'+file.views+'帧':'';
      content.push({type:'text',text:'【参考'+(index+1)+' = '+labels[index]+suffix+'】'},part);
    }
  }
  if(cursor!==parts.length)return mismatch();
  if(cursor>1)last.content=content;
}

// Check explicit bindings only. Guessing a name from the order of characters
// would turn the first person mentioned into the first uploaded face.
export function assertDirectorScriptBindings(script:DirectorScript,references:DirectorReference[],brief:string){
  const labels=referenceNames(references);
  const mentions=(line:string)=>Array.from(referenceMentions(bindDirectorPositions(line,labels)),m=>m.tag);
  const conflict=()=>{throw Error('编导回复中的人物与角色编号不一致，请保留原素材重新生成。');};
  const actors=new Map<string,string>();
  for(const person of script.characters||[]){
    const name=person.id.trim();
    if(name.length<2||name.length>40||name.includes('@')||/^角色\d+$/u.test(name))continue;
    const assigned=new Set<string>();
    for(const m of referenceMentions(brief)){
      if(!m.tag.startsWith('@角色'))continue;
      const following=brief.slice(m.end).trimStart();
      const before=brief.slice(0,m.index).trimEnd().replace(/[（(]$/u,'').trimEnd();
      if((following.startsWith(name)&&/^(?:是|为|饰演|扮演|[，。；、,;：:\s]|$)/u.test(following.slice(name.length)))||
        (before.endsWith(name)&&/(?:^|[，。；、,;：:\s])$/u.test(before.slice(0,-name.length))))assigned.add(m.tag);
    }
    const ids=new Set(mentions(person.identity).filter(t=>t.startsWith('@角色')));
    if(assigned.size===1&&ids.size===1&&!ids.has([...assigned][0]))conflict();
    const label=assigned.size===1?[...assigned][0]:ids.size===1?[...ids][0]:undefined;
    if(label){
      if(actors.has(name)&&actors.get(name)!==label)conflict();
      actors.set(name,label);
    }
  }
  for(const material of script.materials){
    const own=labels[material.referenceNumber-1];
    const observation=bindDirectorPositions(material.observation,labels).trim();
    const first=observation.match(/^[@＠](角色|图片|声音|视频)(\d+)(?=\s|[：:，,]|$)/u);
    if(first&&'@'+first[1]+first[2]!==own)throw Error('素材观察与参考编号不一致，请保留原素材重新生成。');
    if(own?.startsWith('@角色')){
      const name=observation.split(/[：:]/u,1)[0].trim();
      if(actors.has(name)&&actors.get(name)!==own)conflict();
    }
  }
  for(const shot of script.shots){
    const used=new Set(shot.referenceNumbers.map(n=>labels[n-1]));
    const text=bindDirectorPositions([shot.visual,shot.camera,shot.speech,shot.ambient,shot.foley,shot.music].join('\n'),labels);
    for(const m of referenceMentions(text)){
      if(!used.has(m.tag))throw Error('分镜正文与本镜素材清单不一致，请保留原素材重新生成。');
      if(!m.tag.startsWith('@角色'))continue;
      const left=text.slice(0,m.index).trimEnd().replace(/[（(]$/u,'').trimEnd();
      const matches=[...actors].filter(([name])=>left.endsWith(name));
      if(matches.length===1&&matches[0][1]!==m.tag)conflict();
    }
  }
}
