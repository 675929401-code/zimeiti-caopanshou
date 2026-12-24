import {get,put,remove} from './store';
import type {Conversation} from './jobs';
import type {EditBrief} from './edit-briefs';
import {isMemberConversationId} from '../shared/member-conversation';

export type WorkLink={kind:'generated'|'clip'|'mix';jobId:string;taskId:string};
const bucket='conversation-work-links';
const key=(owner:string,thread:string)=>owner+':'+thread;
export function workLinks(owner:string,thread:string){
  return get<WorkLink[]>(bucket,key(owner,thread),owner)??[];
}
export function forgetWorkLinks(owner:string,thread:string){
  const id=key(owner,thread);
  put('closed-work-threads',id,owner,true);
  remove(bucket,id,owner);
  for(const message of get<Conversation>('conversations',thread,owner)?.messages||[]){
    if(message.jobId)remove('conversation-script-changes',key(owner,message.jobId),owner);
  }
}

// Called inside the same transaction that first stores the task. No prompt or
// fabricated assistant reply is added to the model's message history.
export function linkWork(owner:string,thread:string,link:WorkLink,title:string){
  if(!isMemberConversationId(thread)||get('closed-work-threads',key(owner,thread),owner))
    throw Error('原对话已不可用，请新建对话后再制作。');
  const now=Date.now();
  const chat=get<Conversation>('conversations',thread,owner)||
    {id:thread,title:title.trim().slice(0,32)||'视频创作',createdAt:now,messages:[]};
  put('conversations',thread,owner,{...chat,updatedAt:now,hasWorks:true});
  if(!get('conversations',thread,owner))throw Error('原对话已不可用，请重新打开。');
  const links=workLinks(owner,thread);
  if(!links.some(v=>v.jobId===link.jobId))put(bucket,key(owner,thread),owner,[...links,link]);
}

export function editOrigin(owner:string,id:string|undefined,kind:EditBrief['kind'],sources:string[]){
  if(id===undefined)return;
  const draft=isMemberConversationId(id)&&get<EditBrief>('commerce-edit-briefs',key(owner,id),owner);
  if(!draft||!draft.thread||draft.kind!==kind||!draft.sources.length||
    !draft.sources.every(s=>sources.includes(s)))throw Error('原剪辑草稿或素材已变化，请回原对话核对。');
  return draft;
}
export function linkEdit(owner:string,id:string|undefined,kind:EditBrief['kind'],sources:string[],jobId:string){
  const draft=editOrigin(owner,id,kind,sources);
  if(draft?.thread)linkWork(owner,draft.thread,{kind:kind==='mix'?'mix':'clip',jobId,taskId:draft.id},draft.note||'原片剪辑');
}
