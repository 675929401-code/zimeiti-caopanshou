// Same identifiers as the existing local Agent chat API. Links contain no user or session data.
export type MemberChatProject={id:string;name:string;threads:string[]};
export function isMemberConversationId(value:unknown):value is string{
  return typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}

export function memberChatPath(pathname:string,search:URLSearchParams){
  const [,route,thread,...extra]=pathname.split('/');
  if(route!=='agent-cloud'&&route!=='agent-chat')return;
  if(extra.length||thread&&!isMemberConversationId(thread))return;
  const params=new URLSearchParams(search);
  if(thread)params.set('conversation',thread);
  if(params.has('conversation')&&!isMemberConversationId(params.get('conversation')))params.delete('conversation');
  return '/agent-chat'+(params.size?'?'+params.toString():'');
}
