import {inVideoWorkspace,rankInVideoWorkspace} from '../../../../commerce/server/workspace-video-placement';
import {videoDirectoryFunding} from '../../../../commerce/server/video-quote-funding';
import {videoFundingHealth,videoFundingMessage} from '../../../../commerce/server/video-funding-health';
import {compareVideoChannels,comparableVideoCost,videoInputBillingIssue} from '../../../../commerce/server/video-channel-policy';
import {supportsProductImage,commerceProductInputIssue,rollingTailFrameIssue,videoReferenceIssue} from '../../../../commerce/server/video-reference-capabilities';
import {commerceUnitRate} from '../../../../commerce/server/main-site-model-pricing';
import {memberModelTitle,memberVideoBillingText,inputVideoRateFactor,yuanRate,videoPickerProfile,videoPickerProfiles} from '../../../../commerce/shared/video-picker-catalog';
import {operationFor} from '../../../../commerce/server/operation-routing';
import {IMAGE_INPUT_CONTRACTS} from '../../../../commerce/image-input-contract';
import {directorCatalog} from '../../../../commerce/server/director-catalog';
import {agentPreferenceModelRank} from '@/features/commerce-studio/agent-preferences';
import {getVideoTokenPublicPricing} from '@/lib/video-token-billing';
import {fixedAssistBinding,fixedAssistModel} from '../../../../commerce/server/fixed-assist-model';
import {commerceVideoBillingIssue,depthPoolModelIssue,modelsInRouteOrder,priceReadiness,standardVideoModelReadiness,usesStandardVideoModelCatalog} from '../../../../commerce/server/prequote-model-selection';
import {requireIdentity} from '../../../../commerce/server/auth';
import {authorizeCurrentCommerceIdentity} from '../../../../commerce/server/main-account-access';
import {workspaceOwnerKey} from '../../../../commerce/components/commerce-agent/workspace-storage';
import {modelMatchesIdentifier,modelDirectory,type Kind,type Model} from '../../../../commerce/server/models';
import {filterModelsByVisibility} from '../../../../commerce/server/model-visibility';
import {get} from '../../../../commerce/server/store';
import {commerceConfigurationStatus,currentCommerceModelConfiguration,primePublishedCommerceConfiguration} from '../../../../commerce/server/configuration-platform';
import {commerceDepthCloneAcceptanceIssues,commerceModelAcceptanceIndex,commerceModelAcceptanceKey,type CommerceModelAcceptanceEvidence} from '../../../../commerce/server/model-acceptance';
import {json,errorResponse} from '../../../../commerce/server/http';
import {DEPTH_MODEL_CAPABILITY_REQUIREMENTS,DEPTH_PURPOSE,depthModelDurationOptions} from '../../../../commerce/server/depth-video-clone-schema';
import {depthSourceSizeIssue} from '../../../../commerce/shared/depth-model-choice';
import {classifyDepthCloneModel,depthCloneProfilesForModels} from '../../../../commerce/server/depth-video-clone-model-profiles';
import {isCuratedConfigurationSelectable,classifyCommerceCuratedModel,commerceCuratedProfilesForModels,curatedMainCatalogExecutionReadiness,curatedModelPriority,curatedProfileForModel,independentCommerceChannels,usesCuratedMainCatalogDirectExecution} from '../../../../commerce/server/commerce-curated-model-profiles';
import {COMMERCE_VIDEO_MAX_TOTAL_DURATION,commerceVideoNativeDurationOptions,resolveCommerceVideoDurationPlan} from '../../../../commerce/shared/video-generation-capabilities';

export const runtime='nodejs';export const dynamic='force-dynamic';
/** 模式×能力前置过滤 + 档位排序（对标model-routes档位体系本地实现）：
 * 查询参数 referenceImages/duration/aspectRatio/resolution →
 * 每模型标注 modeCompatible 与不兼容原因；tier=高端(2)/中端(1)/轻量(0)；
 * 已发布视频路由按后台主选与候补顺序推荐，其他目录按能力与档位推荐。 */
const TIER_PATTERNS:Record<string,Array<{re:RegExp;tier:number;label:string}>>={
  video:[
    {re:/seedance.?2\.5|doubao-seedance-2-5/i,tier:2,label:'高端'},
    {re:/seedance.?2\.0(?!.*(fast|mini))|doubao-seedance-2-0-260128(?!-fast)/i,tier:2,label:'高端'},
    {re:/omni_flash|omni(?!_video_edit)/i,tier:2,label:'高端'},
    {re:/veo_?3/i,tier:2,label:'高端'},
    {re:/seedance.*(fast)|2-0-fast/i,tier:1,label:'中端'},
    {re:/video-2\.0-pro|wan3\.0-video-prime/i,tier:2,label:'高端'},
    {re:/wan3\.0-video(?!-prime)|video-2\.0-fast|lightx2v/i,tier:1,label:'中端'},
    {re:/mini|480p/i,tier:0,label:'轻量'},
    {re:/grok|h3/i,tier:1,label:'中端'},
  ],
  image:[
    {re:/gpt-image-2\.5-sunburst/i,tier:2,label:'高端'},
    {re:/gpt-image-2\.5-flare/i,tier:2,label:'高端'},
    {re:/nano-banana-pro|seedream-5|gpt-image-2/i,tier:2,label:'高端'},
    {re:/gemini-3/i,tier:1,label:'中端'},
    {re:/glm-image|qwen-image/i,tier:0,label:'轻量'},
  ],
  agent:[],
};
function tierOf(kind:string,name:string,ModelId:string):number{
  const list=TIER_PATTERNS[kind]||[];
  for(const p of list)if(p.re.test(name)||p.re.test(ModelId))return p.tier;
  return 1;
}
// The canvas loads a directory before nodes have inputs. Keep each executable
// variant's own limits and public prices until the node can check its files.
function canvasVideoVariant(model:Model){
  const c=model.capabilities;
  if(model.billingUnit!=='output_second'||c.firstFrameInputOnly||c.requiresLastFrame||c.requiresFirstFrame)return null;
  try{
    const images=Math.max(Number(c.minReferenceImages||0),c.requiresImage?1:0);
    const audios=Number(c.minReferenceAudios||0),videos=Number(!!c.requiresSourceVideo);
    if(videoReferenceIssue(c,{images,audios,videos})||videoInputBillingIssue(model,videos)
      ||commerceProductInputIssue(c,false,Boolean(images+audios+videos)))return null;
    const tiers=Array.isArray(c.resolutionOptions)?c.resolutionOptions.map(String):[];
    const prices=(tiers.length?tiers:[undefined]).map(resolution=>{
      const input={kind:'video',resolution},sale=commerceUnitRate(input,model,'sale'),cost=commerceUnitRate(input,model,'cost');
      if(!Number.isFinite(sale)||!Number.isFinite(cost)||cost<0||sale<cost||sale===0&&c.explicitlyFree!==true)
        throw Error('该视频规格价格未就绪');
      return sale;
    });
    const low=Math.min(...prices),high=Math.max(...prices);
    const resolutions=tiers.filter(tier=>/^\d+(?:p|k)$/i.test(tier));
    const durations=commerceVideoNativeDurationOptions(c);
    if(!durations.length)return null;
    const detail=[resolutions.join('/'),durations.length===1?durations[0]+'秒':Math.min(...durations)+'–'+Math.max(...durations)+'秒',
      Number(c.maxReferenceImages)>0?'参考图≤'+Number(c.maxReferenceImages):'',
      c.supportsSourceVideoInput?'原片':'',c.supportsAudioInput?'音频≤'+Number(c.maxReferenceAudios||1):'',
      c.supportsGenerateAudioToggle?'声音可调':''].filter(Boolean).join(' · ');
    return {detail,resolutions,price:yuanRate(low)+(low===high?'':'–'+yuanRate(high))+'/秒'};
  }catch{return null;}
}

// The base price can be valid while a selected resolution cannot be quoted.
function videoTierPriced(model:Model,resolution?:string){
  if(model.billingUnit==='token'){
    const pricing=getVideoTokenPublicPricing({api_protocol_config:model.tokenRates});
    return !!pricing?.salePricesPerMillion[(resolution||'720p').toLowerCase()+':reference_video'];
  }
  try{
    const input={kind:'video',resolution},sale=commerceUnitRate(input,model,'sale'),cost=commerceUnitRate(input,model,'cost');
    return Number.isFinite(sale)&&Number.isFinite(cost)&&cost>=0&&sale>=cost&&(sale>0||model.capabilities.explicitlyFree===true);
  }catch{return false;}
}

export async function GET(request:Request){try{const user=requireIdentity(request);
  const q=new URL(request.url).searchParams;
  if(q.get('routePreview')==='1'){
    if(request.headers.get('x-commerce-owner-key')!==workspaceOwnerKey(user.id))return json({error:'账号已变化，请刷新后重试。'},403);
    try{await authorizeCurrentCommerceIdentity(user);}catch(error){return errorResponse(error);}
  }
  const kind=q.get('kind') as Kind|null;
  if(!kind||!['agent','image','video'].includes(kind))return json({models:[],error:'kind无效'},400);
  // The model directory is a read-only discovery surface. A missing published
  // Commerce release must stop paid generation, but must not make every
  // configured main-site model disappear from the selector.
  await primePublishedCommerceConfiguration({required:false});
  const operationId=q.get('operationId')||null;
  if(operationId?.startsWith('director.')&&!directorCatalog().some(card=>'director.'+card.key===operationId)){
    return json({models:[],error:'编导不存在'},404);
  }
  const published=currentCommerceModelConfiguration();
  const configurationStatus=commerceConfigurationStatus();
  const values=await modelDirectory(kind);
  const policy=operationId?published?.routes.find(route=>route.operationId===operationId&&route.modelKind===kind):undefined;
  const directVideoDirectory=usesStandardVideoModelCatalog({id:operationId,kind,userSelectable:policy?.userSelectable??!published});
  const fixedAssist=!!policy&&fixedAssistBinding({id:policy.operationId,kind:policy.modelKind,modelId:policy.primaryModelId,userSelectable:policy.userSelectable,fallbackModelIds:policy.fallbackModelIds},published?.cards);
  let acceptance=new Map<string,CommerceModelAcceptanceEvidence>();
  let acceptanceAvailable=!published;
  if(published&&((kind==='video'&&!directVideoDirectory)||fixedAssist)){
    try{acceptance=await commerceModelAcceptanceIndex();acceptanceAvailable=true;}
    catch{acceptanceAvailable=false;}
  }
  const depthClone=operationId===DEPTH_PURPOSE&&kind==='video';
  const lane=directVideoDirectory?'generation':depthClone&&policy?.userSelectable!==false?'remix':null;
  const workspaceValues=lane?values.filter(model=>inVideoWorkspace(model,lane)):values;
  const availableModels=fixedAssist?workspaceValues.filter(fixedAssistModel):filterModelsByVisibility(kind,workspaceValues);
  const depthCheckout=depthClone&&published?.paidJobsReady===true;
  const visible=kind==='video'?availableModels.filter(m=>!commerceVideoBillingIssue(m,depthCheckout)):availableModels;
  const billingIssue=kind==='video'&&availableModels.length&&!visible.length
    ?depthClone?'没有匹配的复刻模型，请调整视频设置。':'当前没有按输出秒计费的带货视频模型，请更换可用渠道。':'';
  const lockedIds=policy&&policy.userSelectable===false&&usesCuratedMainCatalogDirectExecution(kind)?[policy.primaryModelId,...policy.fallbackModelIds]:null;
  const lockedIssue=!fixedAssist&&lockedIds?.some(id=>!isCuratedConfigurationSelectable(kind,id,visible.find(model=>modelMatchesIdentifier(model,id))))?'此场景固定的模型尚未纳入带货可执行目录，请联系管理员调整绑定。':'';
  const releaseIssue=configurationStatus.enabled&&(!published||!published.paidJobsReady)?'当前发布版本尚未开放付费生成':'';
  const remixPicker=depthClone&&q.get('surface')==='remix';
  const sourceSize=remixPicker&&q.has('sourceWidth')&&q.has('sourceHeight')
    ?{width:Number(q.get('sourceWidth')),height:Number(q.get('sourceHeight'))}:undefined;
  const sourceSeconds=Number(q.get('sourceSeconds'))||80;
  const depthRequirements={...policy?.capabilityRequirements,...DEPTH_MODEL_CAPABILITY_REQUIREMENTS};
  const depthPoolEnabled=depthClone&&policy?.userSelectable===true&&published?.paidJobsReady===true;
  // A tool must be usable even before its first upload. For example, face fusion
  // needs two references, while general text-to-image legitimately needs none.
  const imageContract=kind==='image'?IMAGE_INPUT_CONTRACTS.find(item=>'image.'+item.skillId===operationId):undefined;
  const requiredImages=imageContract?.slots.reduce((sum,slot)=>sum+slot.min,0)??0;
  const needRefs=Math.max(requiredImages,Number(q.get('referenceImages'))||0)||(remixPicker?0:depthClone?1:null);
  const needSourceVideos=Number(q.get('sourceVideos'))||(depthClone?1:0);
  const needReferenceAudios=Number(q.get('referenceAudios'))||0;
  const needAudioToggle=q.get('generateAudioToggle')==='1'||depthClone;
  const duration=Number(q.get('duration'))||null;
  const aspectRatio=q.get('aspectRatio')||null;
  const resolution=(q.get('resolution')||'').toLowerCase()||null;
  const firstFrame=q.get('firstFrame')==='1',lastFrame=q.get('lastFrame')==='1';
  const bindings=new Map(visible.map(m=>[m.id,m]));
  const costs=new Map<string,number|null>();
  const fitsOtherSettings=new Set<string>();
  const fitsMaterials=new Set<string>();
  const annotated=visible.map(m=>{
    const c=m.capabilities||{};
    const reasons:string[]=[];
    const selectionReasons:string[]=[];
    const depthCloneProfileId=depthClone?classifyDepthCloneModel(m):null;
    const curatedProfileId=kind==='agent'||kind==='image'?classifyCommerceCuratedModel(m):null;
    const curatedExecution=directVideoDirectory?standardVideoModelReadiness(m):!fixedAssist&&usesCuratedMainCatalogDirectExecution(kind)?curatedMainCatalogExecutionReadiness(m):null;
    if(depthClone&&m.source==='main'){
      const issue=depthPoolModelIssue(m,depthRequirements);
      if(issue){reasons.push(issue);selectionReasons.push(issue);}
    }
    if(depthClone&&!depthCloneProfileId){
      const reason='模型未绑定已审核的源视频复刻方案';
      reasons.push(reason);selectionReasons.push(reason);
    }
    if(!fixedAssist&&(kind==='agent'||kind==='image')&&!curatedProfileId){const reason='不在带货 Agent 已审核模型白名单';reasons.push(reason);selectionReasons.push(reason);}
    if(curatedProfileId&&!curatedProfileForModel(m)?.configurationSelectable){const reason='该模型仅为待比测或待接入画像，暂不提供用户选择';reasons.push(reason);selectionReasons.push(reason);}
    // Execution readiness is separate from input compatibility. Keep a model
    // selectable for configuration when its source/reference capabilities fit,
    // while generationReady below continues to fail closed until the bridge is live.
    const durations=c.nativeDurations||c.durationOptions;
    let durationPlan:ReturnType<typeof resolveCommerceVideoDurationPlan>|null=null,durationIssue='';
    if(duration!==null)try{durationPlan=resolveCommerceVideoDurationPlan(c,duration,{minimum:depthClone?4:1,maximum:COMMERCE_VIDEO_MAX_TOTAL_DURATION,allowRolling:!depthClone});}catch(error){durationIssue=error instanceof Error?error.message:'不支持该时长';}
    const needsRolling=durationPlan?.native===false;
    if(directVideoDirectory){
      let issue='',rollingIssue='';
      try{
        issue=videoReferenceIssue(c,{images:needRefs||0,audios:needReferenceAudios,videos:needSourceVideos,firstFrame,lastFrame});
        if(!issue&&needsRolling)rollingIssue=rollingTailFrameIssue(c,needRefs||0,(needRefs||0)+needReferenceAudios+needSourceVideos,firstFrame||lastFrame);
      }
      catch{issue='当前模型参考素材数量配置不完整，请更换模型';}
      const inputBilling=videoInputBillingIssue(m,needSourceVideos);
      const tokenDurationIssue=m.billingUnit==='token'&&needsRolling?'该模型只支持单段生成，请缩短时长':'';
      for(const reason of [issue||commerceProductInputIssue(c,firstFrame,Boolean(needRefs||needSourceVideos||needReferenceAudios)),inputBilling,rollingIssue,tokenDurationIssue]){
        if(reason){reasons.push(reason);selectionReasons.push(reason);}
      }
      if(!issue&&!inputBilling&&!commerceProductInputIssue(c,firstFrame,Boolean(needRefs||needSourceVideos||needReferenceAudios)))fitsMaterials.add(m.id);
      costs.set(m.id,comparableVideoCost(m,resolution,duration,durationPlan?.segments.length??null));
    }
    if(!directVideoDirectory&&needRefs!==null){
      if(c.supportsImageInput!==true&&c.supportsReferenceInput!==true&&!(kind==='agent'&&c.imageParsing===true)){const reason='不支持人物、商品或环境替换图片';reasons.push(reason);selectionReasons.push(reason);}
      const max=Number(c.maxReferenceImages ?? 1);
      if(needRefs+(needsRolling?1:0)>max){const reason=needsRolling?`滚动生成需为尾帧预留1个位置，当前最多支持${max}张参考图`:`最多支持${max}张参考图`;reasons.push(reason);selectionReasons.push(reason);}
    }
    if(!directVideoDirectory&&needSourceVideos>0&&c.supportsSourceVideoInput!==true){const reason='不支持源视频复刻';reasons.push(reason);selectionReasons.push(reason);}
    if(!directVideoDirectory&&needReferenceAudios>0&&(c.supportsAudioInput!==true||needReferenceAudios>Number(c.maxReferenceAudios||0))){const reason='不支持当前声音参考';reasons.push(reason);selectionReasons.push(reason);}
    if(needAudioToggle&&c.supportsGenerateAudioToggle!==true){reasons.push('声音开关传输尚未验证');if(directVideoDirectory)selectionReasons.push('声音开关传输尚未验证');}
    if(remixPicker){
      // A replacement image, voice track and source share the channel's input limit.
      // Evaluate the whole set before offering either a model or recovery settings.
      let issue=depthSourceSizeIssue(depthCloneProfileId,sourceSize);
      try{
        issue=issue||videoReferenceIssue(c,{images:needRefs||0,audios:needReferenceAudios,videos:needSourceVideos})
          ||commerceProductInputIssue(c,false);
      }catch{issue='参考素材配置不完整';}
      const native=depthModelDurationOptions(c,sourceSeconds);
      if(!native.length)issue=issue||'没有匹配的复刻规格';
      if(issue){reasons.push(issue);selectionReasons.push(issue);}
      if(!reasons.length)fitsMaterials.add(m.id);
      if(duration!==null&&!native.includes(duration))durationIssue='请重新选择原片时长';
    }
    if(duration!==null&&durationIssue){const reason=durationIssue;reasons.push(reason);selectionReasons.push(reason);}
    if(aspectRatio&&Array.isArray(c.aspectRatios)&&c.aspectRatios.length&&!c.aspectRatios.includes(aspectRatio)){const reason=`不支持画幅${aspectRatio}`;reasons.push(reason);selectionReasons.push(reason);}
    if(selectionReasons.length===0)fitsOtherSettings.add(m.id);
    if(resolution&&Array.isArray(c.resolutionOptions)&&c.resolutionOptions.length&&!c.resolutionOptions.some((r:string)=>String(r).toLowerCase()===resolution)){const reason=`不支持${resolution}`;reasons.push(reason);selectionReasons.push(reason);}
    const tierUnpriced=kind==='video'&&(m.billingUnit==='output_second'||depthCheckout&&m.billingUnit==='token')&&!videoTierPriced(m,resolution||undefined);
    if(tierUnpriced){const reason='该分辨率价格未就绪，请更换规格或模型';reasons.push(reason);selectionReasons.push(reason);}
    const name=String(m.displayName||'')+' '+String(m.modelName||'')+' '+String(m.id||'');
    const tier=kind==='video'?tierOf('video',name,m.id):kind==='image'?tierOf('image',name,m.id):1;
    const tierLabel=kind==='video'?(tier===2?(/2\.5/.test(name)?'旗舰·NEW':'正式投放首选'):tier===0?'轻量':'中端')
      :kind==='image'?(tier===2?'高级版 VIP（更快更稳）':tier===0?'轻量':'高级版'):'标准';
    const acceptanceEvidence=acceptance.get(commerceModelAcceptanceKey(m.kind,m.id,m.configHash));
    const verified=curatedExecution?false:!configurationStatus.enabled||!!published&&Boolean(acceptanceEvidence);
    const depthAcceptanceIssues=depthClone&&published?commerceDepthCloneAcceptanceIssues(acceptanceEvidence):[];
    const pricing=priceReadiness(m,directVideoDirectory||depthClone);
    const tokenPricing=kind==='video'&&m.tokenRates?getVideoTokenPublicPricing({api_protocol_config:m.tokenRates}):undefined;
    const unavailable=lockedIssue||releaseIssue||(!pricing.ready?pricing.reason:'');
    const generationReady=!unavailable&&(curatedExecution?curatedExecution.ready:c.available!==false&&c.executionSupported!==false&&(!configurationStatus.enabled||!!published&&published.paidJobsReady&&acceptanceAvailable&&verified&&depthAcceptanceIssues.length===0));
    const readinessMessage=unavailable||(curatedExecution?curatedExecution.reason:c.available===false?'渠道当前不可用'
      :c.executionSupported===false?'主站执行桥接尚未接通'
      :configurationStatus.enabled&&!published?'带货配置尚未发布，当前模型仅供选择和配置'
      :!published?'可生成'
      :!published.paidJobsReady?'当前发布版本尚未开放付费生成'
      :!acceptanceAvailable?'生成验收状态暂时无法读取'
      :!verified?'当前配置生成验收中'
      :depthAcceptanceIssues.length?'源视频、替换图与参考声音链路尚未全部通过':'可生成');
    const configurationSelectable=fixedAssist||kind==='video'||Boolean(curatedProfileId&&curatedProfileForModel(m)?.configurationSelectable);
    const {commercePlacements:_placements,costPrice:_,secondRates:_secondRates,imageRates:_imageRates,tokenRates:_tokenRates,directorPricing:_directorPricing,billingUnit:__,configHash:___,verifiedAt:____,endpoint:_____,protocol:______,modelName:_______,internalModelId:________,provider:_________,enabled:__________,secret:___________,...safe}=m;
    const acceptancePending = depthClone && !unavailable && published?.paidJobsReady === true
      && acceptanceAvailable && (!verified || depthAcceptanceIssues.length > 0)
      && c.available !== false && c.executionSupported !== false;
    const displayResolution=resolution||m.secondRates?.defaultResolution||String(c.defaultResolution||'720p').toLowerCase();
    const tokenRate=tokenPricing?.salePricesPerMillion[displayResolution+':'+(needSourceVideos?'reference_video':'no_reference_video')];
    const inputVideoPriceFactor=kind==='video'&&needSourceVideos>0&&m.billingUnit==='output_second'?inputVideoRateFactor(c):undefined;
    let memberPrice='';
    if(m.billingUnit==='token'){
      if(tokenRate&&Number.isFinite(tokenRate))memberPrice=yuanRate(tokenRate)+'/百万 Token';
    }else{
      try{
        const rate=commerceUnitRate({kind,resolution:resolution||undefined,references:Array(Math.min(50,Math.max(0,Math.floor(needRefs||0))))},m,'sale');
        if(!tierUnpriced&&Number.isFinite(rate)&&(rate>0||c.explicitlyFree===true))memberPrice=inputVideoPriceFactor
          ?memberVideoBillingText({unit:'output_second',unitPrice:rate,inputVideoPriceFactor},displayResolution)
          :yuanRate(rate)+(kind==='image'?'/张':m.billingUnit==='output_second'?'/秒':'/次');
      }catch{ /* No estimate is preferable to displaying a different tier's rate. */ }
    }
    return {...safe,displayName:memberModelTitle(m.displayName,m.modelName),memberPrice,...(depthClone?{acceptancePending}:{}),...(kind==='video'?{memberBilling:{unit:m.billingUnit,...(inputVideoPriceFactor?{inputVideoPriceFactor}:{}),...(tokenPricing?{tokenPricing,tokenRate}:{}),...(m.billingUnit!=='token'&&Number.isFinite(m.publicPrice)&&(m.publicPrice>0||c.explicitlyFree===true)?{unitPrice:m.publicPrice}:{}),...(m.secondRates?{resolutionPrices:m.secondRates.sale}:{})}}:{}),...(kind==='video'||kind==='image'?{agentPreferenceRank:agentPreferenceModelRank(kind,m.modelName)}:{}),...(m.billingUnit==='token'?{publicPrice:null}:{}),verified,generationReady,readinessMessage,executionReadinessSource:curatedExecution?.ready?'main-catalog-active-configuration':verified?'commerce-acceptance':'not-ready',depthCloneProfileId,curatedProfileId,curatedPriority:curatedModelPriority(curatedProfileId,Number(needRefs)||0),selectionAvailable:configurationSelectable&&selectionReasons.length===0,configurationSelectable,selectionCompatible:selectionReasons.length===0,selectionIncompatibleReasons:selectionReasons,modeCompatible:reasons.length===0,modeIncompatibleReasons:reasons,tier,tierLabel};
  });
  const configuredDefaultIdentifier=policy?.primaryModelId||published?.defaultModels[kind]||(get<Record<string,string>>('settings','defaults','system')||{})[kind];
  const publishedVideoIds=new Set<string>((policy?[policy.primaryModelId,...policy.fallbackModelIds]:published?[published.defaultModels.video,...published.routes.filter(route=>route.modelKind==='video'&&route.userSelectable).flatMap(route=>[route.primaryModelId,...route.fallbackModelIds])]:[]).filter((id):id is string=>typeof id==='string'&&Boolean(id)));
  const curatedCandidates=kind==='agent'||kind==='image'?annotated.filter(model=>{
    const binding=bindings.get(model.id);
    return binding && model.curatedProfileId && curatedProfileForModel(binding)?.userVisible===true
      && priceReadiness(binding).ready && curatedMainCatalogExecutionReadiness(binding).ready;
  }):[];
  // Without the optional standalone Commerce configuration, the main-site
  // catalog is the authority, just as it is for quote and job execution.
  // An empty standalone release must only block when that mode is required.
  // Individual pricing, capability and execution-readiness checks still apply.
  const releasedIds=new Set(kind==='video'
    ?published?modelsInRouteOrder(visible,publishedVideoIds).map(row=>row.id)
      :!configurationStatus.enabled?visible.map(row=>row.id):[]
    :[]);
  // Never change the frozen model or its capability hash. This view is only
  // used for future selections and quotes, before choosing a deployment.
  const canvasDirectory=directVideoDirectory&&q.get('surface')==='canvas'
    &&Array.from(q.keys()).every(key=>['kind','operationId','surface'].includes(key));
  const memberPicker=directVideoDirectory&&!canvasDirectory;
  const fundingBlockedIds=new Set<string>(),fundingUnknownIds=new Set<string>();
  if(kind==='video'){
    const paused=videoFundingHealth(user.id);
    for(const row of annotated){
      if(!row.generationReady||(!directVideoDirectory&&!depthPoolEnabled&&!releasedIds.has(row.id)))continue;
      if(paused(bindings.get(row.id)!))fundingBlockedIds.add(row.id);
    }
  }
  if(depthPoolEnabled||directVideoDirectory){
    await Promise.all(annotated.filter(row=>row.generationReady&&row.selectionCompatible&&row.memberPrice&&!fundingBlockedIds.has(row.id))
      .map(async row=>{
        // Depth always bills both the prepared source range and matching output
        // on this channel. Standalone and canvas may use output alone.
        const seconds=directVideoDirectory?commerceVideoNativeDurationOptions(row.capabilities)[0]??1:
          remixPicker?duration??depthModelDurationOptions(row.capabilities,sourceSeconds)[0]??4:4;
        const status=await videoDirectoryFunding(bindings.get(row.id)!,seconds,directVideoDirectory?0:seconds,
          memberPicker?costs.get(row.id):undefined,remixPicker?resolution:null);
        if(status==='insufficient')fundingBlockedIds.add(row.id);
        if(status==='unknown')fundingUnknownIds.add(row.id);
      }));
  }
  const byId=new Map(annotated.map(row=>[row.id,row]));
  const releasedVideos=kind==='video'&&published?[...releasedIds].map(id=>byId.get(id)!):annotated;
  // Choose one live deployment per visible product. Keep every compatible
  // resolution reachable, even when it is served by a different deployment.
  // Known aliases define display order, never eligibility. Pool models can be
  // activated without changing this client-facing list of product names.
  // Never offer an unconfirmed funding check or a text-only product in the
  // reference editor. The canvas has a separate, node-specific input contract.
  const eligibleDeployment=(row:typeof annotated[number])=>!fundingBlockedIds.has(row.id)
    &&(!memberPicker||!fundingUnknownIds.has(row.id)&&supportsProductImage(row.capabilities))
    &&standardVideoModelReadiness(bindings.get(row.id)!).ready;
  const videoGroups=new Map<string,{name:string;tier:string;rows:typeof annotated}>();
  if(directVideoDirectory){
    for(const profile of videoPickerProfiles)videoGroups.set(profile.name.toLowerCase(),{name:profile.name,tier:profile.tier,rows:[]});
    for(const row of annotated){
      const model=bindings.get(row.id)!;
      if(!eligibleDeployment(row))continue;
      const profile=videoPickerProfile(model.modelName||'')||videoPickerProfile(row.displayName);
      const name=profile?.name||row.displayName;
      const key=name.toLowerCase();
      const group=videoGroups.get(key)||{name,tier:profile?.tier||row.tierLabel,rows:[]};
      group.rows.push(row);
      videoGroups.set(key,group);
    }
  }
  const memberVideos=directVideoDirectory?[...videoGroups.values()].flatMap(profile=>{
    const candidates=profile.rows;
    const choices=candidates.filter(row=>row.selectionCompatible&&row.modeCompatible&&row.generationReady&&row.memberPrice).map(row=>{
      const model=bindings.get(row.id)!;
      return {row,compatible:true,executable:true,releasedAndReady:true,cost:costs.get(row.id)??null,
        billingUnit:model.billingUnit,secureSkill:model.internalModelId?.startsWith('secure-skill-')===true};
    }).sort((a,b)=>Number(fundingUnknownIds.has(a.row.id))-Number(fundingUnknownIds.has(b.row.id))||compareVideoChannels(a,b));
    if(canvasDirectory){
      const variants=candidates.flatMap(row=>{
        if(!row.generationReady||!row.memberPrice)return [];
        const variant=canvasVideoVariant(bindings.get(row.id)!);
        return variant?[{row,variant}]:[];
      }).sort((a,b)=>Number(b.row.id===choices[0]?.row.id)-Number(a.row.id===choices[0]?.row.id));
      return variants.map(({row,variant},index)=>{
        const duplicate=variants.some(other=>other.row.id!==row.id&&other.variant.detail===variant.detail);
        const label=variants.length>1?' · '+variant.detail+(duplicate?' · 方案'+(index+1):''):'';
        return {...row,displayName:profile.name+label,tierLabel:profile.tier,memberPrice:variant.price,
          memberChannelIds:[row.id],memberResolutionOptions:variant.resolutions};
      });
    }
    const best=choices[0];
    if(!best)return [];
    const options=candidates.filter(row=>fitsOtherSettings.has(row.id)&&row.generationReady)
      .flatMap(row=>Array.isArray(row.capabilities.resolutionOptions)?row.capabilities.resolutionOptions.map(String).filter(r=>videoTierPriced(bindings.get(row.id)!,r)):[]);
    const memberResolutionOptions=[...new Set(options.map(r=>r.toLowerCase()).filter(r=>/^\d+(?:p|k)$/.test(r)))]
      .sort((a,b)=>parseInt(a)*(a.endsWith('k')?1000:1)-parseInt(b)*(b.endsWith('k')?1000:1));
    return [{...best.row,displayName:profile.name,tierLabel:profile.tier,memberChannelIds:candidates.map(c=>c.id),memberResolutionOptions}];
  }):[];
  // A family keeps its earliest eligible channel's position. Routing among
  // equivalent deployments still uses readiness, funding and channel cost.
  const generationRank=(row:typeof memberVideos[number])=>Math.min(...row.memberChannelIds
    .map(id=>rankInVideoWorkspace(bindings.get(id),'generation')));
  memberVideos.sort((a,b)=>generationRank(a)-generationRank(b));
  const hasMemberVideoDirectory=memberVideos.length>0;
  // An empty match is recoverable. Only suggest settings from products that
  // accept these files. No alternative is selected or quoted on the user's behalf.
  const matchingInputs=remixPicker?annotated.filter(row=>row.generationReady&&fitsMaterials.has(row.id)
    &&(releasedIds.has(row.id)||depthPoolEnabled&&bindings.get(row.id)?.source==='main'||!published)
    &&!fundingBlockedIds.has(row.id)&&!fundingUnknownIds.has(row.id)):
    directVideoDirectory?annotated.filter(row=>row.generationReady&&fitsMaterials.has(row.id)&&eligibleDeployment(row)):[];
  const optionValues=(field:'resolutionOptions'|'aspectRatios',matches=matchingInputs)=>
    [...new Set(matches.flatMap(row=>{const values=row.capabilities[field];return Array.isArray(values)?values.map(String).filter(value=>field!=='resolutionOptions'||videoTierPriced(bindings.get(row.id)!,value)):[];}))];
  const compatibleResolutions=optionValues('resolutionOptions',matchingInputs.filter(row=>fitsOtherSettings.has(row.id)));
  const settingsOptions=remixPicker?{
    resolutionOptions:optionValues('resolutionOptions'),aspectRatios:optionValues('aspectRatios'),
    nativeDurations:[...new Set(matchingInputs.flatMap(row=>depthModelDurationOptions(row.capabilities,sourceSeconds)))].sort((a,b)=>a-b),
    supportsGenerateAudioToggle:matchingInputs.some(row=>row.capabilities.supportsGenerateAudioToggle===true)
  }:directVideoDirectory?{
    resolutionOptions:compatibleResolutions.length?compatibleResolutions:optionValues('resolutionOptions'),
    ...(!hasMemberVideoDirectory?{
      aspectRatios:optionValues('aspectRatios'),
      nativeDurations:[...new Set(matchingInputs.flatMap(row=>commerceVideoNativeDurationOptions(row.capabilities)))].sort((a,b)=>a-b),
      supportsGenerateAudioToggle:matchingInputs.some(row=>row.capabilities.supportsGenerateAudioToggle===true)
    }:{}),
  }:undefined;
  const sceneVideos=depthPoolEnabled
    ? [...releasedVideos,...annotated.filter(row=>!releasedIds.has(row.id)&&bindings.get(row.id)?.source==='main')]
      .filter(row=>row.memberPrice)
      .sort((a,b)=>Number(b.generationReady)-Number(a.generationReady)||Number(fundingUnknownIds.has(a.id))-Number(fundingUnknownIds.has(b.id)))
    : releasedVideos;
  const scoped=kind==='video'
    ?(directVideoDirectory?memberVideos:sceneVideos.filter(m=>!fundingBlockedIds.has(m.id)&&m.selectionCompatible&&
      (remixPicker?m.generationReady&&m.modeCompatible&&!fundingUnknownIds.has(m.id):m.generationReady||depthClone&&m.acceptancePending&&m.memberBilling?.unit!=='token')))
    :fixedAssist?annotated:lockedIds?curatedCandidates.filter(model=>lockedIds.some(id=>modelMatchesIdentifier(model,id))):curatedCandidates;
  if(lane==='remix')scoped.sort((a,b)=>rankInVideoWorkspace(bindings.get(a.id),lane)-rankInVideoWorkspace(bindings.get(b.id),lane));
  const seen=new Set<string>();
  const governed=kind!=='video'?independentCommerceChannels(scoped.filter(model=>kind!=='image'||model.modeCompatible)):scoped.filter(model=>{
    const key=canvasDirectory?model.id:String(model.curatedProfileId||model.displayName).toLowerCase();
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
  // Explain hidden choices using only the member-facing name. A second deployment
  // of a visible model must never turn the active model into a paused one.
  const depthPausedNames=depthPoolEnabled&&!remixPicker?[...new Set(sceneVideos.filter(row=>row.selectionCompatible&&row.depthCloneProfileId&&fundingBlockedIds.has(row.id)
    &&!governed.some(m=>m.displayName===row.displayName)).map(row=>row.displayName))]:[];
  const configuredDefault=governed.find(model=>!fundingUnknownIds.has(model.id)&&configuredDefaultIdentifier&&modelMatchesIdentifier(model,configuredDefaultIdentifier))?.id||null;
  const compatible=governed.filter(m=>m.modeCompatible&&(!depthClone||m.selectionCompatible));
  const readyCompatible=compatible.filter(model=>model.generationReady);
  const fundingIssue=!readyCompatible.length&&annotated.some(m=>fundingBlockedIds.has(m.id)&&m.selectionCompatible&&m.memberPrice)
    ?memberPicker||remixPicker?'当前没有匹配的可用模型，请调整设置或稍后重试。':videoFundingMessage:'';
  const candidates=kind==='video'||readyCompatible.length?readyCompatible:compatible;
  const preferred=candidates.filter(model=>!fundingUnknownIds.has(model.id));
  const eligible=preferred.length?preferred:candidates;
  const ranked=kind==='video'&&published?eligible:[...eligible].sort((a,b)=>b.curatedPriority-a.curatedPriority||b.tier-a.tier||a.displayName.localeCompare(b.displayName,'zh-CN'));
  // A published scene's compatible channels take precedence over catalog recommendations.
  const routePreference=policy?modelsInRouteOrder(eligible,[policy.primaryModelId,...policy.fallbackModelIds].filter((id):id is string=>!!id))[0]:undefined;
  return json({ models:governed, compatibleCount:compatible.length, userSelectable:operationId==='detail-set.generate'&&!policy?operationFor({kind:'image',purpose:operationId}).userSelectable===true:usesCuratedMainCatalogDirectExecution(kind)?policy?.userSelectable!==false:published?policy?.userSelectable===true:kind==='video',
    generationReadyCount:readyCompatible.length,
    ...(operationId?{routeVersion:policy?.version,releaseVersion:published?.releaseVersion}:{}),
    defaultModelId:hasMemberVideoDirectory?(eligible[0]?.id||null):kind==='video'?routePreference?.id||ranked[0]?.id||null:configuredDefault||ranked[0]?.id||null,
    defaultCompatibleModelId:hasMemberVideoDirectory?(eligible[0]?.id||null):routePreference?.id||ranked[0]?.id||null,
    memberVideoDirectory:hasMemberVideoDirectory,settingsOptions,
    ...(directVideoDirectory&&fundingBlockedIds.size?{pausedVideoIds:[...fundingBlockedIds]}:{}),
    ...(depthPausedNames.length?{depthPausedNames}:{}),
    ...(depthPoolEnabled&&fundingUnknownIds.size?remixPicker?{depthRefreshPending:true}:{depthFundingPendingIds:governed.filter(m=>fundingUnknownIds.has(m.id)).map(m=>m.id)}:{}),
    depthCloneProfiles:depthClone?depthCloneProfilesForModels(governed.map(row=>({...bindings.get(row.id)!,displayName:row.displayName,generationReady:row.generationReady}))):undefined,
    curatedProfiles:kind==='agent'||kind==='image'?commerceCuratedProfilesForModels(kind,governed.map(model=>({...bindings.get(model.id)!,generationReady:model.generationReady,displayName:model.displayName}))):undefined,
    operationRequirements:depthClone?depthRequirements:(policy?.capabilityRequirements||{}),
    configurationReady:!lockedIssue&&!releaseIssue&&!billingIssue&&!fundingIssue&&(!lockedIds||governed.length>0),configurationMessage:lockedIssue||releaseIssue||billingIssue||fundingIssue||(lockedIds&&!governed.length?'当前场景未绑定可用模型，请联系管理员。':null),
    source:'main-model-catalog' });
}catch(e){if(e instanceof Error&&e.message==='UNAUTHORIZED')return errorResponse(e);return json({ models: [], error: '模型服务暂时无法连接，请稍后重试。' }, 503);}}
