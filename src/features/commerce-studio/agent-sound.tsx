'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {VoiceMediaResults,uploadVoiceMedia,type VoiceMediaSource} from '@/components/vs/VoiceMediaWorkspace';
import {useVoiceMediaRecovery} from '@/components/vs/useVoiceMediaRecovery';
import {ARK_AUDIO_TASKS,VOICE_DUBBING_LANGUAGES,type ArkAudioTask} from '@/lib/vs/advanced-voice-config';
import {ARK_SEED_AUDIO_MODEL,SEED_AUDIO_LIMITS} from '@/lib/vs/seed-audio-config';
import {readVoiceArtifacts,type VoiceArtifact} from '@/lib/vs/voice-artifacts';
import {resolveWorkbenchIdentity,workbenchUserStorageKey,type WorkbenchIdentity} from '@/lib/workbench-user-storage';
import {VOICE_ORDER_WALLET,voiceUnitPrice} from '@/lib/vs/voice-wallet';
import {voiceQuoteRate,readVoiceQuoteConfirmation,type VoiceQuoteConfirmation,isVoiceQuoteRejection} from '@/lib/voice-quote-confirmation';
import {buildClientRequestFingerprint,clearBrowserClientAttempt,resolveBrowserClientAttempt} from '@/lib/browser-client-attempt';
import type {Runtime} from '@/commerce/components/commerce-agent/runtime-ui';
import {DubbingAction} from './dubbing-action';
import './agent-sound.css';

export type SoundInput={id:string;serverId?:string;name:string;type:string;blob?:Blob};
type Props={runtime:Runtime;task:ArkAudioTask;thread:string;text:string;setText:(s:string)=>void;attachments:SoundInput[]};
type Order={fingerprint:string;confirmation:VoiceQuoteConfirmation;seconds?:number};
function identityNow(){
 try{
   const token=localStorage.getItem('auth_token');
   return resolveWorkbenchIdentity({isAuthenticated:!!token,token,user:JSON.parse(localStorage.getItem('auth_user')||'null')});
 }catch{return null;}
}
export function AgentSound(props:Props){
 const [identity]=useState(identityNow);
 if(!identity)return <p role="alert">请重新登录后使用声音工具。</p>;
 return <SoundEditor {...props} identity={identity}/>;
}

function SoundEditor({runtime,task,thread,text,setText,attachments,identity}:Props&{identity:WorkbenchIdentity}){
 const split=task==='audio-separation',translate=task==='video-translation';
 const {modelId,label}=ARK_AUDIO_TASKS[task];
 const [enabled,enable]=useState<boolean>(),[error,fail]=useState(''),[busy,setBusy]=useState(false);
 const [choice,select]=useState(''),[language,setLanguage]=useState('en'),[source,setSource]=useState<VoiceMediaSource>();
 const [subtitle,setSubtitle]=useState<VoiceMediaSource>(),[quote,setQuote]=useState<Order>();
 const [results,show]=useState<VoiceArtifact[]>([]),[saved,save]=useState<string[]>([]);
 const [upload,chooseFile]=useState<File>();
 const lock=useRef(false),live=useRef(true),version=useRef(0);
 const {pending,pendingTask,trackAttempt,untrackAttempt,completion}=useVoiceMediaRecovery(identity);
 // Only reopen on request. Never populate a new conversation's inputs.
 const lastKey=workbenchUserStorageKey('commerce-sound:last:'+task,identity.userId);
 const lastPending=useRef('');
 const [lastOrder,setLastOrder]=useState(()=>{
   try{const id=localStorage.getItem(lastKey)||'';return /^[A-Za-z0-9._:-]{8,128}$/u.test(id)?id:'';}catch{return '';}
 });
 const present=useCallback((id:string,value:unknown)=>{
   const files=readVoiceArtifacts(value);
   if(!files.length){fail('任务已结束，未读取到成品。请在生成历史中核对原单。');return;}
   show(files);
   if(id){
     setLastOrder(id);
     try{localStorage.setItem(lastKey,id);}catch{/* The order remains in server history. */}
   }
 },[lastKey]);
 const auth={Authorization:'Bearer '+identity.token};
 const enabledFor=(type:string)=>type.startsWith('video/')||(split&&type.startsWith('audio/'));
 const usable=attachments.filter(a=>enabledFor(a.type)),selected=choice?runtime.assets.find(a=>a.id===choice):usable.length===1?usable[0]:undefined;
 const candidate=upload||selected;
 const inputKey=upload?['file',upload.name,upload.size,upload.lastModified].join('|'):selected?.id||'';
 const prepared=useRef<{key:string;asset:VoiceMediaSource}|undefined>(undefined);
 const ready=prepared.current?.key===inputKey?source:undefined;
 const payload={voiceWallet:VOICE_ORDER_WALLET,model:ARK_SEED_AUDIO_MODEL,textPrompt:translate?'':text.trim(),references:[],mediaTask:task,sourceAssetId:ready?.assetId,
   ...(translate?{targetLanguage:language,dubbingSubtitleAssetId:subtitle?.assetId}:{})};
 const fingerprint=JSON.stringify(payload);
 const active=quote?.fingerprint===fingerprint?quote:undefined;
 const locked=busy||!!pending;
 useEffect(()=>{
  live.current=true;
  const abort=new AbortController();
  void fetch('/api/voice/advanced-capabilities',{cache:'no-store',headers:{Authorization:'Bearer '+identity.token},signal:abort.signal})
   .then(async r=>{if(!r.ok)throw Error();const reply=await r.json();if(live.current)enable(reply.data?.modelIds?.includes(modelId)===true);})
   .catch(()=>{if(!abort.signal.aborted)fail('暂时无法读取声音模型，请重新打开技能。');});
  return()=>{live.current=false;abort.abort();};
 },[identity.token,modelId]);
 useEffect(()=>{version.current++;setQuote(undefined);setSubtitle(undefined);setSource(undefined);prepared.current=undefined;},[inputKey]);
 useEffect(()=>{
   if(pending&&pendingTask===task)lastPending.current=pending;
   if(!completion)return;
   if('error' in completion)fail(completion.error);
   else if(completion.result.mediaTask===task)present(lastPending.current,completion.result.artifacts);
 },[completion,task,pending,pendingTask,present]);
 async function reopen(){
   const query=new URLSearchParams({clientRequestId:lastOrder,phase:'seed-audio',scope:'workspace'});
   const r=await fetch('/api/voice/generation-status?'+query,{cache:'no-store',headers:auth,signal:AbortSignal.timeout(15000)});
   const {data}=await r.json().catch(()=>({}));
   if(!live.current||identityNow()?.token!==identity.token)return;
   if(!r.ok||data?.state!=='completed'||data.clientRequestId!==lastOrder||data.response?.data?.mediaTask!==task)
     throw Error('这条成品暂时无法读取，请在智音工坊生成历史中核对。');
   present(lastOrder,data.response.data.artifacts);
 }
 async function perform(fn:()=>Promise<void>){
   if(lock.current||pending||!live.current)return;
   lock.current=true;setBusy(true);fail('');
   try{
     if(identityNow()?.token!==identity.token)throw Error('账号已切换，请重新选择素材。');
     await fn();
   }catch(e){if(live.current)fail(e instanceof Error?e.message:'操作未完成，请稍后再试');}
   finally{lock.current=false;if(live.current)setBusy(false);}
 }
 async function prepare(){
   if(!candidate)throw Error('请先选择素材');
   const start=version.current;
   let file:File;
   if(upload)file=upload;
   else{
     if(!selected)throw Error('请选择一条素材');
     const blob='blob' in selected&&selected.blob;
     if(blob)file=new File([blob],selected.name,{type:selected.type});
     else{
       const id=('serverId' in selected&&selected.serverId)||selected.id;
       const r=await fetch('/api/commerce/assets/'+encodeURIComponent(id),{cache:'no-store',redirect:'error'});
       if(!r.ok)throw Error('这条素材暂时无法读取，请重新选择。');
       file=new File([await r.blob()],selected.name,{type:selected.type});
     }
   }
   if(split&&file.type!=='audio/mpeg'&&!['audio/wav','audio/x-wav'].includes(file.type)){
     const data=new FormData();data.set('file',file);
     const r=await fetch('/api/commerce/studio/separate-audio?track=voice',{method:'POST',body:data});
     if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'无法读取这条素材的音轨。');
     file=new File([await r.blob()],'原片音轨.mp3',{type:'audio/mpeg'});
   }
   if(!live.current||version.current!==start||identityNow()?.token!==identity.token)return;
   const media=await uploadVoiceMedia(task,identity.token,file,'media');
   if(!live.current||version.current!==start)return;
   prepared.current={key:inputKey,asset:media};setSource(media);
 }
 async function requestPrice(){
   if(!ready||!enabled)throw Error('请先读取原片');
   const r=await fetch('/api/voice/tts',{method:'POST',headers:{...auth,'Content-Type':'application/json'},
     body:JSON.stringify({...payload,operation:'quote'}),signal:AbortSignal.timeout(25000)});
   const reply=await r.json(),confirmation=readVoiceQuoteConfirmation(reply.data?.confirmation);
   if(!r.ok||!reply.success||reply.data?.quoteOnly!==true||!confirmation||confirmation.voiceWallet!==VOICE_ORDER_WALLET||confirmation.credits!==reply.data.quotedCredits)
     throw Error(reply.message||'暂未获得有效报价，请重新读取。');
   if(live.current)setQuote({fingerprint,confirmation,seconds:reply.data.reservationSeconds});
 }
 async function confirm(){
   if(!active||!enabled||!ready||!live.current)return;
   const input={...payload,format:'mp3',sampleRate:24000};
   const storageKey=workbenchUserStorageKey('voice-workspace:seed-audio',identity.userId);
   const digest=await buildClientRequestFingerprint(input);
   if(!live.current||identityNow()?.token!==identity.token||localStorage.getItem(workbenchUserStorageKey('voice-media-pending',identity.userId)))
     throw Error('请先到智音工坊核对当前账号的处理中任务。');
   const attempt=resolveBrowserClientAttempt({storageKey,fingerprint:digest,prefix:'voice-seed-audio'});
   const id=attempt.clientRequestId;
   trackAttempt(id,task);lastPending.current=id;setQuote(undefined);show([]);
   let res:Response;
   try{
     res=await fetch('/api/voice/tts',{method:'POST',headers:{...auth,'Content-Type':'application/json','Idempotency-Key':id},
      body:JSON.stringify({...input,client_request_id:id,confirmed_voice_quote:active.confirmation})});
   }catch{throw Error('连接中断，正在核对原任务，请勿重复提交。');}
   const reply=await res.json().catch(()=>({}));
   if(res.status===202||(res.status===409&&reply.data?.requestId))return;
   if(res.ok&&reply.success){
     untrackAttempt(id);clearBrowserClientAttempt(storageKey,id);
     if(live.current)present(id,reply.data?.artifacts);
     return;
   }
   if(isVoiceQuoteRejection(reply.code)||reply.data?.upstreamSubmitted===false||reply.provider_call_started===false||reply.data?.provider_call_started===false){
     untrackAttempt(id);clearBrowserClientAttempt(storageKey,id);
   }
   throw Error(reply.message||'请先核对任务状态。');
 }
 function trackName(artifact:VoiceArtifact,index:number){
   if(artifact.kind==='video')return '成片';
   const names:Record<string,string>={speaker:'人声',sfx:'音效',bgm:'背景音乐',composite:'复合音轨'};
   return names[artifact.track||'']||('音轨 '+(index+1));
 }
 async function importAsset(artifact:VoiceArtifact,index:number){
   if(saved.includes(artifact.id))return;
   const r=await fetch(artifact.url,{headers:auth});
   if(!r.ok)throw Error('成品暂时无法读取，请在智音工坊生成历史中核对。');
   const blob=await r.blob(),type=artifact.contentType||blob.type;
   const ext=type==='audio/mpeg'?'mp3':type==='video/quicktime'?'mov':type.split('/')[1];
   if(identityNow()?.token!==identity.token||!live.current)throw Error('账号已切换');
   await runtime.upload(new File([blob],label+'-'+trackName(artifact,index)+'-'+artifact.id.slice(-8)+'.'+ext,{type}));
   if(live.current)save(v=>[...v,artifact.id]);
 }

 const max=SEED_AUDIO_LIMITS[ARK_SEED_AUDIO_MODEL].maxPromptLength;
 return <section className="cs-agent-sound" aria-label={label}>
  {enabled===false?<p role="status">当前账号未开放{label}。</p>:<>
   <div className="cs-sound-line">
    <select aria-label="声音源素材" value={choice} disabled={locked} onChange={e=>{chooseFile(undefined);select(e.target.value);}}>
     <option value="">{usable.length===1?'使用附件 · '+usable[0].name:split?'选择音频或视频':'选择视频'}</option>
     {runtime.assets.filter(a=>enabledFor(a.type)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
    <label>本地上传<input type="file" aria-label="本地声音素材" accept={split?'audio/*,video/*':'video/mp4,video/quicktime'} disabled={locked}
      onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f){chooseFile(f);select('');prepared.current=undefined;setSource(undefined);setSubtitle(undefined);setQuote(undefined);}}}/></label>
    {candidate&&!ready&&<button type="button" disabled={!enabled||locked} onClick={()=>void perform(prepare)}>读取素材</button>}
   </div>
   <small>{ready?ready.name+' · '+ready.duration.toFixed(1)+' 秒':candidate?candidate.name:split?'可用 2–360 秒的音频或有声视频。':translate?'请选择含中文或英文对白的 4–360 秒视频。':'可用 4–360 秒的有声或无声视频。'}</small>
   {translate?<div className="cs-sound-line">
    <select aria-label="目标配音语言" disabled={locked} value={language} onChange={e=>{setLanguage(e.target.value);setSubtitle(undefined);setQuote(undefined);}}>
     {VOICE_DUBBING_LANGUAGES.map(([code,title])=><option key={code} value={code}>{title}</option>)}
    </select>
    {subtitle?<button type="button" disabled={locked} onClick={()=>setSubtitle(undefined)}>{subtitle.name} ×</button>:<label>指定译文 SRT（可选）<input type="file" aria-label="上传译文字幕" accept=".srt" disabled={locked||!ready}
      onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f&&ready)void perform(async()=>{
       const file=await uploadVoiceMedia(task,identity.token,f,'subtitle');if(file.duration>ready.duration)throw Error('字幕结束时间超出片长。');
       if(live.current)setSubtitle(file);
      });}}/></label>}
   </div>:<label>{split?'分轨要求':'台词与声音要求'}<textarea aria-label={split?'分轨要求':'台词与声音要求'} rows={2} maxLength={max}
     value={text} disabled={locked} placeholder={split?'例如，把人声、环境声和音乐各输出一轨':'例如，转身时说“早上好”，保留脚步声，加轻柔的音乐。'}
     onChange={e=>setText(e.target.value)}/></label>}
   {split&&<div className="cs-sound-line">{['提取人声','保留音乐和环境声','人声、配乐、音效各输出一轨'].map(v=><button type="button" key={v} disabled={locked} onClick={()=>setText(v)}>{v}</button>)}</div>}
   <div className="cs-sound-line">
    {pending?<span role="status">正在核对原任务，可在生成历史中续看。</span>:active?<><span>{voiceUnitPrice(voiceQuoteRate(active.confirmation),'分钟')} · {split?'按各音轨原始时长合计':'按原始时长'}，生成成功后扣费</span>
      <button type="button" disabled={locked} onClick={()=>void perform(confirm)}>确认并开始{label}</button>
      <button type="button" disabled={locked} onClick={()=>setQuote(undefined)}>取消</button></>:
      <button type="button" disabled={!enabled||!ready||locked||(!translate&&(!text.trim()||text.length>max))} onClick={()=>void perform(requestPrice)}>查看{label}费用</button>}
    {!locked&&!active&&!results.length&&lastOrder&&<button type="button" onClick={()=>void perform(reopen)}>查看上次成品</button>}
     <a href="/voice-studio/workspace" target="_blank" rel="noopener noreferrer">智音工坊</a>
   </div>
   {busy&&<small role="status">处理中…</small>}
   {results.length>0&&<><VoiceMediaResults artifacts={results} token={identity.token}/>
    <div className="cs-sound-save" aria-label="存入带货素材库">
      {results.filter(a=>['video','audio'].includes(a.kind)).map((a,i)=><button type="button" key={a.id} disabled={locked||saved.includes(a.id)}
        onClick={()=>void perform(()=>importAsset(a,i))}>{saved.includes(a.id)?trackName(a,i)+'已存入素材库':'将'+trackName(a,i)+'存入素材库'}</button>)}
    </div></>}
  </>}
  {error&&<p role="alert">{error}</p>}
  {translate&&<details><summary>逐句配音 · 使用现有时间轴</summary>
    <DubbingAction thread={thread} skill="video-dub" runtime={runtime} onTranslate={setText}/></details>}
 </section>;
}
