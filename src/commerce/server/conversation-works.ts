import {createHash} from 'node:crypto';
import {get,put,transaction} from './store';
import {readAsset} from './assets';
import {getJobBillingState} from './billing';
import {workLinks} from './conversation-work-index';
import {isMemberConversationId} from '../shared/member-conversation';
import {chatOutputMode} from '../shared/chat-materials';
import {patchShot,scriptAt,type WorkRow,type ShotChange,type ShotEdit} from '../shared/conversation-works';
import type {Conversation,Job} from './jobs';
import type {EditJob} from './media-tools';
import type {HotVideoRemixJob} from './hot-video-remix';
import type {StoredQuote} from './quotes';

const versions='conversation-script-changes';
type History={digest:string;changes:ShotChange[]};
function threadFor(owner:string,id:string){
  if(!isMemberConversationId(id))throw Error('原对话编号无效。');
  const chat=get<Conversation>('conversations',id,owner);
  if(!chat)throw Error('原对话不存在或当前账号无权查看。');
  return chat;
}
function original(owner:string,chat:Conversation,id:string){
  const job=get<Job>('jobs',id,owner);
  if(!job||job.input.kind!=='agent'||job.input.purpose!=='agent'||job.input.conversationId!==chat.id||
     chatOutputMode(job.input.prompt)!=='script')return;
  const request=chat.messages.find(m=>m.jobId===id&&m.role==='user');
  if(!request)return;
  const reply=chat.messages.find(m=>m.jobId===id&&m.role==='assistant');
  if(job.status!=='succeeded'||!reply?.content.trim()||reply.content!==job.text)return {job};
  const digest=createHash('sha256').update(reply.content).digest('hex');
  const previous=get<History>(versions,owner+':'+job.id,owner);
  if(previous&&previous.digest!==digest)throw Error('原稿与存档不一致，请先核对对应任务。');
  return {job,script:{original:reply.content,referenceIds:request.assetIds||[],digest,changes:previous?.changes||[]}};
}
function outputs(owner:string,ids:string[],ready:boolean){
  const files=ready?ids.flatMap(id=>{
    const asset=readAsset(id,owner);
    return asset?[{id:asset.id,name:asset.name,type:asset.type}]:[];
  }):[];
  return {files,missing:ready&&(!ids.length||files.length!==ids.length)};
}
function receipt(job:Job){
  const bill=getJobBillingState(job)??job.billing;
  const quoteId=job.configurationSnapshot?.quoteId;
  const taskId=quoteId?get<StoredQuote>('commerce-quotes',quoteId,job.owner)?.checkout?.request?.taskId:undefined;
  return {id:job.id,createdAt:job.createdAt,model:job.model.displayName,status:job.status,
    quoteId,taskId,billing:bill?.status||'unknown',amount:bill?.amount};
}
export function conversationWorks(owner:string,thread:string){
  const chat=threadFor(owner,thread);
  const rows:WorkRow[]=[];
  for(const id of new Set(chat.messages.filter(m=>m.role==='user').map(m=>m.jobId))){
    if(!id)continue;
    const item=original(owner,chat,id);
    if(item)rows.push({...receipt(item.job),kind:'script',files:[],script:item.script,missing:item.job.status==='succeeded'&&!item.script});
  }
  for(const {kind,jobId,taskId} of workLinks(owner,thread)){
    if(kind==='generated'){
      const job=get<Job>('jobs',jobId,owner);
      if(!job||!['video','image'].includes(job.input.kind))continue;
      rows.push({...receipt(job),kind:job.input.kind==='video'?'video':'image',taskId,
        ...outputs(owner,job.assetIds,job.status==='succeeded')});
    }else{
      const job=kind==='mix'?get<HotVideoRemixJob>('hot-video-remix-jobs',jobId,owner):get<EditJob>('media-edits',jobId,owner);
      if(!job||('removedFromHistoryAt' in job&&job.removedFromHistoryAt))continue;
      const mix='quoteId' in job;
      const output=mix?job.resultAssetId:job.assetId;
      rows.push({id:job.id,kind,taskId,quoteId:mix?job.quoteId:undefined,createdAt:job.createdAt,status:job.status,
        model:mix?'原片混剪':job.input.replacementId?'片段修改':'原片切片',billing:'local',
        ...outputs(owner,output?[output]:[],job.status==='succeeded')});
    }
  }
  return rows.sort((a,b)=>b.createdAt-a.createdAt);
}

export function saveShot(owner:string,edit:ShotEdit){
  if(!isMemberConversationId(edit?.jobId)||!isMemberConversationId(edit?.change?.id))throw Error('请选择一份原稿。');
  return transaction(()=>{
    const item=original(owner,threadFor(owner,edit.thread),edit.jobId);
    if(!item?.script||item.script.digest!==edit.digest)throw Error('请重新打开本账号的原稿。');
    const {changes,digest}=item.script;
    const {id,index,value}=edit.change;
    const position=changes.findIndex(v=>v.id===id);
    if(position>=0){
      const saved=changes[position];
      if(saved.index!==index||saved.value!==value||edit.parent!==(changes[position-1]?.id||'original'))
        throw Error('本次保存编号已使用，请刷新。');
      return saved;
    }
    if(edit.parent!==(changes.at(-1)?.id||'original'))throw Error('另一窗口已另存新版，请复制当前修改，再刷新核对。');
    if(changes.length>=100)throw Error('此稿已有 100 次修改，请下载后新开对话。');
    patchShot(scriptAt(item.script),index,value);
    const change={id,index,value,at:Date.now()};
    put(versions,owner+':'+edit.jobId,owner,{digest,changes:[...changes,change]});
    return change;
  });
}
