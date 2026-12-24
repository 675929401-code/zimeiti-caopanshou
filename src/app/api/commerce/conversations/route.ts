import {visibleThreads} from '../../../../commerce/server/recent-history';
import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {chatProjects,changeChatProject,deleteMemberConversation} from '../../../../commerce/server/member-chat-projects';
import {get,list,put} from '../../../../commerce/server/store';
import type {Conversation} from '../../../../commerce/server/jobs';
import type {DirectorConversation} from '../../../../commerce/server/director-conversation-schema';
import {memberTranscript} from '../../../../commerce/server/member-transcript';
import {inspectDirectorMessage} from '../../../../commerce/server/director-turn-claim';
import {json,errorResponse} from '../../../../commerce/server/http';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request){
  try{
    const owner=requireIdentity(request).id;
    const projects=chatProjects(owner);
    const conversations=visibleThreads(owner,list<Conversation>('conversations',owner),new Set(projects.flatMap(p=>p.threads))).map(item=>memberTranscript(item,id=>get<DirectorConversation>('director-conversations',id,owner),inspectDirectorMessage));
    return json({conversations,projects});
  }catch(e){return errorResponse(e);}
}
export async function POST(request:Request){
  try{
    sameOrigin(request);
    const owner=requireIdentity(request).id;
    return json(changeChatProject(owner,await request.json()));
  }catch(e){return errorResponse(e);}
}
export async function DELETE(request:Request){try{sameOrigin(request);const user=requireIdentity(request);const {id}=await request.json();deleteMemberConversation(user.id,id);return json({ok:true});}catch(e){return errorResponse(e);}}
export async function PATCH(request:Request){
  try{
    sameOrigin(request);const user=requireIdentity(request);
    const {id,title}=await request.json();
    const next=String(title||'').trim();
    if(!next||next.length>60)return json({error:'会话名称需为 1-60 个字符'},400);
    const chat=get<Conversation>('conversations',String(id||''),user.id);
    if(!chat)return json({error:'会话不存在'},404);
    put('conversations',chat.id,user.id,{...chat,title:next});
    return json({ok:true});
  }catch(e){return errorResponse(e);}
}
