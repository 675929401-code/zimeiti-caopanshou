'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {AlertTriangle,ArrowLeft,CheckCircle2,Clapperboard,Clock3,Download,Headphones,LoaderCircle,Mic2,RefreshCw} from 'lucide-react';
import {api,type UIAsset} from './runtime-ui';
import {readBrowserWorkbenchIdentity} from '@/lib/workbench-user-storage';
import {VOICE_ORDER_WALLET as wallet,voicePayment,voiceMoney,type VoiceWallet} from '@/lib/vs/voice-wallet';
import {TTS3_MODEL} from '@/lib/vs/advanced-voice-config';
import {referenceVoiceName} from './video-sound-summary';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';
import './voice-synthesis.css';

type VoiceParameters={speedRatio:number;pitch:number;emotion:string;format:'mp3'|'wav'|'ogg';sampleRate:16000|24000|48000};
type VoiceCatalogEntry={
 voiceId:string;name:string;description:string;gender:string;language:string;engine:'volcano';speakerId:string;
 modelId:string;providerModelId:string;providerResourceId:string;available:boolean;priceConfigured:boolean;generationReady:boolean;readinessMessage?:string;
};
type OwnedVoiceDraft={jobId:string;voiceId:string;speakerId:string;text:string;parameters:VoiceParameters};
type VoiceQuote={
 wallet:VoiceWallet;walletAmount:number;unitPrice?:number;
 schema:'commerce-voice-quote/v1';id:string;status:'quoted'|'confirmed';voiceId:string;voiceName:string;modelId:string;
 providerModelId:string;providerResourceId:string;configHash:string;textHash:string;textLength:number;parameters:VoiceParameters;
 payableTotal:number;currency:'CNY';createdAt:number;expiresAt:number;jobId?:string;
};
type VoiceStatus='billing_pending'|'queued'|'running'|'submission_unknown'|'saving'|'succeeded'|'failed'|'cancelled';
type BillingState='charge_pending'|'not_charged'|'charged'|'refund_pending'|'refunded'|'revenue_pending'|'revenue_recorded'|'reconciliation_required';
type VoiceAsset={id:string;name:string;type:string;size:number;url?:string};
type CommerceVideoAsset={id:string;name:string;type:string;size:number;url:string};
type VoiceReplaceJob={
 id:string;requestId:string;requestedMode:'replace'|'mix';effectiveMode:'replace'|'mix';status:'queued'|'running'|'succeeded'|'failed';
 progress:number;error?:string;resultAsset?:CommerceVideoAsset;resultProbe?:{duration:number;hasAudio:boolean};
};
type VoiceJob={
 wallet:VoiceWallet;walletAmount:number;
 schema:'commerce-voice-job/v1';id:string;quoteId:string;status:VoiceStatus;voiceId:string;voiceName:string;modelId:string;
 providerModelId:string;textHash:string;textLength:number;parameters:VoiceParameters;payableTotal:number;currency:'CNY';
 billing:{state:BillingState;amount:number;balanceAfter?:number;chargedAt?:number;refundedAt?:number;revenueRecordedAt?:number;error?:string};
 dispatch?:{state:string;startedAt:number;acknowledgedAt?:number;completedAt?:number};asset?:VoiceAsset;error?:string;
 createdAt:number;updatedAt:number;events:Array<{at:number;stage:string}>;
};

const statusText:Record<VoiceStatus,string>={billing_pending:'等待再次确认支付',queued:'已进入队列',running:'正在合成',submission_unknown:'提交结果待人工对账',saving:'正在保存音频',succeeded:'已完成',failed:'已失败',cancelled:'已取消'};
const billingText:Record<BillingState,string>={charge_pending:'未完成扣费',not_charged:'未扣费',charged:'已扣费',refund_pending:'退款处理中',refunded:'已退款',revenue_pending:'收益记录中',revenue_recorded:'结算完成',reconciliation_required:'需要人工对账'};
const inProgress=new Set<VoiceStatus>(['queued','running','saving']);

function dateText(value:number|undefined){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('zh-CN');}
function payment(item:VoiceQuote|VoiceJob){return voicePayment(item.wallet||'cash',item.payableTotal,item.walletAmount);}
function missingVoiceResult(job:VoiceJob){
  if(job.status==='succeeded')return '这笔配音已完成，但当前找不到音频文件。可刷新历史重新检查，原结算记录已保留。';
  if(job.error)return job.error;
  if(job.status==='failed')return '配音未完成，请查看任务和结算详情。';
  if(job.status==='cancelled')return '本次合成已取消。';
  if(job.status==='submission_unknown')return '请先核对原任务结果，避免重复提交。';
  if(job.status==='billing_pending')return '等待确认支付后再开始合成。';
  return '任务完成后，音频会出现在这里。';
}
function assetUrl(job:VoiceJob){return job.asset?.url||(job.asset?`/api/commerce/assets/${encodeURIComponent(job.asset.id)}`:'');}

export function VoiceSynthesisStudio({onBack,onNotice,initialVoiceId,onUseAudio}:{onBack:()=>void;onNotice:(message:string)=>void;initialVoiceId?:string;onUseAudio?:(result:UIAsset)=>void}){
 const embedded=!!onUseAudio;
 const [voices,setVoices]=useState<VoiceCatalogEntry[]>([]),[voiceId,setVoiceId]=useState('');
 const [text,setText]=useState(''),[speedRatio,setSpeedRatio]=useState(1),[pitch,setPitch]=useState(0),[emotion,setEmotion]=useState('neutral');
 const [format,setFormat]=useState<VoiceParameters['format']>('mp3'),[sampleRate,setSampleRate]=useState<VoiceParameters['sampleRate']>(24000);
 const [offer,setQuote]=useState<(VoiceQuote&{inputFingerprint:string})|null>(null),[jobs,setJobs]=useState<VoiceJob[]>([]),[pickedJob,setSelectedJob]=useState<VoiceJob|null>(null);
 // The library card supplies the initial selection. Keep embedded history bound
 // to the live selector even if a previous refresh resolves after a switch.
 const selectedJob=embedded&&pickedJob?.voiceId!==voiceId
  ?jobs.find(job=>job.voiceId===voiceId)??null:pickedJob;
 const quotePanel=useRef<HTMLDivElement>(null);
 const [busy,setBusy]=useState<'loading'|'quote'|'confirm'|'refresh'|'restore'|'reconcile'|'request'|'retry-charge'|'cancel-charge'|'apply-load'|'apply-submit'|''>('loading'),[error,setError]=useState('');
 const [applyOpen,setApplyOpen]=useState(false),[videoAssets,setVideoAssets]=useState<CommerceVideoAsset[]>([]),[videoAssetId,setVideoAssetId]=useState(''),[replaceMode,setReplaceMode]=useState<'replace'|'mix'>('replace'),[replaceJob,setReplaceJob]=useState<VoiceReplaceJob|null>(null);
 const confirmRequest=useRef<{quoteId:string;clientRequestId:string}>({quoteId:'',clientRequestId:''});
 const replaceRequest=useRef<{fingerprint:string;requestId:string}>({fingerprint:'',requestId:''});
 const mounted=useRef(true);
 const [initialUser]=useState(()=>readBrowserWorkbenchIdentity()?.userId);
 const editor=useRef<HTMLTextAreaElement>(null);
 const [draftError,setDraftError]=useState('');
 const [restored,setRestored]=useState(false);
 const characters=useMemo(()=>[...text.trim()].length,[text]);
 const parameters=useMemo<VoiceParameters>(()=>({speedRatio,pitch,emotion:emotion.trim().toLowerCase()||'neutral',format,sampleRate}),[speedRatio,pitch,emotion,format,sampleRate]);
 const inputFingerprint=useMemo(()=>JSON.stringify({voiceId,text:text.trim(),parameters,wallet}),[voiceId,text,parameters]);
 // A response can arrive after the user has edited the line or changed the speaker.
 const quote=offer?.inputFingerprint===inputFingerprint&&offer.voiceId===voiceId?offer:null;
 const selectedVoice=voices.find(voice=>voice.voiceId===voiceId);
 const isThree=selectedVoice?.modelId===TTS3_MODEL;
 const models=Array.from(new Set(voices.map(v=>v.modelId)));
 const voiceOptions=voices.filter(v=>!selectedVoice||v.modelId===selectedVoice.modelId);
 const changeVoice=(id:string)=>{
   setVoiceId(id);setQuote(null);setDraftError('');setError('');
   if(embedded)setSelectedJob(jobs.find(job=>job.voiceId===id)??null);
 };
 const changeModel=(model:string)=>{
   const voice=voices.find(v=>v.modelId===model&&v.generationReady)??voices.find(v=>v.modelId===model);
   if(!voice)return;
   changeVoice(voice.voiceId);setEmotion('neutral');setFormat('mp3');setSampleRate(24000);
 };

 const billingSignature=jobs.map(job=>[job.id,job.billing.state,job.billing.chargedAt,job.billing.refundedAt].join(':')).sort().join('|');
 const walletState=useRef('');
 useEffect(()=>{
   if(!billingSignature||walletState.current===billingSignature)return;
   walletState.current=billingSignature;
   try{invalidatePaymentWallet(localStorage.getItem('auth_token')||'');}catch{/* The receipt remains authoritative. */}
 },[billingSignature]);
 const loadJobs=useCallback(async(silent=false)=>{
  if(!silent)setBusy('refresh');
  try{
   const result=await api<{jobs:VoiceJob[]}>('/api/commerce/voice-synthesis');
   if(!mounted.current)return;
   setJobs(result.jobs||[]);
   setSelectedJob(current=>current?(result.jobs||[]).find(job=>job.id===current.id)||null:(result.jobs||[]).find(job=>!initialVoiceId||job.voiceId===initialVoiceId)||null);
   if(!silent)setError('');
  }catch(reason){if(mounted.current&&!silent)setError((reason as Error).message);}
  finally{if(mounted.current&&!silent)setBusy('');}
 },[initialVoiceId]);

 useEffect(()=>{
  let live=true;
  mounted.current=true;
  void Promise.all([api<{voices:VoiceCatalogEntry[]}>('/api/commerce/voice-synthesis?action=catalog'),api<{jobs:VoiceJob[]}>('/api/commerce/voice-synthesis')])
   .then(([catalog,history])=>{
    if(!live||!mounted.current)return;
    const rows=catalog.voices||[];setVoices(rows);
    setVoiceId(current=>initialVoiceId?(rows.find(v=>v.voiceId===initialVoiceId)?.voiceId||''):(current||rows.find(voice=>voice.generationReady)?.voiceId||rows.find(voice=>voice.available&&voice.priceConfigured)?.voiceId||rows[0]?.voiceId||''));
    setJobs(history.jobs||[]);setSelectedJob((history.jobs||[]).find(job=>!initialVoiceId||job.voiceId===initialVoiceId)||null);
    setError(initialVoiceId&&!rows.some(v=>v.voiceId===initialVoiceId)?'此音色已下架，请返回音色库重新选择。':'');
   })
   .catch(reason=>{if(live&&mounted.current)setError((reason as Error).message);})
   .finally(()=>{if(live&&mounted.current)setBusy('');});
  return()=>{live=false;mounted.current=false;};
 },[initialVoiceId]);
 useEffect(()=>{setQuote(null);setError('');},[inputFingerprint]);
 useEffect(()=>{
  if(quote)quotePanel.current?.scrollIntoView({block:'nearest',inline:'nearest'});
 },[quote]);
 useEffect(()=>{setApplyOpen(false);setVideoAssets([]);setVideoAssetId('');setReplaceJob(null);replaceRequest.current={fingerprint:'',requestId:''};},[selectedJob?.id]);
 useEffect(()=>{
  if(!jobs.some(job=>inProgress.has(job.status)))return;
  const timer=setInterval(()=>void loadJobs(true),4000);return()=>clearInterval(timer);
 },[jobs,loadJobs]);
 useEffect(()=>{
  if(!replaceJob||!['queued','running'].includes(replaceJob.status))return;
  const timer=setInterval(()=>{
   void api<{job:VoiceReplaceJob}>(`/api/commerce/voice-replace?id=${encodeURIComponent(replaceJob.id)}`)
    .then(result=>{if(mounted.current)setReplaceJob(result.job);})
    .catch(reason=>{if(mounted.current)setError((reason as Error).message);});
  },2500);
  return()=>clearInterval(timer);
 },[replaceJob]);

 async function createQuote(){
  if(!voiceId){setError('当前没有可选择的音色。');return;}
  if(!text.trim()){setError('请先填写要合成的文字。');return;}
  if(characters>5000){setError('合成文字超过 5000 字上限。');return;}
  setBusy('quote');setError('');
  try{
   const result=await api<{quote:VoiceQuote}>('/api/commerce/voice-synthesis',{action:'quote',voiceId,text:text.trim(),parameters,wallet});
   if(!mounted.current)return;
   if(result.quote.wallet!==wallet || result.quote.walletAmount!==result.quote.payableTotal)throw Error('报价已失效，请重新获取。');
   setQuote({...result.quote,inputFingerprint});
   confirmRequest.current={quoteId:result.quote.id,clientRequestId:crypto.randomUUID()};
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function confirmQuote(){
  if(!quote||!selectedVoice?.generationReady)return;
  const accepted=window.confirm(`将从现金余额支付 ${payment(quote)}，用「${quote.voiceName}」合成 ${quote.textLength} 个字符，输出 ${quote.parameters.format.toUpperCase()}。确认支付并开始合成吗？`);
  if(!accepted)return;
  if(confirmRequest.current.quoteId!==quote.id)confirmRequest.current={quoteId:quote.id,clientRequestId:crypto.randomUUID()};
  setBusy('confirm');setError('');
  try{
   const result=await api<{job:VoiceJob}>('/api/commerce/voice-synthesis',{action:'confirm',quoteId:quote.id,clientRequestId:confirmRequest.current.clientRequestId});
   if(!mounted.current)return;
   setSelectedJob(result.job);setJobs(current=>[result.job,...current.filter(job=>job.id!==result.job.id)]);
   setQuote(null);
   if(!embedded)onNotice(result.job.status==='queued'?'语音任务已确认并进入队列。':'已读回同一确认请求的任务状态，没有重复提交。');
   void loadJobs(true);
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function restoreDraft(job:VoiceJob){
  if(busy||job.status!=='succeeded'||(embedded&&job.voiceId!==voiceId))return;
  const sameAccount=()=>!!initialUser&&readBrowserWorkbenchIdentity()?.userId===initialUser;
  if(!sameAccount()){setDraftError('登录账号已变化，请重新打开配音页。');return;}
  if((text||speedRatio!==1||pitch!==0||emotion!=='neutral'||format!=='mp3'||sampleRate!==24000||offer)&&
     !window.confirm('载入这笔配音的原文、音色和参数，将替换当前编辑内容并清除报价。继续吗？'))return;
  setBusy('restore');setDraftError('');
  try{
   const {draft}=await api<{draft:OwnedVoiceDraft}>('/api/commerce/voice-synthesis',{action:'restore-draft',id:job.id},'POST',{});
   if(!mounted.current)return;
   if(!sameAccount())throw Error('登录账号已变化，请重新打开配音页。');
   if(draft.jobId!==job.id||draft.voiceId!==job.voiceId||!voices.some(v=>v.voiceId===draft.voiceId&&v.speakerId===draft.speakerId)){
    throw Error('原音色已更改或下架，已保留当前编辑内容。');
   }
   const p=draft.parameters;
   setQuote(null);setError('');setVoiceId(draft.voiceId);setText(draft.text);
   setSpeedRatio(p.speedRatio);setPitch(p.pitch);setEmotion(p.emotion);setFormat(p.format);setSampleRate(p.sampleRate);
   setRestored(true);
   requestAnimationFrame(()=>{if(mounted.current){editor.current?.focus();editor.current?.scrollIntoView({block:'nearest'});}});
  }catch(reason){if(mounted.current)setDraftError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function selectHistory(job:VoiceJob){
  setDraftError('');
  setSelectedJob(job);setError('');
  try{
   const result=await api<{job:VoiceJob}>(`/api/commerce/voice-synthesis?id=${encodeURIComponent(job.id)}`);
   if(!mounted.current)return;
   setSelectedJob(current=>current?.id===job.id?result.job:current);setJobs(current=>current.map(row=>row.id===job.id?result.job:row));
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
 }

 async function resolveUnknown(action:'retry-save'|'request-reconciliation'){
  if(!selectedJob||selectedJob.status!=='submission_unknown')return;
  setBusy(action==='retry-save'?'reconcile':'request');setError('');
  try{
   const result=await api<{job:VoiceJob}>('/api/commerce/voice-synthesis',{action,id:selectedJob.id});
   if(!mounted.current)return;
   setSelectedJob(result.job);setJobs(current=>[result.job,...current.filter(job=>job.id!==result.job.id)]);
   onNotice(action==='retry-save'?'已检查原任务的音频，没有重复合成。':'已提交人工核对申请，核对期间不会重新合成。');
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function resolvePendingCharge(action:'retry-charge'|'cancel-pending-charge'){
  if(!selectedJob||selectedJob.status!=='billing_pending'||selectedJob.billing.state!=='charge_pending')return;
  if(action==='retry-charge' && selectedJob.wallet!==wallet)return;
  if(action==='retry-charge'&&!window.confirm(`将为原任务再次尝试支付 ${payment(selectedJob)}。确认继续吗？`))return;
  setBusy(action==='retry-charge'?'retry-charge':'cancel-charge');setError('');
  try{
   const result=await api<{job:VoiceJob}>('/api/commerce/voice-synthesis',{action,id:selectedJob.id});
   if(!mounted.current)return;
   setSelectedJob(result.job);setJobs(current=>[result.job,...current.filter(job=>job.id!==result.job.id)]);
   onNotice(action==='retry-charge'?'已重新确认这笔支付，请查看任务状态。':'已取消任务，未扣款。');
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function openApplyToVideo(){
  if(!selectedJob?.asset||selectedJob.status!=='succeeded')return;
  setBusy('apply-load');setError('');
  try{
   const result=await api<{assets:CommerceVideoAsset[]}>('/api/commerce/assets');
   if(!mounted.current)return;
   const videos=(result.assets||[]).filter(asset=>asset.type.startsWith('video/'));
   setVideoAssets(videos);setVideoAssetId(current=>videos.some(asset=>asset.id===current)?current:videos[0]?.id||'');setApplyOpen(true);
   if(!videos.length)setError('当前素材库没有可应用配音的视频，请先上传或生成视频。');
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 async function applyVoiceToVideo(){
  if(!selectedJob?.asset||!videoAssetId)return;
  const fingerprint=`${selectedJob.asset.id}:${videoAssetId}:${replaceMode}`;
  if(replaceRequest.current.fingerprint!==fingerprint)replaceRequest.current={fingerprint,requestId:crypto.randomUUID()};
  setBusy('apply-submit');setError('');
  try{
   const result=await api<{job:VoiceReplaceJob}>('/api/commerce/voice-replace',{action:'create',videoAssetId,audioAssetId:selectedJob.asset.id,mode:replaceMode,requestId:replaceRequest.current.requestId});
   if(!mounted.current)return;
   setReplaceJob(result.job);onNotice(result.job.status==='succeeded'?'配音成片已就绪。':'已开始合成，完成后可在任务中查看成片。');
  }catch(reason){if(mounted.current)setError((reason as Error).message);}
  finally{if(mounted.current)setBusy('');}
 }

 const url=selectedJob?assetUrl(selectedJob):'';
 return <main className="ca-voice" data-testid="commerce-voice-synthesis">
  <header className="ca-voice-head">
   <button type="button" onClick={onBack} disabled={busy==='confirm'}><ArrowLeft size={17}/>{embedded?'返回音色库':'返回'}</button>
   <div><h1>{embedded?'制作声音参考':'语音合成'}</h1><p>{embedded?'合成一小段清晰人声供视频参考，正式台词写在视频文案中。语音合成与视频分别计费。':'选择音色后输入文案，确认费用再合成。'}</p></div>
  </header>
  <div className="ca-voice-layout">
   <section className="ca-voice-compose" inert={busy==='restore'} onChangeCapture={()=>setRestored(false)}>
    <div className="ca-voice-card">
     <div className="ca-voice-title"><div><h2>文字与音色</h2><p role="status">{restored?'原稿已载入。编辑后请重新报价。':'查看报价不会扣费。'}</p></div></div>
     <label className="ca-voice-text"><span>{embedded?'参考音示例文字':'合成文字'} <b>{characters} / 5000</b></span><textarea ref={editor} value={text} maxLength={5000} onChange={event=>setText(event.target.value)} placeholder={embedded?'输入一句短话，示范希望听到的音色和语气。':'输入要合成的商品口播、旁白或配音文字。'}/></label>
     <div className="ca-voice-selection">
     {selectedVoice&&<label className="ca-voice-field"><span>{embedded?'音色分组':'配音模型'}</span><select aria-label={embedded?'音色分组':'配音模型'} value={selectedVoice.modelId} disabled={!!busy||models.length<2} onChange={event=>changeModel(event.target.value)}>{models.map(model=><option key={model} value={model}>{embedded&&model===TTS3_MODEL?'特色音色':embedded&&model==='seed-tts-2.0'?'常用音色':model===TTS3_MODEL?'Seed TTS 3.0':model==='seed-tts-2.0'?'Seed TTS 2.0':model}</option>)}</select></label>}
     <label className="ca-voice-field"><span>音色</span><select aria-label="音色" value={voiceId} onChange={event=>changeVoice(event.target.value)} disabled={!!busy||!voices.length}><option value="" disabled>选择音色</option>{voiceOptions.map(voice=><option key={voice.voiceId} value={voice.voiceId} disabled={!voice.available||!voice.priceConfigured}>{embedded?referenceVoiceName(voice.name):voice.name} · {voice.language}{!voice.available?'（暂不可用）':!voice.priceConfigured?'（暂无报价）':!voice.generationReady?'（仅报价）':'（可合成）'}</option>)}</select></label>
     </div>
      {selectedVoice&&<><div className="ca-voice-model"><span><small>音色说明</small><strong>{selectedVoice.description||`${selectedVoice.gender} · ${selectedVoice.language}`}</strong></span></div>{!selectedVoice.generationReady&&<p className="ca-voice-billing-error">{!selectedVoice.available?'此音色的服务尚未开通。':!selectedVoice.priceConfigured?'此音色暂无有效报价。':'本音色目前仅可查看报价。要生成配音，请选择标有“可合成”的音色。'}</p>}</>}
    </div>
    <div className="ca-voice-card">
     <details className="ca-voice-tuning">
      <summary><strong>声音参数</strong><span>{speedRatio.toFixed(2)}× · {format.toUpperCase()} · {sampleRate / 1000} kHz</span></summary>
     <div className="ca-voice-fields">
      <label><span>语速 <b>{speedRatio.toFixed(2)}×</b></span><input type="range" min={0.5} max={2} step={0.05} value={speedRatio} onChange={event=>setSpeedRatio(Number(event.target.value))}/></label>
      <label><span>音调 <b>{pitch>0?'+':''}{pitch}</b></span><input type="range" min={-12} max={12} step={1} value={pitch} onChange={event=>setPitch(Number(event.target.value))}/></label>
      {!isThree&&<label><span>情绪</span><select value={emotion} onChange={event=>setEmotion(event.target.value)}><option value="neutral">自然</option><option value="happy">愉快</option><option value="sad">悲伤</option><option value="angry">生气</option>{!['neutral','happy','sad','angry'].includes(emotion)&&<option value={emotion}>{emotion}</option>}</select></label>}
      <label><span>格式</span><select value={format} onChange={event=>{setFormat(event.target.value as VoiceParameters['format']);if(isThree&&event.target.value==='ogg')setSampleRate(48000);}}><option value="mp3">MP3</option>{!isThree&&<option value="wav">WAV</option>}<option value="ogg">OGG</option></select></label>
      <label><span>采样率</span><select disabled={isThree&&format==='ogg'} value={sampleRate} onChange={event=>setSampleRate(Number(event.target.value) as VoiceParameters['sampleRate'])}><option value={16000}>16 kHz</option><option value={24000}>24 kHz</option><option value={48000}>48 kHz</option></select></label>
     </div>
     </details>
     {!quote?<button className="ca-voice-primary" type="button" disabled={!!busy||!selectedVoice?.available||!selectedVoice?.priceConfigured||!text.trim()} onClick={()=>void createQuote()}>{busy==='quote'?<LoaderCircle className="ca-spin" size={17}/>:<Mic2 size={17}/>}获取准确报价</button>:<div ref={quotePanel} className="ca-voice-quote" data-testid="commerce-voice-quote">
      <div><span><small>应付金额</small><strong>{payment(quote)}</strong></span><span><small>音色</small><strong>{quote.voiceName}</strong></span><span><small>计费字符</small><strong>{quote.textLength}</strong></span></div>
      <dl><div><dt>格式</dt><dd>{quote.parameters.format.toUpperCase()}</dd></div><div><dt>采样率</dt><dd>{quote.parameters.sampleRate/1000} kHz</dd></div><div><dt>报价有效至</dt><dd>{dateText(quote.expiresAt)}</dd></div></dl>
      <p>{selectedVoice?.generationReady?(quote.unitPrice ? voiceMoney(quote.unitPrice)+'/千字符'+(isThree?' · 汉字计 2 个字符':''):'请确认所选音色和本次费用。'):'此音色仅供查看报价，暂不能支付或合成。'}</p>
      <button className="ca-voice-primary" type="button" disabled={!!busy||!selectedVoice?.generationReady} onClick={()=>void confirmQuote()}>{busy==='confirm'?<LoaderCircle className="ca-spin" size={17}/>:<CheckCircle2 size={17}/>}确认支付 {payment(quote)}</button>
     </div>}
     {error&&<p className="ca-voice-error" role="alert">{error}</p>}
    </div>
   </section>
   <aside className="ca-voice-history">
    <header><div><h2>任务与结果</h2><p>可随时回来试听和下载已完成的配音。</p></div><button type="button" title="刷新历史" disabled={!!busy} onClick={()=>void loadJobs()}><RefreshCw className={busy==='refresh'?'ca-spin':''} size={16}/></button></header>
    <div className="ca-voice-preview">
     {selectedJob?<>
       <div className={`ca-voice-status is-${selectedJob.status}`}><span>{statusText[selectedJob.status]}</span><time>{dateText(selectedJob.updatedAt)}</time>
        {selectedJob.status==='succeeded'&&<button className="ca-voice-restore" type="button" disabled={!!busy} onClick={()=>void restoreDraft(selectedJob)}>{busy==='restore'?'读取中…':'用原稿编辑'}</button>}
       </div>
       {draftError&&<p className="ca-voice-error" role="alert">{draftError}</p>}
       {selectedJob.status==='billing_pending'&&selectedJob.billing.state==='charge_pending'&&<div className="ca-voice-unknown" role="alert"><AlertTriangle size={19}/><div><strong>本次扣费没有完成</strong><p>{selectedJob.wallet===wallet?'请核对付款状态，再决定重试或取消。':'请取消这笔旧任务，重新获取现金报价。'}</p><div>{selectedJob.wallet===wallet&&<button type="button" disabled={!!busy} onClick={()=>void resolvePendingCharge('retry-charge')}>{busy==='retry-charge'?<LoaderCircle className="ca-spin" size={13}/>:<RefreshCw size={13}/>}再次确认支付</button>}<button type="button" disabled={!!busy} onClick={()=>void resolvePendingCharge('cancel-pending-charge')}>{busy==='cancel-charge'?<LoaderCircle className="ca-spin" size={13}/>:<AlertTriangle size={13}/>}取消未扣款任务</button></div></div></div>}
      {selectedJob.status==='submission_unknown'&&<div className="ca-voice-unknown" role="alert"><AlertTriangle size={19}/><div><strong>暂时无法确认合成结果，需要人工对账</strong><p>系统不会自动重发，也不会自动退款。请先检查已保存的音频。没有找到成品时，可申请人工核对。</p><div><button type="button" disabled={!!busy} onClick={()=>void resolveUnknown('retry-save')}>{busy==='reconcile'?<LoaderCircle className="ca-spin" size={13}/>:<RefreshCw size={13}/>}仅检查已保存音频</button><button type="button" disabled={!!busy} onClick={()=>void resolveUnknown('request-reconciliation')}>{busy==='request'?<LoaderCircle className="ca-spin" size={13}/>:<AlertTriangle size={13}/>}提交人工对账申请</button></div><small>任务号 {selectedJob.id}</small></div></div>}
       {url?<><audio controls preload="metadata" src={url}/><div className="ca-voice-result"><span><strong>{selectedJob.asset?.name||'语音结果'}</strong><small>{selectedJob.asset?.type} · {selectedJob.asset?.size?`${Math.max(1,Math.round(selectedJob.asset.size/1024))} KB`:''}</small></span><a href={`${url}${url.includes('?')?'&':'?'}download=1`} download><Download size={14}/>下载</a></div>{onUseAudio?<div className="ca-voice-apply"><button type="button" disabled={!!busy||selectedJob.status!=='succeeded'||!selectedJob.asset||selectedJob.voiceId!==voiceId} onClick={()=>{
           const asset=selectedJob.asset;
           if(!asset||selectedJob.status!=='succeeded'||selectedJob.voiceId!==voiceId)return;
           onUseAudio({...asset,url,source:'generated',jobId:selectedJob.id,createdAt:selectedJob.createdAt});
         }}><CheckCircle2 size={15}/>用作声音参考</button></div>:<div className="ca-voice-apply"><button type="button" disabled={!!busy} onClick={()=>void openApplyToVideo()}>{busy==='apply-load'?<LoaderCircle className="ca-spin" size={14}/>:<Clapperboard size={14}/>}应用到视频</button>{applyOpen&&<div><small className="ca-voice-sync-note">从片头铺音，超过片长的部分会截掉，较短的部分补静音。不会逐句对齐或修改口型。{replaceMode==='mix'?'混合会保留部分原声，原对白可能与新配音重叠。':'需要口型跟随台词，请使用视频改口型。'}</small><label><span>目标视频</span><select value={videoAssetId} disabled={!!busy||!videoAssets.length} onChange={event=>{setVideoAssetId(event.target.value);setReplaceJob(null);}}><option value="">请选择素材库视频</option>{videoAssets.map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label><label><span>声音方式</span><select value={replaceMode} disabled={!!busy} onChange={event=>{setReplaceMode(event.target.value as 'replace'|'mix');setReplaceJob(null);}}><option value="replace">替换原音轨</option><option value="mix">保留少量原声并混合</option></select></label><button type="button" disabled={!!busy||!videoAssetId||!!replaceJob&&['queued','running'].includes(replaceJob.status)} onClick={()=>void applyVoiceToVideo()}>{busy==='apply-submit'?<LoaderCircle className="ca-spin" size={13}/>:<CheckCircle2 size={13}/>}确认应用（本地处理 ¥0）</button>{replaceJob&&<div className={`ca-voice-apply-status is-${replaceJob.status}`}><strong>{replaceJob.status==='succeeded'?'应用完成':replaceJob.status==='failed'?'应用失败':replaceJob.status==='running'?'正在应用配音':'已进入本地队列'}</strong><span>{replaceJob.error||replaceJob.resultProbe?replaceJob.error||`成片 ${replaceJob.resultProbe?.duration.toFixed(1)} 秒 · 已保留音轨`:'任务会在页面关闭后继续处理。'}</span>{replaceJob.resultAsset&&<a href={`${replaceJob.resultAsset.url}?download=1`} download><Download size={13}/>下载成片</a>}</div>}</div>}</div>}</>:<div className="ca-voice-placeholder">{inProgress.has(selectedJob.status)?<LoaderCircle className="ca-spin" size={28}/>:selectedJob.status==='failed'||selectedJob.status==='succeeded'?<AlertTriangle size={28}/>:<Headphones size={28}/>}<strong>{selectedJob.status==='succeeded'?'音频文件不可用':statusText[selectedJob.status]}</strong><span>{missingVoiceResult(selectedJob)}</span></div>}
      <dl><div><dt>{selectedJob.wallet==='credits'?'积分':'现金'}</dt><dd>{payment(selectedJob)}</dd></div><div><dt>结算</dt><dd>{billingText[selectedJob.billing.state]}</dd></div><div><dt>音色</dt><dd>{selectedJob.voiceName}</dd></div><div><dt>格式</dt><dd>{selectedJob.parameters.format.toUpperCase()}</dd></div><div><dt>字符数</dt><dd>{selectedJob.textLength}</dd></div><div><dt>任务号</dt><dd title={selectedJob.id}>{selectedJob.id.slice(0,8)}</dd></div></dl>
      {selectedJob.billing.error&&<p className="ca-voice-billing-error">{selectedJob.billing.error}</p>}
     </>:<div className="ca-voice-placeholder"><Clock3 size={28}/><strong>暂无语音任务</strong><span>先获取准确报价，再明确确认提交。</span></div>}
    </div>
    <div className="ca-voice-job-list">{jobs.filter(job=>!embedded||job.voiceId===voiceId).map(job=><button type="button" key={job.id} disabled={busy==='restore'} className={selectedJob?.id===job.id?'active':''} onClick={()=>void selectHistory(job)}><span className={`is-${job.status}`}>{job.status==='succeeded'?<CheckCircle2 size={15}/>:job.status==='submission_unknown'||job.status==='failed'?<AlertTriangle size={15}/>:<Mic2 size={15}/>}</span><div><strong>{job.voiceName} · {payment(job)}</strong><small>{statusText[job.status]} · {dateText(job.updatedAt)}</small></div></button>)}</div>
   </aside>
  </div>
 </main>;
}
