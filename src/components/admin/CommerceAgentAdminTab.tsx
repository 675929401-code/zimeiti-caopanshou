'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommerceNavigation, panels, ReleaseIssues } from './commerce-admin-navigation';
import { SavedRunComparison, type SavedCanary } from '@/features/commerce-studio/saved-run-comparison';
import {CommerceDepthAcceptance,type DepthTestInput} from './commerce-depth-acceptance';
import { AdminReplay } from '@/features/commerce-studio/admin-replay';
import '@/features/commerce-studio/admin.css';
import { operationModelDisplay } from '@/commerce/shared/operation-model-mapping';
import { OperationModelMappingPanel } from './commerce-operation-model-mapping-panel';
import { PromptCardRegistryPanel } from './commerce-prompt-cards-panel';
import type { CommerceDirectorBinding } from './commerce-director-bindings-panel';
import {recommendedCardChecks} from '@/commerce/shared/card-checks';
import {CommerceCardTrial} from './commerce-card-trial';
import {CommerceRolesPanel} from './commerce-roles-panel';
import type {RoleEntry} from '@/commerce/shared/commerce-roles';
import { CommerceCardCenterPanel } from './commerce-card-center-panel';
import { CommerceHomeCatalogPanel } from './commerce-home-catalog-panel';
import { CommerceReleaseChangedVersions, CommerceReleaseDraftPicker } from './commerce-release-draft-picker';
import { CommerceJobTracePanel, commerceDateTime, commerceJobStatus } from './commerce-job-trace-panel';
import type { CommerceReleaseManifest } from '@/commerce/shared/configuration-types';
import { parseVideoTokenMaxCharge } from '@/lib/video-model-capabilities';

type Row=Record<string,unknown>;
type Model={id:string;displayName:string;kind:'agent'|'image'|'video';publicPrice:number;costPrice:number|null;billingUnit:string;configHash:string;verifiedAt?:string|number|null;settledRunAt?:number|null;available:boolean;sourceVideoProfile?:string|null;explicitlyFree:boolean};
type RuntimeFlags = {settingsAvailable:boolean;flags:Array<{key:string;label:string;source:string;value:number|boolean|null;invalidSources:string[];effective:{value:number|boolean;worker:string;recordedAt:number;recent:boolean}|null}>};
type Data={directorModels?:Model[];roleEntries:RoleEntry[];directorBindings:CommerceDirectorBinding[];cards:Row[];cardVersions:Row[];prompts:Row[];knowledge:Row[];routes:Row[];releases:Row[];current:Row|null;models:Model[];runtime:Row;storage:Row};
type ReleasePreview={schema:string;current:{releaseId:string;releaseVersion:number;manifestSha256:string}|null;candidate:{releaseId:string;releaseVersion:number;manifestSha256:string;status:string};previewSha256:string;diff:{changed:boolean;cards:{added:string[];removed:string[]};prompts:{added:string[];removed:string[]};knowledge:{added:string[];removed:string[]};routes:{added:string[];removed:string[]};defaultModels:{kind:string;before:string|null;after:string|null;changed:boolean}[]}};
const box='rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]';
const input='w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] transition-colors focus:border-[#2f6bff] focus:outline-none focus:ring-2 focus:ring-[rgba(47,107,255,0.15)]';
const button='rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-2 text-sm font-medium transition-colors hover:bg-[var(--accent)] disabled:opacity-50';
const primary='rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(47,107,255,0.35)] transition hover:brightness-105 disabled:opacity-50';

function latest(rows:Row[],key:string){const map=new Map<string,Row>();for(const row of rows){const id=String(row[key]||'');if(!id)continue;const prior=map.get(id);if(!prior||Number(row.version)>Number(prior.version))map.set(id,row);}return [...map.values()];}
function parseJson(value:string,label:string){try{return JSON.parse(value);}catch{throw Error(`${label} 必须是有效 JSON`);}}

async function request<T>(url:string,token:string,body?:unknown):Promise<T>{const response=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(Error(data.error||`HTTP ${response.status}`),{status:response.status});return data;}

export function CommerceAgentAdminTab({token,permissionKeys,editingOnly=false,editUntil,onLock}:{token:string;permissionKeys:readonly string[];editingOnly?:boolean;editUntil?:string|null;onLock?:()=>void}){
 const [fieldKey,setFieldKey]=useState('');
 const [cardChanged,setCardChanged]=useState(false);
 const [roleDirty,setRoleDirty]=useState(false);
 useEffect(()=>{if(!roleDirty&&!cardChanged)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[roleDirty,cardChanged]);
 const [data,setData]=useState<Data|null>(null),[tab,setTab]=useState('卡片中心'),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [runtimeFlags,setRuntimeFlags]=useState<RuntimeFlags|null>(null);
 const [runtimeFlagsError,setRuntimeFlagsError]=useState('');
 const [releasePreview,setReleasePreview]=useState<ReleasePreview|null>(null);
 const [selectedCardVersionId,setSelectedCardVersionId]=useState('');
 const [card,setCard]=useState({stableKey:'',name:'',description:'',category:'自定义',icon:'/commerce/reference/director-custom.png',executorType:'director',promptVersionId:'',slots:'[{"id":"product","label":"商品素材","responsibility":"锁定商品事实与外观","mediaTypes":["image"],"minCount":1,"maxCount":9}]',fields:'[{"id":"spokenLanguage","type":"select","title":"脚本语言","required":true,"defaultValue":"中文","options":["中文","英文","泰国","马来西亚","巴西","不限"]},{"id":"durationSeconds","type":"number","title":"脚本时长","required":true,"defaultValue":15,"validation":{"min":4,"max":80}}]',output:'{"schema":"director-script/v1","required":["materials","setting","shots","forbid"],"continuousTimeline":true}',quality:'{"minimumScore":90,"dimensions":["facts","materialRoles","productConsistency","hook","rhythm","shots","camera","sound","timeline","cta"]}',tests:'[{"name":"最小合法输入","status":"pending"},{"name":"标准商品输入","status":"pending"},{"name":"同会话局部改稿","status":"pending"}]'});
 const [prompt,setPrompt]=useState({promptKey:'',name:'',content:'',changeNote:''});
 const [knowledge,setKnowledge]=useState({knowledgeKey:'',name:'',content:'',applicableCardKeys:''});
 const [route,setRoute]=useState({operationId:'',label:'',modelKind:'agent' as Model['kind'],primaryModelId:'',fallbackModelIds:'',userSelectable:false,capabilityRequirements:{} as Record<string,unknown>});
 const [canary,setCanary]=useState({kind:'agent' as Model['kind'],modelId:'',referenceAssetIds:'',duration:'4',aspectRatio:'',resolution:'',generateAudio:false,maxChargeYuan:''});
 const canaryLock=useRef(false);
 const canaryTokenModel=canary.kind==='video'&&data?.models.some(model=>model.id===canary.modelId&&model.kind==='video'&&model.billingUnit==='token');
 const [canaryRun,setCanaryRun]=useState<{id:string;status:string;error?:string;assetIds?:string[];input?:{kind:string}}|null>(null);
 const [unconfirmedQuote,setUnconfirmedQuote]=useState('');
 const canaryPending=!!canaryRun&&!['succeeded','failed','cancelled'].includes(canaryRun.status);
 async function recoverCanary(quoteId=''){
   if(canaryLock.current)return;
   canaryLock.current=true;setBusy(true);
   try{
     const query=quoteId?'quoteId='+encodeURIComponent(quoteId):'recover=depth';
     const result=await request<{job:typeof canaryRun}>('/api/admin/commerce/models/canary?'+query,token);
     if(!result.job){
       setNotice(quoteId?'尚未找到这份报价对应的任务。请等原请求结束后再次查询，勿重复确认。':'当前账号没有已提交的联合验收任务。');
       return;
     }
     setUnconfirmedQuote('');setCanaryRun(result.job);
     setNotice('已从本站找回原任务。此次只读取记录，没有重新生成或扣费。');
   }catch(error){setNotice((error as Error).message);}
   finally{canaryLock.current=false;setBusy(false);}
 }

 const [cardCanaryRun,setCardCanaryRun]=useState<{id:string;status:string;error?:string}|null>(null);
 const [checkMessage,setCheckMessage]=useState('');
 const editingVersion=data?.cardVersions.find(row=>row.id===selectedCardVersionId);
 const draftEditable=['draft','pending_validation','validated'].includes(String(editingVersion?.status));
 const currentChecks=Array.isArray(editingVersion?.test_cases)?editingVersion.test_cases:[];
 const recommended=recommendedCardChecks(editingVersion?.executor_type);
 const [jobs,setJobs]=useState<{jobs:Row[];aggregateBilling:Row[];metrics:Row;page:{limit:number;offset:number;total:number}}|null>(null);
 const [jobSearch,setJobSearch]=useState({q:'',status:''});
 const [jobDetails,setJobDetails]=useState<{job:Row;trace:Row|null;failure:string}|null>(null);
 const jobDetailEpoch=useRef(0);
 const jobListEpoch=useRef(0);
 const grantedPermissions=useMemo(()=>new Set(permissionKeys),[permissionKeys]);
 const canManageCards=grantedPermissions.has('agents.manage');
 const canEditPrompts=grantedPermissions.has('prompts.edit');
 const canManageModels=grantedPermissions.has('models.manage');
 const canViewJobs=['billing.view','logs.view','member_content.view'].every(key=>grantedPermissions.has(key));
 const canViewTrace=canViewJobs;
 const visibleTabs=useMemo(()=>editingOnly?['卡片中心']:['角色与绑定','卡片中心','首页配置','运行概览',...(canManageCards?['功能卡片','卡片验收']:[]),'提示词与知识','模型路由',...(canManageModels?['模型可用性']:[]),...(canManageCards?['发布与回滚']:[]),...(canViewJobs?['任务与账务']:[])],[canManageCards,canManageModels,canViewJobs,editingOnly]);
 const readCards=useCallback(async()=>{
   const fresh=await request<{ok:true}&Data>('/api/admin/commerce',token);
   setData(fresh);setNotice('');
   return fresh;
 },[token]);
 const load=useCallback(async()=>{setBusy(true);try{await readCards();}catch(error){setNotice((error as Error).message);}finally{setBusy(false);}},[readCards]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{
  if(tab!=='运行概览')return;
  let active=true;
  function read(){
   void request<RuntimeFlags>('/api/admin/commerce/flags',token).then(result=>{if(active){setRuntimeFlags(result);setRuntimeFlagsError('');}},()=>{if(active){setRuntimeFlags(null);setRuntimeFlagsError('暂时无法读取执行进程状态。');}});
  }
  read();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')read();},30_000);
  return()=>{active=false;window.clearInterval(timer);};
 },[tab,token]);
 const [requestedCard,setRequestedCard]=useState('');
 const roleGuard=useRef(roleDirty);
 roleGuard.current=roleDirty||cardChanged;
 useEffect(()=>{
   function readPanel(){
     const params=new URLSearchParams(window.location.search);
     const field=params.get('fieldKey')||'';setFieldKey(field);
     const target=(!field&&params.get('commercePanel')==='fields'?'卡片中心':panels[params.get('commercePanel')||''])||'卡片中心';
     const card=params.get('cardKey')||'';
     setRequestedCard(target==='卡片中心'&&/^[a-z0-9][a-z0-9.-]{2,79}$/.test(card)?card:'');
     setTab(visibleTabs.includes(target)?target:'卡片中心');
   }
   function back(){
     if(roleGuard.current&&!window.confirm('修改尚未保存，确认放弃并离开吗？')){window.history.forward();return;}
     setRoleDirty(false);setCardChanged(false);setCheckMessage('');readPanel();
   }
   readPanel();window.addEventListener('popstate',back);
   return ()=>window.removeEventListener('popstate',back);
 },[visibleTabs]);
 useEffect(()=>{if(tab==='任务与账务'&&canViewJobs)void loadJobs();},[tab,canViewJobs]);
 function goPanel(name:string){
   if(tab===name||!visibleTabs.includes(name))return;
   if((roleDirty||cardChanged)&&!window.confirm('修改尚未保存，确认放弃并离开吗？'))return;
   const url=new URL(window.location.href);
   url.searchParams.set('commercePanel',Object.keys(panels).find(k=>panels[k]===name)||'cards');
   url.searchParams.delete('cardKey');url.searchParams.delete('cardSection');url.searchParams.delete('fieldKey');
   window.history.pushState({},'',url);setRequestedCard('');setRoleDirty(false);setCardChanged(false);setCheckMessage('');setFieldKey('');setTab(name);
 }
 function openFields(key:string){
   const url=new URL(window.location.href);
   url.searchParams.set('commercePanel','fields');url.searchParams.set('fieldKey',key);
   window.history.pushState({},'',url);setRequestedCard('');setFieldKey(key);setTab('功能卡片');
 }
 useEffect(()=>{
   if(!data||!fieldKey||tab!=='功能卡片'||cardChanged)return;
   const row=data.cards.find(item=>item.stable_key===fieldKey);
   const version=row&&latest(data.cardVersions.filter(v=>v.card_id===row.id),'card_id')[0];
   if(!row||!version){setSelectedCardVersionId('');return;}
   const display=(version.display||{}) as Row;
   setSelectedCardVersionId(String(version.id));
   setCard(current=>({...current,stableKey:String(row.stable_key||''),name:String(display.name||''),description:String(display.description||''),category:String(display.category||'自定义'),icon:String(display.icon||current.icon),executorType:String(version?.executor_type||'director'),promptVersionId:String(version?.prompt_version_id||''),slots:JSON.stringify(version?.material_slots||[],null,2),fields:JSON.stringify(version?.input_fields||[],null,2),output:JSON.stringify(version?.output_contract||{},null,2),quality:JSON.stringify(version?.quality_rules||{},null,2),tests:JSON.stringify(version?.test_cases||[],null,2)}));
 },[data,fieldKey,tab,cardChanged]);
 const mutate=async(url:string,body:unknown)=>{setBusy(true);try{await request(url,token,body);setNotice('已保存并从共享配置库回读。');await load();}catch(error){setNotice((error as Error).message);}finally{setBusy(false);}};
 const latestPrompts=useMemo(()=>{
   const pinned=new Set(data?.cardVersions.map(card=>card.prompt_version_id));
   const keys=new Set(data?.prompts.filter(p=>pinned.has(p.id)).map(p=>p.prompt_key));
   return latest((data?.prompts||[]).filter(p=>!keys.has(p.prompt_key)&&!/^(role|scene-brief|director|image)\./.test(String(p.prompt_key))),'prompt_key');
 },[data]);
 function isCardOperation(id:string){
   return /^director\./i.test(id)||!!data?.cards.some(c=>{
     const key=String(c.stable_key||'');
     return (key.startsWith('image.')?key:'image.'+key)===id;
   })||!!data?.cardVersions.some(v=>(v.model_policy as Row)?.operationId===id);
 }
 const currentManifest=data?.current?.manifest as CommerceReleaseManifest|undefined;
 const currentRouteIds=new Set(currentManifest?.operationRouteIds||[]);
 async function savePromptEditor() {
  setBusy(true);
  try {
   if(!latestPrompts.some(row=>row.prompt_key===prompt.promptKey))throw Error('请选择公共指令');
   await request<{version:Row}>('/api/admin/commerce/prompts',token,{...prompt,kind:'prompt'});
   await load();
   setNotice('提示词草稿已保存。');
  } catch (error) { setNotice((error as Error).message); }
  finally { setBusy(false); }
 }
 async function createRelease(versions:Partial<Pick<CommerceReleaseManifest,'cardVersionIds'|'promptVersionIds'|'knowledgeDocumentIds'|'operationRouteIds'>>,defaultModels:CommerceReleaseManifest['defaultModels']){
  setReleasePreview(null);
  setBusy(true);
  try{
   const result=await request<{release:Row}>('/api/admin/commerce/releases',token,{action:'scoped-draft',baseReleaseId:data?.current?.releaseId||null,versions,defaultModels});
   await load();
   await previewReleaseCandidate(result.release.id);
  }catch(error){setNotice((error as Error).message);}finally{setBusy(false);}
 }
 async function previewReleaseCandidate(releaseId:unknown){setBusy(true);try{const result=await request<{ok:true;preview:ReleasePreview}>(`/api/admin/commerce/releases?previewReleaseId=${encodeURIComponent(String(releaseId))}`,token);setReleasePreview(result.preview);setNotice('差异预览已从共享配置库读回；发布前若当前版本变化，服务端会拒绝旧预览。');}catch(error){setReleasePreview(null);setNotice((error as Error).message);}finally{setBusy(false);}}
 async function publishReleaseCandidate(releaseId:unknown){if(!releasePreview||releasePreview.candidate.releaseId!==String(releaseId)){setNotice('请先读取这个候选的差异预览。');return;}if(!window.confirm('确认按当前差异预览原子发布这个带货配置版本？运行中的旧任务仍使用原快照。'))return;await mutate('/api/admin/commerce/releases',{action:'publish',releaseId,previewSha256:releasePreview.previewSha256});setReleasePreview(null);}
 async function verifyProviderFailure(row:Row){
  const providerRequestId=window.prompt('请输入供应商失败日志的请求 ID。核对原单、原密钥和零扣费记录后，系统将按原单退款。')?.trim();if(!providerRequestId)return;
  setBusy(true);try{await request('/api/admin/commerce/jobs',token,{action:'verify-failure-log',id:row.id,owner:row.owner,providerRequestId});await loadJobs();setNotice('供应商失败记录已核对，请查看本单退款状态。');}catch(error){setNotice((error as Error).message);}finally{setBusy(false);}
 }
 async function loadJobs(offset=0){
  if(!canViewJobs)return;
  const epoch=++jobListEpoch.current;
  setBusy(true);
  try{
   const query=new URLSearchParams({q:jobSearch.q,status:jobSearch.status,limit:'40',offset:String(offset)});
   const result=await request<NonNullable<typeof jobs>>('/api/admin/commerce/jobs?'+query,token);
   if(jobListEpoch.current===epoch){
    setJobs(result);setNotice('');
    setJobDetails(current=>{
     if(!current)return current;
     const refreshed=result.jobs.find(row=>row.id===current.job.id&&row.owner===current.job.owner);
     return refreshed?{...current,job:refreshed}:current;
    });
   }
  }catch(error){if(jobListEpoch.current===epoch)setNotice((error as Error).message);}
  finally{if(jobListEpoch.current===epoch)setBusy(false);}
 }
 async function openTrace(row:Row){
  const epoch=++jobDetailEpoch.current;
  setJobDetails({job:row,trace:null,failure:''});
  try{
   const query=new URLSearchParams({id:String(row.id),owner:String(row.owner)});
   const result=await request<{trace:Row}>('/api/admin/commerce/jobs/trace?'+query,token);
   if(jobDetailEpoch.current===epoch)setJobDetails(current=>({job:current?.job||row,trace:result.trace,failure:''}));
  }catch(error){if(jobDetailEpoch.current===epoch)setJobDetails(current=>({job:current?.job||row,trace:null,failure:(error as Error).message}));}
 }
 async function checkOriginalJobBilling(row:Row){
  setBusy(true);
  try{
   const result=await request<{job:Row}>('/api/admin/commerce/jobs',token,{action:'check-billing',id:row.id,owner:row.owner});
   setJobDetails(current=>current&&current.job.id===row.id&&current.job.owner===row.owner
    ?{...current,job:{...current.job,lastBillingCheckedAt:result.job.lastBillingCheckedAt}}:current);
   await loadJobs(jobs?.page.offset);
   setNotice('原单账务已核对。');
  }catch(error){setNotice((error as Error).message);}
  finally{setBusy(false);}
 }
 async function runCanary(depth?:DepthTestInput){
   if(canaryLock.current)return;
   canaryLock.current=true;
   const config=depth??canary;
   let submittedQuote='';
   const usesTokens=depth?data?.models.some(model=>model.id===depth.modelId&&model.kind==='video'&&model.billingUnit==='token'):canaryTokenModel;
  setBusy(true);
  try{
   const maxChargeYuan=usesTokens?parseVideoTokenMaxCharge(config.maxChargeYuan.trim()):undefined;
   if(usesTokens&&maxChargeYuan===undefined)throw Error('请填写本次测试的最高扣款金额');
   const {quote}=await request<{quote:{id:string;inputFingerprint:string;billingUnit:string;estimatedProviderCost:number;ordinaryUserPrice:number;adminWalletCharge:number;marker:string}}>('/api/admin/commerce/models/canary',token,{
    action:'quote',scenario:depth?.scenario,kind:config.kind,modelId:config.modelId,referenceAssetIds:config.referenceAssetIds.split(',').map(value=>value.trim()).filter(Boolean),
    duration:Number(config.duration),aspectRatio:config.aspectRatio||undefined,resolution:config.resolution||undefined,
    generateAudio:config.generateAudio,...(maxChargeYuan!==undefined?{maxChargeYuan}:{}),
   });
   const charge=config.kind==='agent'&&quote.billingUnit==='token'?'按主站模型费率和实际 Token 用量扣除积分。':quote.billingUnit==='token'
    ?`最高预留 ¥${quote.adminWalletCharge.toFixed(2)}，按实际用量结算。`
    :`管理员钱包将扣 ¥${quote.adminWalletCharge.toFixed(4)}，预计平台成本 ¥${quote.estimatedProviderCost.toFixed(4)}。`;
   if(!window.confirm(`${depth?'联合验收将使用选中的原视频、替换图和参考音频，生成一条 '+depth.duration+' 秒有声视频。':'即将提交一次真实模型验收。'} ${charge} 标记 ${quote.marker}。`))return;
   submittedQuote=quote.id;
   setUnconfirmedQuote(quote.id);
   setCanaryRun(null);
   const submitted=await request<{job:{id:string;status:string}}>('/api/admin/commerce/models/canary',token,{action:'confirm',quoteId:quote.id,inputFingerprint:quote.inputFingerprint});
   if(!submitted.job?.id)throw Error('确认回执暂不可用');
   setUnconfirmedQuote('');
   setCanaryRun(submitted.job);
   setNotice(`任务 ${submitted.job.id.slice(0,8)} 已提交，可在此查询原任务。`);
  }catch(error){
    if(submittedQuote && (error as {status?:number}).status===409){
      // A rejected preflight may be corrected. A lost response must stay bound to this quote.
      const check=await request<{job:typeof canaryRun}>('/api/admin/commerce/models/canary?quoteId='+encodeURIComponent(submittedQuote),token).catch(()=>null);
      if(check && 'job' in check){
        setUnconfirmedQuote('');
        setCanaryRun(check.job);
        setNotice(check.job?'已找回原任务，请核对结果，勿再次提交。':(error as Error).message);
        return;
      }
    }
    setNotice(submittedQuote?'没有收到完整确认回执，请按原报价找回任务。请勿再次提交。':(error as Error).message);
  }finally{canaryLock.current=false;setBusy(false);}
 }
 async function refreshCanary(){if(!canaryRun)return;setBusy(true);try{const result=await request<{job:{id:string;status:string;error?:string}}>(`/api/admin/commerce/models/canary?jobId=${encodeURIComponent(canaryRun.id)}`,token);setCanaryRun(result.job);setNotice(result.job.status==='unknown'?'结果状态未知，已保留原扣费并只查询原任务。':'');}catch(error){setNotice((error as Error).message);}finally{setBusy(false);}}
 async function registerCanary(){if(!canaryRun)return;await mutate('/api/admin/commerce/models/canary',{action:'register',jobId:canaryRun.id});}



 async function saveCardVersion(){
  if(!editingVersion||!selectedCardVersionId)return;
  setBusy(true);setCheckMessage('');
  try{
   const saved=await request<{version:Row}>('/api/admin/commerce/cards',token,{card:{
      stableKey:card.stableKey,editedVersionId:selectedCardVersionId,
      display:editingVersion.display,
      executorType:card.executorType,promptVersionId:card.promptVersionId,materialSlots:parseJson(card.slots,'素材槽'),
      inputFields:parseJson(card.fields,'输入字段'),outputContract:parseJson(card.output,'输出合同'),
      qualityRules:parseJson(card.quality,'质检规则'),testCases:parseJson(card.tests,'检查项')
   }});
   setSelectedCardVersionId(String(saved.version.id||''));await load();
   setCardChanged(false);setCard({...card,tests:JSON.stringify(saved.version.test_cases||[],null,2)});
   setCheckMessage('新草稿已保存。原路由、商品知识、显示范围和视频设置均已保留，请重新检查。');
  }catch(error){setCheckMessage((error as Error).message);}finally{setBusy(false);}
 }
 async function testSelectedCard(){
  if(!editingVersion||!draftEditable||busy)return;
  setBusy(true);setCheckMessage('');
  try{
   const {result,version}=await request<{result:{ok:boolean;issues:string[];testCases:unknown[]};version:Row}>('/api/admin/commerce/cards',token,{action:'contract-test',versionId:selectedCardVersionId,fillEmpty:currentChecks.length===0});
   await load();setCard({...card,tests:JSON.stringify(version.test_cases||[],null,2)});
   setCheckMessage(result.ok?('已通过 '+result.testCases.length+' 项输入检查。还需验收实际作品。'):result.issues.join(' · '));
  }catch(error){setCheckMessage((error as Error).message);}finally{setBusy(false);}
 }
 if(!data)return <div className={box}><h2 className="text-lg font-semibold">带货 Agent</h2><p className="mt-2 text-sm text-[var(--muted-foreground)]">{notice||'正在读取共享配置…'}</p></div>;
 return <div className="cs-commerce-admin space-y-4">
  {editUntil&&<div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--muted-foreground)]">
    <span>本机卡片维护至 {new Date(editUntil).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} · {editingOnly?'其他敏感操作已上锁':'全局解锁到期后可继续编辑卡片'}</span>
    {editingOnly&&<button type="button" className={button} onClick={onLock}>结束卡片维护</button>}
  </div>}
  <div className="ca-card-navigation">
    <h2 className="sr-only">带货 Agent 管理</h2>
    <CommerceNavigation canLeave={()=>!roleGuard.current||window.confirm('修改尚未保存，确认放弃并离开吗？')} tab={tab} visible={visibleTabs} go={goPanel} busy={busy} reload={()=>void load()}/>
    {notice&&<p role="status" className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800">{notice}</p>}
  </div>
  {tab==='角色与绑定'&&<CommerceRolesPanel
    entries={data.roleEntries||[]} prompts={data.prompts} currentIds={currentManifest?.promptVersionIds||[]}
    canEdit={canEditPrompts} canManage={canManageCards} go={goPanel} dirtyChanged={setRoleDirty}
    save={async draft=>{
      const {version}=await request<{version:Row}>('/api/admin/commerce/prompts',token,{kind:'role',promptKey:draft.key,baseVersion:draft.baseVersion,name:draft.name,definition:draft.definition,changeNote:'修改角色与前台入口绑定'});
      await load();return version;
    }}
    candidate={async id=>{
      goPanel('发布与回滚');
      await createRelease({promptVersionIds:[id]},currentManifest?.defaultModels||{});
    }}/>
  }
  <div hidden={tab!=='卡片中心'}><CommerceCardCenterPanel openFields={canManageCards&&!editingOnly?openFields:undefined} initialCardKey={requestedCard} token={token} data={data} canManageCards={canManageCards} canEditPrompts={canEditPrompts} canManageModels={canManageModels} reload={readCards} trialAllowed={!editingOnly}/></div>
  {tab==='首页配置'&&<CommerceHomeCatalogPanel token={token} canManage={canManageCards}/>}
  {tab==='运行概览'&&<div className="grid gap-4 md:grid-cols-3"><section className={box}><h3 className="font-semibold">当前发布</h3><p className="mt-3 text-3xl font-bold">{data.current?`v${data.current.releaseVersion}`:'未发布'}</p><p className="mt-2 break-all text-xs text-[var(--muted-foreground)]">{String(data.current?.manifestSha256||data.runtime.error||'等待迁移')}</p></section><section className={box}><h3 className="font-semibold">配置资产</h3><p className="mt-3 text-sm">卡片 {data.cards.length} · 卡片版本 {data.cardVersions.length}</p><p className="mt-1 text-sm">提示词 {data.prompts.length} · 知识 {data.knowledge.length}</p><p className="mt-1 text-sm">功能路由 {data.routes.length}</p></section><section className={box}><h3 className="font-semibold">模型可用性</h3><p className="mt-3 text-sm">目录 {data.models.length} · 当前可用 {data.models.filter(model=>model.available).length}</p><p className="mt-1 text-sm">成本完整 {data.models.filter(model=>model.costPrice!==null).length}</p><p className="mt-1 text-sm">已有当前配置专项验收 {data.models.filter(model=>model.verifiedAt).length}</p></section></div>}
  {tab==='运行概览'&&<section className={box} data-testid="commerce-worker-settings">
    <h3 className="font-semibold">任务执行进程</h3>
    <p className="mt-1 text-xs text-[var(--muted-foreground)]">核对后台保存值与执行进程最近上报的值。上报超过两分钟按过期显示。</p>
    {runtimeFlagsError&&<p role="alert" className="mt-2 text-sm text-red-600">{runtimeFlagsError}</p>}
    {!runtimeFlags&&!runtimeFlagsError&&<p className="mt-2 text-sm">正在读取运行状态…</p>}
    {runtimeFlags&&!runtimeFlags.settingsAvailable&&<p role="alert" className="mt-2 text-sm text-red-600">后台保存值暂时无法读取，以下可查看进程上报。</p>}
    {runtimeFlags&&<div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>配置项</th><th>后台保存值</th><th>执行进程上报值</th><th>上报时间</th></tr></thead><tbody>
      {runtimeFlags.flags.map(flag=>{const observed=flag.effective;const display=(value:number|boolean|null)=>typeof value==='boolean'?(value?'启用':'关闭'):value===null?'—':String(value);return <tr key={flag.key} className="border-t border-[var(--border)]">
        <td className="py-2">{flag.label.replace(' worker','执行器')}</td>
        <td>{!runtimeFlags.settingsAvailable?'读取失败':flag.invalidSources.includes('platform_settings')?'配置无效':flag.source==='platform_settings'?display(flag.value):'未覆盖'}</td>
        <td>{observed?display(observed.value)+(observed.recent?'':'（已过期）'):'暂无上报'}</td>
        <td>{observed?commerceDateTime(observed.recordedAt):'—'}</td>
      </tr>;})}
    </tbody></table></div>}
  </section>}
  {tab==='功能卡片'&&<div><section className={box}>
    <button type="button" className={button} onClick={()=>goPanel('卡片中心')}>返回卡片中心</button>
    <h3 className="mt-4 font-semibold">{editingVersion?card.name+' · 字段与素材':'请选择一张卡片'}</h3>
 {!editingVersion?<p className="mt-3 text-sm">请在卡片行末的更多操作里选择「字段与素材」。</p>:<>
 <div className="my-4 space-y-3 rounded-xl bg-[var(--accent)] p-4 text-sm">
 <strong>输入检查</strong>
 <p>检查已保存的字段、素材和输出要求。不会调用模型或扣费。</p>
 <ul className="space-y-1">{(currentChecks.length?currentChecks:recommended).map((t,i)=><li className="flex justify-between gap-3" key={i}><span>{recommended.find(r=>r.kind===t.kind)?.name||t.name||t.kind}</span><span>{t.status==='passed'?'已通过':t.status==='failed'?'需修改':'待检查'}</span></li>)}</ul>
 {draftEditable?<button className={primary} disabled={busy||cardChanged} onClick={()=>void testSelectedCard()}>{currentChecks.length?'运行输入检查':'添加并运行推荐检查'}</button>:<button type="button" className={button} disabled={busy||cardChanged} onClick={()=>void saveCardVersion()}>复制为验收草稿</button>}
 {cardChanged&&<p>有修改尚未保存。保存新版本后再检查。</p>}
 {checkMessage&&<p role="status">{checkMessage}</p>}
 </div>
 <details open={cardChanged||undefined}><summary className="cursor-pointer text-sm font-medium">编辑字段、素材和检查项</summary>
 <fieldset disabled={busy} onChange={()=>{setCardChanged(true);setCheckMessage('');}} className="mt-4 grid gap-3 md:grid-cols-2">{[['slots','素材槽'],['fields','输入字段'],['output','输出合同'],['quality','质检规则'],['tests','输入检查项']].map(([key,label])=><label key={key} className="text-sm md:col-span-2">{label}<textarea className={`${input} min-h-28 font-mono text-xs`} value={card[key as keyof typeof card] as string} onChange={e=>setCard({...card,[key]:e.target.value})}/></label>)}</fieldset><button className={primary+' mt-4'} disabled={busy||!cardChanged} onClick={()=>void saveCardVersion()}>保存为新草稿</button></details></>}</section></div>}
  {canManageCards&&tab==='卡片验收'&&<CommerceCardTrial token={token} data={data} call={request} onResult={setCardCanaryRun}/>}
  {canManageCards&&tab==='卡片验收'&&<>
    <SavedRunComparison candidates={data.releases.filter(row=>['draft','validated'].includes(String(row.status))).map(row=>String(row.id))} releaseId={data.current?.releaseId?String(data.current.releaseId):undefined} load={async id=>{const result=await request<{record:SavedCanary}>('/api/admin/commerce/cards/canary?view=saved-comparison&jobId='+encodeURIComponent(id),token);return result.record;}}/>
    <details className={box}><summary className="cursor-pointer">查看素材引用示例</summary><AdminReplay bindings={data.directorBindings||[]} job={cardCanaryRun}/></details>
  </>}





  {tab==='提示词与知识'&&<details className={box}><summary>查看提示词使用情况</summary><PromptCardRegistryPanel token={token}/></details>}{tab==='提示词与知识'&&<div className="grid gap-4 xl:grid-cols-2"><section className={box}><h3 className="font-semibold">公共指令</h3><select className={`${input} mt-3`} onChange={e=>{const row=data.prompts.find(item=>item.id===e.target.value);if(!row)setPrompt({promptKey:'',name:'',content:'',changeNote:''});else setPrompt({promptKey:String(row.prompt_key),name:String(row.name),content:String(row.content),changeNote:''});}}><option value="">选择共用提示词</option>{latestPrompts.map(row=><option value={String(row.id)} key={String(row.id)}>{String(row.name)} · v{String(row.version)}</option>)}</select><input className={`${input} mt-3`} placeholder="名称" value={prompt.name} onChange={e=>{setPrompt({...prompt,name:e.target.value});}}/><textarea aria-label="提示词正文草稿" className={`${input} mt-3 min-h-[360px]`} value={prompt.content} onChange={e=>{setPrompt({...prompt,content:e.target.value});}}/><input className={`${input} mt-3`} placeholder="变更说明" value={prompt.changeNote} onChange={e=>setPrompt({...prompt,changeNote:e.target.value})}/>{canEditPrompts&&<button className={`${primary} mt-3`} disabled={busy||!prompt.promptKey||!prompt.content.trim()} onClick={()=>void savePromptEditor()}>保存指令草稿</button>}</section><section className={box}><h3 className="font-semibold">知识版本</h3><input className={`${input} mt-3`} placeholder="knowledge key" value={knowledge.knowledgeKey} onChange={e=>setKnowledge({...knowledge,knowledgeKey:e.target.value})}/><input className={`${input} mt-3`} placeholder="知识名称" value={knowledge.name} onChange={e=>setKnowledge({...knowledge,name:e.target.value})}/><textarea className={`${input} mt-3 min-h-[360px]`} value={knowledge.content} onChange={e=>setKnowledge({...knowledge,content:e.target.value})}/><input className={`${input} mt-3`} placeholder="适用卡片键，逗号分隔；留空代表通用" value={knowledge.applicableCardKeys} onChange={e=>setKnowledge({...knowledge,applicableCardKeys:e.target.value})}/>{canEditPrompts&&<button className={`${primary} mt-3`} onClick={()=>void mutate('/api/admin/commerce/prompts',{kind:'knowledge',knowledgeKey:knowledge.knowledgeKey,name:knowledge.name,content:knowledge.content,enabled:true,applicableCardKeys:knowledge.applicableCardKeys.split(',').map(v=>v.trim()).filter(Boolean)})}>保存知识新版本</button>}</section></div>}
  {tab==='模型路由'&&<details className={box}><summary>核对功能与实际模型</summary><OperationModelMappingPanel token={token}/></details>}{tab==='模型路由'&&<div className="grid gap-4 xl:grid-cols-[1fr_1fr]"><section className={box}><h3 className="font-semibold">当前生效路由</h3><div className="mt-3 max-h-[640px] overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>功能</th><th>类型</th><th>主模型</th><th>版本</th><th>用户选择</th></tr></thead><tbody>{data.routes.filter(row=>currentRouteIds.has(String(row.id))).map(row=><tr key={String(row.id)} className="border-t border-[var(--border)]"><td className="py-2">{String(row.label||row.operation_id)}</td><td>{String(row.model_kind)}</td><td>{operationModelDisplay(row.primary_model_id).displayModel}</td><td>v{String(row.version)}</td><td>{row.user_selectable===true?'视频可选':'后台默认'}</td></tr>)}</tbody></table></div></section>{canManageModels&&<section className={box}><h3 className="font-semibold">共用模型设置</h3><input className={`${input} mt-3`} placeholder="共用功能标识" value={route.operationId} onChange={e=>setRoute({...route,operationId:e.target.value})}/><input className={`${input} mt-3`} placeholder="显示名称" value={route.label} onChange={e=>setRoute({...route,label:e.target.value})}/><select className={`${input} mt-3`} value={route.modelKind} onChange={e=>setRoute({...route,modelKind:e.target.value as Model['kind'],primaryModelId:'',userSelectable:e.target.value==='video'&&route.userSelectable})}><option value="agent">对话 / 编导</option><option value="image">图片</option><option value="video">视频</option></select><select className={`${input} mt-3`} value={route.primaryModelId} onChange={e=>{const primaryModelId=e.target.value;setRoute({...route,primaryModelId,fallbackModelIds:route.fallbackModelIds.split(',').map(id=>id.trim()).filter(id=>id&&id!==primaryModelId).join(',')});}}><option value="">选择主模型</option>{data.models.filter(m=>m.kind===route.modelKind).map(model=><option key={model.id} value={model.id} disabled={!model.available}>{model.displayName} · 售 ¥{model.publicPrice} · 成本 {model.costPrice===null?'未配':`¥${model.costPrice}`}{!model.available?' · 待验证':''}</option>)}</select><input className={`${input} mt-3`} placeholder="候补模型 public id，逗号分隔" value={route.fallbackModelIds} onChange={e=>setRoute({...route,fallbackModelIds:e.target.value})}/><label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={route.userSelectable} disabled={route.modelKind!=='video'} onChange={e=>setRoute({...route,userSelectable:e.target.checked})}/>允许普通用户选择（仅视频）</label>{isCardOperation(route.operationId.trim())&&<p role="alert" className="text-sm">这项模型由卡片中心管理。</p>}<button disabled={!route.operationId.trim()||isCardOperation(route.operationId.trim())} className={`${primary} mt-4`} onClick={()=>void mutate('/api/admin/commerce/routes',{...route,fallbackModelIds:route.fallbackModelIds.split(',').map(v=>v.trim()).filter(Boolean),capabilityRequirements:route.capabilityRequirements})}>保存路由新版本</button></section>}</div>}
  {tab==='模型可用性'&&<div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]"><section className={box}><h3 className="font-semibold">模型验收状态</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">目录状态、普通任务结算和带货专项验收独立显示。结算记录来自近 30 天最近 300 个已交付普通任务，两类证据均按当前模型配置匹配。</p><div className="mt-4 max-h-[620px] overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>模型</th><th>类型</th><th>售价</th><th>成本</th><th>目录状态</th><th>普通任务结算</th><th>带货专项验收</th></tr></thead><tbody>{data.models.map(model=><tr key={`${model.kind}:${model.id}`} className="border-t border-[var(--border)]"><td className="py-2">{model.displayName}</td><td>{model.kind}</td><td>¥{Number(model.publicPrice).toFixed(4)}</td><td>{model.costPrice===null?'未配':`¥${Number(model.costPrice).toFixed(4)}`}</td><td>{model.available?'已开放':'暂停'}</td><td>{model.settledRunAt?commerceDateTime(model.settledRunAt):'暂无观测'}</td><td>{model.verifiedAt?commerceDateTime(model.verifiedAt):'暂无回执'}</td></tr>)}</tbody></table></div></section><section className={box}><h3 className="font-semibold">模型生成验收</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">先生成不可变报价，再由管理员确认一次提交。管理员与普通用户执行同一钱包扣费规则，供应商成本同步写入经营核算。</p>{permissionKeys.includes('models.manage')&&<div className="my-3 flex flex-wrap items-center gap-2">
    <button className={button} disabled={busy} onClick={()=>void recoverCanary(unconfirmedQuote)}>{unconfirmedQuote?'按原报价找回任务':'找回最近一次联合验收'}</button>
    {unconfirmedQuote&&<span className="break-all text-xs">待核实的报价 {unconfirmedQuote}</span>}
   </div>}
   {permissionKeys.includes('models.manage')&&<CommerceDepthAcceptance token={token} models={data.models} busy={busy||canaryPending||!!unconfirmedQuote} submit={runCanary}/>}<h4 className="mt-4 font-medium">通用模型验收</h4><select className={`${input} mt-3`} value={canary.kind} onChange={e=>setCanary({...canary,kind:e.target.value as Model['kind'],modelId:''})}><option value="agent">对话</option><option value="image">图片</option><option value="video">视频</option></select><select className={`${input} mt-3`} value={canary.modelId} onChange={e=>setCanary({...canary,modelId:e.target.value})}><option value="">选择模型</option>{data.models.filter(model=>model.kind===canary.kind).map(model=><option key={model.id} value={model.id}>{model.displayName} · 成本 {model.costPrice===null?'未配':`¥${model.costPrice}`}</option>)}</select><input className={`${input} mt-3`} placeholder="参考资产 ID，逗号分隔；模型需要参考图/视频时必填" value={canary.referenceAssetIds} onChange={e=>setCanary({...canary,referenceAssetIds:e.target.value})}/>{canary.kind==='video'&&<><input className={`${input} mt-3`} type="number" min="1" max="60" value={canary.duration} onChange={e=>setCanary({...canary,duration:e.target.value})}/><label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={canary.generateAudio} onChange={e=>setCanary({...canary,generateAudio:e.target.checked})}/>验收声音输出</label>{canaryTokenModel&&<label className="mt-3 block text-sm">最高扣款金额（元）<input className={`${input} mt-1`} inputMode="decimal" value={canary.maxChargeYuan} onChange={e=>setCanary({...canary,maxChargeYuan:e.target.value})}/></label>}</>}<button className={`${primary} mt-4`} disabled={busy||canaryPending||!!unconfirmedQuote||!canary.modelId} onClick={()=>void runCanary()}>查看验收报价</button>{canaryRun&&<div className="mt-4 rounded-xl border border-[var(--border)] p-3 text-sm"><p>原任务 {canaryRun.id} · {canaryRun.status}</p>{canaryRun.status==='succeeded'&&canaryRun.input?.kind==='video'&&canaryRun.assetIds?.[0]&&<video className="mt-2 max-h-64 w-full rounded-lg" controls preload="metadata" aria-label="验收成片" src={'/api/commerce/assets/'+encodeURIComponent(canaryRun.assetIds[0])}/>}{canaryRun.status==='succeeded'&&canaryRun.input?.kind==='video'&&canaryRun.assetIds?.[0]&&<a className={button} href={'/api/commerce/assets/'+encodeURIComponent(canaryRun.assetIds[0])+'?download=1'} download>下载验收成片</a>} {canaryRun.error&&<p className="mt-1 text-red-500">{canaryRun.error}</p>}<div className="mt-3 flex gap-2"><button className={button} disabled={busy} onClick={()=>void refreshCanary()}>只查询原任务</button>{canaryRun.status==='succeeded'&&<button className={primary} onClick={()=>void registerCanary()}>核验并登记证据</button>}</div></div>}</section></div>}
  {tab==='发布与回滚'&&<section className={box}><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">配置发布与回滚</h3><p className="mt-1 text-sm text-[var(--muted-foreground)]">选择要变更的版本，核对差异后发布。未通过的验收和计费检查可在下方展开查看。</p></div></div><CommerceReleaseDraftPicker key={String(data.current?.releaseId||"initial")} data={data} manifest={currentManifest} busy={busy} create={createRelease}/>{releasePreview&&<div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 text-sm" aria-label="配置发布差异预览"><p className="font-medium">v{releasePreview.current?.releaseVersion??'无当前版本'} → v{releasePreview.candidate.releaseVersion} · {releasePreview.diff.changed?'存在变更':'内容相同'}</p><p className="mt-2 text-xs text-[var(--muted-foreground)]">卡片 +{releasePreview.diff.cards.added.length}/-{releasePreview.diff.cards.removed.length} · 提示词 +{releasePreview.diff.prompts.added.length}/-{releasePreview.diff.prompts.removed.length} · 知识 +{releasePreview.diff.knowledge.added.length}/-{releasePreview.diff.knowledge.removed.length} · 路由 +{releasePreview.diff.routes.added.length}/-{releasePreview.diff.routes.removed.length}</p><CommerceReleaseChangedVersions data={data} diff={releasePreview.diff}/><details className="text-xs"><summary>预览指纹</summary>{releasePreview.previewSha256}</details>{releasePreview.diff.defaultModels.filter(item=>item.changed).map(item=><p key={item.kind} className="mt-1 text-xs">{item.kind} 默认模型：{item.before||'未设置'} → {item.after||'未设置'}</p>)}</div>}<div className="mt-4 overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>版本</th><th>状态</th><th>校验</th><th>时间</th><th>操作</th></tr></thead><tbody>{data.releases.map(row=>{const validation=(row.validation_result||{}) as Row,isCandidate=row.is_current!==true&&['draft','validated'].includes(String(row.status));return <tr key={String(row.id)} className="border-t border-[var(--border)]"><td className="py-3">v{String(row.release_version)}{row.is_current===true?' · current':''}</td><td>{String(row.status)}</td><td className="max-w-lg"><ReleaseIssues validation={validation} versions={data.cardVersions}/></td><td>{String(row.published_at||row.created_at||'')}</td><td className="space-x-2">{isCandidate&&validation.migrationBaseline!==true&&<button className={button} onClick={()=>{setReleasePreview(null);void mutate('/api/admin/commerce/releases',{action:'validate',releaseId:row.id});}}>重新校验</button>}{isCandidate&&validation.migrationBaseline!==true&&<button className={button} onClick={()=>void previewReleaseCandidate(row.id)}>查看差异</button>}{row.status==='validated'&&validation.migrationBaseline!==true&&<button className={button} disabled={releasePreview?.candidate.releaseId!==String(row.id)} onClick={()=>void publishReleaseCandidate(row.id)}>按预览发布</button>}{row.status==='draft'&&validation.migrationBaseline===true&&<button className={button} onClick={()=>void mutate('/api/admin/commerce/releases',{action:'publish-migration-baseline',releaseId:row.id})}>发布只读迁移基线</button>}{row.status==='superseded'&&<button className={button} onClick={()=>{setReleasePreview(null);void mutate('/api/admin/commerce/releases',{action:'rollback',targetId:row.id});}}>生成回滚候选</button>}</td></tr>})}</tbody></table></div></section>}
  {canViewJobs&&tab==='任务与账务'&&<section className={box}><div className="flex items-center justify-between"><h3 className="font-semibold">任务与账务</h3><button className={button} onClick={()=>void loadJobs(jobs?.page.offset)} disabled={busy}>刷新</button></div>
   <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={event=>{event.preventDefault();void loadJobs();}}>
    <input aria-label="搜索任务" className={input+' max-w-xs'} placeholder="任务号、报价号或功能名称" value={jobSearch.q} onChange={event=>setJobSearch(value=>({...value,q:event.target.value}))}/>
    <select aria-label="任务状态" className={input+' max-w-40'} value={jobSearch.status} onChange={event=>setJobSearch(value=>({...value,status:event.target.value}))}>
     <option value="">全部状态</option>{Object.entries(commerceJobStatus).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select>
    <button className={button} disabled={busy}>查询</button>
   </form>
   {jobDetails&&<CommerceJobTracePanel {...jobDetails} busy={busy} checkBilling={grantedPermissions.has('wallet.adjust')?()=>void checkOriginalJobBilling(jobDetails.job):undefined} close={()=>{jobDetailEpoch.current++;setJobDetails(null);}}/>}
   {jobs&&<><div className="mt-4 grid gap-3 md:grid-cols-6"><span>近期任务 {String(jobs.metrics.total||0)}</span><span>成功率 {jobs.metrics.successRate==null?'—':`${(Number(jobs.metrics.successRate)*100).toFixed(1)}%`}</span><span>P95 {jobs.metrics.p95LatencyMs==null?'—':`${Math.round(Number(jobs.metrics.p95LatencyMs)/1000)} 秒`}</span><span>未知 {String(jobs.metrics.unknown||0)}</span><span>保存失败 {String(jobs.metrics.saveFailed||0)}</span><span>父报价 {String(jobs.metrics.aggregateCount||0)} · 待对账 {String(jobs.metrics.aggregateReconciliation||0)}</span></div>{jobs.aggregateBilling.length>0&&<div className="mt-5 overflow-auto"><h4 className="mb-2 font-medium">父级一次预扣</h4><table className="w-full text-left text-xs"><thead><tr><th>父报价</th><th>状态</th><th>用户</th><th>预扣</th><th>预计成本</th><th>预计利润</th><th>更新时间</th></tr></thead><tbody>{jobs.aggregateBilling.map(row=><tr key={String(row.quoteId)} className="border-t border-[var(--border)]"><td className="py-2">{String(row.quoteId).slice(0,8)}</td><td>{String(row.status)}</td><td>{String(row.mainUserId||row.owner||'')}</td><td>¥{Number(row.charged||0).toFixed(4)}</td><td>¥{Number(row.cost||0).toFixed(4)}</td><td>¥{Number(row.profit||0).toFixed(4)}</td><td>{row.updatedAt?new Date(Number(row.updatedAt)).toLocaleString():'—'}</td></tr>)}</tbody></table></div>}<div className="mt-5 max-h-[620px] overflow-auto"><h4 className="mb-2 font-medium">子任务与单任务</h4><table className="w-full text-left text-xs"><thead><tr><th>任务</th><th>功能</th><th>状态</th><th>模型</th><th>发布版本</th><th>父报价</th><th>扣款分摊</th><th>成本</th><th>利润</th></tr></thead><tbody>{jobs.jobs.map(row=>{const model=row.model as Row,billing=row.billingAdmin as Row|null,configuration=row.configuration as Row|undefined;return <tr key={String(row.id)} className="border-t border-[var(--border)]"><td className="py-2">{canViewTrace?<button className="text-left underline" onClick={()=>void openTrace(row)} title={String(row.id)}>{String(row.id).slice(0,8)}</button>:String(row.id).slice(0,8)}</td><td>{String(row.operationLabel||'—')}</td><td>{commerceJobStatus[String(row.status)]||String(row.status)}{typeof row.firstExceptionAt==='number'&&<small className="block text-[var(--muted-foreground)]">{commerceDateTime(row.firstExceptionAt)}</small>}{row.status==='unknown'&&(row.input as Row)?.kind==='image'&&grantedPermissions.has('wallet.adjust')&&<button className={button} disabled={busy} onClick={()=>void verifyProviderFailure(row)}>核验供应商失败记录</button>}</td><td>{String(model?.displayName||'')}</td><td>{configuration?.releaseVersion?`v${String(configuration.releaseVersion)}`:'旧任务'}</td><td>{billing?.parentQuoteId?String(billing.parentQuoteId).slice(0,8):'—'}</td><td>{billing?`¥${Number(billing.charged||0).toFixed(4)}`:'—'}</td><td>{billing?`¥${Number(billing.cost||0).toFixed(4)}`:'—'}</td><td>{billing?`¥${Number(billing.profit||0).toFixed(4)}`:'—'}</td></tr>})}</tbody></table></div>
   <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
    <span>匹配 {jobs.page.total} 条</span>
    <button className={button} disabled={busy||jobs.page.offset===0} onClick={()=>void loadJobs(Math.max(0,jobs.page.offset-jobs.page.limit))}>上一页</button>
    <button className={button} disabled={busy||jobs.page.offset+jobs.page.limit>=jobs.page.total} onClick={()=>void loadJobs(jobs.page.offset+jobs.page.limit)}>下一页</button>
   </div>
   </>}</section>}
 </div>;
}
