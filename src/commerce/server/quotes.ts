import {withVerifiedSourceSeconds} from './video-source-billing';
import {checkVideoQuoteFunding} from './video-quote-funding';
import {inVideoWorkspace} from './workspace-video-placement';
import {videoCatalogForNewQuote} from './video-funding-health';
import {inputVideoRateFactor,memberModelTitle} from '../shared/video-picker-catalog';
import {audioOnlyReferenceIssue,directVideoPrompt} from '../shared/direct-video-brief';
import {assertVideoMaterialContract} from './video-material-contract';
import {assertChatReferenceUse} from '../shared/chat-materials';
import {commerceUnitRate} from './main-site-model-pricing';
import {validateVideoReferenceDimensions} from './video-reference-dimensions';
import {assertWorkspaceImageQuality} from '../shared/detail-image-quality';
import {assertCommerceWorkflowEntry,fixedAssistBinding,fixedAssistModel,matchesFixedWorkflowRequest} from './fixed-assist-model';
import crypto from 'node:crypto';
import { stableJson, currentPublishedCommerceConfiguration, primePublishedCommerceConfiguration, assertPublishedCommercePaidJobsReady } from './configuration-platform';
import { resolveOperation } from './operation-routing';
import { originalImageSelection } from '../shared/image-revision-state';
import { models, selectedModel, type Kind } from './models';
import { billingQuantity, directorQuoteCashHold, directorCreditHold, fixedQuoteUnit, quoteCost, quotePrice } from './billing';
import {capacityScope,memberJobCapacity,reconciliationCapacityMessage} from './job-capacity';
import { get } from './store';
import {freezeCheckout,previousCheckout,readCheckoutRequest,saveCheckout,verifyCheckout,type CheckoutRequest,type CheckoutSeal} from './checkout-receipt';
import { createJob, job, preflightVideoPrompt, type Job, type JobInput } from './jobs';
import { findDirectorCard } from './director-catalog';
import { directorModelReadiness } from './director-model-readiness';
import { readAsset } from './assets';
import type { CommercePromptPackageIdentity, CommerceQuoteSnapshot } from '../shared/configuration-types';
import { requireCommerceModelAcceptance } from './model-acceptance';
import {validateImageInput,validateImageOutputSettings} from '../image-input-contract';
import {preflightProviderReference} from './media-reference';
import {assertRollingTailFrameCapacity} from './video-reference-capabilities';
import {assertCuratedUserSelection} from './curated-channel-selection';
import {assertCuratedMainCatalogExecutionReady,classifyCommerceCuratedModel,isCuratedConfigurationSelectable,usesCuratedMainCatalogDirectExecution} from './commerce-curated-model-profiles';
import {DEPTH_PURPOSE} from './depth-video-clone-schema';
import {assertCommerceVideoAudioSetting,assertCommerceVideoResolution,COMMERCE_REFERENCE_MAX_DURATION,COMMERCE_VIDEO_MAX_TOTAL_DURATION,resolveCommerceVideoDurationPlan} from '../shared/video-generation-capabilities';
import {assertFrozenPrequoteSelection,assertStandardVideoModelReady,selectPrequoteModel,usesStandardVideoModelCatalog,type PrequoteModelSelectionSnapshot} from './prequote-model-selection';
import {filterModelsByVisibility} from './model-visibility';
import {resolveOperationPrompt} from './prompts';
import {resolveRole,roleSystemPrompt} from './commerce-roles';
import {resolveCommercePromptPackageIdentity,sameCommercePromptPackageIdentity} from './prompt-package-identity';
import { verifyAssistApplication } from './prompt-assist-claim';
import {createVideoTokenQuote,type VideoTokenQuoteSnapshot} from '@/lib/video-token-billing';
import type {VideoTokenBillingRequest} from '@/lib/video-model-capabilities';
import type {Model} from './models';

type QuoteInput = Omit<JobInput, 'requestId'> & { tokenBilling?: VideoTokenBillingRequest };
export type StoredQuote = CommerceQuoteSnapshot & { inputVideoPriceFactor?:number;checkout?:CheckoutSeal;confirmedAt?:number;jobFingerprint?:string;closedReason?:'revised'|'withdrawn';input: QuoteInput; taskRequestId?: string; routeVersion?: number; promptVersionId?: string; promptPackage:CommercePromptPackageIdentity; modelSelection: PrequoteModelSelectionSnapshot; tokenCheckout?:VideoTokenQuoteSnapshot; directorPricing?:Model['directorPricing'] };

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const INPUT_KEYS = new Set([
  'kind', 'modelId', 'prompt', 'skillId', 'aspectRatio', 'resolution', 'format', 'duration', 'references',
  'imageReferenceDocument', 'imageRevisionQuoteId', 'conversationId', 'purpose', 'director', 'spokenLanguage',
  'scriptDuration', 'parentJobId', 'regenerationOf', 'requestedAspectRatio', 'imageQuality', 'promptOrigin', 'assistQuoteId',
  'creativeEvidenceId', 'assistApplicationId', 'directorTurn', 'directorApplicationId', 'generateAudio',
  'detailQuoteId', 'detailRunId', 'detailRowId', 'depthQuoteId', 'depthSnapshot', 'configuredFields', 'tokenBilling',
]);

function parseInput(raw: unknown): QuoteInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('报价参数无效');
  const source = raw as Record<string, unknown>;
  const forbidden = ['requestId', 'rollingChild', 'rollingPlan', 'rollingParentJobId', 'rollingSegmentIndex', 'sourceBillingSeconds', 'outputBillingSeconds', 'inputVideoPriceFactor', 'cost', 'price', 'amount', 'profit'];
  if (forbidden.some((key) => key in source)) throw Error('报价包含客户端无权指定的字段');
  const unknown = Object.keys(source).filter((key) => !INPUT_KEYS.has(key));
  if (unknown.length) throw Error(`报价包含不支持的字段：${unknown.slice(0, 3).join('、')}`);
  if (!['agent', 'image', 'video'].includes(String(source.kind)) || typeof source.prompt !== 'string') throw Error('报价参数无效');
  if (source.tokenBilling !== undefined) {
    const consent = source.tokenBilling as Partial<VideoTokenBillingRequest>;
    if (source.kind !== 'video' || !consent || typeof consent !== 'object' || Array.isArray(consent)
      || Object.keys(consent).some(key => key!=='maxChargeYuan'&&key!=='priceVersion')
      || typeof consent.maxChargeYuan !== 'number' || typeof consent.priceVersion !== 'string') throw Error('视频扣款上限无效');
  }
  return structuredClone(source) as QuoteInput;
}

function tokenCheckoutFor(input: QuoteInput, model: Model, route: ReturnType<typeof resolveOperation>, hasReferenceVideo: boolean) {
  if (model.billingUnit !== 'token' || model.directorPricing) {
    if (input.tokenBilling) throw Error('模型计费方式已变化，请重新报价');
    return undefined;
  }
  if (input.kind !== 'video' || route.id !== 'video.generate' || input.rollingPlan || model.source !== 'main' || !model.tokenRates) {
    throw Error('该次视频任务不支持按实际用量结算，请重新选择设置');
  }
  if (!input.tokenBilling) throw Error('请先填写本次视频的最高扣款金额');
  try {
    return createVideoTokenQuote({api_protocol_config:model.tokenRates}, {
      resolution:String(input.resolution||'').toLowerCase(), hasReferenceVideo,
      maxChargeYuan:input.tokenBilling.maxChargeYuan, priceVersion:input.tokenBilling.priceVersion,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'VIDEO_TOKEN_PRICE_VERSION_CHANGED') throw Error('视频单价已变化，请刷新模型后重新报价');
    throw Error('视频费用确认失败，请核对扣款上限和视频设置');
  }
}

function fingerprint(input: QuoteInput): string {
  return crypto.createHash('sha256').update(stableJson(input)).digest('hex');
}

function withValidatedVideoPlan(input: QuoteInput, capabilities: Record<string, unknown>): QuoteInput {
  if (input.kind !== 'video') return input;
  const depth = input.purpose === DEPTH_PURPOSE;
  const plan = resolveCommerceVideoDurationPlan(capabilities, input.duration, { minimum: depth ? 4 : 1, maximum: depth?COMMERCE_REFERENCE_MAX_DURATION:COMMERCE_VIDEO_MAX_TOTAL_DURATION, allowRolling: !depth });
  assertCommerceVideoAudioSetting(capabilities, input.generateAudio);
  assertCommerceVideoResolution(capabilities, input.resolution);
  const ratios=capabilities.aspectRatios;
  if(Array.isArray(ratios)&&ratios.length&&!ratios.includes(input.aspectRatio))throw Error('模型不支持该画幅');
  return plan.native ? input : { ...input, rollingPlan: { segments: plan.segments } };
}

async function publicQuote(quote: StoredQuote, options: { skipHold?: boolean } = {}) {
  let submissionHold: string | undefined;
  if (!quote.jobId && !options.skipHold) {
    if (memberJobCapacity(quote.owner,capacityScope(quote.operationId)).requiresReconciliation) submissionHold=reconciliationCapacityMessage;
    else if (quote.directorPricing) submissionHold=await directorCreditHold(quote.owner,quote.directorPricing);
    else if (quote.input.directorTurn) submissionHold=await directorQuoteCashHold(quote.owner,quote.payableTotal);
  }
  return {
    id: quote.id,
    schema: quote.schema,
    submissionHold,
    operationId: quote.operationId,
    inputFingerprint: quote.inputFingerprint,
    ...(quote.checkout?.request?{checkout:quote.checkout.request}:{}),
    model: { ...(quote.input.kind==='video'?{id:quote.modelId}:{}), displayName: memberModelTitle(quote.modelDisplayName) },
    billingUnit: quote.billingUnit,
    ...(quote.directorPricing?{textTokenBilling:true,settlement:'main-site-credits'}:{}),
    ...(quote.tokenCheckout ? {maxChargeYuan:quote.tokenCheckout.maxChargeYuan,priceVersion:quote.tokenCheckout.priceVersion} : {}),
    ...(quote.input.kind==='video'&&quote.input.rollingPlan?{videoSegments:quote.input.rollingPlan.segments}:{}),
    ...(quote.input.sourceBillingSeconds?{sourceBillingSeconds:quote.input.sourceBillingSeconds,outputBillingSeconds:quote.input.duration,
      ...(quote.inputVideoPriceFactor?{inputVideoPriceFactor:quote.inputVideoPriceFactor}:{})}:{}),
    quantity: quote.quantity,
    unitPrice: quote.unitPrice,
    payableTotal: quote.payableTotal,
    currency: quote.currency,
    releaseVersion: quote.releaseVersion,
    releaseId: quote.releaseId,
    manifestSha256: quote.manifestSha256,
    promptPackage: quote.promptPackage,
    expiresAt: quote.expiresAt,
    status: quote.status,
    jobId: quote.jobId,
    modelSelection: {
      fallbackUsed: quote.modelSelection.fallbackUsed,
      reason: quote.modelSelection.reason,
      candidateOrder: quote.modelSelection.candidates.map((candidate, index) => ({
        ...(quote.input.kind==='video'?{id:candidate.modelId||candidate.configuredId}:{}),
        displayName: candidate.displayName,
        selected: index === quote.modelSelection.selectedIndex,
        ready: candidate.ready,
        reason: candidate.reason,
      })),
    },
  };
}

export async function createCommerceQuote(owner: string, raw: unknown, internal: { taskRequestId?: string; checkout?: CheckoutRequest } = {}, options: { persist?: boolean } = {}) {
  const persist = options.persist !== false;
  let input = parseInput(raw);
  const checkout=persist&&internal.checkout?readCheckoutRequest(internal.checkout):undefined;
  const prior=previousCheckout(owner,input.kind,checkout);
  verifyAssistApplication(owner, input);
  const sharedConfigurationRequired=process.env.SHARED_CONFIGURATION_ENABLED === '1';
  await primePublishedCommerceConfiguration({ required: sharedConfigurationRequired });
  if(sharedConfigurationRequired)assertPublishedCommercePaidJobsReady();
  const revisionModelId = originalImageSelection(owner, input, internal.taskRequestId, job);
  const route = resolveOperation(internal.taskRequestId ? { ...input, modelId: revisionModelId } : input);
  assertCommerceWorkflowEntry(route.id,input,internal.taskRequestId);
  const fixedAssist=!!currentPublishedCommerceConfiguration()&&fixedAssistBinding(route,currentPublishedCommerceConfiguration()?.cards);
  if(fixedAssist&&!matchesFixedWorkflowRequest(route.id,input,internal.taskRequestId))throw Error('请从素材分析、参考视频项目或编导会话中报价');
  const catalogDirect=!fixedAssist&&usesCuratedMainCatalogDirectExecution(input.kind);
  const standardVideoSelection=route.selection==='user-selection'&&usesStandardVideoModelCatalog(route);
  const referenceAssets=(input.references||[]).map((ref)=>{const asset=readAsset(ref.id,owner);if(!asset)throw Error('报价引用的素材不存在或不属于当前账号');return asset;});
  const director=route.id.startsWith('director.')&&input.purpose==='director'&&!!input.directorTurn?.outputProtocol;
  const liveModels=await models(input.kind as Kind,director);
  const lane=standardVideoSelection?'generation':route.id===DEPTH_PURPOSE&&route.selection==='user-selection'?'remix':null;
  const scopedModels=lane&&!internal.taskRequestId&&!input.parentJobId?liveModels.filter(m=>inVideoWorkspace(m,lane)):liveModels;
  const catalog=input.kind==='video'?videoCatalogForNewQuote(owner,scopedModels):liveModels;
  const selected=selectPrequoteModel(route,standardVideoSelection?filterModelsByVisibility('video',catalog):catalog,{
    requireCuratedMainCatalog:catalogDirect,
    requireStandardVideoCatalog:standardVideoSelection,
    allowDirectorToken:director,
    allowVideoToken:route.id==='video.generate'&&!!input.tokenBilling,
    requireImageParsing:input.kind==='agent'&&referenceAssets.some((asset)=>asset.type.startsWith('image/')||asset.type.startsWith('video/')),
  });
  const model=selected.model;
  if(director){
    const readiness=directorModelReadiness(model);
    if(!readiness.ready)throw Error(readiness.reason);
  }
  assertChatReferenceUse(input,referenceAssets,route.id);
  assertWorkspaceImageQuality(input.kind,input.imageQuality,model.source==='main'?model.capabilities:{});
  if(fixedAssist&&!fixedAssistModel(model))throw Error('分析模型身份与已发布绑定不一致');
  if(!fixedAssist&&(input.kind==='agent'||input.kind==='image')&&(!classifyCommerceCuratedModel(model)||!isCuratedConfigurationSelectable(input.kind,model.id,model)))throw Error('所选模型未通过带货 Agent 白名单身份核对');
  if(catalogDirect)assertCuratedMainCatalogExecutionReady(model);
  if(catalogDirect&&route.selection==='user-selection')assertCuratedUserSelection(model);
  input = { ...input, modelId: model.id };
  if (!model.configHash) throw Error('模型配置哈希缺失，已停止报价');
  input = withValidatedVideoPlan(input, model.capabilities);
  if(route.id==='video.generate'&&input.kind==='video'&&!input.directorApplicationId&&!input.assistApplicationId&&!input.parentJobId&&!internal.taskRequestId){
    const audioIssue=audioOnlyReferenceIssue(input.prompt,referenceAssets);
    if(audioIssue)throw Error(audioIssue);
  }
  // A direct product-only request can only use references resolved for this owner.
  // Never fill in a blank prompt for a signed script or another workflow.
  if(route.id==='video.generate'&&input.kind==='video'&&!input.prompt.trim()){
    if(input.directorApplicationId||input.assistApplicationId||input.parentJobId||internal.taskRequestId)
      throw Error('请重新核对已应用的脚本');
    const prompt=directVideoPrompt({prompt:'',duration:Number(input.duration),generateAudio:input.generateAudio!==false,
      references:referenceAssets.map((asset,index)=>({type:asset.type,slot:input.references?.[index]?.slot||'reference'}))});
    if(!prompt)throw Error('请添加商品图或填写视频创作要求');
    input={...input,prompt};
  }
  if(input.kind==='image'){
    validateImageInput(input,referenceAssets,model.capabilities);
    validateImageOutputSettings(model.capabilities,input.aspectRatio,input.resolution);
  }
  if(input.kind==='video'){assertVideoMaterialContract(model,route.id,referenceAssets,input.references);await validateVideoReferenceDimensions(model,referenceAssets);if(input.rollingPlan)assertRollingTailFrameCapacity(model.capabilities,referenceAssets,input.references);
    input=await withVerifiedSourceSeconds(input,model,referenceAssets);
    if(persist)for(const asset of [...new Map(referenceAssets.map(value=>[value.id,value])).values()])await preflightProviderReference(asset);}
  const published = currentPublishedCommerceConfiguration();
  if (published && !catalogDirect && !standardVideoSelection) await requireCommerceModelAcceptance(model);
  const tokenCheckout=tokenCheckoutFor(input,model,route,referenceAssets.some(asset=>asset.type.startsWith('video/')));
  const directorPricing=model.directorPricing;
  const measured=!!(directorPricing||tokenCheckout);
  const quantity = measured ? 0 : billingQuantity(input, model);
  const totalCost = measured ? 0 : quoteCost(input, model);
  if (persist && input.kind === 'video') await checkVideoQuoteFunding(model, totalCost);
  const payable = directorPricing ? 0 : tokenCheckout?.maxChargeYuan ?? quotePrice(input, model);
  if (!tokenCheckout && payable < totalCost) throw Error('模型售价低于成本，已停止报价');
  if (!directorPricing && payable === 0 && model.capabilities.explicitlyFree !== true) throw Error('0 元模型未显式标记免费，已停止报价');
  const unitCost = directorPricing ? 0 : tokenCheckout?.costYuanPerMillionTokens ?? commerceUnitRate(input,model,'cost');
  const unitPrice = directorPricing ? 0 : tokenCheckout?.saleYuanPerMillionTokens ?? commerceUnitRate(input,model,'sale');
  const cardKey = input.purpose === 'director' ? findDirectorCard(input.director || '')?.key : undefined;
  const card = cardKey ? published?.cards.find((item) => item.stableKey === cardKey) : undefined;
  const publishedRoute = published?.routes.find((item) => item.operationId === route.id);
  const {prompt, publishedPrompt} = resolveOperationPrompt(route.promptId, card?.promptVersionId, published);
  const videoPromptUsage=route.id==='video.generate'&&input.kind==='video'
    ?preflightVideoPrompt(owner,{...input,requestId:internal.taskRequestId||''},model,referenceAssets,()=>({
      systemPrompt:roleSystemPrompt(prompt.content,input,resolveRole(route.id,input,published?.prompts)),
      knowledge:published?.knowledge.filter(item=>item.enabled&&!item.applicableCardKeys.length)||[],
    })):undefined;
  const promptPackage=resolveCommercePromptPackageIdentity(input,{role:resolveRole(route.id,input,published?.prompts),prompt,promptVersionId:publishedPrompt?.id,authority:published?'published-release':catalogDirect?'curated-main-catalog':'legacy-local'});
  const now = Date.now();
  const quote: StoredQuote = {
    schema: 'commerce-quote/v1', id: crypto.randomUUID(), owner, operationId: route.id,
    ...(internal.taskRequestId ? { taskRequestId: internal.taskRequestId } : {}),
    ...(card ? { cardVersionId: card.id } : {}), input, inputFingerprint: fingerprint(input),
    modelId: model.id, modelDisplayName: memberModelTitle(model.displayName,model.modelName), modelConfigHash: model.configHash,
    modelSelection:selected.snapshot,
    ...(input.sourceBillingSeconds&&model.capabilities.happyWanReference===true?{inputVideoPriceFactor:inputVideoRateFactor(model.capabilities)}:{}),
    ...(directorPricing?{directorPricing}:{}),
    billingUnit: measured ? 'token' : fixedQuoteUnit(model), quantity, unitCost, estimatedTotalCost: totalCost, unitPrice,
    ...(tokenCheckout?{tokenCheckout}:{}),
    payableTotal: payable, profitAmount: tokenCheckout ? 0 : Math.round((payable - totalCost) * 10000) / 10000,
    profitRate: totalCost > 0 ? Math.round(((payable - totalCost) / totalCost) * 1000000) / 10000 : null,
    currency: 'CNY', ...(published ? { releaseId: published.releaseId, releaseVersion: published.releaseVersion, manifestSha256: published.manifestSha256 } : {}),
    ...(publishedRoute ? { routeVersion: publishedRoute.version } : {}), ...(publishedPrompt ? { promptVersionId: publishedPrompt.id } : {}), promptPackage,
    createdAt: now, expiresAt: now + 10 * 60_000, status: 'quoted',
  };
  verifyAssistApplication(owner, input);
  if(persist){
    freezeCheckout(quote,{version:1,routeRevision:route.revision,request:checkout,
      materials:referenceAssets.map((asset,index)=>({id:asset.id,type:asset.type,size:asset.size,sha256:asset.sha256,
        slot:input.references?.[index]?.slot||'reference',instanceId:input.references?.[index]?.instanceId}))});
    saveCheckout(quote,prior);
  }
  const result=await publicQuote(quote, { skipHold: !persist });
  return videoPromptUsage?{...result,videoPromptUsage}:result;
}

export async function createCommerceJobQuote(owner:string,input:Omit<JobInput,'modelId'>&{modelId?:string}){
  if(!UUID.test(input.requestId))throw Error('内部任务请求号无效');
  const {requestId,...quotedInput}=input;
  return createCommerceQuote(owner,quotedInput,{taskRequestId:requestId});
}

function assertSnapshotCurrent(quote: StoredQuote, input: QuoteInput, route: ReturnType<typeof resolveOperation>, model: Awaited<ReturnType<typeof selectedModel>>) {
  const published = currentPublishedCommerceConfiguration();
  if (quote.releaseId && (!published || published.releaseId !== quote.releaseId || published.releaseVersion !== quote.releaseVersion || published.manifestSha256 !== quote.manifestSha256)) throw Error('报价对应的配置版本已经变化，请重新报价');
  assertFrozenPrequoteSelection(quote.modelSelection,route,model);
  const catalogDirect = usesCuratedMainCatalogDirectExecution(input.kind);
  const cardKey = input.purpose === 'director' ? findDirectorCard(input.director || '')?.key : undefined;
  const card = cardKey ? published?.cards.find(item => item.stableKey === cardKey) : undefined;
  const {prompt: currentPrompt, publishedPrompt} = resolveOperationPrompt(route.promptId, card?.promptVersionId, published);
  const currentPackage = resolveCommercePromptPackageIdentity(input, {role:resolveRole(route.id,input,published?.prompts),prompt: currentPrompt, promptVersionId: publishedPrompt?.id, authority: publishedPrompt ? 'published-release' : catalogDirect ? 'curated-main-catalog' : 'legacy-local'});
  if(!sameCommercePromptPackageIdentity(quote.promptPackage,currentPackage))throw Error('报价对应的提示词或技能版本已经变化，请重新报价');
  if (route.id !== quote.operationId || model.id !== quote.modelId || model.configHash !== quote.modelConfigHash) throw Error('报价对应的模型路由已经变化，请重新报价');
  if(quote.directorPricing||model.directorPricing){
    if(!quote.directorPricing||!model.directorPricing||quote.billingUnit!=='token'||quote.tokenCheckout||!input.directorTurn?.outputProtocol||!route.id.startsWith('director.')||
      stableJson(quote.directorPricing)!==stableJson(model.directorPricing))throw Error('编导模型或积分费率已变化，请重新报价');
  } else if (quote.tokenCheckout) {
    const assets=(input.references||[]).map(ref=>readAsset(ref.id,quote.owner));
    if (assets.some(asset=>!asset)) throw Error('报价引用素材已变化，请重新报价');
    const currentToken=tokenCheckoutFor(input,model,route,assets.some(asset=>asset?.type.startsWith('video/')));
    if (!currentToken||stableJson(currentToken)!==stableJson(quote.tokenCheckout)) throw Error('报价对应的模型价格已经变化，请重新报价');
  } else if (fixedQuoteUnit(model)!==quote.billingUnit || commerceUnitRate(input,model,'sale')!==quote.unitPrice ||
    commerceUnitRate(input,model,'cost')!==quote.unitCost || billingQuantity(input, model) !== quote.quantity || quoteCost(input, model) !== quote.estimatedTotalCost || quotePrice(input, model) !== quote.payableTotal) throw Error('报价对应的模型价格已经变化，请重新报价');
}

export async function confirmCommerceQuote(owner: string, raw: { quoteId?: unknown; clientRequestId?: unknown; inputFingerprint?: unknown }): Promise<Job> {
  const quoteId = String(raw.quoteId || '');
  const clientRequestId = String(raw.clientRequestId || '');
  const suppliedFingerprint = String(raw.inputFingerprint || '');
  if (!UUID.test(quoteId) || !UUID.test(clientRequestId)) throw Error('报价或客户端请求号无效');
  const quote = get<StoredQuote>('commerce-quotes', quoteId, owner);
  if (!quote) throw Error('报价不存在或不属于当前账号');
  if (quote.inputFingerprint !== suppliedFingerprint) throw Error('报价输入指纹不一致');
  if (quote.jobId) {
    if (quote.clientRequestId !== clientRequestId) throw Error('该报价已由另一客户端请求确认');
    const previous = job(quote.jobId, owner);
    if (!previous) throw Error('原报价已确认但任务记录待对账');
    if(previous.configurationSnapshot?.quoteId!==quote.id||previous.configurationSnapshot.inputFingerprint!==quote.inputFingerprint||previous.configurationSnapshot.clientRequestId!==clientRequestId||stableJson(previous.configurationSnapshot.modelSelection)!==stableJson(quote.modelSelection))throw Error('原报价任务缺少完整的报价或模型选择快照');
    return previous;
  }
  if (quote.status!=='quoted'||quote.expiresAt<=Date.now()) throw Error('报价已过期或已被新版本替代，请重新报价');

  const sharedConfigurationRequired=process.env.SHARED_CONFIGURATION_ENABLED === '1';
  await primePublishedCommerceConfiguration({ force: Boolean(quote.releaseId), required: sharedConfigurationRequired });
  if(sharedConfigurationRequired)assertPublishedCommercePaidJobsReady();
  if(!quote.modelSelection)throw Error('报价缺少服务端模型选择快照，请重新报价');
  if(!quote.promptPackage)throw Error('报价缺少提示词技能版本快照，请重新报价');
  const route = resolveOperation({...quote.input,modelId:quote.modelSelection.selectionSource==='user-selection'?quote.modelSelection.selectedConfiguredId:undefined});
  assertCommerceWorkflowEntry(route.id,quote.input,quote.taskRequestId);
  const fixedAssist=!!quote.releaseId&&matchesFixedWorkflowRequest(route.id,quote.input,quote.taskRequestId)&&fixedAssistBinding(route,currentPublishedCommerceConfiguration()?.cards);
  const catalogDirect=!fixedAssist&&usesCuratedMainCatalogDirectExecution(quote.input.kind);
  const model = await selectedModel(quote.input.kind, quote.modelId,!!quote.directorPricing);
  if(route.selection==='user-selection'&&usesStandardVideoModelCatalog(route))assertStandardVideoModelReady(model);
  if(fixedAssist){if(!fixedAssistModel(model))throw Error('分析模型身份已经变化，请重新报价');await requireCommerceModelAcceptance(model);}
  if(catalogDirect)assertCuratedMainCatalogExecutionReady(model);
  if(catalogDirect&&route.selection==='user-selection')assertCuratedUserSelection(model);
  assertSnapshotCurrent(quote, quote.input, route, model);
  await verifyCheckout(quote,clientRequestId,route.revision);
  const {tokenBilling:_confirmedTokenConsent,...jobInput}=quote.input;
  const value = await createJob(owner, { ...jobInput, requestId: quote.taskRequestId || quote.id },undefined,{quotedModelSelection:{quoteId:quote.id,operationId:quote.operationId,routeRevision:route.revision,modelId:quote.modelId,modelConfigHash:quote.modelConfigHash,snapshot:quote.modelSelection},quotedPromptPackage:quote.promptPackage,quoteBinding:{quoteId:quote.id,inputFingerprint:quote.inputFingerprint,clientRequestId,tokenCheckout:quote.tokenCheckout}});
  return value;
}

export function readCommerceQuote(owner: string, id: string) {
  const value = get<StoredQuote>('commerce-quotes', id, owner);
  return value ? publicQuote(value) : null;
}
