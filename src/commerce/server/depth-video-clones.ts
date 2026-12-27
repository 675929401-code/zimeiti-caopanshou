import type {InitialDepthMedia} from '../shared/remix-handoff';
import {inputVideoRateFactor,memberModelTitle} from '../shared/video-picker-catalog';
import {withVerifiedSourceSeconds} from './video-source-billing';
import {checkVideoQuoteFunding} from './video-quote-funding';
import {videoFundingHealth,videoFundingMessage} from './video-funding-health';
import {commerceVideoBillingIssue} from './prequote-model-selection';
import {videoFailureNotice} from '../../lib/video-submission-diagnostics';
import {commerceUnitRate} from './main-site-model-pricing';
import {depthTokenCheckout} from './depth-video-token';
import {get,put,list,transaction} from './store';import {readAsset} from './assets';import {job,createJob,publicJob,runJob,refreshJob,retrySave,type JobInput} from './jobs';import {selectedModel} from './models';import {operationFor,resolveOperation} from './operation-routing';import {modelIdentity,ModelChangedBeforeDispatch} from './model-identity';import {DEPTH_PURPOSE,defaultDepthConfig,depthConfig,depthQuoteConfig,depthDuration,depthImageIds,validateDepthModel,validateDepthRemix,depthTargetMatches,type DepthRemixMethod,type DepthSession,type DepthReference,type DepthConfig,type DepthSnapshot} from './depth-video-clone-schema';import {depthMentions,editDepthMentionText,rebindDepthMentions,validateDepthMentions} from './depth-reference-mentions';import {prepareDepthVideo,readDepthPrepared,depthOwnedBytes,prepareDepthPublicInputs} from './depth-video-preprocess';import {assertDepthSelection,assertDepthAnalysis,assertDepthSpokenBinding,compileDepthInput,depthInputFingerprint,depthRouteFingerprint,type DepthQuote} from './depth-video-clone-claim';import {quoteCost,quotePrice} from './billing';import {assertPublishedCommercePaidJobsReady,currentPublishedCommerceConfiguration,primePublishedCommerceConfiguration} from './configuration-platform';import {requireCommerceDepthCloneAcceptance} from './model-acceptance';
const uuid=/^[a-f0-9-]{36}$/,pending=['queued','running','processing','saving','unknown'];const preparing=(s:DepthSession)=>!!s.preparation&&['queued','running'].includes(s.preparation.status),save=(s:DepthSession)=>{s.updatedAt=Date.now();put('depth-video-clones',s.id,s.owner,s);return s;};
function required(owner:string,id:string){const s=get<DepthSession>('depth-video-clones',id,owner);if(!s)throw Error('深度复刻工作区不存在');return s;}
function refs(owner:string,value:unknown):DepthReference[]{if(!Array.isArray(value)||value.length>10||new Set(value.map(r=>r?.id)).size!==value.length)throw Error('深度复刻参考素材重复或过多');const result=value.map(r=>{if(!r||!uuid.test(r.id)||!['product','person','background','voice'].includes(r.slot))throw Error('素材角色无效');const a=readAsset(r.id,owner);if(!a||!a.type.startsWith(r.slot==='voice'?'audio/':'image/'))throw Error('角色素材不存在、类型错误或不属于当前账号');return {id:a.id,slot:r.slot} as DepthReference;});if(depthImageIds(result).length>9||result.filter(r=>r.slot==='voice').length>1)throw Error('最多9张角色图片和1条声音');return ['product','person','background','voice'].flatMap(slot=>result.filter(r=>r.slot===slot));}
export function readDepthClone(owner:string,id:string){return transaction(()=>{const s=required(owner,id);if(s.activeJobId){const j=job(s.activeJobId,owner);if(j&&!pending.includes(j.status)){s.activeJobId=undefined;s.error=j.status==='succeeded'?undefined:j.error||'原任务失败';s.revision++;save(s);}else if(!j)s.error='原任务记录暂不可用，请保留ID并核对，不重复生成';}return s;});}
export function publicDepthClone(s:DepthSession,cursor=0){const {owner,...rest}=s;const ordered=[...s.history].reverse(),start=Math.max(0,Math.floor(cursor)),slice=ordered.slice(start,start+20);const last=s.error&&ordered.length?job(ordered[0],owner):undefined;const notice=videoFailureNotice(s.error,last?.error===s.error?last?.billing:undefined);return {...rest,...(notice?{error:notice}:{}),assets:s.references.map(r=>{const a=readAsset(r.id,owner);return {id:r.id,slot:r.slot,name:a?.name||'素材已删除',type:a?.type||'',size:a?.size||0,url:'/api/commerce/assets/'+r.id,missing:!a};}),sourceAsset:s.sourceAssetId?(()=>{const a=readAsset(s.sourceAssetId!,owner);return a?{id:a.id,name:a.name,type:a.type,size:a.size,url:'/api/commerce/assets/'+a.id}:null;})():null,jobs:slice.map(id=>job(id,owner)).filter((j):j is NonNullable<typeof j>=>!!j).map(publicJob),nextCursor:start+slice.length<ordered.length?start+slice.length:null,historyTotal:ordered.length,activeJob:s.activeJobId&&job(s.activeJobId,owner)?publicJob(job(s.activeJobId,owner)!):undefined};}
export function listDepthClones(owner:string){return list<DepthSession>('depth-video-clones',owner).map(s=>({id:s.id,title:s.sourceSnapshot?.name||'复刻草稿',elementMode:!!s.config.elementMode,remixMethod:s.config.remixMethod,updatedAt:s.updatedAt,activeJobId:s.activeJobId}));}
export function openDepthClone(owner:string,contextId:string,elementMode=false,initial?:InitialDepthMedia,remixMethod?:DepthRemixMethod){
 if(!uuid.test(contextId))throw Error('工作区标识无效');
 if(remixMethod!==undefined&&(elementMode||!['shots','original'].includes(remixMethod)))throw Error('复刻方式无效');
 return transaction(()=>{
  const existing=list<DepthSession>('depth-video-clones',owner).find(s=>s.contextId===contextId);
  if(existing){
   if(!!existing.config.elementMode!==elementMode||existing.config.remixMethod!==remixMethod)throw Error('工作区已绑定其他复刻方式，请重新打开原项目');
   return existing;
  }
  const references=initial===undefined?[]:refs(owner,initial?.references);
  const note=initial===undefined?'':initial.instruction;
  if(typeof note!=='string'||note.length>4000)throw Error('请将复刻要求控制在 4000 字以内');
  const video=initial?.videoAssetId;
  if(video!==undefined&&(typeof video!=='string'||!uuid.test(video)))throw Error('请选择当前账号的参考视频');
  const source=video?readAsset(video,owner):undefined;
  if(video&&(!source||!source.type.startsWith('video/')))throw Error('请选择当前账号的参考视频');
  const mentions=depthMentions(note,depthImageIds(references));
  if(mentions.mentions.some(m=>m.status==='missing'))throw Error('补充说明里有不存在的图片编号，请核对后再进入复刻。');
  const config:DepthConfig={...structuredClone(defaultDepthConfig),...(elementMode?{elementMode:true}:{}),...(remixMethod?{remixMethod}:{}),extraInstruction:note,mentions};
  let reuse:Pick<DepthSession,'sourceSnapshot'|'preparation'>={};
  if(initial?.spokenFrom!==undefined){
   const link=initial.spokenFrom;
   if(!link||typeof link.id!=='string'||!uuid.test(link.id)||!Number.isSafeInteger(link.revision)||link.revision<1)throw Error('口播稿来源无效，请从原工作区重新切换。');
   const previous=required(owner,link.id);
   if(previous.revision!==link.revision||previous.sourceAssetId!==(source?.id??null)||previous.sourceSha256!==(source?.sha256??null)||
     previous.references.length!==references.length||previous.references.some((r,i)=>r.id!==references[i].id||r.slot!==references[i].slot))
     throw Error('原工作区或素材已变化，请回到原工作区核对口播稿后重新切换。');
   // A removed @图片1 may now appear to identify a different image. Validate the
   // original ID bindings before carrying the text, even when ordinal labels match.
   const draft=depthConfig(previous.config);
   if(note!==draft.extraInstruction)throw Error('原工作区的补充说明已变化，请重新切换');
   config.mentions=validateDepthMentions(draft.mentions,note,depthImageIds(previous.references));
   // The saved model is a preference only. Selection, capacity and price are rechecked at quote time.
   config.modelId=draft.modelId;
   config.duration=draft.duration;
   config.resolution=draft.resolution;
   config.aspectRatio=draft.aspectRatio;
   config.generateAudio=draft.generateAudio;
   // Reuse only the owner's completed clip. The new workspace gets its own
   // preparation record and the quote still reopens and verifies the file.
   const prep=previous.preparation,result=prep?.result,original=previous.sourceSnapshot;
   if(source&&prep?.status==='succeeded'&&result&&original&&config.duration!==null&&
      prep.sourceAssetId===source.id&&prep.sourceSha256===source.sha256&&
      original.assetId===source.id&&original.sha256===source.sha256&&
      result.source.assetId===source.id&&result.source.sha256===source.sha256&&
      result.range.start===0&&result.range.end===config.duration){
    reuse={sourceSnapshot:structuredClone(original),preparation:{id:crypto.randomUUID(),status:'succeeded',
     sourceAssetId:source.id,sourceSha256:source.sha256,targetDuration:config.duration,
     result:structuredClone(result),startedAt:Date.now()}};
   }
   if(draft.spokenMode==='custom'||draft.spokenMode==='rewrite'){
    config.spokenMode=draft.spokenMode;
    config.spokenScript=draft.spokenScript;
    if(draft.spokenMode==='rewrite')config.spokenSource=draft.spokenSource;
    config.spokenConfirmed=false;
   }
  }
  return save({id:crypto.randomUUID(),owner,contextId,revision:1,createdAt:Date.now(),updatedAt:Date.now(),
   sourceAssetId:source?.id??null,sourceSha256:source?.sha256??null,references,
   config:depthConfig(config),...reuse,
   history:[],favoriteJobIds:[]});
 });
}
export function editDepthClone(owner:string,id:string,revision:number,changes:{confirmAnalysis?:boolean;sourceAssetId?:string|null;references?:DepthReference[];config?:DepthConfig;replacement?:{from:string;to:string}}){readDepthClone(owner,id);return transaction(()=>{const s=required(owner,id);if(s.revision!==revision)throw Error('深度复刻已在其他窗口更新，请读取最新状态');if(s.activeJobId)throw Error('原任务尚未结束，只能核对原任务');let sourceChanged=false;
 if(changes.sourceAssetId!==undefined){const a=changes.sourceAssetId?readAsset(changes.sourceAssetId,owner):null;if(changes.sourceAssetId&&(!a||!a.type.startsWith('video/')))throw Error('请选择当前账号的视频');sourceChanged=s.sourceAssetId!==(a?.id||null)||s.sourceSha256!==(a?.sha256||null);s.sourceAssetId=a?.id||null;s.sourceSha256=a?.sha256||null;if(sourceChanged){s.sourceSnapshot=undefined;s.preparation=undefined;s.config.duration=null;}}
 const oldRefs=s.references,previousConfig=s.config;if(changes.references!==undefined)s.references=refs(owner,changes.references);let incoming=changes.config;
 // An old table can accompany a duration edit. Discard it before validating the new draft.
 if(incoming?.shotTiming&&(sourceChanged||previousConfig.shotTiming&&incoming.duration!==previousConfig.duration)){
  incoming={...incoming};delete incoming.shotTiming;
 }
 let c=incoming===undefined?s.config:depthConfig(incoming);const ids=depthImageIds(s.references),oldIds=depthImageIds(oldRefs);
 if(!!c.elementMode!==!!previousConfig.elementMode||c.remixMethod!==previousConfig.remixMethod)throw Error('请从切换复刻方式入口创建新工作区');
 if(sourceChanged){
  c={...c};
  delete c.targets;delete c.analysis;delete c.shotTiming;
  if(c.spokenMode==='rewrite')c.spokenConfirmed=false;
 }else if(changes.references!==undefined&&c.targets){
  c={...c,targets:c.targets.filter(t=>s.references.some(ref=>depthTargetMatches(t,ref)))};
 }
 // The client edits the text, never its approval state. Changing a role can
 // invalidate an @图片 reference even when the ordered list of IDs is identical.
 if(changes.confirmAnalysis!==undefined&&(changes.confirmAnalysis!==true||sourceChanged||!changes.config?.analysis))
  throw Error('请在当前原片和素材保存后重新确认超越脚本。');
 if(!sourceChanged&&c.remixMethod==='original'){
  const old=previousConfig.analysis,analysis=c.analysis??old;
  if(analysis){
   const before=oldRefs.filter(r=>r.slot!=='voice'),after=s.references.filter(r=>r.slot!=='voice');
   const changed=c.duration!==previousConfig.duration||before.length!==after.length||
    before.some((r,i)=>r.id!==after[i].id||r.slot!==after[i].slot);
   const {projectId,jobId,plan}=analysis;
   const same=old&&old.projectId===projectId&&old.jobId===jobId&&old.plan===plan;
   if(changes.confirmAnalysis){
    if(changed)throw Error('参考图或时长已变，请先保存素材，再重新确认超越脚本。');
    if(!plan.trim())throw Error('请先填写超越脚本。');
    const missing=depthMentions(plan,ids).mentions.find(m=>m.status==='missing');
    if(missing)throw Error('超越脚本中的 '+missing.label+' 已失效，请核对图片编号。');
   }
   const reviewRequired=!changes.confirmAnalysis&&(!same||old?.reviewRequired||changed);
   c={...c,analysis:{projectId,jobId,plan,...(reviewRequired?{reviewRequired:true}:{})}};
  }
 }
 validateDepthRemix(c,s.references,false);
 if(c.analysis||c.shotTiming)assertDepthAnalysis(owner,s.sourceAssetId,s.sourceSha256,c);
 if(changes.replacement&&(!oldIds.includes(changes.replacement.from)||!ids.includes(changes.replacement.to)))throw Error('替换的图片绑定无效');
 let document=changes.config?validateDepthMentions(c.mentions,c.extraInstruction,oldIds,true):previousConfig.mentions;
 if(JSON.stringify(ids)!==JSON.stringify(oldIds))document=rebindDepthMentions(document,ids,changes.replacement);
 c={...c,extraInstruction:document.text,mentions:validateDepthMentions(document,document.text,ids,true)};if(sourceChanged)c.duration=null;
 if(s.sourceSnapshot&&c.duration!==null)depthDuration(s.sourceSnapshot.durationSeconds,c.duration);
 if(c.duration!==previousConfig.duration&&!sourceChanged)s.preparation=undefined;s.config=c;s.error=undefined;s.revision++;return save(s);});}
export function startDepthPreparation(owner:string,id:string,revision:number){readDepthClone(owner,id);return transaction(()=>{const s=required(owner,id);if(s.revision!==revision)throw Error('工作区版本已变化');if(s.activeJobId)throw Error('原任务尚未结束');if(preparing(s))return s;if(!s.sourceAssetId||!s.sourceSha256)throw Error('请先选择参考视频');s.preparation={id:crypto.randomUUID(),sourceAssetId:s.sourceAssetId,sourceSha256:s.sourceSha256,targetDuration:s.config.duration,status:'queued',startedAt:Date.now()};s.error=undefined;s.revision++;return save(s);});}
const activePreps=new Set<string>(),depthPreparationWorkerId=`${process.pid}:${crypto.randomUUID()}`,DEPTH_PREPARATION_LEASE_MS=60_000;
export async function runDepthPreparation(owner:string,id:string,preparationId:string){
 if(activePreps.has(preparationId))return;
 const claimed=transaction(()=>{
  const s=required(owner,id),p=s.preparation,now=Date.now();
  if(!p||p.id!==preparationId||!['queued','running'].includes(p.status))return undefined;
  if(p.status==='running'&&Number(p.leaseUntil||0)>now)return undefined;
  const recovering=p.status==='running';
  p.status='running';p.startedAt=now;p.workerId=depthPreparationWorkerId;p.leaseUntil=now+DEPTH_PREPARATION_LEASE_MS;p.error=undefined;
  if(recovering)p.recoveryAttempts=Number(p.recoveryAttempts||0)+1;
  save(s);return {sourceAssetId:p.sourceAssetId,sourceSha256:p.sourceSha256,targetDuration:p.targetDuration};
 });
 if(!claimed)return;
 activePreps.add(preparationId);
 const assertCurrent=()=>{const s=required(owner,id);if(s.preparation?.id!==preparationId||s.preparation.status!=='running'||s.preparation.workerId!==depthPreparationWorkerId||s.sourceAssetId!==claimed.sourceAssetId||s.sourceSha256!==claimed.sourceSha256||s.config.duration!==claimed.targetDuration)throw Error('预处理期间来源、区间或执行租约已变化');};
 const heartbeat=setInterval(()=>{try{transaction(()=>{const s=required(owner,id);if(s.preparation?.id===preparationId&&s.preparation.status==='running'&&s.preparation.workerId===depthPreparationWorkerId){s.preparation.leaseUntil=Date.now()+DEPTH_PREPARATION_LEASE_MS;save(s);}});}catch{/* The final fenced write will preserve the current owner. */}},Math.floor(DEPTH_PREPARATION_LEASE_MS/3));heartbeat.unref?.();
 try{assertCurrent();const result=await prepareDepthVideo(owner,claimed.sourceAssetId,claimed.sourceSha256,claimed.targetDuration,assertCurrent);transaction(()=>{assertCurrent();const s=required(owner,id),p=s.preparation!;s.sourceSnapshot=result.source;s.config.duration=result.range.end;s.preparation={...p,status:'succeeded',targetDuration:result.range.end,result,workerId:undefined,leaseUntil:undefined};s.error=undefined;s.revision++;save(s);});}
 catch(e){transaction(()=>{const s=required(owner,id);if(s.preparation?.id===preparationId&&s.preparation.workerId===depthPreparationWorkerId){s.preparation.status='failed';s.preparation.workerId=undefined;s.preparation.leaseUntil=undefined;s.preparation.error=(e as Error).message;s.error=(e as Error).message;s.revision++;save(s);}});}
 finally{clearInterval(heartbeat);activePreps.delete(preparationId);}
}
export async function quoteDepthClone(owner:string,id:string,revision:number,retrySourceJobId?:string,consent?:unknown){await primePublishedCommerceConfiguration({required:process.env.SHARED_CONFIGURATION_ENABLED==='1'});assertPublishedCommercePaidJobsReady();const s=readDepthClone(owner,id);if(s.revision!==revision)throw Error('深度复刻内容已变化');if(s.activeJobId||preparing(s))throw Error('原任务或预处理尚未结束');
 const activeRefs=s.config.generateAudio===false?s.references.filter(r=>r.slot!=='voice'):s.references;
 refs(owner,activeRefs);validateDepthRemix(s.config,activeRefs,true);assertDepthAnalysis(owner,s.sourceAssetId,s.sourceSha256,s.config);if(!s.preparation?.result||s.preparation.status!=='succeeded')throw Error('请先读取参考视频并准备开头片段');validateDepthMentions(s.config.mentions,s.config.extraInstruction,depthImageIds(s.references));
 if(retrySourceJobId){const prior=job(retrySourceJobId,owner);if(!s.history.includes(retrySourceJobId)||prior?.status!=='failed')throw Error('只能重新报价重试已明确失败的原任务；待核对结果不能重放');}
 const frozenConfig=depthQuoteConfig(s.config);
 const prepared=await readDepthPrepared(owner,s.preparation.result.id),snapshot:DepthSnapshot={sessionId:id,revision,source:prepared.source,prepared,references:[],config:frozenConfig,...(retrySourceJobId?{retrySourceJobId}:{})};for(const r of activeRefs){const {asset}=await depthOwnedBytes(owner,r.id);snapshot.references.push({...r,sha256:asset.sha256,name:asset.name,type:asset.type,bytes:asset.size});}
 const published=currentPublishedCommerceConfiguration(),scene={kind:'video' as const,purpose:DEPTH_PURPOSE};
 const poolRequest=published?.paidJobsReady&&operationFor(scene).userSelectable===true&&/^pm_[a-zA-Z0-9_-]{24}$/.test(s.config.modelId);
 const requested=poolRequest?s.config.modelId:resolveOperation({...scene,modelId:s.config.modelId||undefined}).modelId;
 const model=await selectedModel('video',requested);
 if(videoFundingHealth(owner)(model))throw Error(videoFundingMessage);
 const billingIssue=commerceVideoBillingIssue(model,published?.paidJobsReady===true);
 if(billingIssue)throw Error(billingIssue);
 if(!model.configHash)throw Error('深度复刻模型配置哈希缺失，已停止报价');
 if(poolRequest&&requested!==model.id)throw new ModelChangedBeforeDispatch();
 if(published){
   assertDepthSelection(model,snapshot);
   await requireCommerceDepthCloneAcceptance(model);
 }
 validateDepthModel(model,snapshot);
 const tokenCheckout=depthTokenCheckout(model,snapshot.config.resolution,consent);
 const quoteId=crypto.randomUUID();
 let input:JobInput={requestId:quoteId,kind:'video',purpose:DEPTH_PURPOSE,modelId:model.id,depthQuoteId:quoteId,depthSnapshot:snapshot,prompt:compileDepthInput(snapshot),references:[{id:prepared.source.assetId,slot:'source-video'},...snapshot.references.map(r=>({id:r.id,slot:r.slot}))],duration:prepared.range.end,aspectRatio:s.config.aspectRatio,resolution:s.config.resolution,generateAudio:s.config.generateAudio};
 input=await withVerifiedSourceSeconds(input,model,undefined,owner);
 await prepareDepthPublicInputs(owner,snapshot);
 const unitPrice=tokenCheckout?.saleYuanPerMillionTokens??commerceUnitRate(input,model,'sale');
 const unitCost=tokenCheckout?.costYuanPerMillionTokens??commerceUnitRate(input,model,'cost');
 const estimatedTotalCost=tokenCheckout?0:quoteCost(input,model);
 await checkVideoQuoteFunding(model,estimatedTotalCost);
 const payableTotal=tokenCheckout?.maxChargeYuan??quotePrice(input,model);
 if(!Number.isFinite(unitPrice)||unitPrice<0)throw Error('后台视频模型售价无效，已停止报价');if(payableTotal<estimatedTotalCost)throw Error('后台视频模型售价低于成本，已停止报价');if(payableTotal===0&&model.capabilities.explicitlyFree!==true)throw Error('0 元视频模型未显式标记免费，已停止报价');const q:DepthQuote={id:quoteId,owner,sessionId:id,revision,input,inputFingerprint:depthInputFingerprint(input,tokenCheckout),...(tokenCheckout?{tokenCheckout}:{}),modelId:model.id,modelConfigHash:model.configHash,modelFingerprint:modelIdentity(model),routeFingerprint:depthRouteFingerprint(input),modelName:model.displayName,unitPrice,unitCost,estimatedTotalCost,payableTotal,...(published?{releaseId:published.releaseId,releaseVersion:published.releaseVersion,manifestSha256:published.manifestSha256}:{}),expiresAt:Date.now()+600000};transaction(()=>{const current=required(owner,id);if(current.revision!==revision||current.activeJobId)throw Error('报价期间内容已变化，请重新确认');
  // A linked breakdown may have been replaced while the clip and quote were being prepared.
  if(snapshot.config.shotTiming||current.config.shotTiming)assertDepthAnalysis(owner,current.sourceAssetId,current.sourceSha256,current.config,snapshot);
  put('depth-video-quotes',q.id,owner,q);});return {id:q.id,modelName:memberModelTitle(q.modelName,model.modelName),payableTotal:q.payableTotal,currency:'CNY' as const,...(tokenCheckout?{maxChargeYuan:tokenCheckout.maxChargeYuan,saleRate:tokenCheckout.saleYuanPerMillionTokens}:{}),expiresAt:q.expiresAt,duration:prepared.range.end,...(input.sourceBillingSeconds?{sourceBillingSeconds:input.sourceBillingSeconds,outputBillingSeconds:input.duration,...(model.capabilities.happyWanReference===true?{inputVideoPriceFactor:inputVideoRateFactor(model.capabilities)}:{})}:{}),sourceDuration:prepared.source.durationSeconds,retrySourceJobId};}
export async function confirmDepthClone(owner:string,quoteId:string){const q=get<DepthQuote>('depth-video-quotes',quoteId,owner);if(!q)throw Error('深度复刻报价不存在');if(q.jobId){const existing=job(q.jobId,owner);if(!existing)throw Error('原深度复刻任务记录待对账');if(existing.configurationSnapshot?.quoteId!==q.id||existing.configurationSnapshot.inputFingerprint!==q.inputFingerprint||existing.configurationSnapshot.clientRequestId!==q.input.requestId)throw Error('原深度复刻任务缺少完整报价快照');return {sessionId:q.sessionId,jobId:q.jobId};}if(q.expiresAt<Date.now())throw Error('深度复刻报价已过期');await primePublishedCommerceConfiguration({force:Boolean(q.releaseId),required:process.env.SHARED_CONFIGURATION_ENABLED==='1'});assertPublishedCommercePaidJobsReady();const published=currentPublishedCommerceConfiguration();if(q.releaseId&&(!published||published.releaseId!==q.releaseId||published.releaseVersion!==q.releaseVersion||published.manifestSha256!==q.manifestSha256))throw Error('深度复刻报价对应的配置版本已经变化，请重新报价');const model=await selectedModel('video',q.modelId);const billingIssue=commerceVideoBillingIssue(model,published?.paidJobsReady===true);if(billingIssue)throw Error(billingIssue);if(model.configHash!==q.modelConfigHash||modelIdentity(model)!==q.modelFingerprint||depthRouteFingerprint(q.input)!==q.routeFingerprint||depthInputFingerprint(q.input,q.tokenCheckout)!==q.inputFingerprint||(model.billingUnit==='token')!==!!q.tokenCheckout)throw new ModelChangedBeforeDispatch();if(!q.input.depthSnapshot)throw Error('深度复刻报价缺少冻结输入');const current=required(owner,q.sessionId);
 if(current.revision!==q.revision||current.activeJobId)throw Error('深度复刻内容已变化，请重新报价');
 validateDepthRemix(current.config,current.references,true);
 assertDepthAnalysis(owner,current.sourceAssetId,current.sourceSha256,current.config,q.input.depthSnapshot);
 assertDepthSpokenBinding(q.input,current.config);
 if(published)assertDepthSelection(model,q.input.depthSnapshot);if(published)await requireCommerceDepthCloneAcceptance(model);await prepareDepthPublicInputs(owner,q.input.depthSnapshot);const j=await createJob(owner,q.input,undefined,{quoteBinding:{quoteId:q.id,inputFingerprint:q.inputFingerprint,clientRequestId:q.input.requestId,tokenCheckout:q.tokenCheckout}});return {sessionId:q.sessionId,jobId:j.id};}
export async function advanceDepthClone(owner:string,id:string){const s=readDepthClone(owner,id);if(preparing(s))await runDepthPreparation(owner,id,s.preparation!.id);if(s.activeJobId){const j=job(s.activeJobId,owner);if(j?.status==='queued')await runJob(j.id,owner);else if(j)await refreshJob(j.id,owner);readDepthClone(owner,id);}}
export function restoreDepthJob(owner:string,id:string,revision:number,jobId:string){readDepthClone(owner,id);return transaction(()=>{const s=required(owner,id),j=job(jobId,owner),snapshot=j?.input.depthSnapshot;if(s.revision!==revision||s.activeJobId||preparing(s))throw Error('请先等待原任务或保存当前内容');if(!s.history.includes(jobId)||!snapshot)throw Error('原任务来源快照不存在');s.sourceAssetId=snapshot.source.assetId;s.sourceSha256=snapshot.source.sha256;s.sourceSnapshot=snapshot.source;s.references=snapshot.references.map(r=>({id:r.id,slot:r.slot}));s.config=structuredClone(snapshot.config);s.preparation={id:crypto.randomUUID(),status:'succeeded',sourceAssetId:s.sourceAssetId,sourceSha256:s.sourceSha256,targetDuration:snapshot.prepared.range.end,result:snapshot.prepared,startedAt:Date.now()};s.error=undefined;s.revision++;return save(s);});}
export async function saveDepthResult(owner:string,id:string,jobId:string){const s=required(owner,id);if(!s.history.includes(jobId))throw Error('此结果不属于工作区');await retrySave(jobId,owner);return readDepthClone(owner,id);}
export function favoriteDepthJob(owner:string,id:string,jobId:string){return transaction(()=>{const s=required(owner,id);if(!s.history.includes(jobId))throw Error('任务不属于工作区');s.favoriteJobIds=s.favoriteJobIds.includes(jobId)?s.favoriteJobIds.filter(v=>v!==jobId):[...s.favoriteJobIds,jobId];return save(s);});}
