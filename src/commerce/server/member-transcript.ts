import type {Conversation} from './jobs';
import type {DirectorConversation, DirectorMessage, DirectorBusinessResult} from './director-conversation-schema';

type ChatMessage = Conversation['messages'][number] & {directorScript?:string};
export type MemberTranscript = Omit<Conversation,'messages'> & {messages:ChatMessage[]};

// A settled director turn may be written only to the director log. Project it
// for reading, without mutating the chat used for the next model request.
export function memberTranscript(
  chat:Conversation,
  load:(id:string)=>DirectorConversation|undefined,
  inspect:(message:DirectorMessage)=>DirectorBusinessResult
):MemberTranscript {
  const answered=new Set(chat.messages.filter(m=>m.role==='assistant').map(m=>m.jobId));
  if(!chat.messages.some(m=>m.jobId&&(m.role==='user'?!answered.has(m.jobId):/^\s*(?:`{3}json\s*)?\{/.test(m.content))))return chat;
  const director=load(chat.id);
  if(!director||director.id!==chat.id)return chat;
  const replies=new Map(director.messages.filter(m=>m.role==='assistant'&&m.outputProtocol).map(m=>[m.jobId,m]));
  const messages:ChatMessage[]=[];
  for(const message of chat.messages){
    const reply=message.jobId?replies.get(message.jobId):undefined;
    if(!reply){messages.push(message);continue;}
    if(message.role==='assistant'){
      const view=inspect({...reply,content:message.content});
      messages.push({...message,content:view.displayText,...(view.state==='ready'&&reply.status==='completed'&&message.content===reply.content?{directorScript:view.sourceContentHash}:{})});
      continue;
    }
    messages.push(message);
    if(answered.has(reply.jobId)||reply.status!=='completed'||!reply.content)continue;
    const view=inspect(reply);
    if(view.state!=='ready'&&view.state!=='needs_input')continue;
    messages.push({id:reply.id,jobId:reply.jobId,role:'assistant',content:view.displayText,
      ...(view.state==='ready'?{directorScript:view.sourceContentHash}:{})});
    answered.add(reply.jobId);
  }
  return {...chat,messages};
}
