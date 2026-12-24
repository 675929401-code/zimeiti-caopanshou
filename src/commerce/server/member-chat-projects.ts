import {forgetWorkLinks} from './conversation-work-index';
import {randomUUID} from 'node:crypto';
import {get,put,remove,transaction} from './store';
import type {Conversation} from './jobs';
import {isMemberConversationId,type MemberChatProject} from '../shared/member-conversation';

const bucket='member-chat-projects';
export function chatProjects(owner:string){
  return get<MemberChatProject[]>(bucket,owner,owner)??[];
}
function detach(projects:MemberChatProject[],id:string){
  for(const item of projects)item.threads=item.threads.filter(t=>t!==id);
}
export function deleteMemberConversation(owner:string,id:unknown){
  if(!isMemberConversationId(id))throw Error('请选择已有会话');
  transaction(()=>{
    const projects=chatProjects(owner);
    detach(projects,id);
    put(bucket,owner,owner,projects);
    if(get('conversations',id,owner))forgetWorkLinks(owner,id);
    remove('conversations',id,owner);
  });
}

type Input={action?:unknown;id?:unknown;name?:unknown;thread?:unknown;previous?:unknown;requestId?:unknown};
export function changeChatProject(owner:string,input:Input){
  return transaction(()=>{
    const {action,id,thread}=input;
    const projects=chatProjects(owner);
    const project=projects.find(p=>p.id===id);
    let opened:string|undefined;
    if(action==='create'||action==='rename'){
      const name=typeof input.name==='string'?input.name.trim():'';
      if(!name||name.length>60)throw Error('请填写 1–60 个字的项目名称');
      if(!isMemberConversationId(id))throw Error('项目编号无效');
      if(projects.some(p=>p.id!==id&&p.name===name))throw Error('已有同名项目，请换一个名称');
      if(action==='create'){
        if(project&&project.name!==name)throw Error('项目已更新，请刷新后重试');
        if(!project)projects.unshift({id,name,threads:[]});
      }else{
        if(!project)throw Error('项目不存在');
        project.name=name;
      }
    }else if(action==='move'){
      if(!isMemberConversationId(thread)||!get<Conversation>('conversations',thread,owner))throw Error('找不到这条会话');
      if(!project&&id!==null)throw Error('项目不存在');
      const old=projects.find(p=>p.threads.includes(thread))?.id??null;
      if(old!==id){
        if(old!==input.previous)throw Error('会话已移动，请刷新后重试');
        detach(projects,thread);
        project?.threads.unshift(thread);
      }
    }else if(action==='delete'){
      if(project)projects.splice(projects.indexOf(project),1);
    }else if(action==='new-thread'){
      if(!project||!isMemberConversationId(input.requestId))throw Error('请选择已有项目');
      const request=owner+'/'+input.requestId;
      const previous=get<{projectId:string;threadId:string}>('chat-project-requests',request,owner);
      if(previous){
        if(project.id!==previous.projectId||!project.threads.includes(previous.threadId))throw Error('会话已移动或删除');
        opened=previous.threadId;
      }else{
        opened=randomUUID();
        const now=Date.now();
        const conversation:Conversation={id:opened,title:project.name+' · '+(project.threads.length+1),messages:[],createdAt:now,updatedAt:now};
        put('conversations',opened,owner,conversation);
        project.threads.unshift(opened);
        put('chat-project-requests',request,owner,{projectId:project.id,threadId:opened});
      }
    }else throw Error('项目操作无效');
    put(bucket,owner,owner,projects);
    return {projects,opened};
  });
}
