import type { getSupabaseClient } from '@/storage/database/supabase-client';
import { conversationSource, REVIEW_AGENT, SOURCE_TAG } from '@/lib/business-ip/creator';
import { messageText } from '@/lib/business-ip/guard';
import { CONVERSATION_CONTENT_RETENTION_DAYS } from '@/lib/media-retention-policy';
import { creatorAdvice } from './creator-advice';

type Turn={role:string;content:unknown};
type Source={role:string;content:string;agent_id:string;id:string;user_id:string;conversation_id:string;created_at:string};
export function validSelection(x: Source|null,uid:string,cid:string,mid:string,cutoff:string){
  return !!x && x.user_id===uid && x.conversation_id===cid && x.id===mid && x.role==='assistant' &&
    Date.parse(x.created_at)>Date.parse(cutoff) && typeof x.content==='string' && x.content.trim().length>0 &&
    x.content.length<=24000 && !/^(发送失败|请求失败)|\[已终止\]|\[已停止接收|输出中断|网络中断/.test(x.content);
}
export async function prepareCreatorTurn(client:ReturnType<typeof getSupabaseClient>,id:string,uid:string|undefined,cid:unknown,history:Turn[]){
  const user=history.findLast(m=>m.role==='user');
  const text=messageText(user?.content);
  const tag=text.match(SOURCE_TAG);
  const recent=history.filter(m=>m.role==='user').slice(-4).map(m=>messageText(m.content).slice(-1800)).join('\n');
  if(!tag)return {advice:creatorAdvice(id,id===REVIEW_AGENT?text:recent),history};
  if(!uid||typeof cid!=='string'||!cid||!user||typeof user.content!=='string')return null;
  const cutoff=new Date(Date.now()-CONVERSATION_CONTENT_RETENTION_DAYS*86400000).toISOString();
  const {data,error}=await client.from('conversation_messages').select('id,user_id,conversation_id,role,agent_id,content,created_at')
    .eq('id',tag[1]).eq('user_id',uid).eq('conversation_id',cid).eq('role','assistant').gt('created_at',cutoff).maybeSingle();
  const source=data as Source|null;
  if(error||!source||!validSelection(source,uid,cid,tag[1],cutoff))return null;
  const request=text.slice(tag[0].length);
  // Only the chosen, owned version goes to this generation. Keep the durable history untouched.
  return {advice:creatorAdvice(id,id===REVIEW_AGENT?request:source.content.slice(0,1800)+'\n'+request),history:[
    {role:'user',content:conversationSource(source.content,request)}
  ]};
}
