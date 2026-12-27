'use client';
import {cashReceiptText} from './cash-receipt-text';
import {QuoteCashNotice,useCommerceQuoteCash} from './commerce-wallet';
import {useVideoPreflight,videoSecondsLabel} from './video-preflight';
import {useJobWalletRefresh} from './use-job-wallet-refresh';
import {depthOptionHint,depthResolutions} from '../../shared/depth-model-choice';
import {workspaceInputs} from '@/commerce/shared/transient-workspace';
import {useEffect,useRef,useState} from 'react';import {Plus,Maximize2,X,Save,Video,Volume2,Copy,Download,Heart,LoaderCircle} from 'lucide-react';
import type {DepthMemberModel} from '../../shared/depth-member-catalog';
import {clipCapabilities,depthMemberIssues,depthMemberModels,depthMemberUrl,depthUsagePricing} from '../../shared/depth-member-catalog';
import {api,statusLabel,type Runtime,type UIJob} from './runtime-ui';import {AssetPicker} from './asset-picker';import {defaultDepthConfig,depthConfig,depthImageIds,type DepthConfig,type DepthRole} from '../../server/depth-video-clone-schema';import {editDepthMentionText,validateDepthMentions} from '../../server/depth-reference-mentions';import type {publicDepthClone} from '../../server/depth-video-clones';import './depth-video-clone.css';
type Session=ReturnType<typeof publicDepthClone>;type Quote={id:string;modelName:string;payableTotal:number;sourceBillingSeconds?:number;outputBillingSeconds?:number;inputVideoPriceFactor?:number;maxChargeYuan?:number;saleRate?:number;currency:'CNY';expiresAt:number;duration:number;sourceDuration:number;retrySourceJobId?:string};type History={id:string;title:string;updatedAt:number;elementMode?:boolean;remixMethod?:DepthConfig['remixMethod']};
function methodTitle(c:Pick<DepthConfig,'elementMode'|'remixMethod'>){
 return c.elementMode?'元素替换':c.remixMethod==='shots'?'分镜复刻':c.remixMethod==='original'?'超越复刻':'深度复刻';
}
type Model={id:string;fundingPending?:boolean;displayName:string;memberBilling?:DepthMemberModel['memberBilling'];memberPrice?:string;publicPrice?:number;tierLabel?:string;capabilities:Record<string,unknown>;generationReady?:boolean;acceptancePending?:boolean;readinessMessage?:string;depthCloneProfileId?:string|null;selectionCompatible?:boolean;selectionIncompatibleReasons?:string[];modeCompatible?:boolean;modeIncompatibleReasons?:string[]};
type DurationExample={sourceSeconds:20|30|60|70|80;segmentSeconds:number[];note:string};
type DepthCloneProfile={id:'happywan'|'happywan-prime'|'benchmark-seedance-2-5'|'value-minimax-h3-ref2va'|'seedance-2-0-fast';label:string;role:'benchmark'|'value'|'alternative';status:'ready'|'missing';boundModelId:string|null;boundModelName:string|null;statusMessage:string;officialBoundary:{outputSeconds:{min?:number;max:number};referenceImages:{recommendedMin:number;recommendedMax:number;extendedMax:number;technicalMax:number;extendedStabilityNotice:string};referenceVideos?:{maxCount:number;maxTotalSeconds:number};sourceVideoRecommendedMaxSeconds?:number;notes:string[];sourceUrl:string};durationPolicy:{singleRequestMaxSeconds:number;recommendedSegmentMaxSeconds:number;requiresOrchestrationAboveSeconds:number;executionConnected:false;examples:DurationExample[];note:string}};
type ModelCatalog={models:Model[];depthFundingPendingIds?:string[];depthRefreshPending?:boolean;settingsOptions?:{nativeDurations:number[];aspectRatios:string[];resolutionOptions:string[]};configurationMessage?:string;userSelectable?:boolean;defaultModelId?:string;defaultCompatibleModelId?:string|null;depthCloneProfiles?:DepthCloneProfile[]};

const roles:DepthRole[]=['product','person','background','voice'],labels={product:'产品/商品',person:'人物/服装',background:'环境/背景',voice:'参考声音'};
const strings=(value:unknown,fallback:string[])=>Array.isArray(value)&&value.length?value.map(String):fallback;
import {depthInstructionExample} from '../../shared/depth-direction';
import {DepthFrameReview} from './depth-frame-review';
import {DepthOriginalAnalysis} from './depth-original-analysis';
import {RemixSource,RemixExample,RemixSettings,RemixMic} from './depth-workbench-media';
import {Box,UserRound,Images,Mic,Upload,FileText,Film,SquarePen,Clapperboard} from 'lucide-react';
import './depth-workbench.css';
const slotIcons={product:Box,person:UserRound,background:Images,voice:Mic};
const slotNames={product:'商品',person:'人物',background:'背景',voice:'声音'};
import {DepthFacePreview} from './depth-face-preview';
import {DepthLipSyncTransfer} from './depth-lip-sync-transfer';
import {DepthElementTargets,DepthTargetSummary} from './depth-element-targets';
import {RemixMethods} from './remix-start';
import {depthMedia,depthRoute,historyLabel,linkedReferencePath,referenceMedia,type RemixSession} from '../../shared/remix-handoff';
import {depthSessionPath,depthInitialSelection} from '../../shared/depth-session-path';
import {depthDurationGuide} from '../../shared/depth-duration-guide';
import {DepthTranscript} from './depth-transcript';
import {DepthSpokenEditor,DepthSpokenReview} from './depth-spoken-editor';
import {editSpokenScript,matchesSpokenRewrite,spokenIssue,spokenReview,switchSpokenMode,type SpokenDrafts,type SpokenReview} from './depth-spoken-draft';
import './depth-spoken-editor.css';
type ReviewedQuote=Quote&{sessionId:string;revision:number;spoken:SpokenReview};
function DepthProgress({job}:{job:UIJob}) {
 const [minutes,setMinutes]=useState(0);
 useEffect(()=>{
   const elapsed=()=>setMinutes(Math.max(0,Math.floor((Date.now()-job.createdAt)/60000)));
   elapsed();
   const timer=setInterval(elapsed,15000);
   return ()=>clearInterval(timer);
 },[job.createdAt]);
 const receipt=cashReceiptText(job.billing,job.status);
 const message=job.status==='saving'?(job.error?'正在核对原单结算，请勿重复提交':'视频已生成，正在保存成片'):job.status==='queued'?'任务已保存，正在排队':'模型正在生成视频';
 return <div className="ca-depth-empty ca-depth-progress">
   <LoaderCircle size={26} aria-hidden="true"/>
   <strong role="status">{message}</strong>
   <span>{job.model.displayName} · {job.input.duration} 秒{receipt?' · '+receipt:''}</span>
   <small>任务 {job.id.slice(0,8)} · {minutes?'已等待 '+minutes+' 分钟':'刚刚提交'}</small>
   <p>可以离开本页，稍后从历史工作区查看原任务。无需重复提交。</p>
 </div>;
}
export function DepthVideoCloneStudio({runtime,initialSessionId,elementMode=false,remixMethod,ownerKey:guideOwnerKey,go,onNotice,onBeforeLeaveReady,onOpenEditor,onBack}:{runtime:Runtime;elementMode?:boolean;remixMethod?:DepthConfig['remixMethod'];ownerKey:string;go:(path:string)=>void;initialSessionId?:string;onNotice:(text:string)=>void;onBeforeLeaveReady?:(save:(()=>Promise<boolean>)|null)=>void;onOpenEditor:(assetId:string)=>void;onBack:()=>void}){
 const [session,setSession]=useState<Session>(),[config,setConfig]=useState<DepthConfig>(structuredClone(defaultDepthConfig)),[catalogModels,setModels]=useState<Model[]>([]),[modelSelectable,setModelSelectable]=useState(false),[profiles,setProfiles]=useState<DepthCloneProfile[]>([]),[defaultModelId,setDefaultModelId]=useState(''),[modelCatalogError,setModelCatalogError]=useState(''),[history,setHistory]=useState<History[]>([]),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[quote,setQuote]=useState<ReviewedQuote>(),[picker,setPicker]=useState<DepthRole|'source'>(),[expanded,setExpanded]=useState(false),[selected,setSelected]=useState('editing'),[queueOpen,setQueueOpen]=useState(true),[tab,setTab]=useState<'preview'|'favorites'>('preview'),[newOpen,setNewOpen]=useState(false),[draftConflict,setDraftConflict]=useState(''),[snapshotOpen,setSnapshotOpen]=useState(false);
 const [loadedCatalog,setLoadedCatalog]=useState(''),[options,setOptions]=useState<ModelCatalog['settingsOptions']>();
 const refreshModels=useRef<()=>void>(()=>{});
 const current=useRef<Session|undefined>(undefined),currentConfig=useRef(config),dirtyRef=useRef(false),lock=useRef(false),alive=useRef(true),sequence=useRef(0),ownerKey=useRef(''),leave=useRef<()=>Promise<boolean>>(async()=>true),dialog=useRef<HTMLDivElement>(null),draftKey=(id:string)=>'ca-depth-draft:'+id;
 const sourceVideoRef=useRef<HTMLVideoElement>(null);
 const playhead=useRef({key:'',time:0});
 const [analysisBusy,setAnalysisBusy]=useState(false),analysisPanel=useRef<HTMLDivElement>(null);
 const spokenDrafts=useRef<SpokenDrafts>({}),[rewriteBusy,setRewriteBusy]=useState(false);
 currentConfig.current=config;dirtyRef.current=dirty;
 function persistDraft(){const s=current.current;if(s&&dirtyRef.current&&!draftConflict)try{workspaceInputs.set(draftKey(s.id),JSON.stringify({sessionId:s.id,revision:s.revision,config:currentConfig.current}));}catch{onNotice('深度复刻本地草稿保存失败，请保存到工作区。');}}
 function accept(s:Session,restore=false){
  setHistory(rows=>[{
   id:s.id,title:s.sourceSnapshot?.name||'复刻草稿',updatedAt:s.updatedAt,
   elementMode:s.config.elementMode,remixMethod:s.config.remixMethod
  },...rows.filter(row=>row.id!==s.id)].sort((a,b)=>b.updatedAt-a.updatedAt));
  if(restore||s.id!==current.current?.id)spokenDrafts.current={};
  setQuote(undefined);current.current=s;currentConfig.current=s.config;setSession(s);setConfig(s.config);dirtyRef.current=false;setDirty(false);setError(s.error||'');setDraftConflict('');if(restore){
    const raw=workspaceInputs.get(draftKey(s.id));
    setTab('preview');
    setSelected(depthInitialSelection(s,!!raw));
    if(raw)try{const d=JSON.parse(raw);d.config=depthConfig(d.config);validateDepthMentions(d.config.mentions,d.config.extraInstruction,depthImageIds(s.references),true);if(methodTitle(d.config)!==methodTitle(s.config)||d.sessionId!==s.id||d.revision!==s.revision||s.activeJobId)throw Error('服务器版本已更新或原任务进行中，本地草稿保留供核对');currentConfig.current=d.config;setConfig(d.config);dirtyRef.current=true;setDirty(true);}catch(e){setDraftConflict(raw);setError((e as Error).message);}}else workspaceInputs.delete(draftKey(s.id));}
 async function run(work:()=>Promise<void>){if(lock.current||rewriteBusy||analysisBusy)return;const epoch=sequence.current;lock.current=true;setBusy(true);setError('');try{await work();}catch(e){if(alive.current&&epoch===sequence.current)setError((e as Error).message);}finally{if(epoch===sequence.current){lock.current=false;if(alive.current)setBusy(false);}}}
 async function switchMethod(path:string,breakdown=false){
  let next='',hint='';
  const epoch=sequence.current;
  await run(async()=>{
    const s=await save();
    if(!alive.current||epoch!==sequence.current)return;
    const destination=new URL(path,window.location.origin);
    const mode=destination.searchParams.get('mode')||'depth';
    const key=ownerKey.current+':switch:'+s.id+':'+s.revision+':'+mode+(breakdown?':breakdown':'');
    const request=workspaceInputs.get(key)||crypto.randomUUID();
    workspaceInputs.set(key,request);
    if(breakdown&&(mode==='shots'||mode==='original')){
      const {session:project}=await api<{session:RemixSession}>('/api/commerce/prompt-assist',{
        action:'open-reference',approach:mode,newRequestId:request,initialMedia:referenceMedia(s)
      });
      next=linkedReferencePath(s,project,mode==='original');
      hint='逐镜编导使用原片和商品图。人物、背景、声音和口播稿已保存在原工作区。';
    }else{
      const elements=mode==='elements';
      const {session:target}=await api<{session:Session}>('/api/commerce/depth-video-clones',{
        action:'open',contextId:request,elementMode:elements,remixMethod:mode==='shots'||mode==='original'?mode:undefined,initial:depthMedia(s)
      });
      next=depthRoute(target.id,elements,target.config.remixMethod);
      hint=target.config.spokenMode==='custom'||target.config.spokenMode==='rewrite'
        ?'已带入口播草稿和声音设置，请重新核对稿件、素材、模型和时长。'
        :'原工作区已保留。请核对新工作区的素材、声音、模型和时长。';
    }
  });
  // Let the save lock release before the shell's leave guard runs.
  if(alive.current&&epoch===sequence.current&&next){onNotice(hint);go(next);}
 }
 function showAnalysis(){
  const panel=analysisPanel.current;
  if(!panel)return;
  if(config.analysis?.plan){
   const review=panel.querySelector<HTMLElement>('[data-depth-plan-review]:enabled');
   (review||panel).scrollIntoView({block:'center'});review?.focus({preventScroll:true});return;
  }
  panel.scrollIntoView({block:'center'});
  const start=panel.querySelector<HTMLButtonElement>('[data-depth-analysis-start]:enabled');
  if(start){start.focus({preventScroll:true});start.click();return;}
  (panel.querySelector<HTMLElement>('textarea:enabled,select:enabled,button:enabled')||panel).focus({preventScroll:true});
 }
 const showMethodsOnEntry=useRef((!initialSessionId||new URLSearchParams(window.location.search).get('choose')==='1') && !elementMode && !remixMethod && !new URLSearchParams(window.location.search).has('pickSource'));
 const initialSourcePicker=useRef(false);
 useEffect(()=>{if(!session||initialSourcePicker.current||new URLSearchParams(window.location.search).get('pickSource')!=='1')return;initialSourcePicker.current=true;setPicker('source');},[session?.id]);
 async function fetchSession(id:string,restore=false){const epoch=sequence.current;const d=await api<{session:Session}>('/api/commerce/depth-video-clones?id='+encodeURIComponent(id));if(alive.current&&epoch===sequence.current){
    if(restore&&methodTitle(d.session.config)!==methodTitle({elementMode,remixMethod})){
      const actual=d.session.config;
      window.location.replace('/commerce'+depthRoute(id,!!actual.elementMode,actual.remixMethod));
      return d.session;
    }
    accept(d.session,restore);workspaceInputs.set(ownerKey.current+':session',id);}return d.session;}
 async function save(pinModelId?:string){const s=current.current;if(!s)throw Error('工作区正在载入');if(draftConflict)throw Error('请先处理保留的本地草稿');const draft=currentConfig.current;
  if(pinModelId&&draft.modelId&&draft.modelId!==pinModelId)throw Error('复刻模型已变化，请重新确认');
  const pin=pinModelId&&!draft.modelId;
  if(!dirtyRef.current&&!pin)return s;
  const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'edit',id:s.id,revision:s.revision,changes:{config:pin?{...draft,modelId:pinModelId}:draft}});
  const saved=d.session.config;
  if(current.current?.id!==s.id||d.session.id!==s.id)throw Error('工作区已切换，请回到原项目核对草稿。');
  if((draft.spokenMode||'auto')!==(saved.spokenMode||'auto')||draft.spokenSource!==saved.spokenSource||
     draft.spokenScript!==saved.spokenScript||!!draft.spokenConfirmed!==!!saved.spokenConfirmed)
    throw Error('口播草稿未完整保存，请保留当前内容并重新核对。');
  accept(d.session);return d.session;
 }
 async function edit(changes:Record<string,unknown>){const s=await save();const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'edit',id:s.id,revision:s.revision,changes});accept(d.session);setQuote(undefined);return d.session;}
 async function applyFace(faceId:string,assetId:string){
  const before=current.current;
  if(!before||before.id!==session?.id||before.sourceAssetId!==session.sourceAssetId||!before.sourceAssetId||
     disabled||preparing||lock.current)throw Error('当前原片或工作区已变化，请重新核对定妆图。');
  if(!before.references.some(r=>r.slot==='person'&&r.id===faceId)||before.references.some(r=>r.id===assetId))
    throw Error('目标人物图已变化，或定妆图已在素材中。请核对后再使用。');
  await run(async()=>{
    const saved=await save();
    if(saved.id!==before.id||saved.sourceAssetId!==before.sourceAssetId||!saved.references.some(r=>r.slot==='person'&&r.id===faceId))
      throw Error('当前素材已变化，未替换人物参考。');
    const references=saved.references.map(r=>r.id===faceId?{...r,id:assetId}:r);
    const targets=saved.config.targets?.map(t=>t.id===faceId?{...t,id:assetId}:t);
    const updated=await edit({references,replacement:{from:faceId,to:assetId},
      ...(targets?{config:{...saved.config,targets}}:{})});
    setSelected('editing');setTab('preview');
    onNotice(updated.config.analysis?.reviewRequired?'已采纳定妆图，请重新核对超越脚本。':'已采纳定妆图，原人脸图仍保存在素材库。');
  });
 }
 async function prepare(){const s=await save();const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'prepare',id:s.id,revision:s.revision});accept(d.session);}
 function change(next:DepthConfig){if(next.shotTiming&&next.shotTiming.seconds!==next.duration){next={...next,shotTiming:undefined};onNotice('时长已变化，请按新的截取区间重新应用分镜时间表。');}setConfig(next);currentConfig.current=next;dirtyRef.current=true;setDirty(true);setQuote(undefined);}
 // Never change the saved model, cut or spoken take in response to a catalog refresh.
 function selectModel(modelId:string){change({...config,modelId});}
 const imageIds=depthImageIds(session?.references||[]);
 const hasVoice=config.generateAudio&&!!session?.references.some(reference=>reference.slot==='voice');
 const source=session?.sourceSnapshot;
 const catalogInput={images:imageIds.length,voice:hasVoice,aspectRatio:config.aspectRatio,
   resolution:config.resolution,duration:config.duration,source};
 const catalogUrl=depthMemberUrl(catalogInput);
 const models=loadedCatalog===catalogUrl?catalogModels:[];
 useEffect(()=>{
   let disposed=false,loading=false,last=0,retry:ReturnType<typeof setTimeout>|undefined;
   const reload=async(recheck=false)=>{
     if(disposed||loading||(!recheck&&(document.hidden||Date.now()-last<5000)))return;
     loading=true;last=Date.now();
     try{
       const catalog=await api<ModelCatalog>(catalogUrl);
       if(disposed)return;
       setModels(depthMemberModels(catalog));
       setModelSelectable(catalog.userSelectable===true);
       setProfiles(catalog.depthCloneProfiles||[]);
       setOptions(catalog.settingsOptions);
       setDefaultModelId(catalog.defaultCompatibleModelId||'');
       setModelCatalogError('');
       if(!recheck&&(catalog.depthRefreshPending||catalog.depthFundingPendingIds?.length))retry=setTimeout(()=>void reload(true),3000);
     }catch{
       if(!disposed){setModels([]);setModelCatalogError('未能读取模型，请稍后重试。');}
     }finally{loading=false;if(!disposed)setLoadedCatalog(catalogUrl);}
   };
   const refresh=()=>void reload();
   refreshModels.current=refresh;
   refresh();
   const timer=setInterval(refresh,30000);
   document.addEventListener('visibilitychange',refresh);
   window.addEventListener('focus',refresh);
   return ()=>{disposed=true;clearInterval(timer);clearTimeout(retry);
     document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh);};
 },[catalogUrl]);
 useEffect(()=>{alive.current=true;let disposed=false;
 void (async()=>{try{const who=await api<{user:{id:string}}>('/api/commerce/session');if(disposed)return;
 ownerKey.current='ca-depth-owner:'+who.user.id+(elementMode?':elements':remixMethod?':'+remixMethod:'');
 const historyResult=await api<{sessions:History[]}>('/api/commerce/depth-video-clones').catch(()=>null);
 if(disposed)return;
 if(historyResult)setHistory(historyResult.sessions);const saved=initialSessionId||workspaceInputs.get(ownerKey.current+':session');if(saved){try{await fetchSession(saved,true);return;}catch{setError('原工作区暂时无法读取，已保留原标识与本地草稿，请重试读取。');return;}}
 const contextId=crypto.randomUUID(),d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'open',contextId,elementMode,remixMethod});if(!disposed&&alive.current){accept(d.session,true);workspaceInputs.set(ownerKey.current+':session',d.session.id);}}catch(e){if(!disposed&&alive.current)setError((e as Error).message);}})();return()=>{disposed=true;persistDraft();alive.current=false;sequence.current++;};},[initialSessionId]);
 useEffect(()=>{
   if(!session?.id||current.current?.id!==session.id||!alive.current)return;
   // Use the existing session deep link. Replacing the current entry keeps
   // Back working and does not submit or repeat a preparation on refresh.
   const next=depthSessionPath(window.location.href,session.id,elementMode,remixMethod);
   if(next)window.history.replaceState(window.history.state,'',next);
 },[session?.id,elementMode,remixMethod]);
 useEffect(()=>{persistDraft();},[config,dirty,session?.revision]);
 leave.current=async()=>{if(lock.current||rewriteBusy||analysisBusy){onNotice('正在保存或提交，请稍后切换');return false;}try{await save();return true;}catch(e){setError((e as Error).message);onNotice((e as Error).message);return false;}};
 useEffect(()=>{onBeforeLeaveReady?.(()=>leave.current());return()=>onBeforeLeaveReady?.(null);},[onBeforeLeaveReady]);
 const preparing=!!session?.preparation&&['queued','running'].includes(session.preparation.status),pending=!!session?.activeJobId,baseDisabled=busy||pending||rewriteBusy||!!draftConflict,disabled=baseDisabled||analysisBusy;
 const materialIssues=new Map<string,string>(),settingsIssues=new Map<string,string>();
 for(const model of models){
   const {material,settings}=depthMemberIssues(model,catalogInput,config.generateAudio);
   materialIssues.set(model.id,material);
   settingsIssues.set(model.id,settings);
 }
 const profileModels=models.filter(m=>m.generationReady&&!m.fundingPending&&!materialIssues.get(m.id)&&!settingsIssues.get(m.id));
 const candidates=modelSelectable&&!config.modelId?profileModels:[];
 const selectedCatalogModel=profileModels.find(model=>model.id===(config.modelId||defaultModelId));
 const chosenModel=candidates.find(m=>m.depthCloneProfileId==='seedance-2-0-fast')??
   candidates.find(m=>m.id===defaultModelId)??candidates[0]??selectedCatalogModel;
 useEffect(()=>{if(!session||!preparing&&!pending)return;let live=true,ticking=false;const id=session.id;const timer=setInterval(async()=>{if(ticking||lock.current)return;ticking=true;try{const d=await api<{session:Session}>('/api/commerce/depth-video-clones?id='+id);if(live&&current.current?.id===id){if(dirtyRef.current){const previous=current.current;if(currentConfig.current.duration===previous.config.duration){const merged={...currentConfig.current,duration:d.session.config.duration};currentConfig.current=merged;setConfig(merged);}current.current=d.session;setSession(d.session);if(d.session.error)setError(d.session.error);}else accept(d.session);}}catch(e){if(live)setError((e as Error).message);}finally{ticking=false;}},2000);return()=>{live=false;clearInterval(timer);};},[session?.id,preparing,pending]);
 useEffect(()=>{if(!quote&&!newOpen&&!expanded&&!snapshotOpen)return;const previous=document.activeElement as HTMLElement;dialog.current?.focus();return()=>previous?.focus();},[quote,newOpen,expanded,snapshotOpen]);
 // Keep following the latest receipt when the active job moves into history.
 useJobWalletRefresh(session?.activeJob || session?.jobs[0]);
 const speechIssue=spokenIssue(config);
 const preflight=useVideoPreflight();
 const quoteCash=useCommerceQuoteCash(quote?.id,quote?.payableTotal);
 async function requestQuote(retrySourceJobId?:string){
  await run(async()=>{
   if(speechIssue)throw Error(speechIssue);
   const intended=spokenReview(currentConfig.current);
   if(!chosenModel?.generationReady)throw Error('请选择已可生成的复刻模型。');
   const s=await save(modelSelectable?chosenModel.id:undefined);
   if(modelSelectable&&s.config.modelId!==chosenModel.id)throw Error('复刻模型已变化，请重新确认。');
   const saved=spokenReview(s.config);
   if(saved.script!==intended.script||saved.sound!==intended.sound||saved.label!==intended.label)throw Error('保存的口播或声音设置已变化，请重新核对后再报价。');
   const spoken=spokenReview(s.config,s.config.generateAudio?s.assets.find(asset=>asset.slot==='voice')?.name:undefined);
   let tokenBilling;
   if(chosenModel.memberBilling?.unit!=='output_second'){
     const pricing=depthUsagePricing(chosenModel,s.config.resolution);
     if(!pricing||!s.config.duration)throw Error('复刻规格或参考视频费率已变化，请重新选择模型。');
     const decision=await preflight.ask({kind:'budget',model:chosenModel.displayName,rate:pricing.rate,
       duration:s.config.duration,resolution:s.config.resolution,withVideo:true});
     if(!decision?.maxChargeYuan)return;
     if(current.current?.id!==s.id||current.current.revision!==s.revision||dirtyRef.current)throw Error('工作区已变化，请重新确认扣款上限。');
     tokenBilling={modelId:chosenModel.id,priceVersion:pricing.priceVersion,maxChargeYuan:decision.maxChargeYuan};
   }
   const d=await api<{quote:Quote}>('/api/commerce/depth-video-clones',{action:'quote',id:s.id,revision:s.revision,retrySourceJobId,tokenBilling});
   if(current.current?.id!==s.id||current.current.revision!==s.revision||dirtyRef.current)throw Error('工作区已变化，请核对口播和素材后重新报价。');
   setQuote({...d.quote,sessionId:s.id,revision:s.revision,spoken});
  });
 }
 async function confirm(){if(!quote||quoteCash.blocked)return;await run(async()=>{
  if(quote.sessionId!==current.current?.id||quote.revision!==current.current.revision||dirtyRef.current){
   setQuote(undefined);throw Error('口播或工作区已变化，请重新获取报价。');
  }
  quoteCash.markAttempt();
  const r=await api<{jobId:string;sessionId:string}>('/api/commerce/depth-video-clones',{action:'confirm',quoteId:quote.id});setQuote(undefined);setTab('preview');setSelected(r.jobId);const d=await api<{session:Session}>('/api/commerce/depth-video-clones?id='+r.sessionId);accept(d.session);});}
 const chosen=(session?.jobs.find(j=>j.id===selected)||session?.activeJob&&session.activeJob.id===selected&&session.activeJob||null) as UIJob|null;
 const visibleJobs=tab==='favorites'?session?.jobs.filter(j=>session.favoriteJobIds.includes(j.id)):session?.jobs;
 const timing=depthDurationGuide(clipCapabilities(chosenModel),session?.sourceSnapshot?.durationSeconds,config.duration);
 const hasRequiredReplacement=imageIds.length>0||(!config.elementMode&&!!(config.extraInstruction.trim()||config.analysis?.plan.trim()||config.spokenScript?.trim()&&!speechIssue));
 // Keep settings editable even when the saved channel cannot serve this combination.
 const durationOptions=source&&options?.nativeDurations.length?options.nativeDurations:timing.options;
 const aspectOptions=options?.aspectRatios.length?options.aspectRatios:strings(chosenModel?.capabilities.aspectRatios,['21:9','16:9','4:3','1:1','3:4','9:16']);
 const resolutionOptions=options?.resolutionOptions.length?options.resolutionOptions:chosenModel?depthResolutions(chosenModel):[];
 const optionHint=(model:Model,showRate=true)=>depthOptionHint(model,config.resolution,materialIssues.get(model.id)||'',settingsIssues.get(model.id)||'',showRate);
 const dynamicModelReason=chosenModel&&(materialIssues.get(chosenModel.id)||chosenModel.modeIncompatibleReasons?.[0]||
   timing.reason||settingsIssues.get(chosenModel.id)||(!aspectOptions.includes(config.aspectRatio)?'当前模型不支持所选画幅':''));
 const sourceHint=modelSelectable&&!config.modelId
   ?models.map(m=>depthDurationGuide(clipCapabilities(m))).filter(g=>g.first).sort((a,b)=>a.first-b.first)[0]?.sourceHint??timing.sourceHint
   :timing.sourceHint;
 const boundProfiles=profiles.filter(profile=>profileModels.some(model=>model.id===profile.boundModelId));
 const selectedProfile=boundProfiles.find(profile=>profile.boundModelId===chosenModel?.id);
 const modelBlockReason=loadedCatalog!==catalogUrl?'':modelCatalogError||(
   !chosenModel ? (profileModels.length?'请选择可用的复刻模型。':'没有匹配的模型，请调整参考素材或视频设置。')
     : chosenModel.generationReady===false ? optionHint(chosenModel)+'。' : dynamicModelReason||''
 );
 const missingTarget=config.elementMode?imageIds.findIndex(id=>!config.targets?.some(t=>t.id===id&&t.source.trim())):-1;
 const needsAnalysis=config.remixMethod==='original'&&(!config.analysis?.plan.trim()||config.analysis.reviewRequired||config.duration!==session?.config.duration);
 const title=methodTitle(session?config:{elementMode,remixMethod});
 const preparedForDuration=!!session?.preparation?.result&&session.preparation.result.range.end===config.duration,canPrepare=!disabled&&!preparing&&!!session?.sourceAssetId,canGenerate=!disabled&&!preparing&&timing.valid&&preparedForDuration&&hasRequiredReplacement&&missingTarget<0&&!needsAnalysis&&!!chosenModel&&chosenModel.generationReady!==false&&!modelBlockReason&&!speechIssue;
 const jumpTo=(selector:string,label:string)=><button type="button" className="ca-depth-jump" onClick={event=>{
  const top=event.currentTarget.parentElement,area=top?.parentElement;
  const section=area?.querySelector<HTMLElement>(selector);
  const target=selector==='[data-remix-analysis]'?
   section?.querySelector<HTMLElement>(config.analysis?.plan?'textarea[aria-label="原创重构执行方案"]':'[aria-label="生成超越脚本"]')||section:section;
  if(!area||!top||!target)return;
  const inset=getComputedStyle(top).position==='sticky'?top.offsetHeight+8:4;
  if(area.clientHeight<area.scrollHeight)area.scrollTop+=target.getBoundingClientRect().top-area.getBoundingClientRect().top-inset;
  else target.scrollIntoView({block:'start'});
  const focusable='button:enabled,select:enabled,textarea:enabled,input:enabled,video[controls]';
  (target.matches(focusable)?target:target.querySelector<HTMLElement>(focusable))?.focus({preventScroll:true});
 }}>{label}</button>;
 function openHistory(h:History){
   if(h.id===session?.id||disabled||preparing)return;
   if(methodTitle(h)!==title){go(depthRoute(h.id,!!h.elementMode,h.remixMethod));return;}
   void run(async()=>{await save();await fetchSession(h.id,true);});
 }
 const original=session?.sourceAsset;
 const previewingSource=!!original&&tab==='preview'&&!chosen&&!expanded;
 const sourcePlayer=original&&<RemixSource key={session?.id+':'+original.id} source={original} videoRef={sourceVideoRef}
    sourceKey={session?.id+':'+original.id} playhead={playhead}/>;
 const previewLabel=chosen?'成片预览':original?'原片预览':'参考示例';
 const settingsSummary=[config.aspectRatio,config.resolution,session?.sourceSnapshot&&config.duration?config.duration+'s':'',config.generateAudio?'有声':'静音'].filter(Boolean).join(' · ');
 function showSource(at?:number){
   if(at!==undefined&&original)playhead.current={key:session?.id+':'+original.id,time:at};
   setSelected('editing');setTab('preview');
   requestAnimationFrame(()=>{
     const video=sourceVideoRef.current;
     if(!video)return;
     if(at!==undefined){video.pause();video.currentTime=at+.001;}
     video.scrollIntoView({block:'nearest'});
     video.focus({preventScroll:true});
   });
 }
 const form=<>
  <div className="ca-depth-count"><span>替换素材 {session?.references.length||0} / 10</span>
    {session&&<>
      {jumpTo('.ca-depth-source','原片')}
      {config.elementMode&&imageIds.length>0&&jumpTo('.ca-remix-targets','指定对象')}
      {config.remixMethod==='original'&&jumpTo('[data-remix-analysis]','超越脚本')}
      {config.remixMethod==='shots'&&jumpTo('[data-remix-analysis]','逐镜拆解')}
      {jumpTo('.ca-depth-spoken','口播')}
    </>}
    <button disabled={rewriteBusy||analysisBusy} aria-label={expanded?'收起深度编辑':'展开深度编辑'} onClick={()=>setExpanded(!expanded)}><Maximize2 size={15}/></button></div>
  <div className="ca-depth-slots">{roles.map(role=>{
    const Icon=slotIcons[role];
    const items=session?.assets.filter(a=>a.slot===role)||[];
    const full=role==='voice'?items.length>0:imageIds.length>=9;
    return <section key={role} data-depth-role={role}>
      <div>{items.map(a=><figure key={a.id}>
        {a.type.startsWith('image/')?<img src={a.url} alt={a.name}/>:<Volume2 size={24}/>}
        <button title={'移除 '+a.name} disabled={disabled} onClick={()=>void run(async()=>{await edit({references:session!.references.filter(r=>r.id!==a.id)});})}><X size={12}/></button>
        <figcaption>{a.type.startsWith('image/')?'@图片'+(imageIds.indexOf(a.id)+1):config.generateAudio?'声音1':'静音未用'}</figcaption>
      </figure>)}
      {(!full||!items.length)&&<button className="ca-remix-add" title={'添加'+labels[role]} aria-label={'添加'+labels[role]} disabled={disabled||full} onClick={()=>setPicker(role)}>
        {items.length?<Plus size={15}/>:<><Icon size={32} strokeWidth={1.15}/><Upload size={15}/></>}
      </button>}</div>
      {!items.length&&<label>{'添加'+slotNames[role]}</label>}
    </section>;
  })}</div>
  <div className="ca-depth-source" data-loaded={!!original}>{original?<>{!previewingSource&&sourcePlayer}
    <div className="ca-remix-file">
      <button type="button" title={original.name} onClick={()=>showSource()}><Film size={16}/><span>{original.name}</span></button>
      <button type="button" disabled={disabled} onClick={()=>setPicker('source')}>更换原视频</button>
      <button type="button" aria-label="移除原视频" title="移除原视频" disabled={disabled} onClick={()=>void run(async()=>{await edit({sourceAssetId:null});})}><X size={15}/></button>
    </div>
  </>:<button aria-label="上传或从素材库选择原视频" disabled={disabled} onClick={()=>setPicker('source')}>
    <Upload size={24}/><strong>添加参考视频</strong>
    <span>必选 · {sourceHint} · MP4、MOV、WebM · 最大 150 MB</span>
    {chosenModel&&timing.first&&<span>当前模型单次生成 {timing.label}{modelSelectable&&!config.modelId?' · 上传后按原片规格匹配':''}</span>}
    {session?.sourceSnapshot&&<small>原文件已不可用：{session.sourceSnapshot.name}</small>}
  </button>}</div>
  {session?.sourceAsset&&preparedForDuration&&session.preparation?.result&&
    <DepthFrameReview key={session.preparation.result.id} clip={session.preparation.result} config={config}
      source={session.sourceAsset.url} references={session.references} onSeek={showSource}/>}
  {session?.sourceAsset&&session.references.some(r=>r.slot==='person')&&<DepthFacePreview key={session.id} session={session} runtime={runtime} videoRef={sourceVideoRef}
      disabled={disabled||preparing} onApply={applyFace}/>}
  {session&&config.elementMode&&<DepthElementTargets references={session.references} config={config} disabled={disabled} onChange={change}/>}
  {session&&config.remixMethod&&<div ref={analysisPanel} data-remix-analysis="" tabIndex={-1}>
    <DepthOriginalAnalysis key={session.id+':'+session.sourceAssetId} session={session} draftDuration={config.duration} runtime={runtime} disabled={baseDisabled||preparing}
      save={()=>save()} onBusy={setAnalysisBusy} onNotice={onNotice}
      onTiming={async shotTiming=>{
        if(session.id!==current.current?.id||session.sourceAssetId!==current.current.sourceAssetId||
          currentConfig.current.remixMethod!=='shots'||(shotTiming&&shotTiming.seconds!==currentConfig.current.duration))
          throw Error('原片或时长已变化，请重新核对分镜。');
        change({...currentConfig.current,shotTiming});
        const updated=await save();
        if(updated.config.shotTiming?.text!==shotTiming?.text)throw Error('时间表未保存，请重新核对。');
      }}
      onApply={async analysis=>{
        if(session.id!==current.current?.id||session.sourceAssetId!==current.current.sourceAssetId)throw Error('原片已变化，请重新选择分析。');
        const confirmed=await edit({config:{...currentConfig.current,analysis},confirmAnalysis:true});
        if(confirmed.config.analysis?.reviewRequired)throw Error('请重新核对创作方案。');
      }}/>
  </div>}
  {session&&config.remixMethod&&<div className="ca-remix-director"><span>{config.remixMethod==='shots'?(config.shotTiming?'生成时按已应用的分镜时间表拍摄。':'准备原片后可查看关键帧。要复现具体动作时点，请先拆解并应用时间表。'):'应用分析方案后，结合下方口播和素材生成新片。'}</span>
    <button type="button" disabled={disabled||preparing||!session.sourceAssetId} title="独立编导工作区仅带入原片和商品图" onClick={()=>void switchMethod('?mode='+config.remixMethod,true)}>逐镜拆解与编导</button>
  </div>}
  {session&&<DepthSpokenEditor key={session.id} sessionId={session.id} sourceAssetId={session.sourceSnapshot?.hasAudioTrack?session.sourceAsset?.id:undefined} config={config} disabled={disabled}
    canEnableSound={chosenModel?.capabilities.supportsGenerateAudioToggle===true} onChange={change}
    dirty={dirty} onSave={()=>void run(async()=>{await save();onNotice('已保存当前工作区和口播草稿。');})}
    onMode={mode=>{if(mode!==(config.spokenMode||'auto'))change(switchSpokenMode(config,mode,spokenDrafts.current));}}
    onBusyChange={setRewriteBusy}
    onApply={text=>{
     const live=currentConfig.current;
     if(!alive.current||lock.current||current.current?.id!==session.id||current.current.activeJobId||draftConflict||quote||!matchesSpokenRewrite(config,live)){
      onNotice('工作区或原稿已变化，请在原项目中核对改写结果。');return;
     }
     if(!text.trim()||text.length>2000){onNotice('改写稿须为 1–2000 字，请重新核对。');return;}
     change(editSpokenScript(live,text));
     onNotice('已放入口播终稿，请核对并确认用稿。');
    }}/>}
  <div className="ca-depth-extra"><label>补充说明<textarea aria-label={title+'补充说明'} value={config.extraInstruction} maxLength={4000} disabled={disabled} onChange={e=>{const document=editDepthMentionText(config.mentions,e.target.value,imageIds);change({...config,extraInstruction:document.text,mentions:document});}} placeholder={depthInstructionExample(config)}/></label><small>{config.extraInstruction.length} / 4000</small>
   <RemixMic key={session?.id} disabled={!session||disabled||preparing||!!picker||!!quote||newOpen} notify={onNotice} onText={text=>{
     const draft=currentConfig.current;
     if(!text||session?.id!==current.current?.id||lock.current||draftConflict||current.current?.activeJobId)return;
     if(text.length+draft.extraInstruction.length>4000){onNotice('语音输入后将超过 4000 字，请先精简补充说明。');return;}
     const document=editDepthMentionText(draft.mentions,draft.extraInstruction+text,depthImageIds(current.current?.references||[]));
     change({...draft,extraInstruction:document.text,mentions:document});
   }}/>
  </div><div className="ca-depth-mentions">{imageIds.map((id,i)=><button key={id} disabled={disabled} onClick={()=>{const text=config.extraInstruction+' @图片'+(i+1),mentions=editDepthMentionText(config.mentions,text,imageIds);change({...config,extraInstruction:text,mentions});}}>@图片{i+1}</button>)}</div>{config.mentions.mentions.some(m=>m.status==='missing')&&<p role="alert" className="ca-depth-error">补充说明中的图片引用已失效，请重新选择或删除。</p>}
 </>;
 return <section onKeyDown={e=>{if(e.key!=='Tab'||picker||!quote&&!newOpen&&!expanded&&!snapshotOpen)return;const nodes=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')||[]).filter(n=>n.offsetParent!==null);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}} className={'ca-depth-studio'+(queueOpen?'':' ca-depth-noqueue')} aria-label={title+'工作区'}><section className="ca-depth-editor"><header>{session?<RemixMethods go={path=>void switchMethod(path)} elements={!!session.config.elementMode} remixMethod={session.config.remixMethod} ownerKey={guideOwnerKey} showOnEntry={showMethodsOnEntry.current}/>:<strong>正在读取复刻项目…</strong>}<button disabled={disabled||preparing} onClick={()=>setNewOpen(true)}>＋ 新建</button><button onClick={()=>void leave.current().then(ok=>{if(ok)onBack();})}>返回</button></header>{error&&<div className="ca-depth-error" role="alert">{error}<button onClick={()=>void run(async()=>{persistDraft();const id=current.current?.id||initialSessionId||workspaceInputs.get(ownerKey.current+':session');if(!id)throw Error('未能确定当前工作区，请刷新页面重试');await fetchSession(id,true);})}>读取最新状态</button></div>}{draftConflict&&<div className="ca-depth-error"><p>本地修改未覆盖服务器。</p><button onClick={()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([draftConflict],{type:'application/json'}));a.href=url;a.download='深度复刻草稿.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>导出本地草稿</button><button onClick={()=>{workspaceInputs.delete(draftKey(session!.id));accept(current.current!);}}>舍弃本地草稿</button></div>}
 {preflight.modal}
 <div className="ca-depth-input">{!expanded&&form}</div>
  <div className="ca-depth-settings">
   <label className="ca-remix-model"><Clapperboard size={17}/><span>模型</span><select aria-label="深度复刻模型" onFocus={()=>refreshModels.current()} onPointerDown={()=>refreshModels.current()} disabled={disabled||!modelSelectable||profileModels.length===0} value={chosenModel?.id||''} onChange={e=>selectModel(e.target.value)}><option value="">{profileModels.length?'请选择模型':'请选择其他规格'}</option>{profileModels.map(model=>{
     const hint=optionHint(model);
     return <option key={model.id} value={model.id}>{model.displayName}{hint?' · '+hint:''}</option>;
   })}
</select></label>
  <RemixSettings summary={settingsSummary}>
  <label>时长<select aria-label="深度复刻时长" value={durationOptions.includes(Number(config.duration))?config.duration??'':''} disabled={disabled||!session?.sourceSnapshot||preparing||durationOptions.length===0} onChange={e=>{if(e.target.value)change({...config,duration:Number(e.target.value)});}}>{!session?.sourceSnapshot?<option value="">上传原视频后确定</option>:durationOptions.length===0?<option value="">{timing.tooShort?'原片需至少 '+timing.first+' 秒':'暂无可选时长'}</option>:<><option value="" disabled>{config.duration&&!timing.valid?'原 '+config.duration+' 秒不可用，请重选':'请选择原生时长'}</option>{durationOptions.map(value=><option key={value} value={value}>{value}秒 · 原片开头</option>)}</>}</select></label>
  <label>画幅<select aria-label="深度复刻画幅" value={aspectOptions.includes(config.aspectRatio)?config.aspectRatio:''} disabled={disabled||!aspectOptions.length} onChange={e=>change({...config,aspectRatio:e.target.value})}><option value="" disabled>{chosenModel&&!aspectOptions.includes(config.aspectRatio)?'原 '+config.aspectRatio+' 不可用，请重选':'请选择画幅'}</option>{aspectOptions.map(value=><option key={value}>{value}</option>)}</select></label>
  <label>分辨率<select aria-label="深度复刻分辨率" value={resolutionOptions.includes(config.resolution)?config.resolution:''} disabled={disabled||!resolutionOptions.length} onChange={e=>change({...config,resolution:e.target.value})}><option value="" disabled>{chosenModel&&!resolutionOptions.includes(config.resolution)?'原 '+config.resolution+' 不可用，请重选':'请选择分辨率'}</option>{resolutionOptions.map(value=><option key={value}>{value}</option>)}</select></label>
  <label className="ca-depth-sound-option"><input aria-label="深度复刻生成声音" type="checkbox" checked={config.generateAudio} disabled={disabled} onChange={e=>change({...config,generateAudio:e.target.checked})}/>生成声音</label>
  {chosenModel?.capabilities.audioOutputPolicy==='native-with-local-mute'&&<p className="ca-depth-meta">此线路默认生成有声视频。关闭后，平台会在保存成片前移除音轨。</p>}
  </RemixSettings>
 </div>
  {profileModels.length>0&&<details className="ca-depth-capability-details">
   <summary>模型能力与长视频边界 · 可用 {profileModels.length} 个</summary>
   <p className="ca-depth-meta">此工具仅显示支持原片参考的模型，参考图和声音按实际绑定传入。每次报价会核对本次素材和输出规格。</p>
   <div className="ca-depth-model-list" aria-label="深度复刻模型方案">
    {profileModels.map(model=>{
      const profile=boundProfiles.find(item=>item.boundModelId===model.id);
      const channelTiming=depthDurationGuide(clipCapabilities(model));
      const imageLimit=Math.min(profile?.officialBoundary.referenceImages.technicalMax??Infinity,Number(model.capabilities.maxReferenceImages)||0);
      const label=profile?.label||model.displayName;
      return <button key={model.id} type="button" aria-label={'选择'+label} aria-pressed={chosenModel?.id===model.id}
        disabled={disabled||!modelSelectable} onClick={()=>selectModel(model.id)}>
        <strong>{label}</strong>
        <span>单次 {channelTiming.label}{imageLimit>0?' · 参考图最多 '+imageLimit+' 张':''}</span>
        <small>{optionHint(model,false)}</small>
      </button>;
    })}
   </div>
   {chosenModel&&!selectedProfile&&timing.last&&<p className="ca-depth-meta">单次生成 {timing.label}，仅使用所选开头区间。长片请先在剪辑台分段。</p>}
   {selectedProfile&&<section className="ca-depth-duration-plan" aria-label="当前模型的长视频处理规则">
     {selectedProfile.durationPolicy.examples.length>0&&selectedProfile.durationPolicy.examples.every(example=>example.segmentSeconds.every(seconds=>timing.all.includes(seconds)))&&<>
      <header><strong>长视频分段建议</strong></header>
      <div className="ca-depth-duration-grid" style={{gridTemplateColumns:'auto minmax(0,1fr)'}}>
        <span>源片</span><strong>{selectedProfile.label}</strong>
        {selectedProfile.durationPolicy.examples.map(example=><div className="ca-depth-duration-row" key={example.sourceSeconds}>
          <b>{example.sourceSeconds} 秒</b><span>{example.segmentSeconds.join(' + ')} 秒</span>
        </div>)}
      </div>
     </>}
     {timing.last&&<p>单次生成 {timing.label}，只使用原片开头所选时长。超过 {timing.last} 秒请先在剪辑台分段。</p>}
     {selectedProfile.durationPolicy.examples.length>0&&<p>{selectedProfile.durationPolicy.note}</p>}
   </section>}
  </details>}
 {session&&modelBlockReason&&<p role="alert" className="ca-depth-error ca-depth-model-error">{modelBlockReason}</p>}
 {session&&!hasRequiredReplacement&&<p role="status" className="ca-depth-meta">{config.elementMode?'请至少添加 1 张产品、人物/服装或环境图。':'请添加替换图，或填写改造要求或口播稿。'}</p>}
 {missingTarget>=0&&<p role="status" className="ca-depth-meta">请指定 @图片{missingTarget+1} 在原片中要替换的对象。</p>}
 {chosenModel?.capabilities.billsInputVideoSeconds===true&&<p className="ca-depth-meta">{chosenModel.capabilities.happyWanReference===true?'原片和成片分别按秒收费，原片每秒按输出单价的 '+(chosenModel.capabilities.inputVideoPriceFactor===0.6?'60%':'100%')+' 计费。':'按原片截取时长和输出时长合计收费，单次最多截取原片开头 15 秒。'}</p>}
 {session?.sourceSnapshot&&<p className="ca-depth-meta">{timing.valid?'原片 '+session.sourceSnapshot.durationSeconds.toFixed(3)+' 秒，使用开头 '+config.duration+' 秒。':''}{!config.generateAudio?'本次生成静音成片，不使用单独上传的参考声音。':session.sourceSnapshot.hasAudioTrack?'原片含音轨，台词以确认的口播稿为准。':'原片没有音轨。'}</p>}{preparing&&<p role="status"><LoaderCircle className="ca-spin" size={15}/>正在本地准备参考片段…</p>}{pending&&<p role="status">{session?.activeJob?.status==='unknown'?'正在核对原任务，请勿重复提交':statusLabel[session?.activeJob?.status||'running']}</p>}
 <footer><button disabled={disabled||!dirty} onClick={()=>void run(async()=>{await save();})}><Save size={15}/>保存{dirty?'修改':''}</button>{timing.tooShort?<button disabled={disabled||preparing} onClick={()=>setPicker('source')}>换一段原片</button>:<button disabled={!canPrepare||!timing.first} onClick={()=>void run(async()=>{
    if(timing.suggested)change({...config,duration:timing.suggested});
    await prepare();
  })}>{timing.suggested?'准备前 '+timing.suggested+' 秒':preparedForDuration?'重新准备原片':'读取并准备原视频'}</button>}{needsAnalysis?<button className="primary" disabled={disabled||!session?.sourceAssetId||preparing} onClick={showAnalysis}>{config.analysis?.plan?'核对超越脚本':'分析原视频脚本'}</button>:<button className="primary" title={speechIssue||undefined} disabled={!canGenerate} onClick={()=>void requestQuote()}>立即生成视频</button>}</footer></section>
 <section className="ca-depth-preview"><header><div><button aria-pressed={tab==='preview'} onClick={()=>setTab('preview')}>{previewLabel}</button><button aria-pressed={tab==='favorites'} onClick={()=>{setTab('favorites');setSelected('editing');}}>收藏</button></div>{!queueOpen&&<button onClick={()=>setQueueOpen(true)}>展开任务队列</button>}</header>{chosen?<><h3>{statusLabel[chosen.status]}</h3>{chosen.assetIds[0]?<video className="ca-depth-result" src={'/api/commerce/assets/'+chosen.assetIds[0]} controls preload="metadata"/>:!chosen.error&&['queued','running','processing','saving'].includes(chosen.status)?<DepthProgress key={chosen.id} job={chosen}/>:<div className="ca-depth-empty"><Video size={30}/><p>{chosen.error||'任务已保存，正在等待结果。'}</p>{chosen.status==='unknown'&&<p>只查询原任务，不会自动重新生成。</p>}</div>}{chosen.assetIds[0]&&chosen.input.generateAudio&&chosen.input.depthSnapshot?.config.spokenScript&&<DepthTranscript key={chosen.id+':'+chosen.assetIds[0]} type="result" assetId={chosen.assetIds[0]} script={chosen.input.depthSnapshot.config.spokenScript}/>}<div className="ca-depth-result-actions"><button disabled={disabled||preparing} onClick={()=>void run(async()=>{await save();const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'restore-job',id:session!.id,revision:current.current!.revision,jobId:chosen.id});spokenDrafts.current={};accept(d.session);setSelected('editing');})}>恢复任务配置</button><button onClick={()=>setSnapshotOpen(true)}>查看来源与提示词</button>{chosen.status==='failed'&&<button title={speechIssue||undefined} disabled={disabled||!!speechIssue} onClick={()=>void requestQuote(chosen.id)}>整体重试并重新询价</button>}{chosen.status==='save_failed'&&<button disabled={busy} onClick={()=>void run(async()=>{await save();const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'retry-save',id:session!.id,jobId:chosen.id});accept(d.session);await runtime.refresh();})}>重试保存原结果</button>}{chosen.assetIds[0]&&<><a href={'/api/commerce/assets/'+chosen.assetIds[0]+'?download=1'}><Download size={15}/>下载</a><button onClick={()=>void leave.current().then(ok=>{if(ok)onOpenEditor(chosen.assetIds[0]);})}>进入剪辑台</button>{chosen.status==='succeeded'&&<DepthLipSyncTransfer assetId={chosen.assetIds[0]}/>}<button onClick={()=>void run(async()=>{const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'favorite',id:session!.id,jobId:chosen.id});current.current=d.session;setSession(d.session);})}><Heart size={15}/>{session?.favoriteJobIds.includes(chosen.id)?'取消收藏':'收藏'}</button></>}</div></>:
  tab==='favorites'?<div className="ca-depth-empty"><Heart size={28}/><p>{visibleJobs?.length?'选择已收藏的作品':'当前工作区暂无收藏'}</p>
    {visibleJobs?.map(j=><button key={j.id} onClick={()=>{setSelected(j.id);setTab('preview');}}>{statusLabel[j.status]} · {new Date(j.createdAt).toLocaleString('zh-CN')}</button>)}
  </div>:previewingSource?<div className="ca-remix-original">
    <div className="ca-remix-stage">
      {session?.assets.some(a=>a.type.startsWith('image/'))&&<div className="ca-remix-strip" aria-label="替换图预览">
      {session.assets.filter(a=>a.type.startsWith('image/')).map(a=>{
        const target=config.targets?.find(t=>t.id===a.id);
        return <figure key={a.id} title={target?.source||a.name}><img src={a.url} alt={a.name}/><figcaption>{slotNames[a.slot]} · 图{imageIds.indexOf(a.id)+1}</figcaption></figure>;
      })}</div>}
      {sourcePlayer}
    </div>
    <p><span>{original?.name}</span>{session?.sourceSnapshot&&<small>{Number(session.sourceSnapshot.durationSeconds.toFixed(2))} 秒 · {session.sourceSnapshot.hasAudioTrack?'有声':'无声'}</small>}</p>
  </div>:pending?<div className="ca-depth-empty">原任务正在处理，可在最近任务查看进度</div>:
   session?.sourceAssetId?<div className="ca-depth-empty">{expanded?'正在展开编辑':'原片暂不可用，请重新选择视频'}</div>:
   <RemixExample title={title}/>}</section>
 {queueOpen&&<aside className="ca-depth-queue"><header><strong>最近</strong><button aria-label="收起任务队列" onClick={()=>setQueueOpen(false)}>收起 ›</button></header>{!!session?.activeJobId&&<div className="ca-depth-queue-counts"><span>排队中 {session?.jobs.filter(j=>j.status==='queued').length||0}</span><span>生成中 {session?.jobs.filter(j=>['running','processing','saving'].includes(j.status)).length||0}</span></div>}<button className="ca-remix-recent" aria-pressed={selected==='editing'} onClick={()=>{setSelected('editing');setTab('preview');}}><SquarePen size={19}/><span><strong>当前草稿</strong><small>{dirty?'未保存':title}</small></span></button>{visibleJobs?.map(j=><button key={j.id} aria-pressed={selected===j.id} onClick={()=>{setSelected(j.id);setTab('preview');}}><Video size={17}/><strong>{statusLabel[j.status]}</strong><small>{new Date(j.createdAt).toLocaleString('zh-CN')}</small></button>)}{session?.nextCursor!==null&&session?.nextCursor!==undefined&&<button disabled={busy} onClick={()=>void run(async()=>{const d=await api<{session:Session}>('/api/commerce/depth-video-clones?id='+session.id+'&cursor='+session.nextCursor);const merged={...d.session,jobs:[...session.jobs,...d.session.jobs]};current.current=merged;setSession(merged);})}>加载更多任务</button>}<label>历史工作区<select aria-label="深度复刻历史工作区" value={session?.id||''} disabled={disabled||preparing} onChange={e=>{
   const h=history.find(row=>row.id===e.target.value);if(h)openHistory(h);
 }}><option value={session?.id}>当前工作区</option>{history.filter(h=>h.id!==session?.id).map(h=><option key={h.id} value={h.id}>{historyLabel(h.title.includes(methodTitle(h))?h.title:methodTitle(h)+' · '+h.title,h.updatedAt,h.id)}</option>)}</select></label>
 {history.filter(h=>h.id!==session?.id).slice(0,8).map(h=><button type="button" key={h.id} className="ca-remix-recent" title={h.title} disabled={disabled||preparing} onClick={()=>openHistory(h)}>
   <FileText size={19}/><span><strong>{methodTitle(h)}</strong><small>{new Date(h.updatedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small></span>
 </button>)}</aside>}
 {picker&&<AssetPicker runtime={runtime} directorPicker={picker==='person'} initialCollection={picker==='person'?'roles':'assets'} slot={{id:picker,label:picker==='source'?'参考视频':labels[picker],min:0,max:picker==='source'||picker==='voice'?1:Math.max(0,9-imageIds.length+(session?.references.filter(r=>r.slot===picker).length||0)),kinds:[picker==='source'?'video':picker==='voice'?'audio':'image']}} existing={picker==='source'?[]:(session?.assets||[]).map(a=>({...a,serverId:a.id}))} onSelect={items=>{const role=picker;setPicker(undefined);if(!items.length)return;void run(async()=>{if(role==='source'){await edit({sourceAssetId:items[0].id});setSelected('editing');setTab('preview');await prepare();}else await edit({references:[...(current.current?.references||[]),...items.map(a=>({id:a.id,slot:role}))]});});}} onClose={()=>setPicker(undefined)}/>}
 {expanded&&<div className="ca-depth-overlay" role="dialog" aria-modal="true" aria-label="展开深度编辑" tabIndex={-1} ref={dialog} onKeyDown={e=>{if(e.key==='Escape'&&!rewriteBusy&&!analysisBusy){e.stopPropagation();setExpanded(false);}}}><div className="ca-depth-expanded"><button disabled={rewriteBusy||analysisBusy} aria-label="关闭展开编辑" onClick={()=>setExpanded(false)}><X/></button>{form}</div></div>}
 {quote&&<div className="ca-depth-overlay" role="alertdialog" aria-modal="true" aria-label={title+'费用确认'} tabIndex={-1} ref={dialog} onKeyDown={e=>{if(e.key==='Escape'&&!busy)setQuote(undefined);}}><div><h2>{quote.retrySourceJobId?'确认整体重试':'确认生成'+title}</h2><p>{quote.modelName} · 1条视频 · {quote.duration}秒</p><DepthTargetSummary config={config} imageIds={imageIds}/><DepthSpokenReview review={quote.spoken}/>{videoSecondsLabel(quote,true)&&<p>{videoSecondsLabel(quote,true)}{chosenModel?.capabilities.happyWanReference===true?'。原片与成片分别计费。':'。本线路单次最多使用 15 秒原片。'}</p>}{quote.maxChargeYuan?<strong>本次最高扣款 ¥{quote.maxChargeYuan.toFixed(2)}</strong>:<strong>本次报价 ¥{quote.payableTotal.toFixed(4)}</strong>}{quote.maxChargeYuan&&<p>参考视频费率 ¥{quote.saleRate} / 百万 Token。按实际用量结算，最多扣除本次确认的金额。</p>}<p>原片 {quote.sourceDuration.toFixed(3)}秒，使用开头区间。{quote.maxChargeYuan?'确认后从主站现金钱包预留上限金额，只创建本次任务。':'成片成功交付后按报价从主站现金钱包扣款，生成失败不扣款。'}有效至 {new Date(quote.expiresAt).toLocaleTimeString('zh-CN')}。</p><QuoteCashNotice state={quoteCash}/><button disabled={busy} onClick={()=>setQuote(undefined)}>取消</button><button disabled={busy||quoteCash.blocked||quote.expiresAt<=Date.now()} onClick={()=>void confirm()}>{quote.maxChargeYuan?<>确认上限 ¥{quote.maxChargeYuan.toFixed(2)} 并生成</>:<>确认报价并生成</>}</button></div></div>}
 {newOpen&&<div className="ca-depth-overlay" role="alertdialog" aria-modal="true" aria-label={'新建'+title} ref={dialog} tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape')setNewOpen(false);}}><div><h2>新建{title}</h2><p>当前内容先保存到历史工作区，再打开新草稿。</p><button onClick={()=>setNewOpen(false)}>取消</button><button disabled={busy} onClick={()=>void run(async()=>{await save();const d=await api<{session:Session}>('/api/commerce/depth-video-clones',{action:'open',contextId:crypto.randomUUID(),elementMode,remixMethod});accept(d.session);workspaceInputs.set(ownerKey.current+':session',d.session.id);setSelected('editing');setTab('preview');setNewOpen(false);const h=await api<{sessions:History[]}>('/api/commerce/depth-video-clones');setHistory(h.sessions);})}>继续新建</button></div></div>}
 {snapshotOpen&&chosen&&<div className="ca-depth-overlay" role="dialog" aria-modal="true" aria-label="深度复刻来源与提示词" ref={dialog} tabIndex={-1} onKeyDown={e=>{if(e.key==='Escape')setSnapshotOpen(false);}}><div><button onClick={()=>setSnapshotOpen(false)}>关闭详情</button><h2>来源与最终任务说明</h2><p>这里记录了提交本次任务时使用的原片、替换素材和生成要求。</p><pre>{JSON.stringify(chosen.input.depthSnapshot,null,2)}</pre><pre>{chosen.input.prompt}</pre><button onClick={()=>void navigator.clipboard.writeText(chosen.input.prompt).catch(()=>onNotice('复制失败，请手动选择'))}><Copy size={15}/>复制任务说明</button></div></div>}
 </section>;
}
