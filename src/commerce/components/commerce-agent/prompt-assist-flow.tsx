'use client';
import {useCommerceQuoteCash,QuoteCashNotice} from './commerce-wallet';
import {composeReferencePack,type PackContext,type PackKey} from '@/features/commerce-studio/creative-workflows';
import {invalidatePaymentWallet} from '@/lib/payment-wallet-client';
import {useJobWalletRefresh} from './use-job-wallet-refresh';
import {workspaceInputs} from '@/commerce/shared/transient-workspace';
import {useEffect,useRef,useState} from 'react';
import {X,ChevronRight,LoaderCircle,RefreshCw} from 'lucide-react';
import {api,ScriptPlaceholder} from './prompt-assist-support';
import {ScriptContent} from './script-content';
import {Composer,ScriptReply,ThreadIntro} from './reference-conversation';
import {History,ArrowUpRight,SlidersHorizontal} from 'lucide-react';
import type {RemixHandoff} from '../../shared/remix-handoff';
import {referenceShotRanges} from '../../shared/reference-shot';
import {DirectionPicker} from './reference-directions';
import {angleTitles,rewriteAngles,type RewriteAngle} from '../../shared/reference-copy';
import {referenceScenes,type ReferenceScene} from '../../shared/reference-scenes';
import {offerFields,emptyOffer,offerKeys,parseOffer,type GroupBuyOffer} from '../../shared/group-buy-offer';
import {AssetPicker} from './asset-picker';
import {RemixSettings,ShotEditor} from './reference-remix-controls';
import type {ShotRevision} from '../../shared/reference-shot';
import {ReferenceVideoPanel} from './reference-video-panel';
import {BUSINESS_SCENES,CONTENT_TYPES,SHOOTING_METHODS,SPOKEN_LANGUAGES,defaultAssistConfig,productAnalysis,assistConfig,type ProductAnalysis,type AssistConfig,type AssistApplication} from '../../server/prompt-assist-schema';
import type {AssistSession} from '../../server/prompt-assist';
import type {AssistStage} from '../../server/reference-video-schema';
import type {Runtime} from './runtime-ui';
import './prompt-assist.css';
function refreshAssistWallet() {
  // Re-read the authenticated wallet. A quote is not a balance or a receipt.
  try { invalidatePaymentWallet(localStorage.getItem('auth_token')||''); }
  catch { /* Storage can be disabled. Do not turn a settled job into a retry. */ }
}
type View=Omit<AssistSession,'owner'>&{assets:{id:string;name:string;url:string;type:string}[];activeJob?:{id:string;status:string;text?:string;error?:string;createdAt:number;billing?:{status:string;amount:number}|null}};
type Quote={candidateAngles?:RewriteAngle[];id:string;stage:AssistStage;revisedShot?:number;submissionHold?:unknown;inputFingerprint:string;model:{displayName:string};payableTotal:number;expiresAt:number};
type Draft={revision:number;analysis?:ProductAnalysis;config:AssistConfig;script:string;step:number;copy?:string;offer?:GroupBuyOffer|null};
export function PromptAssist({id,runtime,onClose,onApply,onRemix,onCreativePack,onCanvas,projectMenu}:{onCreativePack?:(key:PackKey,text:string,context:PackContext)=>Promise<void>;id:string;runtime:Runtime;onClose:()=>void;onRemix?:(input:RemixHandoff)=>Promise<void>;onCanvas:(id:string)=>void;projectMenu?:React.ReactNode;onApply:(text:string,jobId:string,application?:AssistApplication)=>void}){
 const [session,setSession]=useState<View>(),[analysis,setAnalysis]=useState<ProductAnalysis>(),[config,setConfig]=useState<AssistConfig>({...defaultAssistConfig}),[script,setScript]=useState(''),[step,setStep]=useState(1),[error,setError]=useState(''),[busy,setBusy]=useState(false),[quote,setQuote]=useState<Quote>(),[raw,setRaw]=useState(false),[dirty,setDirty]=useState(false),[draftIssue,setDraftIssue]=useState<{raw:string;message:string}>(),[historyVersion,setHistoryVersion]=useState(''),[now,setNow]=useState(()=>Date.now());
 const quoteCash=useCommerceQuoteCash(quote?.id,quote?.payableTotal);
 // The worker charges after the queue acknowledgement. Read the wallet
 // again when the active job first carries a receipt, not on every poll.
 useJobWalletRefresh(session?.activeJob?.billing?session.activeJob:undefined);
 const [focus,focusOn]=useState<{version:string;index?:number;compare?:boolean}>({version:''});
 const [directions,setDirections]=useState<RewriteAngle[]>([]);
 const [offer,setOffer]=useState<GroupBuyOffer|null>(null);
 const [copy,setCopy]=useState(''),[productPicker,setProductPicker]=useState(false);
 const lock=useRef(false),panel=useRef<HTMLDivElement>(null),current=useRef<View|undefined>(undefined),dirtyRef=useRef(false),draftRef=useRef<Draft|undefined>(undefined),alive=useRef(true),epoch=useRef(0),quoteRequest=useRef<{quoteId:string;clientRequestId:string}|null>(null),key='ca-assist-draft:'+id;
 draftRef.current=session&&dirty?{revision:session.revision,analysis,config,script,step,copy,offer}:undefined;
 function persistDraft(){if(draftRef.current&&!draftIssue)try{workspaceInputs.set(key,JSON.stringify(draftRef.current));}catch{setError('浏览器未能保存本地草稿，请先保存当前步骤。');}}
 function changed(){dirtyRef.current=true;setDirty(true);quoteRequest.current=null;setQuote(undefined);setError('');}
 function accept(s:View,force=false,restore=false){if(dirtyRef.current&&!force){if(current.current?.revision!==s.revision)setError('服务器版本已变化，当前修改仍保留，请读取最新状态后核对草稿。');return;}current.current=s;setSession(s);setAnalysis(s.analysis);setConfig(s.config);setOffer(s.offer||null);setCopy(s.confirmedCopy||'');setScript(s.script||'');dirtyRef.current=false;setDirty(false);if(s.error)setError(s.error);if(force){setDraftIssue(undefined);if(restore){const saved=workspaceInputs.get(key);if(saved){try{const d=JSON.parse(saved) as Draft;if(d.revision!==s.revision)throw Error('服务器内容已更新，本地草稿已保留且未覆盖服务器。');if(s.activeJobId||s.preparation&&['queued','running'].includes(s.preparation.status))throw Error('原任务进行中，本地草稿保留但暂不覆盖任务输入。');assistConfig(d.config);if(d.analysis)productAnalysis(d.analysis,s.references);if(typeof d.script!=='string'||d.script.length>10000||!(s.referenceFirst?[0,1,2,3]:[1,2,3]).includes(d.step)||(d.copy!==undefined&&typeof d.copy!=='string'))throw Error('本地草稿结构无效');setAnalysis(d.analysis);setConfig(d.config);setOffer(d.offer===undefined?s.offer||null:d.offer===null?null:parseOffer(d.offer));setCopy(d.copy??s.confirmedCopy??'');setScript(d.script);setStep(d.step);dirtyRef.current=true;setDirty(true);}catch(e){setDraftIssue({raw:saved,message:(e as Error).message});}}}else workspaceInputs.delete(key);}}
 const run=async(work:()=>Promise<void>)=>{if(lock.current)return;const generation=epoch.current;lock.current=true;setBusy(true);setError('');try{await work();}catch(e){if(alive.current&&generation===epoch.current)setError((e as Error).message);}finally{if(generation===epoch.current){lock.current=false;if(alive.current)setBusy(false);}}};
 async function load(force=false,restore=false){const generation=epoch.current;const d=await api<{session:View}>('/api/commerce/prompt-assist?id='+encodeURIComponent(id));if(!alive.current||generation!==epoch.current)throw Error('会话已切换');if(current.current?.activeJobId&&!d.session.activeJobId)refreshAssistWallet();accept(d.session,force,restore);return d.session;}
 useEffect(()=>{epoch.current++;alive.current=true;lock.current=false;current.current=undefined;dirtyRef.current=false;quoteRequest.current=null;setDirty(false);setSession(undefined);setDirections([]);setAnalysis(undefined);setScript('');setRaw(false);setQuote(undefined);setHistoryVersion('');setDraftIssue(undefined);setStep(1);void run(async()=>{const s=await load(true,true);if(!dirtyRef.current)setStep(s.script?3:s.referenceFirst&&!s.breakdown?0:s.analysis?2:1);});return()=>{alive.current=false;epoch.current++;};},[id]);
 const preparing=!!session?.preparation&&['queued','running'].includes(session.preparation.status),pending=!!session?.activeJobId;
 useEffect(()=>{if(!pending&&!preparing)return;let live=true,ticking=false;const tick=async()=>{if(ticking||lock.current)return;ticking=true;try{const s=await load();if(live&&session?.activeStage==='script'&&!s.activeJobId&&s.script&&!s.error){setDirections([]);setStep(3);}}catch(e){if(live)setError((e as Error).message);}finally{ticking=false;}};const timer=setInterval(()=>void tick(),2000),clock=setInterval(()=>setNow(Date.now()),1000);return()=>{live=false;clearInterval(timer);clearInterval(clock);};},[id,pending,preparing,session?.activeJobId]);
 useEffect(()=>{persistDraft();},[dirty,analysis,config,script,step,copy,offer,session?.revision]);
 useEffect(()=>{const previous=document.activeElement as HTMLElement;panel.current?.focus();return()=>previous?.focus();},[]);
 const edit=async(changes:Record<string,unknown>)=>{const s=current.current,generation=epoch.current;if(!s)throw Error('会话尚未载入');const d=await api<{session:View}>('/api/commerce/prompt-assist',{action:'edit',id,revision:s.revision,changes});if(!alive.current||generation!==epoch.current)throw Error('会话已切换');accept(d.session,true);return d.session;};
 const saveCurrent=async()=>{if(!dirtyRef.current)return current.current;if(step===0)return edit({confirmedCopy:copy});if(step===1&&analysis)return edit({analysis});if(step===2)return edit({config,...(current.current?.referenceFirst&&JSON.stringify(current.current.offer||null)!==JSON.stringify(offer)?{offer}:{}),...(copy!==(current.current?.confirmedCopy||'')?{confirmedCopy:copy}:{})});if(step===3&&script)return edit({script});return current.current;};
 const goStep=(target:number)=>void run(async()=>{const s=await saveCurrent();if((target===1||target===2)&&s?.referenceFirst&&!s.breakdown){setStep(0);setError('原文已更新，请重新拆解参考视频');return;}if(target===3&&!s?.script){setStep(2);setError('素材或配置已更新，请重新生成脚本');return;}setStep(target);});
 const close=()=>{if(lock.current)return;if(pending||preparing){persistDraft();onClose();return;}void run(async()=>{await saveCurrent();onClose();});};
 const requestQuote=(stage:AssistStage,shotRevision?:ShotRevision)=>void run(async()=>{const s=await saveCurrent();if(!s)return;const candidateAngles=s.referenceFirst&&stage==='script'&&!shotRevision&&directions.length?directions:undefined;
 if(candidateAngles&&candidateAngles.length<2)throw Error('请选择至少两个创作角度');
 const d=await api<{quote:Quote}>('/api/commerce/prompt-assist',{action:'quote',id,revision:s.revision,stage,shotRevision,candidateAngles});
 if(JSON.stringify(d.quote.candidateAngles)!==JSON.stringify(candidateAngles))throw Error('报价中的创作角度已变化，请重新选择并核价');
 if(shotRevision&&d.quote.revisedShot!==shotRevision.index)throw Error('报价对应的镜头已变化，请重新核对');
 quoteRequest.current={quoteId:d.quote.id,clientRequestId:crypto.randomUUID()};setQuote(d.quote);});
 const confirm=()=>void run(async()=>{if(!quote)return;const pending=quoteRequest.current?.quoteId===quote.id?quoteRequest.current:{quoteId:quote.id,clientRequestId:crypto.randomUUID()};quoteRequest.current=pending;await api('/api/commerce/jobs',{quoteId:quote.id,clientRequestId:pending.clientRequestId,inputFingerprint:quote.inputFingerprint});refreshAssistWallet();const stage=quote.stage;if(quote.revisedShot!==undefined)workspaceInputs.delete('reference-message:'+id+':'+current.current?.currentVersionId);quoteRequest.current=null;setQuote(undefined);const s=await load(true);if(stage==='script'&&s.script&&!s.activeJobId&&!s.error){setDirections([]);setStep(3);}});
 const prepare=(assetId?:string|null)=>void run(async()=>{await saveCurrent();let s=current.current!;if(assetId!==undefined)s=await edit({referenceVideoAssetId:assetId});if(assetId===null)return;const d=await api<{session:View}>('/api/commerce/prompt-assist',{action:'prepare-reference',id,revision:s.revision});accept(d.session,true);});
 const disabled=busy||pending||preparing||!!draftIssue||!!quote;
 const restoreVersion=(versionId:string)=>void run(async()=>{
   await saveCurrent();
   await edit({restoreVersionId:versionId});
   focusOn({version:versionId,compare:focus.compare&&focus.version===session?.currentVersionId});
   setDirections([]);setHistoryVersion('');setRaw(false);setStep(3);
 });
 function exportDraft(){if(!draftIssue)return;const url=URL.createObjectURL(new Blob([draftIssue.raw],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='帮我写本地草稿-'+id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
 const refFirst=!!session?.referenceFirst;
 const steps=refFirst?[{n:0,label:'拆解原片'},{n:1,label:'核对商品'},{n:2,label:'改写角度'},{n:3,label:'可用脚本'}]:[{n:1,label:'分析素材'},{n:2,label:'创作配置'},{n:3,label:'预览脚本'}];
 const referencePanel=session&&<ReferenceVideoPanel runtime={runtime} session={session} disabled={disabled} copy={copy} onCopy={text=>{setCopy(text);changed();}} onSelect={assetId=>prepare(assetId)} onRemove={()=>prepare(null)} onPrepare={()=>prepare()} onBreakdown={()=>requestQuote('breakdown')}/>;
 const selectedVersion=session?.versions?.find(v=>v.id===historyVersion);
 const [variantText,setVariantText]=useState<string|null>(null);
 useEffect(()=>setVariantText(null),[id,historyVersion]);
 const brief=(message:string)=>void run(async()=>{
   const extraInstruction=[config.extraInstruction.trim(),message].filter(Boolean).join('\n');
   if(extraInstruction.length>4000)throw Error('创作要求累计超过 4000 字，请在改写角度中精简已有要求。');
   const saved=await saveCurrent();
   if(!saved)throw Error('会话尚未载入');
   const configNext={...saved.config,extraInstruction};
   if(step===3){
     setStep(2);setConfig(configNext);changed();setRaw(false);setDirections([]);
   }else await edit({config:configNext});
   workspaceInputs.delete('reference-message:'+id+':'+(step===3?saved.currentVersionId||'script':'brief'));
 });
 useEffect(()=>{if(refFirst)panel.current?.querySelector('main')?.scrollTo({top:0});},[refFirst,step,session?.currentVersionId,error]);
 const switchMethod=(elements:boolean,approach?:'shots'|'original')=>void run(async()=>{
   const saved=await saveCurrent();
   if(!saved||!alive.current||saved.id!==id)throw Error('请先重新读取当前项目。');
   if(approach&&saved.breakdown)throw Error('已完成拆解，请在创作配置里切换复刻方式，可继续使用已有拆解。');
   await onRemix?.({id:saved.id,revision:saved.revision,videoAssetId:saved.referenceVideo?.assetId,productAssetIds:saved.references.map(r=>r.id),elements,approach});
 });
 const switchButtons=onRemix&&<>
  <p>分镜和超越二创只接收原片和商品图。人物、背景和参考声音留在原复刻工作区，更换原片后需重新选择。</p>
  <button type="button" disabled={disabled} onClick={()=>switchMethod(false)}>按原片动作替换人物或商品</button>
  <button type="button" disabled={disabled} onClick={()=>switchMethod(true)}>只替换指定元素</button>
  {session&&!session.breakdown&&<button type="button" disabled={disabled} onClick={()=>switchMethod(false,session.originalApproach?'shots':'original')}>
    {session.originalApproach?'带素材切换到分镜复刻':'带素材切换到超越复刻'}
  </button>}
  {session?.breakdown&&<span>可在创作配置的“画幅、声音与更多设置”里切换分镜或超越，沿用已有拆解。</span>}
 </>;
 const actions=<>{dirty&&<button disabled={disabled} onClick={()=>void run(async()=>{await saveCurrent();})}>保存当前步骤</button>}{step===0&&session?.breakdown&&<button className="primary" disabled={disabled} onClick={()=>goStep(1)}>继续核对商品</button>}{step>(refFirst?0:1)&&<button disabled={disabled} onClick={()=>goStep(step-1)}>上一步</button>}{step===1&&<><button disabled={disabled||!session?.references.length} onClick={()=>requestQuote('analyze')}><RefreshCw size={14}/>{analysis?'重新分析':'开始分析素材'}</button>{analysis&&<button className="primary" disabled={disabled} onClick={()=>goStep(2)}>下一步</button>}</>}{step===2&&session?.script&&<button disabled={disabled} onClick={()=>goStep(3)}>查看已保存脚本</button>}{step===2&&<button className="primary" disabled={disabled||directions.length===1||!session?.analysisJobId||session?.generationMode==='reference'&&!session.breakdownJobId} onClick={()=>requestQuote('script')}>{directions.length?'查看 '+directions.length+' 版报价':'生成脚本'}</button>}{step===3&&<button disabled={disabled||!script.trim()} onClick={()=>void run(async()=>{const saved=await saveCurrent();if(!saved)return;const data=await api<{canvas:{id:string}}>('/api/commerce/prompt-assist',{action:'canvas',id,revision:saved.revision});onCanvas(data.canvas.id);})}>送到画布</button>}{step===3&&<button className="primary" disabled={disabled||!script.trim()} onClick={()=>void run(async()=>{const s=await saveCurrent();if(!s)throw Error('会话尚未载入');const d=await api<{application:AssistApplication}>('/api/commerce/prompt-assist',{action:'apply',id,revision:s.revision});onApply(d.application.script,d.application.scriptJobId,d.application);})}>应用脚本{refFirst&&<ArrowUpRight size={15} aria-hidden/>}</button>}</>;
 const history=refFirst&&session&&<label className="rc-history"><History size={16}/>历史版本
   <select disabled={disabled||!session.versions?.length} aria-label="脚本历史版本" value={historyVersion} onChange={e=>setHistoryVersion(e.target.value)}>
     <option value="">查看历史版本</option>
     {session.versions?.map((v,i)=><option key={v.id} value={v.id}>版本 {i+1} · {v.rewriteAngle?angleTitles[v.rewriteAngle]:'脚本'} · {v.revisedShot!==undefined?'改第 '+(v.revisedShot+1)+' 镜':v.reason==='edited'?'人工编辑':v.originalApproach?'超越复刻':'分镜复刻'} · {v.videoSettings.duration} 秒{session.currentVersionId===v.id?' · 当前':''}{v.validated?'':' · 待核对'}</option>)}
   </select></label>;
 return <div className={'ca-assist-overlay'+(refFirst?' cs-reference-workbench rc-chat':'')} onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><div className="ca-assist-dialog" role={refFirst?'region':'dialog'} aria-modal={refFirst?undefined:true} aria-label={refFirst?"视频逆向拆解":"帮我写"} tabIndex={-1} ref={panel} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();if(quote){if(!busy)setQuote(undefined);}else if(historyVersion)setHistoryVersion('');else close();}if(e.key==='Tab'&&(!refFirst||quote||historyVersion)){const nodes=Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')||[]).filter(n=>n.offsetParent!==null);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}>
 <header><div className="rc-headline"><strong>{refFirst?'视频逆向拆解':'帮我写'}</strong><span>{refFirst?(session.originalApproach?'超越复刻':'分镜复刻'):'从素材到视频脚本'}{dirty?' · 有未保存修改':''}</span></div>{refFirst&&<fieldset className="rc-project" disabled={disabled||dirty}>{projectMenu}</fieldset>}{history}<button title="关闭帮我写" onClick={close}><X size={18}/></button></header>
 {!refFirst&&<nav aria-label="帮我写步骤">{steps.map(({n,label},i)=><div key={n} className={step===n?'selected':''}><button disabled={disabled||(n===1&&refFirst&&!session?.breakdown)||(n===2&&(!session?.analysis||refFirst&&!session?.breakdown))||(n===3&&!session?.script)} onClick={()=>goStep(n)}><span>{i+1}</span>{label}</button>{i<steps.length-1&&<ChevronRight size={15}/>}</div>)}</nav>}
 <main>{error&&<div className="ca-assist-error" role="alert">{error}<button onClick={()=>void run(async()=>{persistDraft();await load(true,true);setQuote(undefined);})}>读取最新状态</button></div>}{draftIssue&&<div role="alert" className="ca-assist-error"><p>{draftIssue.message}</p><button onClick={exportDraft}>导出本地草稿</button><button disabled={busy} onClick={()=>void run(async()=>{workspaceInputs.delete(key);setDraftIssue(undefined);await load(true);})}>舍弃本地草稿并读取服务器版本</button></div>}
 {!session?<p>正在读取帮我写会话…</p>:<>
 {refFirst&&step!==0&&switchButtons&&<details className="ca-assist-config"><summary>切换复刻方式</summary>{switchButtons}</details>}
 {refFirst&&<ThreadIntro step={step} brief={config.extraInstruction.trim()} source={session.referenceVideo?.fileName} assets={session.assets} product={analysis?.product} shots={step===3?referenceShotRanges(script).length:undefined} ready={!!session.breakdown} go={goStep} disabled={disabled}/>}
 {(pending||preparing)&&<div className="ca-assist-progress" role="status"><LoaderCircle size={18} className="ca-spin"/><div><strong>{preparing?'正在本地读取参考视频':session.activeStage==='analyze'?'正在分析素材':session.activeStage==='breakdown'?'正在拆解参考视频':'正在创作脚本'}</strong><span>{session.activeJob?.status==='unknown'?'正在核对原请求，请勿重复提交':`已用 ${Math.max(0,Math.floor((now-(session.activeJob?.createdAt||session.preparation?.startedAt||now))/1000))} 秒，可关闭窗口稍后查看`}</span></div></div>}
 {refFirst&&session.breakdown&&onCreativePack&&<div className="ca-reference-actions" role="group" aria-label="使用已完成的拆解">
  {(['source-replay','creative-remake'] as const).map(mode=><button key={mode} type="button" disabled={disabled}
   onClick={()=>void run(async()=>{
    const saved=await saveCurrent();
    if(!saved?.breakdown||!alive.current||saved.id!==id||saved.breakdownJobId!==session.breakdownJobId)throw Error('拆解已变化，请先重新读取。');
    await onCreativePack(mode,composeReferencePack(mode,saved.breakdown,saved.confirmedCopy),{
     products:saved.assets.map(({id,type,name})=>({id,type,name})),sourceSeconds:saved.breakdown.sourceDurationSeconds,
     targetSeconds:saved.videoSettings.duration,generateAudio:saved.videoSettings.generateAudio!==false,
     aspectRatio:saved.videoSettings.aspectRatio,resolution:saved.videoSettings.resolution
    });
   })}>{mode==='source-replay'?'爆款原片复刻':'爆款超越二创'}</button>)}
 </div>}
 {step===0&&<div className="ca-assist-config">{!refFirst&&<fieldset disabled={disabled||dirty}>{projectMenu}</fieldset>}{referencePanel}{switchButtons}</div>}
 {step===1&&<div className="ca-assist-analysis" data-review={!!analysis}><aside><h3>商品素材</h3>{refFirst&&<button disabled={disabled} onClick={()=>setProductPicker(true)}>{session.assets.length?'更换商品图片':'选择我的商品图片'}</button>}{session.assets.map((asset,i)=><figure key={asset.id}><img src={asset.url} alt={asset.name}/><figcaption>@图片{i+1} · {asset.name}</figcaption>{analysis&&<textarea aria-label={'图片'+(i+1)+'素材描述'} disabled={disabled} value={analysis.references.find(r=>r.id===asset.id)?.description||''} onChange={e=>{setAnalysis({...analysis,references:analysis.references.map(r=>r.id===asset.id?{...r,description:e.target.value}:r)});changed();}}/>}</figure>)}</aside><section><h2>商品洞察</h2>{analysis?<><div className="ca-assist-fields"><label>商品名称<input disabled={disabled} value={analysis.product} onChange={e=>{setAnalysis({...analysis,product:e.target.value});changed();}}/></label><label>商品类目<input disabled={disabled} value={analysis.category} onChange={e=>{setAnalysis({...analysis,category:e.target.value});changed();}}/></label></div>{([['productFeatures','产品特性'],['sellingPoints','核心卖点'],['audience','目标人群'],['scenes','使用场景'],['uncertainties','待确认信息']] as const).map(([field,label])=><label key={field}>{label}<textarea aria-label={label} disabled={disabled} value={analysis[field].join('\n')} onChange={e=>{setAnalysis({...analysis,[field]:e.target.value.split('\n')});changed();}}/></label>)}</>:<ScriptPlaceholder text="分析参考素材，提取产品特性、卖点和使用场景。分析完成后可逐项修改。"/>}</section></div>}
 {step===2&&<div className="ca-assist-config">{!refFirst&&<h2>创作配置</h2>}
 {refFirst&&session.generationMode==='reference'&& <DirectionPicker hasSellingPoint={!!analysis?.sellingPoints?.some(text=>text.trim())} onCheckFacts={()=>goStep(1)} active={session.rewriteAngle||'problem'} disabled={disabled} selected={directions}
   onSelect={setDirections} onSingle={angle=>void run(async()=>{await saveCurrent();await edit({rewriteAngle:angle});})}/>}
 <details className={refFirst?'rc-settings':'rc-legacy'} open={!refFirst||!!offer||undefined}><summary><SlidersHorizontal size={15}/>画幅、声音与更多设置 <span>{session.videoSettings.aspectRatio} · {session.videoSettings.resolution} · {session.videoSettings.duration} 秒</span></summary>
 {refFirst&&<RemixSettings disabled={disabled} original={!!session.originalApproach} video={session.videoSettings} change={changes=>void run(async()=>{await saveCurrent();await edit(changes);})}/>}
 {refFirst&&<label>改写场景<select aria-label="改写场景" disabled={disabled} value={config.sceneKey||''} onChange={e=>{const key=e.target.value as ReferenceScene|'';setConfig({...config,sceneKey:key||undefined,...(key==='offer'?{businessScene:'同城到店'}:{})});if(key==='offer'&&!offer)setOffer({...emptyOffer});if(config.sceneKey==='offer'&&key!=='offer')setOffer(null);changed();}}><option value="">通用改写</option>{Object.entries(referenceScenes).map(([key,[name,group]])=><option key={key} value={key}>{group} · {name}</option>)}</select></label>}{([['businessScene','业务场景',BUSINESS_SCENES],['spokenLanguage','口播语言',SPOKEN_LANGUAGES]] as const).map(([field,label,choices])=><fieldset key={field} disabled={disabled}><legend>{label}</legend><div>{choices.map(value=><button key={value} className={config[field]===value?'selected':''} aria-pressed={config[field]===value} onClick={()=>{setConfig({...config,[field]:value});changed();}}>{value}</button>)}</div></fieldset>)}{!refFirst&&<fieldset disabled={disabled}><legend>生成方式</legend><div>{(['config','reference'] as const).map(mode=><button key={mode} className={(session.generationMode||'config')===mode?'selected':''} aria-pressed={(session.generationMode||'config')===mode} onClick={()=>void run(async()=>{await saveCurrent();await edit({generationMode:mode});})}>{mode==='reference'?'参考视频生成脚本':'按配置生成脚本'}</button>)}</div></fieldset>}
 {session.generationMode==='reference'?<>{!refFirst&&referencePanel}{!refFirst&& <fieldset disabled={disabled}><legend>本版脚本从哪里切入</legend><div>{Object.entries(rewriteAngles).map(([angle,label])=><button key={angle} aria-pressed={(session.rewriteAngle||'problem')===angle} className={(session.rewriteAngle||'problem')===angle?'selected':''} onClick={()=>void run(async()=>{await saveCurrent();await edit({rewriteAngle:angle});})}>{label}</button>)}</div></fieldset>}</>:([['contentType','内容类型',CONTENT_TYPES],['shootingMethod','拍摄手法',SHOOTING_METHODS]] as const).map(([field,label,choices])=><fieldset key={field} disabled={disabled}><legend>{label}</legend><div>{choices.map(value=><button key={value} className={config[field]===value?'selected':''} aria-pressed={config[field]===value} onClick={()=>{setConfig({...config,[field]:value});changed();}}>{value}</button>)}</div></fieldset>)}
 {refFirst&&<fieldset disabled={disabled}><legend>团购资料</legend><label><input type="checkbox" checked={!!offer} disabled={config.sceneKey==='offer'} onChange={e=>{setOffer(e.target.checked?{...emptyOffer}:null);changed();}}/>使用到店套餐</label>{offer&&offerKeys.map(key=><label key={key}>{offerFields[key]}<input aria-label={offerFields[key]} value={offer[key]} maxLength={240} onChange={e=>{setOffer({...offer,[key]:e.target.value});changed();}}/></label>)}</fieldset>}
 </details><label>{refFirst?'创作要求':'补充说明（可选）'}<textarea aria-label="脚本补充说明" disabled={disabled} value={config.extraInstruction} onChange={e=>{setConfig({...config,extraInstruction:e.target.value});changed();}} maxLength={4000}/></label><p className="ca-assist-muted">{session.videoSettings.aspectRatio} · {session.videoSettings.resolution} · {session.videoSettings.duration} 秒 · {session.videoSettings.generateAudio?'新作品可设计声音':'静音'}。参考模式按此目标时长改写。</p></div>}
 {step===3&&refFirst&&<ScriptReply script={script} disabled={disabled} current={session.currentVersionId} versions={session.versions||[]} editing={raw} dirty={dirty} focus={focus} onFocus={focusOn} onVersion={restoreVersion} toggleRaw={()=>setRaw(!raw)} write={text=>{setScript(text);changed()}} onTarget={index=>{focusOn({version:session.currentVersionId!,index});panel.current?.querySelector<HTMLTextAreaElement>(".rc-compose textarea")?.focus()}}/>}
 {step===3&&!refFirst&&<div className="ca-assist-script"><div><h2>预览脚本</h2><button disabled={disabled} onClick={()=>setRaw(!raw)}>{raw?'预览排版':'编辑脚本'}</button><select aria-label="脚本历史版本" value={historyVersion} onChange={e=>setHistoryVersion(e.target.value)}><option value="">查看历史版本</option>{session.versions?.map((v,i)=><option key={v.id} value={v.id}>版本{i+1}{v.rewriteAngle?' · '+rewriteAngles[v.rewriteAngle]:''} · {v.revisedShot!==undefined?'改第 '+(v.revisedShot+1)+' 镜':v.reason==='edited'?'人工编辑':v.mode==='reference'?(v.originalApproach??session.originalApproach)?'超越复刻':'分镜复刻':'生成'}{v.validated?'':' · 待核对'}</option>)}</select></div>
 {session.generationMode==='reference'&&!raw&&!dirty&&session.currentVersionId&&<ShotEditor key={session.currentVersionId} versionId={session.currentVersionId} script={script} disabled={disabled} onQuote={request=>requestQuote('script',request)}/>}
 {raw?<textarea aria-label="帮我写脚本编辑" disabled={disabled} value={script} onChange={e=>{setScript(e.target.value);changed();}} maxLength={10000}/>:<ScriptContent text={script}/>}<p className="ca-assist-muted">应用前核对时间轴与图片编号。脚本使用新作品的声音计划。应用脚本以便进入下一步。</p></div>}
 </>}
 </main>
 <footer>{refFirst&&session?<Composer key={id+(step===3?session.currentVersionId||"script":"brief")} id={id} step={step} current={session.currentVersionId} versions={session.versions||[]} script={script} editing={raw&&step===3} dirty={dirty} disabled={disabled} focus={focus} onFocus={focusOn} onRevise={request=>requestQuote("script",request)} onBrief={brief} onVersion={restoreVersion} go={goStep} ready={!!session.breakdown} canConfigure={!!session.analysis&&!!session.breakdown}>{actions}</Composer>:<><div><span>创作能力：按当前功能提供</span></div><div>{actions}</div></>}</footer>
 {productPicker&&<AssetPicker runtime={runtime} slot={{id:'reference',label:'我的商品图片',min:1,max:9,kinds:['image']}} existing={[]} onClose={()=>setProductPicker(false)} onSelect={items=>{setProductPicker(false);void run(async()=>{await saveCurrent();await edit({productAssetIds:items.map(item=>item.id)});});}}/>}
 {quote&&<div className="ca-assist-quote" role="alertdialog" aria-modal="true" aria-label="帮我写费用确认"><div><h2>费用确认</h2><p>{quote.stage==='analyze'?'分析参考素材':quote.stage==='breakdown'?'拆解参考视频':quote.revisedShot!==undefined?'改写第 '+(quote.revisedShot+1)+' 镜画面':refFirst?(session?.originalApproach?'超越复刻脚本':'分镜复刻脚本'):'生成视频脚本'} · {quote.model.displayName}</p>{quote.candidateAngles&&<p>一次创作 {quote.candidateAngles.length} 版脚本 · {quote.candidateAngles.map(key=>angleTitles[key]).join('、')}。以下为整组报价，不含视频生成。</p>}{quote.revisedShot!==undefined&&<p className="rc-confirm">只修改这一镜的画面，保留其余镜头和声音。<br/>{workspaceInputs.get("reference-message:"+id+":"+session?.currentVersionId)}</p>}<strong>本次报价 ¥{quote.payableTotal.toFixed(4)}</strong><QuoteCashNotice state={quoteCash}/><p>{quote.submissionHold?'当前服务暂不可用，请稍后重新报价。':quote.candidateAngles?'脚本成功交付后扣款，失败不扣款。':'本次只执行这一步，不会生成视频。成功交付后扣款，失败不扣款。'}报价有效至 {new Date(quote.expiresAt).toLocaleTimeString('zh-CN')}。</p><div><button disabled={busy} onClick={()=>{quoteRequest.current=null;setQuote(undefined);}}>取消</button><button className="primary" disabled={busy||quoteCash.blocked||!!quote.submissionHold} onClick={()=>{quoteCash.markAttempt();confirm();}}>{busy?'提交中…':'确认并继续'}</button></div></div></div>}
 {selectedVersion&&<div className="ca-reference-overlay" role="dialog" aria-modal="true" aria-label="脚本历史版本"><div><button onClick={()=>setHistoryVersion('')}>关闭历史</button>{variantText===null?<><ScriptContent text={selectedVersion.script}/><button disabled={disabled} onClick={()=>setVariantText(selectedVersion.script)}>编辑独立变体</button></>:<><textarea aria-label="变体脚本" value={variantText} maxLength={10000} onChange={e=>setVariantText(e.target.value)}/><button disabled={disabled||!variantText.trim()||variantText===selectedVersion.script} onClick={()=>void run(async()=>{await saveCurrent();const saved=await edit({variantEdit:{sourceVersionId:selectedVersion.id,script:variantText}});const child=saved.versions?.find(v=>v.derivedFromVersionId===selectedVersion.id&&v.script===variantText);if(!child)throw Error('未取得已保存的变体');setHistoryVersion(child.id);})}>另存为新变体</button><button disabled={busy} onClick={()=>setVariantText(null)}>取消编辑</button></>}{selectedVersion.validationError&&<p>{selectedVersion.validationError}</p>}<button disabled={disabled} onClick={()=>restoreVersion(selectedVersion.id)}>恢复此版本</button><button onClick={()=>void navigator.clipboard.writeText(selectedVersion.script).catch(()=>setError('复制失败，请手动选择文本'))}>复制此版本</button></div></div>}
 </div></div>;
}
