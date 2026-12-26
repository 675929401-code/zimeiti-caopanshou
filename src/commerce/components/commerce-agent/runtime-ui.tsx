'use client';
import {cashReceiptText} from './cash-receipt-text';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';
import {useJobWalletRefresh} from './use-job-wallet-refresh';
import {videoSecondsLabel} from './video-preflight';
import {useMediaConfirmation,type TransferReview} from './media-confirmation';
import {mayRemoveRecent} from '../../shared/recent-history';
import {ConversationWorks} from './conversation-works';
import {checkoutRequest,recordPending,releasePointer,signalPending,withdrawUnused,type ReceiptPointer} from './checkout-recovery';
import type {CheckoutRequest} from '../../server/checkout-receipt';
import {isMemberChatSkill,memberChatHint} from '@/commerce/shared/member-chat-skills';
import {isDubSkill} from '@/commerce/shared/dubbing';
import {DubbingAction} from '@/features/commerce-studio/dubbing-action';
import {AgentSound,type SoundInput} from '@/features/commerce-studio/agent-sound';
import {TikTokAction} from '@/features/commerce-studio/tiktok-action';
import {SocialVideoAction} from '@/features/commerce-studio/social-video-action';
import {isSocialVideoSkill} from '@/commerce/shared/social-video';
import {RemotionAction} from '@/features/commerce-studio/remotion-action';
import {CaptionAction,TranslatedSubtitles} from '@/features/commerce-studio/caption-action';
import {MemberDocumentAction} from '@/features/commerce-studio/member-document-action';
import {isMemberDocumentSkill} from '@/commerce/shared/member-documents';
import {HtmlReplyDownload} from '@/features/commerce-studio/html-reply-download';
import {PdfPagesAction} from '@/features/commerce-studio/pdf-pages-action';
import {isVideoProductionSkill} from '@/commerce/shared/member-video-production';
import {VideoFileSkill} from '@/features/commerce-studio/video-file-skill';
import {SlidesAction} from '@/features/commerce-studio/slides-action';
import {WechatArticleAction} from '@/features/commerce-studio/wechat-article-action';
import {MarkdownWordAction} from '@/features/commerce-studio/markdown-word-action';
import {AnchoredPanel} from './reference-ui';
import {Mic,Blocks,ChevronRight} from 'lucide-react';
import './member-chat-layout.css';
import {AgentExecution} from './agent-execution';
import {ComposerAddMenu} from '@/features/commerce-studio/composer-add-menu';
import type {MemberSkill, SkillLibrary} from '@/features/commerce-studio/member-skills';
import {CreativeSkillAction,type OpenCreativeSkill} from './creative-skill';
import {useConversationFiles,isDocumentReply,replyFilename,saveReply} from './conversation-files';
import {ScriptContent} from './script-content';
import {conversationLabel} from './reply-presentation';
import {ImageRevision} from './image-revision';
import {ImageResult,PendingImage,type ApplyRegion} from './image-result';
import './creation-results.css';
import {planText} from '../../server/agent-plan-schema';
import './agent-execution.css';
import {useState,useEffect,useCallback,useRef} from 'react';
import {ArrowUp,Plus,Heart,Download,RotateCcw,Trash2,Image as ImageIcon,Video,MessageSquare,PanelLeft,Copy,Play,FolderOpen,Search,LoaderCircle,ExternalLink,SquarePen} from 'lucide-react';
import {ResultShare} from './result-share';
import {ChatProjects,type ThreadActions} from './chat-projects';
import type {MemberChatProject} from '../../shared/member-conversation';
import type {JobInput} from '../../server/jobs';
import type {MemberTranscript as Conversation} from '../../server/member-transcript';
import type {VideoTokenBillingRequest} from '@/lib/video-model-capabilities';
export type UIJob={canReviewImageDelivery?:boolean;configuration?:import('./creation-task').RoleVersions&{quoteId?:string};id:string;input:Omit<JobInput,'modelId'>&{modelId?:string};status:string;createdAt:number;updatedAt:number;model:{id?:string;displayName:string;publicPrice:number};text?:string;error?:string;assetIds:string[];providerTaskId?:string;billing?:{status:string;amount:number;updatedAt:number;balanceAfter?:number;lastError?:string;retryCount?:number};billingError?:string;billingRetries?:number;};
export type UIAsset={partnerId?:string;sha256?:string;collection?:'assets'|'roles';id:string;name:string;type:string;size:number;createdAt:number;source:string;jobId?:string;url:string;};
class VideoScriptRejected extends Error{
 constructor(message:string,readonly quoteId:unknown,readonly requestId:unknown){super(message);}
}
export async function api<T=Record<string,unknown>>(url:string,body?:unknown,method?:string,headers?:Record<string,string>):Promise<T>{
 const requestMethod=method||(body?'POST':'GET'),attempts=requestMethod==='GET'?3:1;
 for(let attempt=0;attempt<attempts;attempt++){
  let response:Response;
  try{response=await fetch(url,{method:requestMethod,...(body?{headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{}),...(headers?{signal:AbortSignal.timeout(45000)}:{}),cache:'no-store'});}
  catch(error){if(attempt+1>=attempts)throw error;await new Promise(resolve=>setTimeout(resolve,attempt===0?350:900));continue;}
  let data:Record<string,unknown>;
  try{data=await response.json();}
  catch(error){if(attempt+1>=attempts)throw error;await new Promise(resolve=>setTimeout(resolve,attempt===0?350:900));continue;}
  if(response.ok)return data as T;
  if(response.status===429&&requestMethod==='GET'&&attempt+1<attempts){
   const seconds=Number(response.headers.get('Retry-After')||data.retryAfter||2);
   await new Promise(resolve=>setTimeout(resolve,(Number.isFinite(seconds)?Math.min(60,Math.max(1,seconds)):2)*1000+200));continue;
  }
  if(response.status>=500&&attempt+1<attempts){await new Promise(resolve=>setTimeout(resolve,attempt===0?350:900));continue;}
  // Only the local confirmation endpoint can attest to a pre-creation refusal.
  // A transport error with the same text must still go through receipt recovery.
  if(requestMethod==='POST'&&url==='/api/commerce/jobs'&&response.status===400&&!response.redirected&&
     response.url===new URL(url,window.location.origin).href&&response.headers.get('content-type')?.split(';')[0]==='application/json'&&
     typeof data?.error==='string'&&Object.keys(data).length===1){
   const limit=/^当前视频模型最多接收 2000 字，保留分镜、素材和声音要求后仍有 ([1-9]\d{3,5}) 字。请缩短脚本后再生成，本次未创建付费任务。$/u.exec(data.error);
   const request=body as {quoteId?:unknown;clientRequestId?:unknown};
   if(limit&&Number(limit[1])>2000&&request?.quoteId&&request.clientRequestId)
    throw new VideoScriptRejected(data.error,request.quoteId,request.clientRequestId);
  }
  throw Error(String(data.error||`请求失败 (${response.status})`));
 }
 throw Error('请求失败');
}
export const statusLabel:Record<string,string>={queued:'排队中',running:'生成中',processing:'生成中',saving:'保存中',succeeded:'已完成',failed:'生成失败',unknown:'待核对',save_failed:'结果待保存'};
export function useRuntime(onNotice:(text:string)=>void,ownerKey:string){
 const {approve,confirmation}=useMediaConfirmation();
 const [ready,setReady]=useState(false),[allJobs,setJobs]=useState<UIJob[]>([]),[conversations,setConversations]=useState<Conversation[]>([]),[assets,setAssets]=useState<UIAsset[]>([]),[sending,setSending]=useState(false);
 type PendingQuote={id:string;sourceBillingSeconds?:number;outputBillingSeconds?:number;checkout?:CheckoutRequest;submissionHold?:string;inputFingerprint:string;model:{id?:string;displayName:string};billingUnit:string;quantity:number;unitPrice:number;payableTotal:number;currency:'CNY';expiresAt:number};
 const [projects,setProjects]=useState<MemberChatProject[]>([]);
 const refreshSequence=useRef(0);const requestKey=useRef<{key:string;fingerprint:string}|null>(null);const submitting=useRef(false);
 const inFlight=useRef(0);
 const refresh=useCallback(async()=>{
  const sequence=++refreshSequence.current;
  inFlight.current++;
  try {
   await Promise.allSettled([
    api<{jobs:UIJob[]}>('/api/commerce/jobs?view=workspace').then(data=>{if(sequence===refreshSequence.current)setJobs(data.jobs);}),
    api<{conversations:Conversation[];projects?:MemberChatProject[]}>('/api/commerce/conversations').then(data=>{
      if(sequence===refreshSequence.current){setConversations(data.conversations);setProjects(data.projects||[]);}
    }),
    api<{assets:UIAsset[]}>('/api/commerce/assets').then(data=>{if(sequence===refreshSequence.current)setAssets(data.assets);}),
   ]);
  } finally {inFlight.current--;}
 },[]);
 // WorkspaceIdentity mounted this account-specific body after validating the member.
 useEffect(()=>{setReady(true);void refresh();return()=>{refreshSequence.current++;};},[refresh]);
 // Only the tab which created a generic job needs live deltas. A director
 // turn has its own stream. Opening more workspaces must not consume one
 // persistent HTTP connection per tab per account job.
 const [localJobId,setLocalJobId]=useState('');
 // Invalidate only for a confirmed local receipt and for its transitions.
 // Fetch the signed-in wallet instead of inferring the balance from a quote.
 const receipt=localJobId?allJobs.find(j=>j.id===localJobId):undefined;
 useJobWalletRefresh(receipt);
 const watchedId=allJobs.find(j=>j.id===localJobId&&j.input.purpose!=='director'&&
   ['queued','running','processing','saving'].includes(j.status))?.id;
 useEffect(()=>{
  if(!ready)return;
  const refreshVisible=()=>{if(!document.hidden&&!inFlight.current)void refresh();};
  const timer=setInterval(refreshVisible,15000);
  document.addEventListener('visibilitychange',refreshVisible);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refreshVisible);};
 },[ready,refresh]);
 useEffect(()=>{
  if(!ready||!watchedId)return;
  let stream:EventSource|undefined;
  const listen=()=>{
   stream?.close();stream=undefined;
   if(document.hidden)return;
   const source=new EventSource('/api/commerce/jobs/events?id='+encodeURIComponent(watchedId));
   stream=source;
   source.addEventListener('job',event=>{
    if(stream!==source)return;
    const value=JSON.parse((event as MessageEvent).data) as UIJob;
    if(value.id!==watchedId)return;
    setJobs(current=>current.map(job=>job.id===value.id&&job.updatedAt<=value.updatedAt?value:job));
    if(['succeeded','failed','save_failed','unknown'].includes(value.status)){
     source.close();stream=undefined;void refresh();
    }
   });
  };
  listen();document.addEventListener('visibilitychange',listen);
  return()=>{document.removeEventListener('visibilitychange',listen);stream?.close();stream=undefined;};
 },[watchedId,ready,refresh]);
 const upload=useCallback(async(file:File)=>{await api('/api/commerce/session');const form=new FormData();form.append('file',file);const response=await fetch('/api/commerce/assets',{method:'POST',body:form});const data=await response.json();if(!response.ok)throw Error(data.error||'素材上传失败');await refresh();setAssets(current=>[data.asset,...current.filter(a=>a.id!==data.asset.id)]);return data.asset as UIAsset;},[refresh]);
 const submit=useCallback(async(input:Omit<JobInput,'requestId'|'modelId'>&{modelId?:string;tokenBilling?:VideoTokenBillingRequest},stillCurrent:()=>boolean=()=>true,creationRevision='',thread?:string,review?:TransferReview)=>{
  if(submitting.current)throw Error('任务正在提交');
  if(!ready)throw Error('主站带货工作台尚未连接');
  const fingerprint=JSON.stringify([creationRevision,input]);
  requestKey.current={key:crypto.randomUUID(),fingerprint};
  const checkout=checkoutRequest(ownerKey,input.kind,creationRevision,requestKey.current.key);
  if(thread)checkout.thread=thread;
  const headers={'x-commerce-owner-key':ownerKey};
  let pending:ReceiptPointer|undefined;
  submitting.current=true;setSending(true);
  try{
   const {quote}=await api<{quote:PendingQuote}>('/api/commerce/quotes',input,'POST',{
    ...headers,'x-commerce-checkout':JSON.stringify(checkout)
   });
   if(quote.checkout?.requestId!==checkout.requestId||quote.checkout.taskId!==checkout.taskId||
     quote.checkout.revision!==checkout.revision||quote.checkout.thread!==checkout.thread||!Number.isFinite(quote.payableTotal)||quote.payableTotal<0||
     quote.currency!=='CNY'||!Number.isFinite(quote.expiresAt)||!quote.inputFingerprint||!quote.id)
    throw Error('无法核实本次任务的报价，请刷新后重新报价。');
   const cancel=(message:string):never=>{
    void withdrawUnused(ownerKey,quote.id,checkout.requestId);
    throw Error(message);
   };
   if(!stillCurrent())cancel('报价期间创作内容已变更，请核对后重新报价。');
   if(quote.submissionHold)cancel(quote.submissionHold);
   if(quote.expiresAt<=Date.now())cancel('报价已过期，请重新报价。');
   // A direct chat send is already the member's submission. Preserve the
   // quoted price, expiry, revision and idempotency checks for every request.
   const conversation=input.kind==='agent'&&(input.purpose==='agent'||input.purpose==='director');
   if(!conversation&&(input.kind!=='agent'||quote.payableTotal>0)){
    const action=input.kind==='image'?'生成图片':input.kind==='video'?'生成视频':input.purpose==='director'?'生成编导方案':'发送对话';
    const seconds=input.kind==='video'&&quote.billingUnit==='output_second'?videoSecondsLabel(quote):'';
    const billing=quote.billingUnit==='token'
      ?`本次最高扣款 ¥${quote.payableTotal.toFixed(2)}\n确认后预留该金额，按实际用量结算，未用额度会释放。`
      :(seconds?seconds+'\n':'')+`本次报价 ¥${quote.payableTotal.toFixed(4)}\n成功交付后按报价从主站现金钱包扣款，生成失败不扣款。`;
    const mediaNotice=input.kind==='video'&&input.references?.length?
      '\n模型将通过可公开访问的链接读取 '+input.references.length+' 份参考素材。确认后会按需上传，请只使用允许公开的素材。':'';
    const confirmed=await approve({title:action,quoteId:quote.id,amount:quote.payableTotal,model:quote.model.displayName,
      billing,notice:mediaNotice,review,expiresAt:quote.expiresAt});
    if(!confirmed)cancel(quote.expiresAt<=Date.now()?'报价已过期，未提交生成任务。':'已取消，未提交生成任务。');
   }
   if(quote.expiresAt<=Date.now())cancel('报价已过期，请重新报价。');
   if(!stillCurrent())cancel('创作内容已变更，已停止提交。请重新报价。');
   pending=recordPending(ownerKey,input.kind,quote.id,checkout);
   const result=await api<{job:UIJob}>('/api/commerce/jobs',{quoteId:quote.id,clientRequestId:requestKey.current.key,inputFingerprint:quote.inputFingerprint},'POST',headers);
   if(!result.job?.id||result.job.configuration?.quoteId!==quote.id||result.job.input.kind!==input.kind)throw Error('任务回执无法核实。');
   releasePointer(ownerKey,pending);pending=undefined;
   setLocalJobId(result.job.id);
   setJobs(current=>[result.job,...current.filter(j=>j.id!==result.job.id)]);
   void refresh();return result.job;
  }catch(error){
   if(pending){
    if(pending.kind==='video'&&error instanceof VideoScriptRejected&&
       error.quoteId===pending.quoteId&&error.requestId===pending.requestId){
     try{releasePointer(ownerKey,pending);}catch{signalPending();}
     throw error;
    }
    signalPending();
    throw Error('提交结果待核对，请查原任务。不会自动再次提交。');
   }
   const message=error instanceof Error?error.message:'';
   if(/重新报价|报价已过期/.test(message))requestKey.current=null;
   throw error;
  }finally{requestKey.current=null;submitting.current=false;setSending(false);}
 },[ready,refresh,ownerKey,approve]);
 async function applyProject(input:Record<string,unknown>){
  const result=await api<{projects:MemberChatProject[];opened?:string}>('/api/commerce/conversations',input);
  setProjects(result.projects);
  await refresh();
  return result;
 }
 async function removeRecent(id:string){
  const result=await api<{removed:string}>('/api/commerce/jobs',{action:'remove-recent',id},'POST',{'x-commerce-owner-key':ownerKey});
  if(result.removed!==id)throw Error('任务记录未删除，请刷新核对');
  setJobs(values=>values.filter(item=>item.id!==id));
  await refresh();
 }
 return {ready,confirmation,jobs:allJobs,conversations,projects,removeRecent,applyProject,assets,sending,refresh,upload,submit,notice:onNotice};
}
export type Runtime=ReturnType<typeof useRuntime>;
function RollingRetake({jobId,segments,onNotice}:{jobId:string;segments:number[];onNotice:(s:string)=>void}){
  const [busy,setBusy]=useState(-1);
  return <div style={{display:'flex',gap:6,flexWrap:'wrap',margin:'8px 0'}}>
    {segments.map((s,i)=><button key={i} disabled={busy>=0} onClick={async()=>{setBusy(i);try{await api('/api/commerce/jobs',{action:'rolling-retake',id:jobId,segment:i});onNotice('第 '+(i+1)+' 段重拍完成，成片已重新拼接');}catch(e){onNotice((e as Error).message);}finally{setBusy(-1);}}}>{busy===i?('重拍第'+(i+1)+'段中…'):('重拍第'+(i+1)+'段')}</button>)}
  </div>;
}
function ImageDeliveryReview({job,runtime,onRetry,onNotice}:{job:UIJob;runtime?:Runtime;onRetry:()=>void;onNotice:(s:string)=>void}){
 const active=useRef(false),[busy,setBusy]=useState(false),[finished,setFinished]=useState(false);
 async function review(){
  if(active.current||finished)return;
  active.current=true;setBusy(true);
  try{
   const {job:result}=await api<{job:UIJob}>('/api/commerce/jobs',{action:'reconcile-billing',id:job.id});
   if(result.id!==job.id)throw Error('核对结果与原任务不一致，请刷新后查看。');
   if(result.status==='failed'&&result.billing?.status==='refunded'){
    setFinished(true);
    try{invalidatePaymentWallet(localStorage.getItem('auth_token')||'');}catch{/* Refresh from the wallet on the next visit. */}
    onNotice('原图已失效，已原路退回 ¥'+result.billing.amount.toFixed(2)+'。');
   }else onNotice(result.status==='failed'?'原图无法交付，退款待核对，请保留原单。':'本次未确认退款，请刷新查看原任务。');
  }catch(error){onNotice(error instanceof Error?error.message:'暂时无法核对交付，请稍后重试。');}
  finally{
   try{await runtime?.refresh();}catch{/* Preserve the original receipt message. */}
   active.current=false;setBusy(false);
  }
 }
 if(finished)return <p role="status">原单已退款</p>;
 return <><button type="button" disabled={busy} onClick={onRetry}>重试保存原结果</button>
  <button type="button" disabled={busy} onClick={()=>void review()}>{busy?'正在核对交付…':'核对交付与退款'}</button></>;
}
export function TaskPreview({assets,runtime,onRegion,job,onReuse,onRetry,favorite,onFavorite,onNotice,onImageToVideo}:{assets?:UIAsset[];runtime?:Runtime;onRegion?:ApplyRegion;onImageToVideo?:(id:string)=>void;onNotice:(s:string)=>void;favorite?:boolean;onFavorite?:()=>void;job?:UIJob;onReuse:(job:UIJob)=>void;onRetry:()=>void}){
 const receipt=job&&job.input.purpose!=='director'?cashReceiptText(job.billing,job.status):'';
 if(job?.input.kind==='image'&&(job.status==='succeeded'&&job.assetIds.length||['queued','running','processing','saving'].includes(job.status))){
   const done=job.status==='succeeded';
   return <div className="ca-photo-view" key={job.id}>
     {done?<>{job.assetIds.map(id=><div key={id} className="ca-photo-stage">
       <ImageResult id={id} runtime={runtime} job={job} asset={assets?.find(asset=>asset.id===id)} onRegion={onRegion} actions={
       <details className="ca-image-actions"><summary>更多操作</summary><div className="ca-output-more">
         <button type="button" onClick={onFavorite}><Heart size={14} fill={favorite?'currentColor':'none'}/>{favorite?'已收藏':'收藏'}</button>
         <ResultShare id={id}/>
         {onImageToVideo&&<button type="button" onClick={()=>onImageToVideo(id)}>用这张图做视频</button>}
       </div></details>}/>
     </div>)}
     <details className="ca-output-info"><summary>任务详情</summary>
       <p>{job.model.displayName} · {new Date(job.createdAt).toLocaleString('zh-CN')} · {job.id.slice(0,8)}</p>
       {receipt&&<p>{receipt}</p>}<button type="button" onClick={()=>onReuse(job)}>再次编辑</button>
       <ImageRevision key={job.id} jobId={job.id} onNotice={onNotice} onImageToVideo={onImageToVideo} onReuse={onReuse}/>
     </details></>:<PendingImage createdAt={job.createdAt} status={job.status==='saving'&&job.error?'正在核对原单结算，请勿重复提交':statusLabel[job.status]}/>}
   </div>;
 }
 return <div className="ca-result-view">{job?<><div className="ca-result-heading"><span className={`ca-job-status ca-job-${job.status}`}>{statusLabel[job.status]}</span><span>{job.model.displayName}</span><button onClick={onFavorite}><Heart size={14} fill={favorite?'currentColor':'none'}/>{favorite?'已收藏':'收藏'}</button><button onClick={()=>onReuse(job)}><RotateCcw size={14}/>再次编辑</button></div>{job.assetIds.length?<div className="ca-result-media">{job.assetIds.map(id=><div key={id}>{job.input.kind==='image'?<img src={`/api/commerce/assets/${id}`} alt="生成结果"/>:<video src={`/api/commerce/assets/${id}`} controls playsInline/>}<a href={`/api/commerce/assets/${id}?download=1`}><Download size={16}/>下载原文件</a>{job.status==='succeeded'&&<><ResultShare key={id} id={id}/>{job.input.kind==='image'&&onImageToVideo&&<button type="button" className="ca-use-image" onClick={()=>onImageToVideo(id)}>用这张图做视频</button>}</>}</div>)}</div>:job.text?<ScriptContent text={job.text}/>:<div className="ca-execution-empty">{['running','queued','processing','saving'].includes(job.status)?<LoaderCircle className="ca-spin" size={32}/>:job.input.kind==='image'?<ImageIcon size={32}/>:<Video size={32}/>}<strong>{statusLabel[job.status]}</strong><p>{job.input.kind==='video'&&job.status==='succeeded'?'原视频已不在素材库中，仍可查看任务记录或再次编辑。':job.error||'任务已保存，可以切换页面。结果会出现在最近和我的资产中。'}</p>{job.status==='unknown'&&<p>请核对原任务状态，系统不会自动重新生成。</p>}{job.status==='save_failed'&&(job.input.kind==='image'&&job.canReviewImageDelivery?<ImageDeliveryReview key={job.id} job={job} runtime={runtime} onRetry={onRetry} onNotice={onNotice}/>:<button onClick={onRetry}>重试保存原结果</button>)}</div>}{job.input.rollingPlan&&job.status==='succeeded'&&<RollingRetake jobId={job.id} segments={job.input.rollingPlan.segments} onNotice={onNotice}/>}<footer><span>任务 {job.id.slice(0,8)}</span>{receipt&&<span>{receipt}</span>}{job.providerTaskId&&<span>上游 {job.providerTaskId}</span>}<span>{new Date(job.createdAt).toLocaleString('zh-CN')}</span></footer></>:<div className="ca-execution-empty"><Video size={32}/><p>点击右侧队列中带成片的任务即可预览</p></div>}</div>;}
function RecentThumbnail({job}:{job:UIJob}){
 const ref=useRef<HTMLSpanElement>(null);
 const [visible,setVisible]=useState(false),[failed,setFailed]=useState(false);
 const image=job.input.kind==='image',id=job.assetIds[0];
 useEffect(()=>{
  setFailed(false);
  if(image||!id||!ref.current)return;
  const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting));
  observer.observe(ref.current);
  return ()=>observer.disconnect();
 },[image,id]);
 const src='/api/commerce/assets/'+encodeURIComponent(id);
 const fallback=['queued','running','processing','saving'].includes(job.status)?<span className="ca-progress-thumb"/>:image?<ImageIcon size={22}/>:<Video size={22}/>;
 return <span aria-hidden="true" ref={ref}>{!id||failed?fallback:image
  ?<img loading="lazy" decoding="async" src={src} alt="" onError={()=>setFailed(true)}/>
  :visible?<video muted playsInline preload="metadata" tabIndex={-1} src={src+'#t=0.1'} onError={()=>setFailed(true)}/>:fallback}</span>;
}
export function TaskQueue({compact=false,jobs,onRemoveJob,favoriteIds,onFavorite,selected,onSelect,onClose,editing,drafts=[],selectedDraft,onSelectDraft,onRemoveDrafts,recent,directing}:{
  favoriteIds?:string[];onFavorite?:(id:string)=>void;
  compact?:boolean;recent?:React.ReactNode;directing?:boolean;
  drafts?:{id:string;title:string;createdAt:number;number?:number}[];selectedDraft?:string;onSelectDraft?:(id:string)=>void;onRemoveDrafts?:(ids:string[])=>Promise<boolean>;
  jobs:UIJob[];onRemoveJob:(id:string)=>Promise<void>;selected:string;onSelect:(id:string)=>void;onClose:()=>void;editing?:{selected:boolean;onSelect:()=>void}
}){
  const confirm=useRef<HTMLDialogElement>(null);
  const [draftIds,setDraftIds]=useState<string[]>([]),[allDrafts,setAllDrafts]=useState(false);
  function askClear(ids:string[],all=false){
    if(!ids.length||busy)return;
    setCandidate(null);setError('');setDraftIds(ids);setAllDrafts(all);confirm.current?.showModal();
  }
  const [candidate,setCandidate]=useState<UIJob|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function remove(){
    if((!candidate&&!draftIds.length)||busy)return;
    setBusy(true);setError('');
    try{
      if(candidate)await onRemoveJob(candidate.id);
      else if(!await onRemoveDrafts?.(draftIds))throw Error('未能移除草稿，请稍后重试。');
      confirm.current?.close();
    }
    catch(e){setError((e as Error).message||'暂时无法删除，请稍后重试');}
    finally{setBusy(false);}
  }
  return <aside className="ca-task-queue" data-compact={compact||undefined} aria-label="最近任务"><div className="cs-queue-heading">
    <button type="button" aria-expanded={!compact} aria-label={compact?'展开最近任务':'收起最近任务'} onClick={onClose}>{!compact&&'最近 '}<ChevronRight size={12} aria-hidden="true" style={{transform:compact?'rotate(180deg)':undefined}}/></button>
    {!compact&&<button type="button" disabled={!drafts.length} onClick={()=>askClear(drafts.map(draft=>draft.id),true)}>清空草稿</button>}
  </div>{jobs.some(j=>['queued','running','processing','saving'].includes(j.status))&&<div className="ca-queue-counts"><span>排队中<strong>{jobs.filter(j=>j.status==='queued').length}</strong></span><span>生成中<strong>{jobs.filter(j=>['running','processing','saving'].includes(j.status)).length}</strong></span></div>}{editing&&<button className={`ca-queue-card ${editing.selected?'active':''}`} aria-label="编辑中，返回当前草稿" aria-pressed={editing.selected} onClick={editing.onSelect}><span><SquarePen size={23}/></span><div><strong>编辑中</strong><small>当前创作</small></div></button>}{directing&&recent}{!directing&&jobs.length===0&&recent}{drafts.map(draft=><div className="cs-recent-draft" key={draft.id} data-active={selectedDraft===draft.id||undefined}>
    <button type="button" className="cs-draft-open" title={'草稿('+draft.number+') · '+draft.title} aria-label={'恢复草稿 '+draft.title+' · 草稿('+draft.number+')'} aria-pressed={selectedDraft===draft.id} onClick={()=>onSelectDraft?.(draft.id)}>
      <span>{selectedDraft===draft.id?<SquarePen size={20}/>:<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="4" rx="2"/><path d="M3 11h18M3 15h18M3 19h18"/></svg>}</span><div><strong>{'草稿('+draft.number+')'}</strong>{Number.isFinite(new Date(draft.createdAt).getTime())&&<time dateTime={new Date(draft.createdAt).toISOString()}>{new Date(draft.createdAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}<br/>{new Date(draft.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>}</div>
    </button><div className="ca-recent-actions"><button type="button" title={'删除草稿('+draft.number+')'} aria-label={'删除草稿 '+draft.title+' · 草稿('+draft.number+')'} onClick={()=>askClear([draft.id])}><Trash2 size={14}/></button></div>
  </div>)}{jobs.map(j=><div className="cs-recent-job" key={j.id}>
    <button type="button" data-state={j.status} aria-label={statusLabel[j.status]+' '+(j.input.prompt||j.input.skillId||'任务').slice(0,36)} title={j.input.prompt||j.input.skillId} aria-pressed={selected===j.id} className={`ca-queue-card ${selected===j.id?'active':''}`} onClick={()=>onSelect(j.id)}>
      <RecentThumbnail job={j}/>
      <div><strong>{statusLabel[j.status]}</strong><small>{new Date(j.createdAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}</small><em>{new Date(j.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</em></div>
    </button>
    {(mayRemoveRecent(j)||j.status==='succeeded'&&onFavorite)&&<div className="ca-recent-actions">
      {j.status==='succeeded'&&onFavorite&&<button type="button" className="ca-recent-like" title={favoriteIds?.includes('job:'+j.id)?'取消收藏':'收藏任务'} aria-label={'收藏任务 '+(j.input.prompt||'').slice(0,24)} aria-pressed={!!favoriteIds?.includes('job:'+j.id)} onClick={()=>onFavorite(j.id)}><Heart size={14} fill={favoriteIds?.includes('job:'+j.id)?'currentColor':'none'}/></button>}
      {mayRemoveRecent(j)&&<button type="button" title="删除" aria-label={'删除任务 '+(j.input.prompt||j.input.skillId)} onClick={()=>{setDraftIds([]);setAllDrafts(false);setCandidate(j);setError('');confirm.current?.showModal();}}><Trash2 size={14}/></button>}
    </div>}
  </div>)}
  {!directing&&jobs.length>0&&recent}
  {!recent&&!jobs.length&&!drafts.length&&!editing&&<p className="ca-queue-empty">还没有生成任务</p>}
  <dialog className="cs-recent-dialog" data-draft={!candidate||undefined} role="alertdialog"
    aria-label={candidate?'删除任务':allDrafts?'清空草稿':'确认删除'} aria-describedby="ca-recent-warning"
    ref={confirm} onCancel={e=>{if(busy)e.preventDefault();}}
    onClose={()=>{setCandidate(null);setDraftIds([]);setError('');}}>
    <header><h2>{candidate?'删除任务记录':allDrafts?'清空草稿':'确认删除'}</h2></header>
    <p id="ca-recent-warning">{candidate
      ?'从最近任务中删除「'+(candidate.input.prompt||candidate.input.skillId||'').slice(0,48)+'」？已生成的作品和账单会保留。'
      :allDrafts?'删除后无法恢复':selectedDraft&&draftIds.includes(selectedDraft)?'删除会丢失编辑中的内容':'删除后无法恢复'}</p>
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={()=>confirm.current?.close()}>取消</button>
      <button type="button" disabled={busy} onClick={remove}>{busy?'处理中…':candidate?'确认删除':'删除'}</button></footer>
  </dialog>
  </aside>;
}

function ReplyDocument({title,id,text,request,preview}:{title:string;id:string;text:string;request:string;preview:()=>void}){
  const filename=replyFilename(title,id);
  const download=()=>saveReply(filename,text);
  const isDocument=isDocumentReply(title,request,text);
  if(!isDocument)return <button type="button" className="cs-chat-text-export" onClick={download} aria-label="下载回复"><Download size={13}/>下载回复</button>;
  return <div className="cs-reply-document"><span aria-hidden="true">M</span><button className="cs-reply-file-name" type="button" aria-label={'预览'+filename} title={filename} onClick={preview}>{conversationLabel(title).slice(0,75)}.md</button><button type="button" onClick={download} aria-label="下载回复"><Download size={14}/>下载</button></div>;
}
export function ChatPanel({directorAccess,onRenameChat,onDeleteChat,workOwner,runtime,prompt,setPrompt,modelSelect,onSend,sendAction,sendBlocked,materials,referenceNotice,onNew,onUse,conversationId,setConversationId,compact=false,onSkills,onSaveSkill,onConnectors,chooseSkill,loadLibrary,onAttach,onUpload,onMic,listening,selectedSkill,removeSkill,openSkillWorkspace,soundInputs=[]}:ThreadActions&{directorAccess?:{ready:boolean;issue:string;retry:()=>void};workOwner?:string;referenceNotice?:React.ReactNode;soundInputs?:SoundInput[];selectedSkill?:MemberSkill;removeSkill?:()=>void;openSkillWorkspace?:OpenCreativeSkill;onConnectors?:(name:string)=>void;chooseSkill?:(skill:MemberSkill)=>void;loadLibrary?:()=>Promise<SkillLibrary>;onAttach?:()=>void;onUpload?:()=>void;onMic?:()=>void;listening?:boolean;onSkills?:(tab?:'installed-experts')=>void;onSaveSkill?:(text:string)=>void;runtime:Runtime;prompt:string;setPrompt:(s:string)=>void;modelSelect:React.ReactNode;onSend:()=>void;sendAction?:string|null;sendBlocked?:boolean;materials:React.ReactNode;onNew:()=>void;onUse:(text:string,kind:'image'|'video'|'canvas',assetIds?:string[],jobId?:string)=>void;conversationId:string;setConversationId:(s:string)=>void;compact?:boolean}){
 const [attachMenu,setAttachMenu]=useState<'add'|'skills'|''>('');
 useEffect(()=>setAttachMenu(''),[conversationId]);

 const [collapsed,setCollapsed]=useState(false);const end=useRef<HTMLDivElement>(null);const conversation=runtime.conversations.find(c=>c.id===conversationId);const pending=runtime.jobs.find(j=>j.input.conversationId===conversationId&&(['queued','running','processing','unknown'].includes(j.status)||j.status==='saving'&&j.input.purpose!=='director'));
 useEffect(()=>{end.current?.scrollIntoView({block:'end'});},[conversation?.messages.length,pending?.status,pending?.text]);
 function replyAssets(index:number){
  const messages=conversation?.messages;
  if(!messages||!messages[index])return [];
  const reply=messages[index];
  // Match the job, not the last message in a conversation that may have moved on.
  const request=reply.jobId?messages.find(m=>m.role==='user'&&m.jobId===reply.jobId):messages[index-1];
  return request?.role==='user'?request.assetIds||[]:[];
 }
 const soundTask=selectedSkill?.id==='video-dub'?'video-translation':
   selectedSkill?.id==='video-voiceover'?'video-voiceover':selectedSkill?.id==='audio-separation'?'audio-separation':null;
 const externalEditor=!!soundTask||selectedSkill?.id==='tiktok-download';
 const creativeAction=useRef<HTMLButtonElement>(null);
 const chooseMode=selectedSkill?.id==='replicate-video';
 const submitInput=()=>{if(selectedSkill?.route){creativeAction.current?.click();return;}onSend();};
 const memberChat=!!onSkills&&!compact;
 const files=useConversationFiles(memberChat?conversation:undefined,runtime.assets,runtime.jobs);
 const hasWorks=(conversation as {hasWorks?:boolean}|undefined)?.hasWorks;
 const empty=memberChat&&!hasWorks&&!conversation?.messages.length&&!runtime.jobs.some(j=>j.input.conversationId===conversationId);
 return <div className={`ca-conversation ${memberChat?'cs-member-chat':''} ${empty?'cs-chat-empty':''} ${compact?'ca-conversation-compact':''} ${collapsed?'ca-history-collapsed':''}`}>{!compact&&!collapsed&&<aside className="ca-chat-history"><header>{memberChat?'Agent':'历史对话'}<button title="收起历史对话" onClick={()=>setCollapsed(true)}><PanelLeft size={17}/></button></header><button className="ca-chat-new" onClick={onNew}><SquarePen size={16}/><span>{memberChat?'新聊天':'新对话'}</span></button>{onSkills&&<button onClick={()=>onSkills()}><Blocks size={16}/><span>专家·技能·连接器</span></button>}{memberChat?<ChatProjects onRenameChat={onRenameChat} onDeleteChat={onDeleteChat} history={runtime.conversations} current={conversationId} projects={runtime.projects} open={setConversationId} apply={runtime.applyProject}/>:runtime.conversations.map(c=><button key={c.id} className={c.id===conversationId?'active':''} onClick={()=>setConversationId(c.id)}><MessageSquare size={14}/><span>{conversationLabel(c.title)}</span></button>)}</aside>}<section className="ca-chat-main">{memberChat&&<header className="cs-chat-thread-head">{empty?files.panelToggle:<><strong title={conversation?.title}>{conversationLabel(conversation?.title||'当前会话')}</strong>{files.toolbar}</>}</header>}{!compact&&collapsed&&<button className="ca-history-toggle" onClick={()=>setCollapsed(false)}>展开历史对话</button>}{empty&&<h1 className="cs-chat-heading">今天想做点什么？</h1>}<div className="ca-messages">{conversation?.messages.map((m,index)=><article key={m.id} id={'cs-chat-'+m.id} className={`ca-chat-message ca-message-${m.role}`}>{m.role==='assistant'?<><ScriptContent text={planText(m.content)}/><HtmlReplyDownload text={m.content} id={m.id}/><TranslatedSubtitles request={conversation.messages[index-1]?.content||''} text={m.content} apply={selectedSkill&&(selectedSkill.id==='subtitle-translate'||isDubSkill(selectedSkill.id))?s=>window.dispatchEvent(new CustomEvent('commerce-translated-captions',{detail:{thread:conversationId,srt:s}})):undefined}/></>:<div className="ca-message-text">{m.content}</div>}{!!m.assetIds?.length&&<div className="ca-chat-attachments">{m.assetIds.map(id=>{const asset=runtime.assets.find(item=>item.id===id),url='/api/commerce/assets/'+encodeURIComponent(id);return asset?.type.startsWith('image/')?<img key={id} src={url} alt={asset.name}/>:<a key={id} href={url+'?download=1'} download={asset?.name||true}>{asset?.name||'下载附件'}</a>;})}</div>}{!memberChat&&m.role==='assistant'&&m.jobId&&(()=>{const job=runtime.jobs.find(j=>j.id===m.jobId),receipt=job&&job.input.purpose!=='director'?cashReceiptText(job.billing,job.status):'';return receipt?<small role="note" className={'ca-message-cost'+(job?.billing?.status==='refunded'?' is-refunded':'')}>{receipt}</small>:null})()}{m.role==='assistant'&&<div className="ca-message-actions"><button onClick={()=>void navigator.clipboard.writeText(m.content)}><Copy size={13}/>复制</button><button onClick={()=>onUse(m.content,compact?'video':'image',replyAssets(index),m.jobId)}>{compact?'应用到视频提示词':'用于图片'}</button>{!compact&&<>{m.directorScript&&directorAccess&&!directorAccess.ready?<button type="button" disabled={!directorAccess.issue} aria-busy={!directorAccess.issue} title={directorAccess.issue||undefined} onClick={directorAccess.retry}>{directorAccess.issue?'重试加载编导':'正在加载编导…'}</button>:<button onClick={()=>onUse(m.content,'video',replyAssets(index),m.jobId)}>{m.directorScript?'在编导中打开':'用于视频'}</button>}<button onClick={()=>onUse(m.content,'canvas',replyAssets(index),m.jobId)}>放入画布</button>{onSaveSkill&&<button onClick={()=>onSaveSkill(m.content)}>保存为技能</button>}</>}</div>}{memberChat&&m.role==='assistant'&&m.content.trim()&&<ReplyDocument title={conversation?.title||'会话回复'} id={m.id} text={m.content} request={conversation.messages[index-1]?.role==='user'?conversation.messages[index-1].content:''} preview={()=>files.preview('reply-'+m.id)}/>}</article>)}{pending?.text&&<article className="ca-chat-message ca-message-assistant"><div className="ca-live-reply" aria-busy="true"><ScriptContent text={planText(pending.text.replace(/\x60{3}commerce-plan(?:(?!\x60{3})[\s\S])*$/u,''))}/><span className="ca-stream-caret"/></div></article>}{pending&&<div className="ca-chat-pending"><LoaderCircle size={15} className="ca-spin"/>{pending.status==='unknown'?'正在核对原请求结果':pending.status==='saving'?'正在保存回复并核对结算，请勿重复提交':'正在生成回复…'}</div>}{!compact&&<AgentExecution jobs={runtime.jobs} conversationId={conversationId} onNotice={runtime.notice}/>}{memberChat&&workOwner&&conversation&&<ConversationWorks key={workOwner+conversation.id} owner={workOwner} thread={conversation.id} updated={conversation.updatedAt} use={onUse}/>}<div ref={end}/></div>{memberChat&&!empty&&<small className="cs-chat-verification">AI生成可能有误 请核查重要信息</small>}<div className="ca-chat-composer"><div className="ca-chat-input">{selectedSkill&&<div className="cs-agent-skill-selection"><span><Blocks size={14}/>{selectedSkill.name}<button type="button" aria-label={'移除技能 '+selectedSkill.name} onClick={removeSkill}>×</button></span>{(isVideoProductionSkill(selectedSkill.id)||selectedSkill.id==='video-frame'||selectedSkill.id==='demux')?<VideoFileSkill attachments={soundInputs} key={conversationId+selectedSkill.id} runtime={runtime} skill={selectedSkill.id}/>:selectedSkill.id==='wechat-editor'?<WechatArticleAction key={conversationId}/>:selectedSkill.id==='slides'?<SlidesAction key={conversationId}/>:selectedSkill.id==='pdf-tools'?<PdfPagesAction key={conversationId}/>:selectedSkill.id==='markdown-docx'?<MarkdownWordAction key={conversationId} text={prompt} onText={setPrompt}/>:selectedSkill.id==='tiktok-download'?<TikTokAction key={conversationId+selectedSkill.id} runtime={runtime} text={prompt} setText={setPrompt}/>:soundTask?<AgentSound key={conversationId+selectedSkill.id} task={soundTask} thread={conversationId} text={prompt} setText={setPrompt} attachments={soundInputs} runtime={runtime}/>:isDubSkill(selectedSkill.id)?<DubbingAction attachments={soundInputs} prompt={prompt} key={conversationId+selectedSkill.id} thread={conversationId} skill={selectedSkill.id} runtime={runtime} onTranslate={setPrompt}/>:isSocialVideoSkill(selectedSkill.id)?<SocialVideoAction key={conversationId+selectedSkill.id} skill={selectedSkill.id}/>:selectedSkill.id==='remotion'?<RemotionAction key={conversationId} runtime={runtime}/>: (selectedSkill.id==='captions'||selectedSkill.id==='subtitle-translate')?<CaptionAction attachments={soundInputs} prompt={prompt} key={conversationId+selectedSkill.id} thread={conversationId} runtime={runtime} translation={selectedSkill.id==='subtitle-translate'} onTranslate={setPrompt}/>:isMemberDocumentSkill(selectedSkill.id)?<MemberDocumentAction key={conversationId+selectedSkill.id} kind={selectedSkill.id} onAnalyze={sample=>setPrompt([prompt||'请分析下列工作表，指出可核对的统计结果和建议。',sample].join('\n\n'))}/>:isMemberChatSkill(selectedSkill.id)?<small>{memberChatHint(selectedSkill.id)}</small>:selectedSkill.route&&openSkillWorkspace?<CreativeSkillAction primary={creativeAction} key={conversationId+selectedSkill.id} skill={selectedSkill} open={openSkillWorkspace}/>:<small role="status">此技能的执行功能尚未接入</small>}</div>}<div className="ca-hero-materials">{materials}</div>{referenceNotice}{!externalEditor&&<textarea aria-label={compact?'编导聊天输入':'Agent创作要求'} value={prompt} onChange={e=>{
   if(memberChat&&chooseSkill&&loadLibrary&&onUpload&&onAttach&&onConnectors&&e.currentTarget.value==='/'&&!prompt&&!(e.nativeEvent as InputEvent).isComposing){
    setAttachMenu('skills');return;
   }
   setPrompt(e.target.value);
  }} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&(!selectedSkill||selectedSkill.route||isMemberChatSkill(selectedSkill.id))){e.preventDefault();if(chooseMode){creativeAction.current?.focus();return;}if(runtime.ready&&!runtime.sending&&!pending&&(selectedSkill?.route||prompt.trim()))submitInput();}}} placeholder={selectedSkill?.id==='markdown-docx'?'在此粘贴 Markdown 正文，或导入文件':memberChat&&!selectedSkill?'输入问题或需求，开头用 / 选择技能，用 @ 选择交付内容':memberChat?'描述你的想法':'结合参考、输入文字或 @ 主体，说说今天想做什么。'}/>}</div><div className="ca-composer-bottom">{memberChat&&<div className="cs-chat-attach"><button aria-label="添加素材、专家、技能或连接器" aria-expanded={!!attachMenu} aria-haspopup="dialog" data-popover-trigger onClick={()=>setAttachMenu(v=>v?'':'add')}><Plus size={18}/></button>{attachMenu&&onUpload&&onAttach&&onSkills&&onConnectors&&chooseSkill&&loadLibrary&&<ComposerAddMenu directSkills={attachMenu==='skills'} close={()=>setAttachMenu('')} upload={onUpload} assets={onAttach} manage={onSkills} loadLibrary={loadLibrary} pick={chooseSkill} connector={onConnectors}/>}</div>}{!externalEditor&&modelSelect}{memberChat&&selectedSkill?.id!=='tiktok-download'&&soundTask!=='video-translation'&&<button className="cs-chat-mic" aria-label={listening?'停止语音输入':'语音输入'} aria-pressed={listening} onClick={onMic}><Mic size={17}/></button>}{!externalEditor&&!chooseMode&&sendAction!==null&&<button className="ca-send" title={selectedSkill?.route?'进入技能工作区':sendAction||'发送消息'} disabled={sendBlocked||runtime.sending||(!selectedSkill?.route&&!prompt.trim())||!!pending||!runtime.ready||!!selectedSkill&&!selectedSkill.route&&!isMemberChatSkill(selectedSkill.id)} onClick={submitInput}><ArrowUp size={21}/></button>}</div></div></section>{memberChat&&files.sidebar}</div>;
}
