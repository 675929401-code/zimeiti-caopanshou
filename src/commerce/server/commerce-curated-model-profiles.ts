import {toPublicModelId,type PublicModelKind} from '../../lib/public-model-dto';
import {isCurrentResourceModel} from '../../lib/model-retirement';
import type {Kind,Model} from './models';

export type CommerceCuratedProfileId=
  |'agent-claude-opus-5-5'
  |'agent-claude-sonnet-4-6'
  |'agent-gpt-5-6-sol'
  |'agent-gpt-6-1-sol'
  |'agent-gpt-6-2-astra'
  |'image-gpt-image-2-6'
  |'image-nano-banana-2-1'
  |'image-nano-banana-3'
  |'image-grok-imagine-2'
  |'image-seedream-5-5'
  |'image-seedream-5-pro'
  |'image-gpt-image-2'
  |'image-gpt-image-2-5'
  |'image-gpt-image-2-5-flare-fallback'
  |'image-nano-banana-2'
  |'image-gemini-3-1-flash'
  |'image-gemini-3-pro-flagship';

export type CommerceCuratedProfileStatus='selectable'|'pending'|'missing';

export type CommerceCuratedExecutionReadiness={
  ready:boolean;
  profileId:CommerceCuratedProfileId|null;
  reason:string;
};

export type CommerceCuratedProfilePublic={
  id:CommerceCuratedProfileId;
  kind:'agent'|'image';
  label:string;
  role:'standard'|'flagship'|'value'|'internal-fallback';
  status:CommerceCuratedProfileStatus;
  userVisible:boolean;
  configurationSelectable:boolean;
  boundModelId:string|null;
  boundModelName:string|null;
  statusMessage:string;
};

type IdentitySpec={
  internalModelIds:readonly string[];
  modelNames:readonly string[];
  providers?:readonly string[];
};

type CuratedSpec={
  id:CommerceCuratedProfileId;
  kind:'agent'|'image';
  label:string;
  role:CommerceCuratedProfilePublic['role'];
  userVisible:boolean;
  configurationSelectable:boolean;
  identity:IdentitySpec;
  pendingMessage?:string;
};

/**
 * Curated Commerce choices are anchored to stable database/model identities.
 * Public pm_* ids are derived at runtime and are never persisted here.
 */
const SPECS:readonly CuratedSpec[]=[
  {
    id:'agent-claude-opus-5-5',kind:'agent',label:'Claude Opus 5.5',role:'flagship',userVisible:false,configurationSelectable:true,
    identity:{internalModelIds:['3af4f2e6-a51f-44f6-ad17-9e6412147c81'],modelNames:['claude-opus-5-5']},
  },
  {
    id:'agent-claude-sonnet-4-6',kind:'agent',label:'Claude Sonnet 4.6',role:'standard',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['3a998bfc-aab4-4f8f-9128-b27498894a7b'],modelNames:['claude-sonnet-4-6']},
  },
  {
    id:'agent-gpt-5-6-sol',kind:'agent',label:'GPT-5.6-Sol',role:'standard',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['9b177ccc-4afc-4d49-96bb-fdd01f09bf89'],modelNames:['gpt-5.6-sol']},
  },
  {
    id:'agent-gpt-6-2-astra',kind:'agent',label:'GPT-6.2 Astra',role:'flagship',userVisible:false,configurationSelectable:true,
    identity:{internalModelIds:['22a7c132-0fa2-4ce1-8995-f66bd3587143'],modelNames:['gpt-6.2-astra'],providers:['secure_skill']},
  },
  {
    id:'agent-gpt-6-1-sol',kind:'agent',label:'GPT-6.1 Sol',role:'standard',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['76b48548-6542-4908-a9f7-10835d2528bb'],modelNames:['gpt-6.1-sol']},
  },
  {
    id:'image-seedream-5-5',kind:'image',label:'豆包 Seedream 5.5',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-7066e4fb-d986-4d6d-a173-3a7e94c34abc'],modelNames:['doubao-seedream-5-5-261028'],providers:['lconai']},
  },
  {
    id:'image-seedream-5-pro',kind:'image',label:'豆包 Seedream 5.0 Pro',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['cover-model-seedream-5-pro'],modelNames:['doubao-seedream-5-0-pro-260628'],providers:['volcengine']},
  },
  {
    id:'image-gpt-image-2',kind:'image',label:'GPT Image 2',role:'standard',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-gpt-image-2-official','gpt-image-2-chA-1'],modelNames:['gpt-image-2'],providers:['openai_compat','secure_skill']},
  },
  {
    id:'image-gpt-image-2-5',kind:'image',label:'GPT Image 2.5',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-1789125082114-2ea1a1e15b37'],modelNames:['gpt-image-2.5-sunburst'],providers:['openai_compat']},
    pendingMessage:'Sunburst 作为确定性首选渠道；主站配置未满足执行条件时仅可保存选择，不宣称优于其他同族渠道。',
  },
  {
    id:'image-gpt-image-2-5-flare-fallback',kind:'image',label:'GPT Image 2.5 · Flare 内部候补',role:'internal-fallback',userVisible:false,configurationSelectable:false,
    identity:{internalModelIds:['pending-cover-model-1789125219296-147da9a502d5'],modelNames:['gpt-image-2.5-flare'],providers:['openai_compat']},
    pendingMessage:'仅保留为内部候补，不向用户提供第二个同族选项。',
  },
  {
    id:'image-nano-banana-2',kind:'image',label:'Nano Banana 2',role:'value',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['gemini-3-1-flash-image-chA'],modelNames:['nano-banana-2','gemini-3.1-flash-image'],providers:['secure_skill_images','secure_skill_chat']},
  },
  {
    id:'image-gemini-3-1-flash',kind:'image',label:'Gemini 3.1 Flash Image',role:'value',userVisible:true,configurationSelectable:true,
    identity:{
      internalModelIds:['pending-cover-model-1789087566193-f4a5f4f1190f'],
      modelNames:['gemini-3.1-flash-image','gemini-3.1-flash-image-4k'],
      providers:['lconai'],
    },
  },
  {
    id:'image-gpt-image-2-6',kind:'image',label:'GPT Image 2.6 Sunburst',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-f01e13b1-0556-462e-aaf2-332c8fd5299b','pending-cover-model-1619d332-34dd-4628-9b5d-67d12f705b4a'],modelNames:['gpt-image-2.6-sunburst'],providers:['openai_compat','toapis_images']},
  },
  {
    id:'image-nano-banana-2-1',kind:'image',label:'Nano Banana 2.1',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-e66e3c23-68b3-4516-8c00-2b6aa682672d'],modelNames:['gemini-nano-banana-2.1'],providers:['secure_skill_images']},
  },
  {
    id:'image-nano-banana-3',kind:'image',label:'Nano Banana 3',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-eabe93d5-184e-49dc-9ef2-32704ed4db2f'],modelNames:['gemini-nano-banana-3'],providers:['secure_skill_images']},
  },
  {
    id:'image-grok-imagine-2',kind:'image',label:'Grok Imagine Image 2.0',role:'standard',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-ed9d60ca-2a1a-4d08-9439-53b60b4c05de'],modelNames:['grok-imagine-image-2.0'],providers:['openai_compat']},
  },
  {
    id:'image-gemini-3-pro-flagship',kind:'image',label:'Gemini 3 Pro Image（Nano Banana Pro）',role:'flagship',userVisible:true,configurationSelectable:true,
    identity:{internalModelIds:['pending-cover-model-cfde692c-1f4a-4160-b8cd-9a4e8c8fbad5'],modelNames:['gemini-3-pro-image'],providers:['secure_skill_images']},
  },
] as const;

const PUBLIC_KIND:Record<'agent'|'image',PublicModelKind>={agent:'llm',image:'cover'};
const normalized=(value:unknown)=>String(value||'').trim().toLowerCase();

function specForIdentifier(kind:Kind,identifier:string):CuratedSpec|undefined{
  if(kind!=='agent'&&kind!=='image')return undefined;
  const id=String(identifier||'').trim();
  if(!id)return undefined;
  return SPECS.find(spec=>spec.kind===kind&&spec.identity.internalModelIds.some(internalId=>{
    if(id===internalId)return true;
    try{return id===toPublicModelId(PUBLIC_KIND[kind],internalId);}catch{return false;}
  }));
}

type CuratedIdentity = Pick<Model,'id'|'kind'|'modelName'|'internalModelId'|'provider'> & Partial<Pick<Model,'source'|'enabled'>>;

export function curatedProfileForIdentifier(kind:Kind,identifier:string):CuratedSpec|undefined{
  return specForIdentifier(kind,identifier);
}

/** Only the internal gateway can supply the real row id, model name and provider.
 * A public id on its own never grants a channel access to a model profile. */
export function curatedProfileForModel(model:CuratedIdentity):CuratedSpec|undefined{
  const {kind,internalModelId,id}=model;
  if(kind!=='agent'&&kind!=='image')return undefined;
  const known=specForIdentifier(kind,internalModelId||id);
  const name=normalized(model.modelName),provider=normalized(model.provider);
  const matchesName=(spec:CuratedSpec)=>spec.identity.modelNames.some(value=>normalized(value)===name);
  const matchesProvider=(spec:CuratedSpec)=>!spec.identity.providers?.length||spec.identity.providers.some(value=>normalized(value)===provider);
  // Preserve pinned identity checks, including internal fallbacks, when a known row changes.
  if(known)return (!name||matchesName(known))&&(!provider||matchesProvider(known))?known:undefined;
  if(model.source!=='main'||model.enabled===false||!name||!provider||!internalModelId||!internalModelId.trim())return undefined;
  if(!isCurrentResourceModel({id:internalModelId,provider}))return undefined;
  try{if(toPublicModelId(PUBLIC_KIND[kind],internalModelId)!==id)return undefined;}catch{return undefined;}
  const sameModel=SPECS.filter(spec=>spec.kind===kind&&spec.userVisible&&spec.configurationSelectable&&matchesName(spec));
  if(sameModel.length===1)return sameModel[0];
  // A shared alias must resolve to exactly one product. Never guess across products.
  const exact=sameModel.filter(matchesProvider);
  return exact.length===1?exact[0]:undefined;
}

export function classifyCommerceCuratedModel(model:CuratedIdentity):CommerceCuratedProfileId|null{
  return curatedProfileForModel(model)?.id||null;
}

export function isCuratedConfigurationSelectable(kind:Kind,identifier:string,model?:CuratedIdentity):boolean{
  if(!model)return specForIdentifier(kind,identifier)?.configurationSelectable===true;
  if(model.kind!==kind||!isCuratedRouteCandidate(kind,identifier))return false;
  return (identifier===model.id||identifier===model.internalModelId)&&curatedProfileForModel(model)?.configurationSelectable===true;
}

/** Recheck a saved route against trusted model-pool identities without loading
 * credentials. Expired or hidden rows are still subject to live execution gates. */
export function matchesCuratedPoolIdentity(kind:'agent'|'image',publicId:string,row:{id:unknown;model_name:unknown;provider:unknown;channel?:unknown}):boolean{
  const internalModelId=String(row.id||'');
  if(!internalModelId||toPublicModelId(PUBLIC_KIND[kind],internalModelId)!==publicId)return false;
  return isCuratedConfigurationSelectable(kind,publicId,{
    kind,id:publicId,internalModelId,source:'main',modelName:String(row.model_name||''),
    provider:String(kind==='agent'&&row.channel||row.provider||''),
  });
}

/** Synchronous routing cannot authenticate an unknown public id. It is a lookup
 * key only. Quote, confirmation and dispatch check the exact live catalog row. */
export function isCuratedRouteCandidate(kind:Kind,identifier:string):boolean{
  const spec=specForIdentifier(kind,identifier);
  if(spec)return spec.configurationSelectable;
  return (kind==='agent'||kind==='image')&&/^pm_[A-Za-z0-9_-]{24}$/.test(identifier);
}

export function independentCommerceChannels<T extends {id:string;displayName:string}>(rows:readonly T[]):T[]{
  const unique=new Map<string,T>();
  for(const row of rows)if(!unique.has(row.id))unique.set(row.id,row);
  const groups=new Map<string,string[]>();
  for(const row of unique.values()){
    const key=normalized(row.displayName);
    const group=groups.get(key)||[];
    group.push(row.id);
    groups.set(key,group);
  }
  for(const group of groups.values())group.sort();
  return Array.from(unique.values(),row=>{
    const group=groups.get(normalized(row.displayName))!;
    if(group.length===1)return row;
    return {...row,displayName:row.displayName+' · 线路 '+(group.indexOf(row.id)+1)};
  });
}

/**
 * Agent/image models already governed by the main-site catalogue do not need
 * a second Commerce-specific acceptance run. The internal gateway must still prove that the
 * exact curated identity is active, executable and backed by a complete
 * provider configuration.  Public catalogue fallbacks deliberately cannot
 * satisfy these checks.
 */
export function curatedMainCatalogExecutionReadiness(model:Pick<Model,'id'|'kind'|'source'|'modelName'|'internalModelId'|'provider'|'configHash'|'capabilities'|'enabled'>):CommerceCuratedExecutionReadiness{
  const profileId=classifyCommerceCuratedModel(model);
  const spec=profileId?SPECS.find(item=>item.id===profileId):undefined;
  if(!profileId||!spec?.configurationSelectable)return {ready:false,profileId,reason:'所选模型不在带货 Agent 可执行白名单'};
  if(model.source!=='main')return {ready:false,profileId,reason:'仅允许主站模型目录中的已配置模型'};
  if(model.enabled===false||model.capabilities.available===false||model.capabilities.catalogVisible===false)return {ready:false,profileId,reason:String(model.capabilities.availabilityMessage||'主站模型当前未开放')};
  if(model.capabilities.priceReady===false||model.capabilities.protocolBindingReady===false)return {ready:false,profileId,reason:'主站模型计价或协议尚未就绪'};
  if(model.capabilities.executionSupported===false)return {ready:false,profileId,reason:'主站执行桥接尚未接通'};
  if(model.capabilities.credentialsConfigured!==true)return {ready:false,profileId,reason:'主站模型凭据尚未配置'};
  if(model.capabilities.endpointConfigured!==true)return {ready:false,profileId,reason:'主站模型接口地址尚未配置'};
  if(model.capabilities.protocolConfigured!==true)return {ready:false,profileId,reason:'主站模型协议尚未配置'};
  if(!/^[a-f0-9]{64}$/i.test(String(model.configHash||'')))return {ready:false,profileId,reason:'主站模型配置哈希缺失'};
  return {ready:true,profileId,reason:'主站模型配置已启用，可直接执行'};
}

export function assertCuratedMainCatalogExecutionReady(model:Pick<Model,'id'|'kind'|'source'|'modelName'|'internalModelId'|'provider'|'configHash'|'capabilities'|'enabled'>):CommerceCuratedProfileId{
  const readiness=curatedMainCatalogExecutionReadiness(model);
  if(!readiness.ready||!readiness.profileId)throw Error(readiness.reason);
  return readiness.profileId;
}

export function usesCuratedMainCatalogDirectExecution(kind:Kind):kind is 'agent'|'image'{
  return kind==='agent'||kind==='image';
}

export function sameCuratedModelProfile(kind:Kind,left:string,right:string):boolean{
  const a=specForIdentifier(kind,left),b=specForIdentifier(kind,right);
  return Boolean(a&&b&&a.id===b.id);
}

export function curatedModelPriority(profileId:CommerceCuratedProfileId|null,referenceImages=0):number{
  if(profileId==='agent-claude-sonnet-4-6')return 200;
  if(profileId==='agent-gpt-5-6-sol')return 190;
  if(referenceImages>0){
    if(profileId==='image-gpt-image-2-5')return 180;
    if(profileId==='image-gpt-image-2')return 170;
    if(profileId==='image-nano-banana-2')return 160;
    return 0;
  }
  if(profileId==='image-seedream-5-pro')return 180;
  if(profileId==='image-gpt-image-2-5')return 170;
  if(profileId==='image-gpt-image-2')return 160;
  if(profileId==='image-nano-banana-2')return 150;
  return 0;
}

export function commerceCuratedProfilesForModels(kind:'agent'|'image',models:ReadonlyArray<Pick<Model,'id'|'displayName'|'kind'|'modelName'|'internalModelId'|'provider'>&{generationReady?:boolean}>):CommerceCuratedProfilePublic[]{
  return SPECS.filter(spec=>spec.kind===kind).map(spec=>{
    const bound=models.find(model=>curatedProfileForModel(model)?.id===spec.id)||null;
    const fixedPending=!spec.configurationSelectable;
    const status:CommerceCuratedProfileStatus=fixedPending?'pending':bound?'selectable':'missing';
    const statusMessage=fixedPending
      ?spec.pendingMessage||'该候选尚未完成正式绑定，暂不提供选择。'
      :!bound
        ?`当前目录未找到与 ${spec.label} 稳定身份一致的模型。`
        :bound.generationReady
          ?`已绑定 ${bound.displayName}，主站配置已启用，可直接执行。`
          :spec.pendingMessage||`已绑定 ${bound.displayName}，可用于配置；主站凭据、接口、协议或执行桥接尚未满足，暂不可执行。`;
    return {id:spec.id,kind:spec.kind,label:spec.label,role:spec.role,status,userVisible:spec.userVisible,configurationSelectable:spec.configurationSelectable&&Boolean(bound),boundModelId:bound?.id||null,boundModelName:bound?.displayName||null,statusMessage};
  });
}

export function publicCuratedSpecs(){
  return SPECS.map(({identity:_,pendingMessage:__,...spec})=>({...spec}));
}
