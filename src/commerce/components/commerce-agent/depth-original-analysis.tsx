'use client';

import {useEffect,useRef,useState} from 'react';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';
import {workspaceInputs} from '../../shared/transient-workspace';
import {buildShotTiming} from '../../shared/depth-shot-timing';
import type {DepthConfig} from '../../server/depth-video-clone-schema';
import type {RewriteView} from '../../shared/depth-rewrite-contract';
import type {publicDepthClone} from '../../server/depth-video-clones';
import type {publicAssist} from '../../server/prompt-assist';
import {api,type Runtime} from './runtime-ui';
import {useJobWalletRefresh} from './use-job-wallet-refresh';
import {useCommerceQuoteCash} from './commerce-wallet';
import {DepthBreakdownView} from './depth-breakdown-view';
import css from './depth-original-analysis.module.css';

type Depth=ReturnType<typeof publicDepthClone>;
type Project=ReturnType<typeof publicAssist>;
type Analysis={projectId:string;jobId:string;plan:string};
type Props={
 session:Depth;runtime:Runtime;draftDuration?:number|null;disabled:boolean;save:()=>Promise<Depth>;
 onTiming?:(timing:DepthConfig['shotTiming'])=>Promise<void>;
 onApply?:(analysis:Analysis)=>Promise<void>;onBusy:(busy:boolean)=>void;onNotice:(message:string)=>void;
};
type Choice={id:string;sourceAssetId?:string;createdAt:number;breakdownJobId?:string;activeStage?:string;preparationStatus?:string;originalApproach?:boolean};
type Quote={id:string;stage:string;operationId:string;model:{displayName:string};inputFingerprint:string;currency:string;payableTotal:number;expiresAt:number;submissionHold?:string;jobId?:string};
type Reviewed=Quote&{projectId:string;revision:number;requestId:string};
type Receipt={projectId:string;quoteId:string;requestId:string};
const route='/api/commerce/prompt-assist';
const readProject=(id:string)=>api<{session:Project}>(route+'?id='+encodeURIComponent(id),undefined,'GET',{});
const post=(body:unknown)=>api<{session:Project}>(route,body,'POST',{});
const preparing=(p?:Project)=>p?.preparation?.status==='queued'||p?.preparation?.status==='running';
function analysisOf(s:Depth){return s.config.analysis;}
function matches(s:Depth,p:Project){
 return !!s.sourceAssetId&&!!s.sourceSha256&&p.referenceFirst&&p.referenceVideo?.assetId===s.sourceAssetId&&p.referenceVideo.sha256===s.sourceSha256;
}
function sameSource(a:Depth,b:Depth){
 return !!a.sourceAssetId&&a.id===b.id&&a.sourceAssetId===b.sourceAssetId&&a.sourceSha256===b.sourceSha256;
}
function latestChoice(p:Choice){
 return p.activeStage==='breakdown'?'分析中':p.breakdownJobId?'已有拆解':p.preparationStatus==='succeeded'?'已读原片':'准备中';
}
function receiptAt(key:string){
 try{
  const raw=sessionStorage.getItem(key)||workspaceInputs.get(key);
  if(!raw)return;
  const r=JSON.parse(raw) as Receipt;
  if(r.projectId&&r.quoteId&&r.requestId)return r;
 }catch{/* The owner-scoped project index can still recover submitted work. */}
}
function storeReceipt(key:string,value?:Receipt){
 if(value)workspaceInputs.set(key,JSON.stringify(value));else workspaceInputs.delete(key);
 try{if(value)sessionStorage.setItem(key,JSON.stringify(value));else sessionStorage.removeItem(key);}catch{/* In-memory pointer remains available. */}
}
// The server scopes this non-billable open request by owner. Concurrent tabs
// opening the same source get one project, never an edit to a prior breakdown.
async function requestIdFor(s:Depth){
 const bytes=new TextEncoder().encode(['depth-original/v1',s.sourceAssetId,s.sourceSha256].join('/'));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 return [hash.slice(0,8),hash.slice(8,12),'4'+hash.slice(13,16),'a'+hash.slice(17,20),hash.slice(20,32)].join('-');
}
export function DepthOriginalAnalysis(props:Props){
 const {session:s}=props;
 if((!s.sourceAssetId||!s.sourceAsset||!s.sourceSha256)&&!(s.config.remixMethod==='shots'&&s.config.shotTiming))return <section data-depth-original-analysis="true" tabIndex={-1} className={css.analysis}>
  <h3>分析原视频脚本</h3><p>请先添加原片。已有拆解可以直接复用，不必先分析商品。</p>
 </section>;
 return <OriginalAnalysis key={[s.id,s.sourceAssetId,s.sourceSha256,s.config.remixMethod].join(':')} {...props}/>;
}

function OriginalAnalysis(props:Props){
 const {session:s,disabled}=props;
 const receiptKey='depth-original-receipt:'+s.id+':'+s.sourceAssetId+':'+s.sourceSha256;
 const shots=s.config.remixMethod==='shots';
 const sourceReady=!!s.sourceAsset&&!!s.sourceAssetId&&!!s.sourceSha256;
 const timing=shots?s.config.shotTiming:undefined;
 const bound=shots?undefined:analysisOf(s);
 const [project,setProject]=useState<Project>(),[options,setOptions]=useState<Choice[]>([]);
 const [quoted,setQuoted]=useState<Reviewed>(),[pending,setPending]=useState<Receipt>();
 const [plan,setPlan]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(''),[ready,setReady]=useState(false);
 const [useImages,setUseImages]=useState(true);
 const [proposal,setProposal]=useState<RewriteView>(),[planHold,setPlanHold]=useState(false);
 const [expired,setExpired]=useState(false);
 const planQuote=!shots&&proposal?.state==='quoted'?proposal:undefined;
 const wallet=useCommerceQuoteCash(quoted?.id??planQuote?.quoteId,quoted?.payableTotal??planQuote?.amount);
 const walletBlocked=wallet.insufficient||wallet.checking;
 const walletInfo=wallet.notice&&<div className={css.wallet}>
  <p role={wallet.insufficient?'alert':'status'}>{wallet.notice}</p>
  <button type="button" disabled={wallet.checking||!!busy} onClick={()=>wallet.refresh()}>重新核对余额</button>
 </div>;
 const latest=useRef(props),epoch=useRef(0),locked=useRef(false),autoQuote=useRef(''),shown=useRef('');
 latest.current=props;
 useJobWalletRefresh(project?.activeJob);
 const inProgress=!!project?.activeJobId||preparing(project);
 const uncertain=project?.activeJob?.status==='unknown';
 const result=project?.breakdown,jobId=project?.breakdownJobId;
 const blocked=!!busy||disabled;
 const draftKey=(p:Project)=>'depth-original-plan:'+s.id+':'+p.id+':'+p.breakdownJobId;
 function check(token:number){
  if(token!==epoch.current||!sameSource(s,latest.current.session))throw Error('原片已切换，请重新读取。');
 }
 function receipt(value?:Receipt){storeReceipt(receiptKey,value);setPending(value);}
 function refreshWallet(){
  try{invalidatePaymentWallet(localStorage.getItem('auth_token')||'');}catch{/* Wallet refresh cannot change an order. */}
  void latest.current.runtime.refresh().catch(()=>{});
 }
 async function run(label:string,work:(token:number)=>Promise<void>,foreground=true){
  if(locked.current)return;
  const token=epoch.current;
  locked.current=true;setBusy(label);setError('');
  if(foreground)latest.current.onBusy(true);
  try{await work(token);}
  catch(e){if(token===epoch.current)setError(e instanceof Error?e.message:'读取失败，请核对原任务。');}
  finally{if(token===epoch.current){locked.current=false;setBusy('');if(foreground)latest.current.onBusy(false);}}
 }
 function verify(p:Project,id?:string){
  if(!p||(id&&p.id!==id)||!matches(s,p))throw Error('项目中的原片已变化。请重新选择同一原片的分析。');
  if(!!p.breakdown!==!!p.breakdownJobId||p.breakdown&&!p.breakdown.shots.length)throw Error('拆解与原任务无法对应，请先核对原项目。');
  return p;
 }
 function display(p:Project){
  const next=p.id+':'+(p.breakdownJobId||'');
  if(!shots&&next!==shown.current){
   shown.current=next;setUseImages(true);setProposal(undefined);setPlanHold(false);
   const saved=analysisOf(latest.current.session);
   const original=saved&&saved.projectId===p.id&&saved.jobId===p.breakdownJobId?saved.plan:undefined;
   setPlan(p.breakdown?workspaceInputs.get(draftKey(p))??original??'':'');
  }
  setProject(p);
  if(project?.activeJobId&&!p.activeJobId)refreshWallet();
 }
 async function read(token:number,id:string){
  const {session}=await readProject(id);check(token);
  return verify(session,id);
 }
 async function checkOriginal(token:number,r:Receipt){
  const {quote}=await api<{quote:Quote}>('/api/commerce/quotes?id='+encodeURIComponent(r.quoteId),undefined,'GET',{});
  check(token);
  if(quote.id!==r.quoteId||quote.operationId!=='prompt-assist.breakdown')throw Error('无法核实分析报价，请核对原任务。');
  const p=await read(token,r.projectId);
  display(p);
  if(quote.jobId&&(p.activeJobId===quote.jobId||p.breakdownJobId===quote.jobId||p.history.includes(quote.jobId))){
   receipt();refreshWallet();return;
  }
  if(!quote.jobId&&quote.expiresAt<=Date.now()&&!p.activeJobId){
   receipt();setError('原报价已到期，未查到对应订单。可重新获取报价。');return;
  }
  setError('尚未查到明确回执，请稍后核对原任务。不会自动重新提交。');
 }
 async function discover(token:number,ignoreTiming=false){
  if(!sourceReady)return;
  const {projects}=await api<{projects:Choice[]}>(route+'?view=projects',undefined,'GET',{});
  check(token);
  const matching=projects.filter(p=>p.sourceAssetId===s.sourceAssetId&&
   (p.breakdownJobId||p.activeStage==='breakdown'||p.originalApproach&&p.preparationStatus));
  setOptions(matching);
  const saved=receiptAt(receiptKey);
  if(saved){setPending(saved);setReady(true);await checkOriginal(token,saved);return;}
  const existing=shots?(ignoreTiming?undefined:latest.current.session.config.shotTiming):analysisOf(latest.current.session);
  const choice=existing?.projectId||(matching.length===1?matching[0].id:undefined);
  if(choice){
   const p=await read(token,choice);
   if(!shots&&existing&&existing.jobId!==p.breakdownJobId)throw Error('原项目的拆解版本已变化，请重新选择并确认方案。');
   display(p);
  }
  setReady(true);
 }
 useEffect(()=>{
  ++epoch.current;locked.current=false;
  void run('正在查找这条原片的分析',discover,false);
  return ()=>{++epoch.current;locked.current=false;latest.current.onBusy(false);};
 },[]);
 useEffect(()=>{
  if(!quoted)return;
  const id=setTimeout(()=>setExpired(true),Math.max(0,quoted.expiresAt-Date.now()));
  return ()=>clearTimeout(id);
 },[quoted]);
 async function saveSource(token:number){
  const saved=await latest.current.save();check(token);
  if(!sameSource(s,saved))throw Error('原片已更换，请重新确认。');
  return saved;
 }
 async function quote(token:number,p:Project){
  if(p.activeJobId||p.breakdown||!p.originalApproach||p.preparation?.status!=='succeeded')return;
  const {quote:q}=await api<{quote:Quote}>(route,{action:'quote',id:p.id,revision:p.revision,stage:'breakdown'},'POST',{});
  check(token);
  if(q.stage!=='breakdown'||q.operationId!=='prompt-assist.breakdown'||!q.id||!q.inputFingerprint||q.currency!=='CNY'||
    !Number.isFinite(q.payableTotal)||q.payableTotal<0||!Number.isFinite(q.expiresAt)||q.expiresAt<=Date.now())
   throw Error('未取得有效的原片分析报价，请重新询价。');
  setExpired(false);setQuoted({...q,projectId:p.id,revision:p.revision,requestId:crypto.randomUUID()});
 }
 async function start(token:number){
  await saveSource(token);
  let p:Project;
  if(project)p=await read(token,project.id);
  else{
   const newRequestId=await requestIdFor(s);check(token);
   const opened=await post({action:'open-reference',newRequestId,approach:'original',initialMedia:{videoAssetId:s.sourceAssetId}});
   check(token);p=verify(opened.session);
  }
  display(p);
  if(p.breakdown||p.activeJobId||preparing(p))return;
  if(!p.originalApproach)throw Error('该项目已改为分镜复刻，请选用已完成的原片分析。');
  if(p.preparation?.status!=='succeeded'){
   const response=await post({action:'prepare-reference',id:p.id,revision:p.revision});
   check(token);p=verify(response.session,p.id);display(p);
   if(preparing(p)){autoQuote.current=p.id;return;}
  }
  await quote(token,p);
 }
 async function refresh(token:number){
  if(pending){await checkOriginal(token,pending);return;}
  if(!project){await discover(token);return;}
  const p=await read(token,project.id);display(p);
  if(autoQuote.current===p.id&&!preparing(p)){autoQuote.current='';await quote(token,p);}
 }
 useEffect(()=>{
  if(!inProgress||pending||busy||uncertain||error)return;
  const timer=setTimeout(()=>void run('正在读取进度',refresh,false),2500);
  return ()=>clearTimeout(timer);
 },[project,pending,busy,inProgress,uncertain,error]);
 async function confirm(token:number,q:Reviewed){
  if(walletBlocked||pending||receiptAt(receiptKey)||q.submissionHold||!project||q.projectId!==project.id)return;
  await saveSource(token);
  const p=await read(token,q.projectId);
  display(p);setQuoted(undefined);
  if(q.expiresAt<=Date.now()||p.revision!==q.revision||p.activeJobId||p.breakdown||p.preparation?.status!=='succeeded')
   throw Error('分析状态或报价已变化，请核对当前原片。');
  const marker={projectId:p.id,quoteId:q.id,requestId:q.requestId};
  receipt(marker);
  try{
   await api('/api/commerce/jobs',{quoteId:q.id,clientRequestId:q.requestId,inputFingerprint:q.inputFingerprint},'POST',{});
   check(token);refreshWallet();
  }catch{
   check(token);
   try{await checkOriginal(token,marker);}catch{throw Error('提交回执待核对。请查询原任务，不要重复提交。');}
   return;
  }
  const next=await read(token,p.id);display(next);
  if(next.activeJobId||next.breakdown||next.history.length>p.history.length)receipt();
 }
 type PlanAction='read'|'quote'|'withdraw'|'confirm';
 async function planRequest(token:number,action:PlanAction){
  if(shots||!project||!jobId||!result||pending||project.activeStage==='breakdown')return;
  if(action==='confirm'&&(walletBlocked||!proposal?.matches||proposal.state!=='quoted'||!proposal.expiresAt||proposal.expiresAt<=Date.now()))return;
  if(action==='quote'&&(!proposal||proposal.blocked||!['none','ready','failed'].includes(proposal.state)))return;
  const pay=action==='quote'||action==='confirm';
  const depth=pay?await saveSource(token):s;
  if(pay){
   const p=await read(token,project.id);
   if(p.breakdownJobId!==jobId||p.activeStage==='breakdown')throw Error('原片分析已变化，请先重新读取。');
  }
  try{
   const {result:r}=await api<{result:RewriteView}>('/api/commerce/depth-video-clones/rewrite',{
    action,purpose:'original-plan',sessionId:depth.id,revision:depth.revision,projectId:project.id,jobId,
    ...(action==='quote'?{useImages}:{}),
    ...(action==='confirm'||action==='withdraw'?{quoteId:proposal?.quoteId,fingerprint:proposal?.fingerprint}:{})
   },'POST',{});
   check(token);
   if(!r||!['none','quoted','running','ready','unknown','failed'].includes(r.state)||
    r.state==='quoted'&&(!Number.isInteger(r.imageCount)||Number(r.imageCount)<0||Number(r.imageCount)>9||
     r.matches&&r.imageCount!==0&&r.imageRoles?.length!==r.imageCount||!r.quoteId||!r.fingerprint||!Number.isFinite(r.amount)||Number(r.amount)<0||!Number.isFinite(r.expiresAt))||
    r.state==='ready'&&(!r.script?.trim()||r.script.length>1200))
    throw Error('无法核实超越脚本回执。');
   setProposal(r);setPlanHold(false);
   if(r.jobId&&(r.state==='ready'||r.state==='failed'||action==='confirm'))refreshWallet();
  }catch(e){
   check(token);setPlanHold(action!=='quote');
   if(action==='confirm')throw Error('尚未核实超越脚本的提交结果，请查询原任务，系统不会重复提交。'+(e instanceof Error?e.message:''));
   throw e;
  }
 }
 const planOpen=proposal?.state==='quoted',planRunning=proposal?.state==='running';
 const planDisabled=blocked||!!pending||project?.activeStage==='breakdown';
 const roles={product:'商品',person:'人物',background:'场景',voice:'音色'};
 const imageRoles=s.references.filter(r=>r.slot!=='voice').map(r=>roles[r.slot]);
 const hasImage=imageRoles.length>0;
 const quotePlan=proposal&&!proposal.blocked&&!planHold&&['none','ready','failed'].includes(proposal.state);
 const readPlan=()=>void run('正在核对超越脚本',token=>planRequest(token,'read'),false);
 useEffect(()=>{
  if(shots||!result||!jobId||busy||planHold||pending||project?.activeStage==='breakdown')return;
  if(!proposal){readPlan();return;}
  if(!planRunning&&(!planOpen||!proposal.expiresAt))return;
  const timer=setTimeout(readPlan,planRunning?2500:Math.max(1000,proposal.expiresAt!-Date.now()+50));
  return ()=>clearTimeout(timer);
 },[shots,result,jobId,busy,proposal,planHold,pending,project?.activeStage]);
 function updatePlan(value:string){
  if(!project)return;
  setPlan(value);workspaceInputs.set(draftKey(project),value);
 }
 function applySuggestion(value:string){
  if(plan.trim()&&value!==plan&&!window.confirm('替换当前编辑框中的内容？确认方案前不会改变已保存的脚本。'))return;
  updatePlan(value);
 }
 async function apply(token:number){
  if(!project||!jobId||!result||!plan.trim()||plan.length>1200)return;
  await saveSource(token);
  const p=await read(token,project.id);
  if(p.breakdownJobId!==jobId||!p.breakdown||p.activeStage==='breakdown')throw Error('原片分析版本已变更，请先重新读取。');
  if(!latest.current.onApply)throw Error('请重新打开超越复刻。');
  await latest.current.onApply({projectId:p.id,jobId,plan:plan.trim()});
  check(token);workspaceInputs.delete(draftKey(p));
  latest.current.onNotice('重构方案已确认。视频生成需另外报价。');
 }
 const targetDuration=props.draftDuration===undefined?s.config.duration:props.draftDuration;
 const timingText=shots&&result&&targetDuration?buildShotTiming(result,project?.preparation?.evidence,targetDuration):'';
 const timingTooLong=timingText.length>1600;
 const timingApplied=!!timing&&!!timingText&&timing.projectId===project?.id&&timing.jobId===jobId&&
  timing.seconds===targetDuration&&timing.text===timingText;
 async function applyTiming(token:number){
  if(!shots||!props.onTiming||!project||!jobId||!targetDuration||!timingText||timingTooLong||timingApplied)return;
  const saved=await saveSource(token);
  const p=await read(token,project.id);
  const current=latest.current;
  const seconds=current.draftDuration===undefined?current.session.config.duration:current.draftDuration;
  if(saved.config.remixMethod!=='shots'||saved.config.duration!==targetDuration||seconds!==targetDuration)
   throw Error('复刻时长已变，请按当前秒数重新查看动作时间表。');
  if(!p.breakdown||p.breakdownJobId!==jobId||p.activeStage==='breakdown'||
     buildShotTiming(p.breakdown,p.preparation?.evidence,targetDuration)!==timingText){
   display(p);
   throw Error('原片拆解已更新，请核对新的动作时间表后再应用。');
  }
  if(!current.onTiming)throw Error('请重新打开分镜复刻。');
  await current.onTiming({projectId:p.id,jobId,seconds:targetDuration,text:timingText});
  check(token);current.onNotice('动作时间表已应用。视频生成另行报价。');
 }
 async function clearTiming(token:number){
  if(!shots||!timing||!latest.current.onTiming)return;
  // Removing the local binding never requires an available or current breakdown.
  await latest.current.onTiming(undefined);
  if(token!==epoch.current)return;
  latest.current.onNotice('已取消动作时间表，原片拆解仍可复用。');
  if(!project&&sourceReady&&!pending)await discover(token,true);
 }
 const review=!!bound&&(!!bound.reviewRequired||targetDuration!==s.config.duration);
 const applied=!review&&!!bound&&bound.projectId===project?.id&&bound.jobId===jobId&&bound.plan===plan.trim();
 const otherAnalysis=options.some(p=>p.id!==project?.id&&(p.activeStage==='breakdown'||p.breakdownJobId));
 const tooLong=Number(s.sourceSnapshot?.durationSeconds)>60;
 const canStart=ready&&!quoted&&!pending&&!result&&!inProgress&&!!(project||!options.length);
 return <section data-depth-original-analysis="true" tabIndex={-1} className={css.analysis} aria-label={shots?'分镜复刻原片分析':'超越复刻原片分析'}>
  <header><h3>分析原视频脚本</h3>{result&&<span>{result.sourceDurationSeconds} 秒 · {result.shots.length} 个镜头</span>}</header>
  {!sourceReady&&<p>原片不可用，请重新添加原片。</p>}
  {timing&&<div className={css.actions}>
   <p>{timingApplied?'当前使用 '+timing.seconds+' 秒动作时间表。':'当前已绑定 '+timing.seconds+' 秒时间表，请核对所选拆解与时长。'}</p>
   <button type="button" disabled={blocked||!props.onTiming} onClick={()=>void run('正在取消动作时间表',clearTiming)}>取消动作时间表</button>
  </div>}
  {options.length>0&&<label>同一原片的分析
   <select aria-label="同一原片的分析" disabled={blocked||!!pending||!!quoted} value={project?.id||''} onChange={e=>{
    const id=e.target.value;
    if(id)void run('读取所选分析',async token=>{autoQuote.current='';const next=await read(token,id);display(next);setReady(true);});
   }}>
    <option disabled value="">请选择要使用的记录</option>
    {options.map(p=><option value={p.id} key={p.id}>{new Date(p.createdAt).toLocaleString('zh-CN')} · {p.id.slice(0,6)} · {p.id===project?.id&&result?'已有拆解':latestChoice(p)}</option>)}
   </select>
  </label>}
  {canStart&&<><p>{otherAnalysis?'这条原片已有分析记录，请从上方选择，避免重复支付。':
    tooLong?'原片分析目前支持最长 60 秒。请先裁剪，或选择已有拆解。':'先在本机读取原片，再单独确认分析费用。无需先分析商品。'}</p>
   {!otherAnalysis&&!tooLong&&<button data-depth-analysis-start="true" className={css.primary} type="button" disabled={blocked} onClick={()=>void run('正在准备原片和分析报价',start)}>
    {project?.preparation?.status==='succeeded'?'获取分析报价':'分析原视频脚本'}</button>}</>}
  {quoted&&<div className={css.quote} role="group" aria-label="原片分析费用确认">
   <strong>{quoted.model.displayName} · ¥{quoted.payableTotal.toFixed(4)}</strong>
   <p>仅拆解当前原片，视频生成另行报价。{expired?'本次报价已过期。':'有效至 '+new Date(quoted.expiresAt).toLocaleTimeString('zh-CN')+'。'}</p>
   {walletInfo}
   {quoted.submissionHold&&<p role="alert">{quoted.submissionHold}</p>}
   <div className={css.actions}><button type="button" disabled={!!busy} onClick={()=>setQuoted(undefined)}>{expired?'关闭':'取消'}</button>
    <button type="button" className={css.primary} disabled={blocked||expired||walletBlocked||!!quoted.submissionHold} onClick={()=>void run('核对并提交分析',token=>confirm(token,quoted))}>确认费用并分析</button></div>
  </div>}
  {(busy||pending||inProgress)&&<p role="status">{busy||(pending||uncertain?'正在等待原任务回执，不会再次提交。':preparing(project)?'正在本机读取画面和镜头。':'正在处理原任务，可稍后回来查看。')}</p>}
  {(error||project?.preparation?.error||project?.error&&!result)&&<p role="alert">{error||project?.preparation?.error||project?.error}</p>}
  {!quoted&&(pending||uncertain||error||(!project&&options.length>1))&&<button type="button" disabled={blocked} onClick={()=>void run('正在核对原任务',refresh)}>{pending||uncertain?'核对原任务':'重新读取'}</button>}
  {result&&project&&jobId&&<>
   <DepthBreakdownView breakdown={result}/>
   {shots?<div className={css.script} aria-label="分镜动作时间表">
    <header><h3>动作时间表</h3>{targetDuration&&<span>原片开头 {targetDuration} 秒</span>}</header>
    {!targetDuration?<p>请先准备原视频并选择时长，再查看对应片段的动作时间表。</p>:
     timingText?<><p style={{whiteSpace:'pre-wrap'}}>{timingText}</p>
      {timingTooLong?<p role="alert">动作时间表超过 1600 字，请缩短选段后再应用。</p>:<p>应用时间表不收费。生成视频前将单独报价。</p>}
      <button type="button" data-depth-timing-apply="true" className={css.primary} disabled={planDisabled||!props.onTiming||timingTooLong||timingApplied}
       onClick={()=>void run('正在应用动作时间表',applyTiming)}>{timingApplied?'已应用动作时间表':'应用动作时间表'}</button>
     </>:<p>当前拆解无法提供这段时长的动作时间表。仍可使用原片复刻。</p>}
   </div>:<>
   <div className={css.script} aria-label="生成超越脚本">
    <header><h3>超越脚本</h3>
     {quotePlan&&<button type="button" data-depth-script-start="true" className={css.primary} disabled={planDisabled||!hasImage}
      onClick={()=>void run('正在获取超越脚本报价',token=>planRequest(token,'quote'))}>
      {proposal?.state==='ready'||proposal?.previous?'再生成一版超越脚本':'生成超越脚本'}</button>}
    </header>
    {!hasImage&&<p>生成超越脚本请先添加至少一张商品、人物或场景图。</p>}
    {quotePlan&&hasImage&&<label className={css.withImages}>
     <input type="checkbox" checked={useImages} disabled={planDisabled} onChange={e=>setUseImages(e.target.checked)}/>
     结合参考图（{imageRoles.length} 张 · {imageRoles.join('、')}）
    </label>}
    <p>根据原片拆解、素材角色、创作说明和已确认的口播编排。脚本单独报价，不发送原视频与录音。也可直接手写，不收脚本费。</p>
    {quotePlan&&!useImages&&<p>仅使用文字资料及同图已有描述，不发送图片。请在创作说明中写清商品细节。</p>}
    {planOpen&&proposal&&!planHold&&<div className={css.quote} role="group" aria-label="超越脚本费用确认">
     <strong>{proposal.model} · ¥{proposal.amount!.toFixed(4)}</strong>
     <p>只生成一版文字脚本，视频生成另计。报价有效至 {new Date(proposal.expiresAt!).toLocaleTimeString('zh-CN')}。</p>
     {proposal.matches&&<p>{proposal.imageCount?'确认后发送 '+proposal.imageCount+' 张参考图（'+proposal.imageRoles!.join('、')+'）进行识图创作。':'仅按文字生成，不发送图片。'}</p>}
     {walletInfo}
     {!proposal.matches&&<p>复刻内容已变，请取消原报价后重新询价。</p>}
     <div className={css.actions}>
      <button type="button" disabled={planDisabled} onClick={()=>void run('正在取消脚本报价',token=>planRequest(token,'withdraw'))}>取消脚本报价</button>
      <button type="button" className={css.primary} disabled={planDisabled||walletBlocked||!proposal.matches||proposal.expiresAt!<=Date.now()}
       onClick={()=>void run('正在提交超越脚本',token=>planRequest(token,'confirm'))}>确认费用并生成超越脚本</button>
     </div>
    </div>}
    {planRunning&&<p role="status">正在生成超越脚本，返回这条原片的分析可继续查看。</p>}
    {proposal?.message&&<p role="status">{proposal.message}</p>}
    {(planHold||proposal?.blocked||proposal?.state==='unknown'||planRunning)&&
     <button type="button" disabled={planDisabled} onClick={readPlan}>查询超越脚本原任务</button>}
    {proposal?.state==='ready'&&proposal.script&&<div className={css.suggestion}>
     <strong>{proposal.matches?'AI 生成的超越脚本':'上次生成的超越脚本'}</strong>
     <p>{proposal.script}</p>
     {!proposal.matches&&<small>创作内容已有变化，请核对素材、时长和口播。</small>}
     <button type="button" disabled={planDisabled||planHold||plan===proposal.script} onClick={()=>applySuggestion(proposal.script!)}>填入下方方案</button>
    </div>}
    {proposal?.previous&&<details className={css.shots}>
     <summary>查看上一版超越脚本</summary>
     <div><p>{proposal.previous.script}</p>
      <button type="button" disabled={planDisabled||planHold} onClick={()=>applySuggestion(proposal.previous!.script)}>取回上一版脚本</button>
     </div>
    </details>}
   </div>
   <label>原创重构执行方案
    <textarea data-depth-plan-review={review?'true':undefined} aria-label="原创重构执行方案" rows={6} maxLength={1200} value={plan} disabled={blocked||!!pending||project.activeStage==='breakdown'}
     placeholder="写明第一镜如何吸引注意，什么动作引发冲突，结尾如何回应开场。"
     onChange={e=>updatePlan(e.target.value)}/>
   </label>
   <p>{plan.length}/1200 · 参考镜头节奏，改写开场、冲突和结尾。口播以最终口播稿为准。</p>
   {review&&<div className={css.quote}>
    <strong role="status">请重新确认超越脚本</strong>
    <p>参考图、时长或方案已有变化。已保留原稿，请核对图片编号和时间线，重新确认不收脚本费。</p>
    <p>{targetDuration?targetDuration+' 秒':'按原片时长'} · {imageRoles.map((role,i)=>'@图片'+(i+1)+' '+role).join('、')||'无参考图'}</p>
    {bound&&bound.projectId===project.id&&bound.jobId===jobId&&bound.plan!==plan&&<button type="button" disabled={planDisabled} onClick={()=>applySuggestion(bound.plan)}>取回原方案</button>}
   </div>}
   {bound&&!review&&!applied&&<p>更改尚未应用，当前生成仍使用上次确认的方案。</p>}
   <button type="button" className={css.primary} disabled={blocked||!!pending||project.activeStage==='breakdown'||applied||!plan.trim()||plan.length>1200}
    onClick={()=>void run('正在确认方案',apply)}>{applied?'已确认重构方案':review?'重新确认超越脚本':'确认使用重构方案'}</button>
   </>}
  </>}
 </section>;
}
