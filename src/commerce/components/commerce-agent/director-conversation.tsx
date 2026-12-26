'use client';
import {useCallback,useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {ArrowUp,ArrowDown,ChevronDown,Languages,Copy,LoaderCircle,Mic} from 'lucide-react';
import type {Runtime} from './runtime-ui';
import {ScriptContent} from './script-content';
import {directorReplyText} from './reply-presentation';
import {reviewSpokenSpec} from '../../shared/director-spec-review';
import {unmentionedReferences} from '../../shared/director-reference-names';
import {referenceLinks} from './director-reference-line';
import {creativeFirstTurn,referenceTurnDisplay,type CreativeWorkflow} from '@/features/commerce-studio/creative-workflows';
import {hasMerchantBrief} from '../../shared/merchant-brief';
import {directorScenes} from '../../shared/director-scenarios';
import {videoConstraints} from '../../shared/product-direction';
import observed from './observed-catalog.json';
import {type DirectorApplication,type DirectorMessage,type DirectorPage,type DirectorReference,type DirectorSettings,type DirectorVideoSettings} from '../../server/director-conversation-schema';
import type {CommerceInputField} from '../../shared/configuration-types';
import {directorDurationLimits} from '../../shared/director-parameters';
import {DirectorParameterMenu} from './director-parameter-menu';
import './director-conversation.css';
import {DirectorWelcome,storyCard} from './video-story-start';

export type DirectorPanelProps={
  creativeWorkflow?:CreativeWorkflow;
  creativeTags?:readonly string[];

  production?:{seconds:number;pending:boolean;segments?:number[];current:string};
  directorIcon?:string;
  review?:ReactNode;
  onPasteImages?:(images:File[])=>void;
  runtime:Runtime;conversationId:string;prompt:string;setPrompt:(value:string)=>void;
  onSend:()=>void;onExit:()=>void;onUse:(text:string,jobId?:string)=>void;
  materials:ReactNode;hasMaterials:boolean;language:string;setLanguage:(value:string)=>void;
  duration:number;setDuration:(value:number)=>void;
  sceneTask?:DirectorSettings['sceneTask'];
  referenceSignature?:string;
  onMic?:()=>void; listening?:boolean;
  onAudioChange?:(audio:boolean)=>void;
  referenceIssue?:string;
  referenceLine?:ReactNode;
  onHistoryChange?:(revision:string)=>void;
  onTurnSnapshot?:(id:string,message:DirectorMessage)=>void;
  focusTurn?:string;
  onNewTurn?:()=>void;
  sceneTools?:ReactNode;
  directorName?:string;getReferences?:()=>Promise<DirectorReference[]>;
  directorSpec?:{pendingActivation?:boolean;modelLabel?:string;chatGuide?:string;openingSuggestions?:string[];key:string;name:string;slots:{key:string;label:string}[];inputFields?:CommerceInputField[]};
  videoSettings?:DirectorVideoSettings;onApplied?:(value:DirectorApplication)=>void;

};
type ResponseError=Error&{code?:string;status?:number};
async function request<T>(url:string,body?:unknown,signal?:AbortSignal):Promise<T>{
  // This bounds the HTTP acknowledgement, separate from the generation deadline.
  const deadline=AbortSignal.timeout(body?45000:20000);
  let response:Response,value;
  try{
    response=await fetch(url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store',signal:signal?AbortSignal.any([signal,deadline]):deadline});
    if(response.status!==429)value=await response.json();
  }catch(error){
    if(signal?.aborted)throw error;
    if(url==='/api/commerce/jobs')throw Error('暂未收到提交回执。请先查看最近记录，系统不会自动重发。');
    throw Error(deadline.aborted?'编导服务响应超时，请重新读取。':'暂时无法连接编导服务，请检查连接后重新读取。');
  }
  if(response.status===429){
    throw Object.assign(new Error('操作较频繁，输入已保留。请稍后重新读取，再核对素材。'),{status:429,code:'RATE_LIMITED'});
  }
  if(!response.ok||!value)throw Object.assign(new Error(value?.error||'编导操作未完成'),{status:response.status,code:value?.code});return value;
}
function mergeMessages(previous:DirectorMessage[],next:DirectorMessage[]){const rows=new Map(previous.map(m=>[m.id,m]));next.forEach(m=>rows.set(m.id,m));return [...rows.values()].sort((a,b)=>a.sequence-b.sequence);}
const api='/api/commerce/director-conversations';

export function DirectorConversationPanel(props:DirectorPanelProps){
  const {runtime,conversationId,prompt,setPrompt,onExit,onUse,materials,hasMaterials,language,setLanguage,duration:requestedDuration,setDuration,directorName='默认编导',directorSpec:publishedDirectorSpec,getReferences,videoSettings,onApplied}=props;
  const [page,setPage]=useState<DirectorPage|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[older,setOlder]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[loadEpoch,setLoadEpoch]=useState(0);
  // A late status read must not hide a real submit/apply failure. Conversely,
  // a transient read timeout ends as soon as the same conversation is read.
  const [readIssue,setReadIssue]=useState('');
  const [restoreId,setRestoreId]=useState('');
  const [copied,setCopied]=useState('');
  useEffect(()=>{if(copied){const id=window.setTimeout(()=>setCopied(''),1800);return ()=>window.clearTimeout(id);}},[copied]);
  const [stopped,setStopped]=useState(''),[stopping,setStopping]=useState(false);
  const [receiptCheck,setReceiptCheck]=useState<{id:string;reading:boolean;at?:string}>();
  const recentRevision=page?.messages.at(-1);
  const inactive=!!page?.activeJobId&&(stopped===page.activeJobId||recentRevision?.status==='unknown');
  const reconnecting=!!page?.activeJobId&&!inactive&&/^(编导服务响应超时|暂时无法连接编导服务)/u.test(readIssue);
  const visibleIssue=error||(reconnecting?'':readIssue);
  const onHistoryChange=props.onHistoryChange;
  const onTurnSnapshot=props.onTurnSnapshot;
  const recentInput=page?.messages.find(m=>m.role==='user'&&m.jobId===(props.focusTurn||recentRevision?.jobId));
  useEffect(()=>{
    if(recentInput&&page?.id===conversationId)onTurnSnapshot?.(conversationId,recentInput);
  },[page?.id,conversationId,recentInput,onTurnSnapshot]);
  useEffect(()=>{
    if(recentRevision)onHistoryChange?.(recentRevision.jobId+'|'+recentRevision.status);
  },[recentRevision?.jobId,recentRevision?.status,onHistoryChange]);
  async function stopTurn(){
    const jobId=page?.activeJobId,id=conversationId;
    if(!jobId||stopping)return;
    setStopping(true);
    try{
      const {conversation}=await request<{conversation:DirectorPage}>(api,{action:'stop',jobId,id},AbortSignal.timeout(12000));
      if(!alive.current||scope.current!==id)return;
      setPage(current=>current?{...conversation,messages:mergeMessages(current.messages,conversation.messages),hasMore:current.hasMore,nextCursor:current.nextCursor}:conversation);
      sequence.current++;setReadIssue('');
      if(conversation.activeJobId===jobId)setStopped(jobId);
      void runtime.refresh();
    }catch(e){if(alive.current&&scope.current===id){setStopped(jobId);setError((e as Error).message);}}
    finally{if(alive.current&&scope.current===id)setStopping(false);}
  }
  const selectedScript=page?.messages.find(m=>m.id===page.latestScriptMessageId&&m.business?.state==='ready')?.business?.reply?.script;
  const specReview=useMemo(()=>reviewSpokenSpec(selectedScript),[selectedScript]);
  const restoreMessage=page?.messages.find(m=>m.id===restoreId&&m.role==='assistant'&&m.id===page.latestScriptMessageId&&m.business?.state==='ready');
  const flow=props.creativeWorkflow;
  const initial=flow&&!page?.latestScriptMessageId&&!page?.messages.length
    ?creativeFirstTurn(flow,prompt,props.creativeTags||[]):undefined;
  const referenceIssue=props.referenceIssue||initial?.issue;
  const needsTopic=!!prompt.trim()&&!hasMaterials&&!page?.latestScriptMessageId&&!hasMerchantBrief(prompt);
  const settingsButton=useRef<HTMLButtonElement>(null);
  const muteRequested=videoConstraints(prompt).silent;
  const audio=!muteRequested&&(videoSettings?.generateAudio??true);
  const scope=useRef(conversationId),generation=useRef(0);if(scope.current!==conversationId){scope.current=conversationId;generation.current++;}
  const locked=useRef<string|null>(null),sequence=useRef(0),scroller=useRef<HTMLDivElement>(null),follow=useRef(true),alive=useRef(true),latestPrompt=useRef(prompt);latestPrompt.current=prompt;
  const observedSpec=observed.directors.find(d=>d.name===directorName||d.key===directorName)||observed.directors.find(d=>d.default)!;
  const spec:NonNullable<DirectorPanelProps['directorSpec']>=publishedDirectorSpec||{...observedSpec,inputFields:[]};
  const limits=directorDurationLimits(spec.inputFields?.find(field=>field.id==='scriptDuration')?.validation);
  const duration=Math.min(limits.max,Math.max(limits.min,requestedDuration));
  const defaults=()=>Object.fromEntries((spec.inputFields||[]).filter(field=>!['spokenLanguage','scriptDuration','generateAudio'].includes(field.id)&&field.defaultValue!==undefined).map(field=>[field.id,field.defaultValue])) as DirectorSettings['selections'];
  const [selections,setSelections]=useState<DirectorSettings['selections']>(defaults);
  const production=props.production?.seconds===duration?props.production:undefined;
  const plan=production?.segments,checking=!!production?.pending;
  const scriptSegments=plan&&plan.length>1?plan:undefined;
  const settingsRef=useRef<DirectorSettings>({skillKey:spec.key,selections,spokenLanguage:language,durationSeconds:duration,generateAudio:audio});
  settingsRef.current={skillKey:spec.key,...(scriptSegments?{scriptSegments}:{}),...(props.sceneTask?{sceneTask:props.sceneTask}:{}),selections,spokenLanguage:language,durationSeconds:duration,generateAudio:audio};
  const configuredFields=(spec.inputFields||[]).filter(field=>!['spokenLanguage','scriptDuration','generateAudio'].includes(field.id));
  useEffect(()=>{setSelections(defaults());setStopped('');setStopping(false);focusedTurn.current='';},[spec.key,conversationId]);

  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    if(spec.pendingActivation){setLoading(false);setPage(null);return;}
    if(!runtime.ready||!conversationId)return;const controller=new AbortController(),id=conversationId,epoch=generation.current;
    sequence.current++;locked.current=null;setBusy(false);setOlder(false);setPage(null);setError('');setReadIssue('');setRestoreId('');setLoading(true);follow.current=true;
    request<{conversation:DirectorPage}>(api,{action:'open',id,settings:settingsRef.current},controller.signal).then(result=>{if((alive.current&&scope.current===id&&generation.current===epoch)){setPage(result.conversation);setLoading(false);}}).catch(e=>{if(!controller.signal.aborted&&(alive.current&&scope.current===id&&generation.current===epoch)){setError(e.message);setLoading(false);}});
    return()=>controller.abort();
  },[conversationId,runtime.ready,loadEpoch,spec.key,spec.pendingActivation]);
  const refresh=useCallback(async(checkJobId?:string)=>{
    // Never retry job creation from the polling path.
    const id=conversationId,epoch=generation.current,seq=++sequence.current;
    try{const result=checkJobId
      ?await request<{conversation:DirectorPage}>(api,{action:'check',id,jobId:checkJobId})
      :await request<{conversation:DirectorPage}>(api+'?id='+encodeURIComponent(id));
      if(!alive.current||scope.current!==id||generation.current!==epoch||sequence.current!==seq)return;
      if(checkJobId)setReceiptCheck({id:checkJobId,reading:false,at:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
      setReadIssue('');
      setPage(current=>current?{...result.conversation,messages:mergeMessages(current.messages,result.conversation.messages),hasMore:current.hasMore,nextCursor:current.nextCursor}:result.conversation);
    }catch(e){if(alive.current&&scope.current===id&&generation.current===epoch&&sequence.current===seq){
      setReadIssue((e as Error).message);
      if(checkJobId)setReceiptCheck(undefined);
    }}
  },[conversationId]);
  useEffect(()=>{
    if(!page?.activeJobId||inactive)return;const id=conversationId,epoch=generation.current,jobId=page.activeJobId;
    const deadline=setTimeout(()=>{if(alive.current&&scope.current===id)setStopped(jobId);},300000);
    let stream:EventSource|undefined,finished=false,reading=false;
    const readConversation=async()=>{
      if(reading)return;
      reading=true;
      try{await refresh();}finally{reading=false;}
    };
    const update=(event:MessageEvent)=>{if(finished||event.currentTarget!==stream||!alive.current||scope.current!==id||generation.current!==epoch)return;try{const job=JSON.parse(event.data);if(job.id!==jobId)return;
      if(typeof job.text==='string')setPage(current=>current?.id===id?{...current,messages:current.messages.map(m=>m.jobId===jobId&&m.role==='assistant'?{...m,content:job.text}:m)}:current);
      if(['succeeded','failed','save_failed','unknown'].includes(job.status)){
        finished=true;stream?.close();stream=undefined;
        void readConversation();
      }
    }catch{/* The next full conversation read also covers interrupted streams. */}};
    const connect=()=>{
      stream?.close();stream=undefined;
      if(finished||document.hidden)return;
      stream=new EventSource('/api/commerce/jobs/events?id='+encodeURIComponent(jobId));
      stream.addEventListener('job',update as EventListener);
    };
    const resume=()=>{connect();if(!document.hidden)void readConversation();};
    connect();document.addEventListener('visibilitychange',resume);
    // Hidden tabs still receive a bounded final read without occupying a socket.
    const poll=setInterval(()=>void readConversation(),8000);
    return()=>{finished=true;document.removeEventListener('visibilitychange',resume);stream?.close();clearInterval(poll);clearTimeout(deadline);};
  },[page?.activeJobId,conversationId,refresh,inactive]);
  const currentCheck=receiptCheck?.id===page?.activeJobId?receiptCheck:undefined;
  const [awayFromEnd,setAwayFromEnd]=useState(false);
  function scrollToLatest(){
    follow.current=true;
    const el=scroller.current;
    if(el)el.scrollTop=el.scrollHeight;
    setAwayFromEnd(false);
  }
  useEffect(()=>{if(follow.current)scrollToLatest();},[page?.messages,conversationId]);
  useEffect(()=>{
    const el=scroller.current;
    if(!el)return;
    const observer=new ResizeObserver(()=>{
      if(follow.current)el.scrollTop=el.scrollHeight;
      setAwayFromEnd(el.scrollHeight-el.scrollTop-el.clientHeight>72);
    });
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  async function loadOlder(){if(older||!page?.nextCursor)return;const id=conversationId,epoch=generation.current,el=scroller.current,height=el?.scrollHeight||0;setOlder(true);
    try{const result=await request<{conversation:DirectorPage}>(api+'?id='+encodeURIComponent(id)+'&beforeMessageId='+encodeURIComponent(page.nextCursor));if((!alive.current||scope.current!==id||generation.current!==epoch))return;follow.current=false;setPage(current=>current?{...current,messages:mergeMessages(result.conversation.messages,current.messages),hasMore:result.conversation.hasMore,nextCursor:result.conversation.nextCursor}:result.conversation);requestAnimationFrame(()=>{if(el&&(alive.current&&scope.current===id&&generation.current===epoch))el.scrollTop+=el.scrollHeight-height;});}
    catch(e){if((alive.current&&scope.current===id&&generation.current===epoch))setError((e as Error).message);}finally{if((alive.current&&scope.current===id&&generation.current===epoch))setOlder(false);}
  }
  const focusedTurn=useRef('');
  useEffect(()=>{
    if(!props.focusTurn){focusedTurn.current='';return;}
    if(!page||page.id!==conversationId||focusedTurn.current===props.focusTurn||loading||older||error)return;
    const target=page.messages.find(m=>m.jobId===props.focusTurn&&m.role==='user');
    if(!target){if(page.hasMore)void loadOlder();return;}
    focusedTurn.current=props.focusTurn;
    const values=target.settings.selections||{};
    setSelections({...defaults(),...Object.fromEntries(configuredFields.filter(field=>Object.hasOwn(values,field.id)).map(field=>[field.id,values[field.id]]))});
    follow.current=false;
    scroller.current?.querySelector('[data-message-id="'+CSS.escape(target.id)+'"]')?.scrollIntoView({block:'start'});
  });
  const prepareKey=JSON.stringify([conversationId,props.sceneTask,props.referenceSignature,prompt,language,duration,audio,selections,page?.latestScriptMessageId,production?.current,scriptSegments]);
  const currentRequest=useRef('');
  const requestSignature=JSON.stringify([prepareKey,spec.key,videoSettings,production?.current,scriptSegments]);
  currentRequest.current=requestSignature;
  async function send(){
    if(props.review||checking||needsTopic||referenceIssue||locked.current||busy||loading||!runtime.ready||!page||page.activeJobId||!getReferences||(!prompt.trim()&&!hasMaterials))return;
    const id=conversationId,epoch=generation.current,token=crypto.randomUUID(),sentPrompt=prompt,sentSettings=settingsRef.current;locked.current=token;setBusy(true);setError('');setReadIssue('');sequence.current++;
    try{const references=await getReferences();if((!alive.current||scope.current!==id||generation.current!==epoch))return;
      if(currentRequest.current!==requestSignature)throw Error('素材或创作要求已变化，请核对后重新发送。');
      const payload={id,message:initial?.message??sentPrompt,expectedScriptMessageId:page.latestScriptMessageId,settings:sentSettings,references};
      const fingerprint=JSON.stringify(payload),key='commerce-director-operation:'+id;let pending:{id:string;fingerprint:string}|null=null;
      try{pending=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
      if(!pending||pending.fingerprint!==fingerprint)pending={id:crypto.randomUUID(),fingerprint};
      try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{}
      // Quote and submit use the same request fingerprint and idempotency key.
      const quoted=await request<{quote:{id:string;submissionHold?:string;inputFingerprint:string;expiresAt:number}}>(api,{action:'quote',...payload,operationId:pending.id});
      if((!alive.current||scope.current!==id||generation.current!==epoch))return;
      if(currentRequest.current!==requestSignature||quoted.quote.expiresAt<=Date.now()){
        try{sessionStorage.removeItem(key);}catch{}
        throw Error('创作内容有变化，请核对后重新发送。');
      }
      if(quoted.quote.submissionHold){try{sessionStorage.removeItem(key);}catch{}throw Error(quoted.quote.submissionHold);}
      if(quoted.quote.expiresAt<=Date.now()){try{sessionStorage.removeItem(key);}catch{}throw Error('提交已过期，请重新发送。');}
      const {job}=await request<{job:{id:string}}>('/api/commerce/jobs',{quoteId:quoted.quote.id,clientRequestId:pending.id,inputFingerprint:quoted.quote.inputFingerprint});
      if((!alive.current||scope.current!==id||generation.current!==epoch))return;try{sessionStorage.removeItem(key);}catch{}
      follow.current=true;
      if(latestPrompt.current===sentPrompt){
        if(!sentSettings.generateAudio&&videoSettings?.generateAudio)props.onAudioChange?.(false);
        props.onNewTurn?.();
        setPrompt('');
      }
      // Acknowledged order: keep the ID even if the following GET times out.
      // The event stream and bounded refresh can recover without a second POST.
      setPage(current=>current?.id===id?{...current,activeJobId:job.id}:current);
      void runtime.refresh();
      void refresh();
    }catch(e){if((alive.current&&scope.current===id&&generation.current===epoch)){setError((e as ResponseError).message);void refresh();}}
    finally{if(locked.current===token){locked.current=null;if((alive.current&&scope.current===id&&generation.current===epoch))setBusy(false);}}
  }
  async function apply(message:DirectorMessage,restore=false){
    if(restore&&!window.confirm('将带回原稿的 '+message.references.length+' 项素材、'+message.settings.durationSeconds+' 秒时长、'+message.settings.spokenLanguage+'和'+(message.settings.generateAudio?'有声':'静音')+'设置，替换当前视频正文与参考素材。不会重新生成或扣费。继续吗？'))return;
    if(locked.current||!getReferences||!videoSettings||!page)return;const id=conversationId,epoch=generation.current,token=crypto.randomUUID(),appliedSettings=restore?message.settings:settingsRef.current;locked.current=token;setBusy(true);setError('');setRestoreId('');
    try{const references=restore?message.references:await getReferences();if((!alive.current||scope.current!==id||generation.current!==epoch))return;
      const {application}=await request<{application:DirectorApplication}>(api,{action:'apply',id,messageId:message.id,expectedScriptMessageId:page.latestScriptMessageId,settings:appliedSettings,references,videoSettings:{...videoSettings,duration:appliedSettings.durationSeconds,generateAudio:appliedSettings.generateAudio}});
      if((!alive.current||scope.current!==id||generation.current!==epoch))return;
      if(currentRequest.current!==requestSignature)throw Error('应用期间创作设置有变化，请核对后重新应用。');
      if(restore){setDuration(application.settings.durationSeconds);setLanguage(application.settings.spokenLanguage);setSelections(application.settings.selections);}
      if(onApplied)onApplied(application);else onUse(application.script,application.jobId);
    }catch(e){if((alive.current&&scope.current===id&&generation.current===epoch)){setError((e as Error).message);
        if(!restore&&message.id===page.latestScriptMessageId&&(!((e as ResponseError).code)||/^DIRECTOR_(APPLICATION_CHANGED|REFERENCES?_.*|SETTINGS_INVALID|ASSET_MISSING|SELECTIONS_INVALID)$/.test(String((e as ResponseError).code))))setRestoreId(message.id);
        void refresh();}}finally{if(locked.current===token){locked.current=null;if((alive.current&&scope.current===id&&generation.current===epoch))setBusy(false);}}
  }
  const reviewing=Boolean(props.review);
  useEffect(()=>{
    if(reviewing)scroller.current?.querySelector('.ca-director-review')?.scrollIntoView({block:'nearest'});
  },[reviewing]);

  const pending=page?.messages.find(m=>m.role==='assistant'&&m.jobId===page.activeJobId),canSend=!spec.pendingActivation&&!props.review&&!checking&&!needsTopic&&!referenceIssue&&!!getReferences&&!!page&&!page.activeJobId&&!busy&&!loading&&runtime.ready&&prompt.length<=8000&&(!!prompt.trim()||hasMaterials);
  const task=props.sceneTask?directorScenes[props.sceneTask]:undefined;
  const inputHelp=useId();
  const hasWork=!!prompt.trim()||hasMaterials||!!page?.messages.length;
  const displayName=flow?.name||task?.name||(spec.name==='默认'?'超级编导':spec.name);
  return <div className="ca-director-workspace ca-director-conversation" data-conversation-id={conversationId}>
    <div ref={scroller} className="ca-director-messages" role="region" aria-label="编导对话" tabIndex={0} onScroll={()=>{const el=scroller.current;if(el){follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<72;setAwayFromEnd(!follow.current);}}}>
      {spec.pendingActivation&&<p className="ca-director-pending" role="status">这张卡待启用。可以先准备素材和文案。</p>}
      {loading&&<p className="ca-director-pending"><LoaderCircle className="ca-spin" size={14}/>正在恢复编导会话…</p>}
      {page?.hasMore&&<button className="ca-director-older" disabled={older||!!page.activeJobId} onClick={()=>void loadOlder()}>{older?'读取中…':'读取更早的对话'}</button>}
      {!loading&&!page?.messages.length&&!props.review&&<DirectorWelcome story={!flow&&storyCard(props.sceneTask||spec.key,displayName)} guide={flow?undefined:task?.question||props.directorSpec?.chatGuide} suggestions={flow||props.sceneTask?undefined:props.directorSpec?.openingSuggestions} prompt={prompt} disabled={busy} fill={value=>{
        setPrompt(value);
        scroller.current?.parentElement?.querySelector<HTMLTextAreaElement>('.ca-director-composer textarea')?.focus();
      }}/>}
      {page?.messages.map(message=><article key={message.id} data-message-id={message.id} data-status={message.status} data-business-state={message.business?.state||'unverified'} className={'ca-director-message ca-director-message-'+message.role}>
        {message.role==='assistant'?message.status!=='failed'&&<>
          {message.business?.state==='legacy_unverified'&&<p className="ca-director-business-note">旧格式未校验 · 原文保留，可复制或继续对话整理为新稿</p>}
          {message.business?.state==='invalid'&&<p className="ca-director-message-error" role="alert">{message.business.error}</p>}
          {['pending','streaming'].includes(message.status)&&message.outputProtocol&&!inactive?<><p className="ca-director-pending">{reconnecting?'连接暂时中断，正在重新读取原任务…':'编导正在回复…'}{message.content?` 已接收 ${message.content.length} 字符`:''}</p>{message.content&&<details className="ca-director-raw"><summary>查看实时原回复</summary><pre>{message.content}</pre></details>}</>:<ScriptContent text={directorReplyText(message.business)??message.content} references={message.references}/>}
          {message.business?.state==='invalid'&&<details className="ca-director-raw"><summary>查看未通过校验的原回复</summary><pre>{message.content}</pre></details>}
        </>:<div>{referenceLinks(referenceTurnDisplay(message.content),message.references)}
          {message.references.length>0&&<div className="ca-unmentioned-assets">{unmentionedReferences(message.content,message.references)
            .map(tag=><span key={tag}>{referenceLinks(tag,message.references)}</span>)}</div>}
        </div>}
        {message.id===page.latestScriptMessageId&&specReview&&<aside className="ca-spec-review" aria-label="口播规格提醒" style={{borderLeft:'3px solid #cc903b',padding:'8px 12px',margin:'10px 0',lineHeight:1.65,fontSize:13,background:'rgba(206,150,62,.09)'}}>
          <strong>核对一下规格</strong>
          <div>第 {specReview.shot} 镜说了「{specReview.spoken}」，画面还提到「{specReview.visible}」。若只拍一款，建议让人物提问时不报数字，避免观众听错。</div>
          {!prompt.trim()&&!busy&&!page.activeJobId&&<button type="button" style={{textDecoration:'underline',fontSize:'inherit',padding:'5px 0',color:'inherit'}}
            onClick={()=>{if(latestPrompt.current.trim())return;setPrompt(specReview.suggestion);scroller.current?.parentElement?.querySelector<HTMLTextAreaElement>('textarea[aria-label="编导聊天输入"]')?.focus()}}>填入改稿建议 · 不发送</button>}
        </aside>}
        {message.role==='assistant'&&message.status==='completed'&&<footer>
          <button type="button" aria-label={message.business?.state==='ready'?'复制脚本':'复制回复'} title="复制" onClick={()=>void Promise.resolve().then(()=>navigator.clipboard.writeText(directorReplyText(message.business)||message.business?.generationText||message.content)).then(()=>setCopied(message.id)).catch(()=>setError('复制失败，请手动选择正文。'))}><Copy size={15}/>{copied===message.id&&<span role="status">已复制</span>}</button>
          {message.business?.state==='ready'&&<button type="button" disabled={busy||!!page.activeJobId||page.latestScriptMessageId!==message.id||!videoSettings||!getReferences} onClick={()=>void apply(message)} title="带入原稿、素材、时长和声音设置" aria-label={page.latestScriptMessageId===message.id?'应用脚本，进入视频制作':'历史脚本'}>{page.latestScriptMessageId===message.id?'应用脚本':'历史脚本'}</button>}
        </footer>}
        {message.role==='assistant'&&(message.status==='failed'||(message.status==='unknown'&&message.jobId!==pending?.jobId))&&
          <p className="ca-director-message-error" role="alert">{message.error||(message.status==='failed'?'本轮生成失败':'本轮结果待确认')}</p>}
      </article>)}
      {configuredFields.length>0&&<fieldset disabled={busy} className="ca-director-configured-fields"><legend>本编导输入</legend>{configuredFields.map(field=><label key={field.id}><span>{field.title}{field.required?' *':''}</span>{field.type==='select'?<select value={String(selections[field.id]??field.defaultValue??'')} onChange={event=>setSelections(current=>({...current,[field.id]:event.target.value}))}><option value="">请选择</option>{field.options?.map(option=><option key={option} value={option}>{option}</option>)}</select>:field.type==='boolean'?<input type="checkbox" checked={Boolean(selections[field.id]??field.defaultValue??false)} onChange={event=>setSelections(current=>({...current,[field.id]:event.target.checked}))}/>:field.type==='number'?<input type="number" min={field.validation?.min} max={field.validation?.max} value={String(selections[field.id]??field.defaultValue??'')} onChange={event=>setSelections(current=>({...current,[field.id]:event.target.value===''?'':Number(event.target.value)}))}/>:field.type==='textarea'?<textarea maxLength={field.validation?.maxLength||2000} value={String(selections[field.id]??field.defaultValue??'')} onChange={event=>setSelections(current=>({...current,[field.id]:event.target.value}))}/>:<input type="text" maxLength={field.validation?.maxLength||500} value={String(selections[field.id]??field.defaultValue??'')} onChange={event=>setSelections(current=>({...current,[field.id]:event.target.value}))}/>} {field.description&&<small>{field.description}</small>}</label>)}</fieldset>}
      {props.review}
      {pending&&<div className="ca-director-pending" role="status">{inactive?<><span>{pending.status==='unknown'?(pending.error?.replace(/。$/u,'')||'暂未收到结果')+'。已停止等待。原任务不会自动重发。':'已停止等待，已发出的请求可能继续处理。'}{currentCheck?.at?<span style={{whiteSpace:'nowrap'}}>上次查询 {currentCheck.at}</span>:'可从最近记录查看，或新建聊天。'}</span>
        <button type="button" disabled={!!currentCheck?.reading} onClick={()=>{
          if(!page?.activeJobId||currentCheck?.reading)return;
          setReceiptCheck({id:page.activeJobId,reading:true});
          void refresh(page.activeJobId);
        }}>{currentCheck?.reading?'查询中…':'查看原任务'}</button></>:<>
        <button type="button" disabled={stopping} onClick={()=>void stopTurn()}>{stopping?'正在停止…':'停止等待'}</button>
      </>}</div>}
    </div>
    <div className="ca-director-exit">
      {hasWork&&!props.review&&props.sceneTools}
      {awayFromEnd&&<button type="button" className="ca-jump-latest" aria-label="回到最新回复" title="回到最新回复" onClick={scrollToLatest}><ArrowDown size={16}/></button>}
      <button type="button" className="ca-exit-director" onClick={onExit} disabled={busy} title="返回视频制作">退出编导</button>
    </div>
    {visibleIssue&&visibleIssue!=='请先核对商品资料'&&<div className="ca-director-service-error" role="alert">{visibleIssue}{restoreMessage&&<button type="button" disabled={busy||!!page?.activeJobId} onClick={()=>void apply(restoreMessage,true)}>按原稿继续 · 不扣费</button>}<button type="button" disabled={busy||loading} onClick={()=>{setError('');setReadIssue('');if(page)void refresh();else setLoadEpoch(x=>x+1);}}>重新读取</button></div>}
    {!referenceIssue&&needsTopic&&<small role="status">{flow?.key==='source-replay'?'请补充原片分镜或已确认的文稿。':flow?.key==='creative-remake'?'请补充参考创意或原片拆解。':'请补一句具体的生意或商品，例如「我开童装店」。也可以直接添加商品图。'}</small>}
    {referenceIssue&&(flow||hasMaterials||!!prompt.trim())&&<small role="status">{referenceIssue}</small>}
    <div className="ca-director-composer"><fieldset disabled={busy} className="ca-director-attachments ca-director-material-fieldset">{materials}</fieldset>{!busy&&!page?.activeJobId&&!props.review&&props.referenceLine}


      {!prompt&&<span className="ca-director-identity" aria-hidden="true">
        {props.directorIcon&&<img src={props.directorIcon} width={16} height={16} alt=""/>}
        <b>{displayName}</b><span>分析素材，并生成脚本</span>
      </span>}
      <span id={inputHelp} hidden>{displayName}，输入创作要求或修改意见，输入 @ 选择已添加的素材</span>
      <textarea rows={2} aria-label="编导聊天输入" onFocus={()=>setSettingsOpen(false)} onPaste={event=>{
        if(props.review||!props.onPasteImages||busy||page?.activeJobId)return;
        const images=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'));
        if(!images.length)return;
        event.preventDefault();props.onPasteImages(images);
      }} aria-describedby={inputHelp} readOnly={!!props.review} value={prompt} maxLength={8000} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(canSend)void send();}}} placeholder=" "/>
      <footer><button ref={settingsButton} aria-haspopup="dialog" aria-label="配置脚本语言和视频时长" aria-expanded={settingsOpen} disabled={busy} onClick={()=>setSettingsOpen(x=>!x)}><Languages size={13} aria-hidden="true"/> {language} · {duration}s{!audio?' · 静音':''} <ChevronDown size={11} style={{transform:settingsOpen?'rotate(180deg)':undefined}}/></button><span>{prompt.length>8000?'超过 8000 字，请精简后发送':busy?'提交中':inactive?(pending?.status==='unknown'?'待核对':'已停止等待'):pending?'生成中':spec.pendingActivation?'待启用':recentRevision?.status==='failed'&&page?.notChargedJobId===recentRevision.jobId?'本轮未扣费':typeof page?.settledCredits==='number'?<span title="本次对话已结算的编导积分" className="ca-spent">✦ 已消耗 {page.settledCredits?page.settledCredits.toFixed(2):0} 积分</span>:null}</span>{props.onMic&&<button type="button" className="ca-director-mic" aria-label="语音输入" aria-pressed={!!props.listening} disabled={busy} onClick={props.onMic}><Mic size={16}/></button>}<button className="ca-send" title={referenceIssue||'发送编导消息'} aria-label={referenceIssue||'发送编导消息'} disabled={!canSend} onClick={()=>void send()}><ArrowUp size={20}/></button>
        {settingsOpen&&<DirectorParameterMenu limits={limits} trigger={settingsButton} language={language} duration={duration} disabled={busy}
          audio={audio} muteRequested={muteRequested} onAudioChange={props.onAudioChange}
          onLanguage={setLanguage} onDuration={setDuration} onClose={()=>setSettingsOpen(false)}/>}
      </footer>

    </div>
  </div>;
}
