import {PROMPT_HISTORY_SIZE,restorePromptBody} from '../shared/card-prompt-history';
import {directorOutputContract} from './director-output';
import {compileDirectorPromptLayers} from './director-prompt-compiler';
import {directorWelcomeFields} from '../shared/director-openings';
import {recommendedCardChecks,retainDraftSettings} from '../shared/card-checks';
import {readRole,rolePrefix,type RoleBinding} from '../shared/commerce-roles';
import {trialScene} from './director-trial-scene';
import {directorScenes,isDirectorScene} from '../shared/director-scenarios';
import {directorModelReadiness} from './director-model-readiness';
import {releaseRoleIndex,roleEntries} from './commerce-roles';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { modelMatchesIdentifier,models, type Kind } from './models';
import { commerceCardVersion, invalidatePublishedCommerceConfiguration, manifestHash, primePublishedCommerceConfiguration } from './configuration-platform';
import type { CommerceReleaseManifest } from '../shared/configuration-types';
import { commerceModelAcceptanceIndex, commerceModelAcceptanceKey } from './model-acceptance';
import { cardAcceptanceKey, cardContractHash, commerceCardAcceptanceIndex } from './card-acceptance';
import { DIRECTOR_REFERENCE_LIMIT, DIRECTOR_MEDIA_LIMITS } from './director-conversation-schema';
import { DEPTH_MODEL_CAPABILITY_REQUIREMENTS, DEPTH_PURPOSE } from './depth-video-clone-schema';
import {curatedMainCatalogExecutionReadiness,isCuratedConfigurationSelectable,usesCuratedMainCatalogDirectExecution} from './commerce-curated-model-profiles';
import {createHash} from 'node:crypto';

type Row = Record<string, unknown>;
const KEY = /^[a-z0-9][a-z0-9.-]{2,79}$/;
const FORM_KEY = /^[a-z0-9][a-z0-9._-]{1,79}$/i;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const EXECUTORS = new Set(['director', 'agent_plan', 'image_skill', 'video_entry', 'fixed_pipeline']);
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document']);
const FIELD_TYPES = new Set(['text', 'textarea', 'number', 'select', 'boolean']);
const EXECUTABLE_KEYS = new Set(['javascript', 'script', 'shell', 'sql', 'code', 'callbackurl', 'webhookurl', 'callback', 'webhook']);

function clean(value: unknown, max = 200): string { return String(value || '').trim().slice(0, max); }
function object(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}; }
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function ids(value: unknown): string[] { const result = array(value).map(String); if (result.some((id) => !UUID.test(id)) || new Set(result).size !== result.length) throw Error('配置版本 ID 无效'); return result; }
const sorted=(values:readonly string[])=>[...new Set(values)].sort((left,right)=>left.localeCompare(right));
const sha256=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
type ReleaseCollectionDiff={added:string[];removed:string[];unchanged:string[]};
export type CommerceReleaseDiff={
  schema:'commerce-release-diff/v1';
  cards:ReleaseCollectionDiff;
  prompts:ReleaseCollectionDiff;
  knowledge:ReleaseCollectionDiff;
  routes:ReleaseCollectionDiff;
  defaultModels:{kind:'agent'|'image'|'video';before:string|null;after:string|null;changed:boolean}[];
  changed:boolean;
};
export type CommerceReleasePreview={
  schema:'commerce-release-preview/v1';
  current:{releaseId:string;releaseVersion:number;manifestSha256:string}|null;
  candidate:{releaseId:string;releaseVersion:number;manifestSha256:string;status:string};
  diff:CommerceReleaseDiff;
  previewSha256:string;
};
function collectionDiff(before:readonly string[],after:readonly string[]):ReleaseCollectionDiff{
  const previous=new Set(before),next=new Set(after);
  return {added:sorted(after.filter(id=>!previous.has(id))),removed:sorted(before.filter(id=>!next.has(id))),unchanged:sorted(after.filter(id=>previous.has(id)))};
}
export function diffCommerceReleaseManifests(before:CommerceReleaseManifest|null,after:CommerceReleaseManifest):CommerceReleaseDiff{
  const cards=collectionDiff(before?.cardVersionIds||[],after.cardVersionIds);
  const prompts=collectionDiff(before?.promptVersionIds||[],after.promptVersionIds);
  const knowledge=collectionDiff(before?.knowledgeDocumentIds||[],after.knowledgeDocumentIds);
  const routes=collectionDiff(before?.operationRouteIds||[],after.operationRouteIds);
  const defaultModels=(['agent','image','video'] as const).map(kind=>({kind,before:before?.defaultModels[kind]||null,after:after.defaultModels[kind]||null,changed:(before?.defaultModels[kind]||null)!==(after.defaultModels[kind]||null)}));
  const changed=[cards,prompts,knowledge,routes].some(value=>value.added.length>0||value.removed.length>0)||defaultModels.some(value=>value.changed);
  return {schema:'commerce-release-diff/v1',cards,prompts,knowledge,routes,defaultModels,changed};
}
function rejectExecutableConfiguration(value:unknown,path='配置'):void{if(Array.isArray(value)){value.forEach((item,index)=>rejectExecutableConfiguration(item,`${path}[${index}]`));return;}if(!value||typeof value!=='object')return;for(const [key,nested] of Object.entries(value as Row)){if(EXECUTABLE_KEYS.has(key.toLowerCase()))throw Error(`${path}不能包含可执行字段 ${key}`);rejectExecutableConfiguration(nested,`${path}.${key}`);}}
function fixedOperationRequirements(operationId:string):Record<string,unknown>{return operationId===DEPTH_PURPOSE?DEPTH_MODEL_CAPABILITY_REQUIREMENTS:{};}
type CardContractInput={materials:Record<string,unknown[]>;fields:Record<string,unknown>};
type CardContractCase={id:string;kind:string;status:'passed'|'failed';mode:'deterministic-contract';assertions:string[];checkedAt:string;error?:string};

function valueForField(field:Row,maximum=false):unknown{
  const type=String(field.type||''),validation=object(field.validation);
  if(type==='number'&&maximum&&Number.isFinite(Number(validation.max)))return Number(validation.max);
  if((type==='text'||type==='textarea')&&maximum&&validation.pattern===undefined&&Number.isInteger(Number(validation.maxLength))&&Number(validation.maxLength)>0)return '验'.repeat(Number(validation.maxLength));
  if(type==='select'&&maximum&&array(field.options).length)return array(field.options).at(-1);
  if(type==='boolean'&&maximum)return true;
  if(field.defaultValue!==undefined&&!(field.required===true&&typeof field.defaultValue==='string'&&!field.defaultValue.trim()))return field.defaultValue;
  if(type==='number')return Number.isFinite(Number(validation.min))?Number(validation.min):1;
  if(type==='select')return array(field.options)[0];
  if(type==='boolean')return false;
  return '验收输入';
}
function materialForSlot(slot:Row):Row{
  const mediaType=String(array(slot.mediaTypes)[0]||'');
  const maxBytes=Number(slot.maxFileBytes),minDuration=Number(slot.minDurationSeconds),maxDuration=Number(slot.maxDurationSeconds);
  return {mediaType,...(Number.isFinite(maxBytes)?{bytes:Math.max(1,Math.min(maxBytes,1024))}:{}),...(Number.isFinite(minDuration)||Number.isFinite(maxDuration)?{durationSeconds:Number.isFinite(minDuration)?minDuration:Number.isFinite(maxDuration)?Math.min(maxDuration,1):1}:{})};
}
function synthesizedCardInput(card:Row,maximum=false,standard=false):CardContractInput{
  const materials:Record<string,unknown[]>={},fields:Record<string,unknown>={};
  const slots=array(card.material_slots).map(object);
  const isDirector=card.executor_type==='director',counts:Record<string,number>={};
  let total=0;
  function add(slot:Row){
    const candidates=array(slot.mediaTypes).map(String);
    const kind=candidates.find(k=>!isDirector||total<DIRECTOR_REFERENCE_LIMIT&&(counts[k]||0)<(DIRECTOR_MEDIA_LIMITS[k as keyof typeof DIRECTOR_MEDIA_LIMITS]??DIRECTOR_REFERENCE_LIMIT));
    if(!kind)return false;
    materials[String(slot.id)].push({...materialForSlot(slot),mediaType:kind});total++;counts[kind]=(counts[kind]||0)+1;return true;
  }
  for(const slot of slots)materials[String(slot.id)]=[];
  const ordered=[...slots].sort((a,b)=>array(a.mediaTypes).length-array(b.mediaTypes).length);
  for(const slot of ordered)for(let i=0;i<Number(slot.minCount);i++)if(!add(slot))throw Error('必填素材超过编导可接受的数量');
  for(const slot of ordered){
    const target=maximum?Number(slot.maxCount):standard?Math.min(1,Number(slot.maxCount)):0;
    while(materials[String(slot.id)].length<target&&add(slot)){}
  }
  for(const value of array(card.input_fields)){const field=object(value);fields[String(field.id||'')]=valueForField(field,maximum);}
  return {materials,fields};
}
export function validateCommerceCardContractInput(card:Row,raw:unknown):string[]{
  const input=object(raw),materials=object(input.materials),fields=object(input.fields),assertions:string[]=[];
  const slots=array(card.material_slots).map(object),inputFields=array(card.input_fields).map(object);
  const slotIds=new Set(slots.map(slot=>String(slot.id))),fieldIds=new Set(inputFields.map(field=>String(field.id)));
  for(const key of Object.keys(materials))if(!slotIds.has(key))throw Error(`未知素材槽 ${key}`);
  for(const key of Object.keys(fields))if(!fieldIds.has(key))throw Error(`未知输入字段 ${key}`);
  for(const slot of slots){const id=String(slot.id||''),items=array(materials[id]),min=Number(slot.minCount),max=Number(slot.maxCount),mediaTypes=array(slot.mediaTypes).map(String),maxBytes=slot.maxFileBytes===undefined?undefined:Number(slot.maxFileBytes),minDuration=slot.minDurationSeconds===undefined?undefined:Number(slot.minDurationSeconds),maxDuration=slot.maxDurationSeconds===undefined?undefined:Number(slot.maxDurationSeconds);if(items.length<min||items.length>max)throw Error(`素材槽 ${id} 数量必须为 ${min}-${max}`);for(const itemValue of items){const item=object(itemValue),mediaType=String(item.mediaType||'');if(!mediaTypes.includes(mediaType))throw Error(`素材槽 ${id} 不接受 ${mediaType||'未知'} 类型`);const bytes=item.bytes===undefined?undefined:Number(item.bytes);if(bytes!==undefined&&(!Number.isFinite(bytes)||bytes<0||maxBytes!==undefined&&bytes>maxBytes))throw Error(`素材槽 ${id} 文件大小超限`);const duration=item.durationSeconds===undefined?undefined:Number(item.durationSeconds);if(duration!==undefined&&(!Number.isFinite(duration)||duration<0||minDuration!==undefined&&duration<minDuration||maxDuration!==undefined&&duration>maxDuration))throw Error(`素材槽 ${id} 时长超限`);}assertions.push(`slot:${id}:accepted`);}
  if(card.executor_type==='director'){
    const all=Object.values(materials).flatMap(array);
    if(all.length>DIRECTOR_REFERENCE_LIMIT)throw Error('编导参考素材总数超限');
    for(const [kind,limit] of Object.entries(DIRECTOR_MEDIA_LIMITS))if(all.filter(item=>object(item).mediaType===kind).length>limit)throw Error('编导 '+kind+' 素材数量超限');
  }
  for(const field of inputFields){const id=String(field.id||''),type=String(field.type||''),value=fields[id],validation=object(field.validation);if(field.required===true&&(value===undefined||value===null||typeof value==='string'&&!value.trim()))throw Error(`输入字段 ${id} 必填`);if(value===undefined||value===null||value===''){assertions.push(`field:${id}:optional`);continue;}if(type==='number'){const number=Number(value);if(!Number.isFinite(number)||validation.min!==undefined&&number<Number(validation.min)||validation.max!==undefined&&number>Number(validation.max))throw Error(`输入字段 ${id} 数值无效`);}else if(type==='select'){if(!array(field.options).includes(value))throw Error(`输入字段 ${id} 选项无效`);}else if(type==='boolean'){if(typeof value!=='boolean')throw Error(`输入字段 ${id} 必须为布尔值`);}else{if(typeof value!=='string')throw Error(`输入字段 ${id} 必须为文本`);if(validation.maxLength!==undefined&&value.length>Number(validation.maxLength))throw Error(`输入字段 ${id} 文本过长`);if(typeof validation.pattern==='string'){let pattern:RegExp;try{pattern=new RegExp(validation.pattern);}catch{throw Error(`输入字段 ${id} 正则无效`);}if(!pattern.test(value))throw Error(`输入字段 ${id} 格式无效`);}}assertions.push(`field:${id}:accepted`);}
  return assertions;
}
function invalidCardInput(card:Row):CardContractInput{
  const input=synthesizedCardInput(card),required=array(card.material_slots).map(object).find(slot=>Number(slot.minCount)>0);
  if(required){input.materials[String(required.id)]=[];return input;}
  const bounded=array(card.material_slots).map(object).find(slot=>Number(slot.maxCount)<20);
  if(bounded){input.materials[String(bounded.id)]=Array.from({length:Number(bounded.maxCount)+1},()=>materialForSlot(bounded));return input;}
  const requiredField=array(card.input_fields).map(object).find(field=>field.required===true);
  if(requiredField){delete input.fields[String(requiredField.id)];return input;}
  input.materials.__unknown__=[];return input;
}
export function evaluateCommerceCardContractTests(card:Row,checkedAt=new Date().toISOString()){
  const configured=array(card.test_cases);const issues:string[]=[],results:CardContractCase[]=[];const seen=new Set<string>();
  if(configured.length<3)issues.push('至少需要三个管理员测试案例');
  for(const [index,value] of configured.entries()){
    const test=object(value),id=clean(test.id||test.name||`case-${index+1}`,100),kind=clean(test.kind,40).toLowerCase(),assertions:string[]=[];let error='';
    if(!id||seen.has(id))error='测试案例 ID 缺失或重复';else seen.add(id);
    try{
      if(error)throw Error(error);
      if(!['minimum','maximum','standard','invalid','revision'].includes(kind))throw Error(`不支持的测试类型 ${kind||'空'}`);
      if(kind==='invalid'){let rejected=false;try{validateCommerceCardContractInput(card,test.input||invalidCardInput(card));}catch{rejected=true;}if(!rejected)throw Error('非法输入没有被合同拒绝');assertions.push('invalid-input-rejected');}
      else{assertions.push(...validateCommerceCardContractInput(card,test.input||synthesizedCardInput(card,kind==='maximum',kind==='standard'||kind==='revision')));if(kind==='revision'){const output=object(card.output_contract);if(String(card.executor_type)!=='director'||output.schema!=='director-script/v2'||output.applicationRequired!==true)throw Error('局部改稿案例要求 director-script/v2 与应用闭环合同');assertions.push('revision-contract-present');}}
    }catch(caught){error=caught instanceof Error?caught.message:'合同测试失败';issues.push(`${id}: ${error}`);}
    results.push({...test,id,kind,status:error?'failed':'passed',mode:'deterministic-contract',assertions,checkedAt,...(error?{error}:{})} as CardContractCase);
  }
  return {ok:issues.length===0&&results.length>=3,issues,testCases:results,checkedAt,mode:'deterministic-contract' as const};
}

export async function runCardContractTests(actorId:string,versionId:string,fillEmpty=false){
  if(!UUID.test(actorId)||!UUID.test(versionId))throw Error('管理员或卡片版本 ID 无效');const db=getSupabaseAdminClient();const selected=await db.from('commerce_card_versions').select('*').eq('id',versionId).maybeSingle();if(selected.error||!selected.data)throw Error('卡片版本不存在');const status=String(selected.data.status);if(!['draft','pending_validation','validated'].includes(status))throw Error('已发布、停用或归档的卡片版本不可修改；请先保存新版本');
  const source=selected.data;
  const tests=array(source.test_cases);
  const target=fillEmpty&&tests.length===0?{...source,test_cases:recommendedCardChecks(source.executor_type)}:source;
  const result=evaluateCommerceCardContractTests(target);const prior=object(selected.data.validation_result),validation={...prior,contractTestsPassed:result.ok,contractTestMode:result.mode,contractTestIssues:result.issues,contractTestedAt:result.checkedAt,contractTestedBy:actorId};const updated=await db.from('commerce_card_versions').update({test_cases:result.testCases,validation_result:validation,status:result.ok?'pending_validation':'draft'}).eq('id',versionId).eq('status',status).select('*').maybeSingle();if(updated.error||!updated.data)throw Error('卡片版本在测试期间已变化，请重新读取');return {version:updated.data,result};
}
function modelRequirementIssues(label:string,model:Awaited<ReturnType<typeof models>>[number]|undefined,migrationBaseline:boolean,accepted:boolean,requirements:Record<string,unknown>={},warnings:string[]=[],allowDirectorToken=false):string[]{
  if(!model)return [`${label}不可用`];
  if(model.kind==='video'&&model.billingUnit!=='output_second')return [`${label}仅允许按实际输出秒数计费的视频模型`];
  const usesTokenBilling=model.billingUnit==='token';
  const textTokens=allowDirectorToken&&model.kind==='agent'&&model.source==='main'&&model.directorPricing?.publicModelId===model.id;
  if(usesTokenBilling&&!textTokens)return [`${label}没有可用的实际费用结算合同`];
  const issues:string[]=[];
  if(model.capabilities.available===false||model.capabilities.executionSupported===false)issues.push(`${label}生成链路未就绪`);
  const priceIssues:string[]=[];
  if(!usesTokenBilling){
    if(!Number.isFinite(model.publicPrice)||model.publicPrice<0||model.publicPrice===0&&model.capabilities.explicitlyFree!==true)priceIssues.push(`${label}售价不完整`);
    if(model.costPrice===null||!Number.isFinite(model.costPrice)||model.costPrice<0||model.costPrice===0&&model.capabilities.explicitlyFree!==true)priceIssues.push(`${label}成本不完整`);
  }
  if(migrationBaseline)warnings.push(...priceIssues.map((item)=>`${item}，迁移基线保持付费任务关闭`));else issues.push(...priceIssues);
  if(!textTokens&&model.costPrice!==null&&Number.isFinite(model.costPrice)&&model.publicPrice<model.costPrice)issues.push(`${label}售价低于成本`);
  if(!model.configHash)issues.push(`${label}缺少模型配置哈希`);if(!migrationBaseline&&!accepted)issues.push(`${label}尚无当前配置哈希的带货真实 canary 证据`);
  for(const [key,required] of Object.entries(requirements)){const actual=model.capabilities[key];if(Array.isArray(required)){if(!Array.isArray(actual)||required.some((item)=>!actual.includes(item)))issues.push(`${label}不满足能力 ${key}`);}else if(typeof required==='number'){if(!Number.isFinite(Number(actual))||Number(actual)<required)issues.push(`${label}不满足能力 ${key}>=${required}`);}else if(required!==undefined&&actual!==required)issues.push(`${label}不满足能力 ${key}`);}
  return issues;
}
async function nextVersion(table: string, column: string, key: string): Promise<number> { const { data, error } = await getSupabaseAdminClient().from(table).select('version').eq(column, key).order('version', { ascending: false }).limit(1); if (error) throw Error('读取配置版本失败'); return Number(data?.[0]?.version || 0) + 1; }

export async function commerceAdminOverview() {
  const db = getSupabaseAdminClient();
  const [cards, cardVersions, prompts, knowledge, routes, releases, current] = await Promise.all([
    db.from('commerce_cards').select('*').order('updated_at', { ascending: false }),
    db.from('commerce_card_versions').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('commerce_prompt_versions').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('commerce_knowledge_documents').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('commerce_operation_routes').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('commerce_config_releases').select('*').order('release_version', { ascending: false }).limit(100),
    primePublishedCommerceConfiguration({ force: true, required: false }),
  ]);
  for (const result of [cards, cardVersions, prompts, knowledge, routes, releases]) if (result.error) throw Error(`共享配置表不可用：${result.error.message}`);
  // Keep the live version visible even after more than 500 subsequent drafts.
  const promptRows:Row[]=[...(prompts.data||[])];
  const shown=new Set(promptRows.map(row=>String(row.id)));
  const missing=(current?.prompts||[]).map(p=>p.id).filter(id=>!shown.has(id));
  if(missing.length)promptRows.push(...await rows('commerce_prompt_versions',missing));
  return { cards: cards.data || [], cardVersions: cardVersions.data || [], prompts: promptRows, knowledge: knowledge.data || [], routes: routes.data || [], releases: releases.data || [], current: current ? { releaseId: current.releaseId, releaseVersion: current.releaseVersion, manifestSha256: current.manifestSha256, publishedAt: current.publishedAt, manifest: {schema:'commerce-config/v1',cardVersionIds:current.cards.map(row=>row.id),promptVersionIds:current.prompts.map(row=>row.id),knowledgeDocumentIds:current.knowledge.map(row=>row.id),operationRouteIds:current.routes.map(row=>row.id),defaultModels:current.defaultModels} } : null };
}

export async function saveCardDraft(actorId: string, raw: Row) {
  const stableKey = clean(raw.stableKey, 80).toLowerCase();
  if (!KEY.test(stableKey)) throw Error('卡片唯一键格式无效');
  let source:Row|undefined;
  if(raw.editedVersionId!==undefined){
    const id=String(raw.editedVersionId);
    if(!UUID.test(id))throw Error('请先选择要修改的卡片版本');
    [source]=await rows('commerce_card_versions',[id]);
    if(!source)throw Error('草稿已经变化，请重新读取');
    raw=retainDraftSettings(raw,source);
  } else if(raw.baseVersionId!==undefined){
    const id=String(raw.baseVersionId);
    if(!UUID.test(id))throw Error('请重新选择卡片草稿');
    [source]=await rows('commerce_card_versions',[id]);
    if(!source)throw Error('卡片已变化，请重新读取');
  }
  const display = object(raw.display);
  if (!clean(display.name, 80) || !clean(display.description, 300)) throw Error('卡片名称和简介必填');
  const slots = array(raw.materialSlots);
  const slotIds=new Set<string>();
  for (const value of slots) {
    const slot = object(value); const min = Number(slot.minCount); const max = Number(slot.maxCount);
    const slotId=clean(slot.id,80);const mediaTypes=array(slot.mediaTypes).map(String);const maxBytes=slot.maxFileBytes===undefined?undefined:Number(slot.maxFileBytes);const minDuration=slot.minDurationSeconds===undefined?undefined:Number(slot.minDurationSeconds);const maxDuration=slot.maxDurationSeconds===undefined?undefined:Number(slot.maxDurationSeconds);
    const slotLimit=raw.executorType==='director'?Math.min(DIRECTOR_REFERENCE_LIMIT,[...new Set(mediaTypes)].reduce((sum,k)=>sum+(DIRECTOR_MEDIA_LIMITS[k as keyof typeof DIRECTOR_MEDIA_LIMITS]??DIRECTOR_REFERENCE_LIMIT),0)):20;
    if (!FORM_KEY.test(slotId) || slotIds.has(slotId) || !clean(slot.label, 80) || !clean(slot.responsibility, 300) || !mediaTypes.length || mediaTypes.some((kind)=>!MEDIA_TYPES.has(kind)) || !Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > slotLimit || maxBytes!==undefined&&(!Number.isInteger(maxBytes)||maxBytes<1024||maxBytes>500_000_000) || minDuration!==undefined&&(!Number.isFinite(minDuration)||minDuration<0) || maxDuration!==undefined&&(!Number.isFinite(maxDuration)||maxDuration<(minDuration||0)||maxDuration>3600)) throw Error('素材槽配置无效');
    slotIds.add(slotId);
  }
  const fields=array(raw.inputFields);const fieldIds=new Set<string>();
  for(const value of fields){const field=object(value),fieldId=clean(field.id,80),type=clean(field.type,20),validation=object(field.validation);if(!FORM_KEY.test(fieldId)||fieldIds.has(fieldId)||!FIELD_TYPES.has(type)||!clean(field.title,100)||typeof field.required!=='boolean')throw Error('输入字段配置无效');if(type==='select'&&(!Array.isArray(field.options)||field.options.length<1||field.options.length>100))throw Error(`选择字段 ${fieldId} 缺少合法选项`);if(typeof validation.pattern==='string'&&(validation.pattern.length>120||/[\\][1-9]|\(\?[=!<]/.test(validation.pattern)))throw Error(`输入字段 ${fieldId} 的正则校验超出安全范围`);fieldIds.add(fieldId);}
  const executorType = clean(raw.executorType, 40);
  if (!EXECUTORS.has(executorType)) throw Error('执行器必须选择平台已审核的能力模板');
  const welcome=executorType==='director'?directorWelcomeFields(display):{};
  if(executorType==='director')synthesizedCardInput({executor_type:executorType,material_slots:slots});
  rejectExecutableConfiguration({inputFields:fields,outputContract:object(raw.outputContract),qualityRules:object(raw.qualityRules),modelPolicy:object(raw.modelPolicy),videoDefaults:object(raw.videoDefaults)});
  const db = getSupabaseAdminClient();
  let { data: card } = await db.from('commerce_cards').select('*').eq('stable_key', stableKey).maybeSingle();
  if(source&&(!card||source.card_id!==card.id))throw Error('卡片标识已变化，请重新读取');
  if(raw.createOnly===true&&card)throw Error('前台卡片标识已存在，请换一个标识或编辑原卡');
  if(raw.createOnly===true&&executorType==='director'){
    const reserved=Object.entries(directorScenes).find(([scene,spec])=>scene===stableKey||spec.cardKey===stableKey);
    if(reserved && (raw.adoptScene!==reserved[0]||reserved[1].cardKey!==stableKey))throw Error('该标识已用于现有编导场景，请在卡片中心编辑对应编导');
    if(raw.adoptScene!==undefined&&!reserved)throw Error('该场景的卡片标识已变化，请重新读取');
    if(object(raw.modelPolicy).operationId!=='director.'+stableKey)throw Error('新编导卡片需要独立的功能路由');
    if(raw.promptVersionId)throw Error('新建编导请先保存独立草稿，再绑定基础提示词');
  }
  if (!card) {
    const created = await db.from('commerce_cards').insert({ stable_key: stableKey, status: 'draft', created_by: actorId }).select('*').single();
    if (created.error) throw Error(`创建卡片失败：${created.error.message}`);
    card = created.data;
  }
  const version = await nextVersion('commerce_card_versions', 'card_id', String(card.id));
  if(source&&Number(source.version)+1!==version)throw Error('已经有更新的草稿。请重新读取，避免覆盖其他管理员的修改。');
  const payload = {
    card_id: card.id, version,
    display: { ...welcome, name: clean(display.name, 80), description: clean(display.description, 300), category: clean(display.category || '自定义', 80), icon: clean(display.icon || '/commerce/reference/director-custom.png', 500), recommended: display.recommended === true, sortOrder: Number(display.sortOrder) || 0, visibility: ['members', 'admins', 'hidden'].includes(String(display.visibility)) ? display.visibility : 'admins' },
    material_slots: slots, input_fields: fields, executor_type: executorType,
    prompt_version_id: UUID.test(String(raw.promptVersionId || '')) ? raw.promptVersionId : null,
    knowledge_document_ids: ids(raw.knowledgeDocumentIds), output_contract: object(raw.outputContract), quality_rules: object(raw.qualityRules),
    model_policy: object(raw.modelPolicy), video_defaults: object(raw.videoDefaults), test_cases: array(raw.testCases),
    status: 'draft', validation_result: {}, change_note: clean(raw.changeNote, 500), created_by: actorId,
  };
  const inserted = await db.from('commerce_card_versions').insert(payload).select('*').single();
  if (inserted.error) throw Error(`保存卡片版本失败：${inserted.error.message}`);
  await db.from('commerce_cards').update({ status: 'draft', updated_at: new Date().toISOString() }).eq('id', card.id);
  return inserted.data;
}

export async function cardPromptHistory(key:string){
  if(!key||key.length>120||key.startsWith('role.'))throw Error('请选择卡片提示词。');
  const result=await getSupabaseAdminClient().from('commerce_prompt_versions')
    .select('id,prompt_key,version,name,content,created_at,status').eq('prompt_key',key)
    .order('version',{ascending:false}).limit(PROMPT_HISTORY_SIZE);
  if(result.error)throw Error('暂时无法读取本卡提示词记录。');
  return (result.data||[]) as Row[];
}

export async function savePromptDraft(actorId: string, raw: Row) {
  const promptKey = clean(raw.promptKey, 120); let content = clean(raw.content, 50_000), name = clean(raw.name, 160);
  if(raw.kind==='card-history'){
    const history=await cardPromptHistory(promptKey);
    const copy=restorePromptBody(history,promptKey,String(raw.restoreVersionId||''),Number(raw.expectedLatest));
    content=copy.content;name=copy.name;raw={...raw,changeNote:copy.changeNote};
  }
  if(raw.kind==='director-instructions'){
    const key=promptKey.slice('director.'.length);
    if(!promptKey.startsWith('director.')||!KEY.test(key)||!content)throw Error('请核对编导标识和系统提示词');
    if(String(raw.content||'').trim().length>50000)throw Error('提示词最多 50000 字');
    if(content.includes('【runtime:director-script-v2】')||content.includes('【回复业务协议 director-script/v2】'))throw Error('请仅填写编导职责和方法，系统会自动附加脚本格式');
    content=compileDirectorPromptLayers([
      {kind:'skill',id:'admin-director',content,sourceId:'fire-agent-independent-core'},
      {kind:'runtime',id:'director-script-v2',content:directorOutputContract+'\n本编导 skillKey 为 '+key+'。严格沿用本轮语言、时长和声音设置。',sourceId:'fire-agent-independent-core'},
    ]);
  }
  if(raw.kind==='role'||promptKey.startsWith(rolePrefix)){
    if(raw.kind!=='role'||!/^role\.[a-z0-9-]{3,80}$/.test(promptKey))throw Error('请在角色库编辑角色和绑定范围');
    const definition=readRole(raw.definition);
    const overview=await commerceAdminOverview();
    const targets=new Set(roleEntries(overview.cards,overview.cardVersions).map(row=>row.key));
    if(definition.enabled&&definition.targets.some(key=>!targets.has(key)))throw Error('入口已变化，请重新读取前台卡片');
    content=JSON.stringify(definition);
  }
  if (!promptKey || !name || !content) throw Error('提示词标识、名称和正文必填');
  const version = await nextVersion('commerce_prompt_versions', 'prompt_key', promptKey);
  if(raw.expectedLatest!==undefined&&Number(raw.expectedLatest)!==version-1)throw Error('提示词已有更新，请刷新后再保存。');
  if(raw.kind==='role'&&raw.baseVersion!==version-1)throw Error('该角色有更新，请重新读取后再保存');
  const result = await getSupabaseAdminClient().from('commerce_prompt_versions').insert({ prompt_key: promptKey, version, name, content, source: 'independent-implementation', change_note: clean(raw.changeNote, 500), status: 'draft', created_by: actorId }).select('*').single();
  if (result.error) throw Error(`保存提示词版本失败：${result.error.message}`); return result.data;
}

export async function bindDirectorPromptDraft(actorId: string, cardVersionId: string, promptVersionId: string) {
  if (!UUID.test(cardVersionId) || !UUID.test(promptVersionId)) throw Error('编导卡片或提示词版本无效');
  const configuration = await primePublishedCommerceConfiguration({ force: true, required: false });
  const live = configuration?.cards.find(item => item.id === cardVersionId && item.executorType === 'director');
  const [row] = await rows('commerce_card_versions',[cardVersionId]);
  if(row.executor_type!=='director'||(!live&&!['draft','pending_validation','validated'].includes(String(row.status))))throw Error('当前编导卡片已变化，请重新读取');
  const [identity]=await rows('commerce_cards',[String(row.card_id)]);
  if(Number(row.version)+1!==await nextVersion('commerce_card_versions','card_id',String(row.card_id)))throw Error('存在更新的卡片草稿，请从卡片中心读取最新版本再绑定');
  const card=live||commerceCardVersion(row,String(identity.stable_key));
  const currentPrompt = live&&configuration?.prompts.find(item => card.promptVersionId ? item.id === card.promptVersionId : item.promptKey === `director.${card.stableKey}`);
  const expectedKey = currentPrompt?.promptKey ?? `director.${card.stableKey}`;
  const selected = await getSupabaseAdminClient().from('commerce_prompt_versions').select('id,prompt_key,status').eq('id', promptVersionId).maybeSingle();
  if (selected.error || selected.data?.status !== 'draft' || selected.data.prompt_key !== expectedKey) throw Error('请选择此编导的提示词草稿');
  return saveCardDraft(actorId, { ...card, baseVersionId:cardVersionId, testCases:[],promptVersionId, changeNote: '更新编导绑定的提示词版本' });
}

export async function saveKnowledgeDraft(actorId: string, raw: Row) {
  const knowledgeKey = clean(raw.knowledgeKey, 120); const content = clean(raw.content, 100_000); const name = clean(raw.name, 160);
  if (!knowledgeKey || !name || !content) throw Error('知识标识、名称和正文必填');
  const version = await nextVersion('commerce_knowledge_documents', 'knowledge_key', knowledgeKey);
  const result = await getSupabaseAdminClient().from('commerce_knowledge_documents').insert({ knowledge_key: knowledgeKey, version, name, content, enabled: raw.enabled !== false, applicable_card_keys: array(raw.applicableCardKeys).map(String), change_note: clean(raw.changeNote, 500), status: 'draft', created_by: actorId }).select('*').single();
  if (result.error) throw Error(`保存知识版本失败：${result.error.message}`); return result.data;
}

export async function saveRouteDraft(actorId: string, raw: Row) {
  const operationId = clean(raw.operationId, 160); const kind = clean(raw.modelKind, 20) as Kind;
  if (!operationId || !['agent', 'image', 'video'].includes(kind)) throw Error('功能路由标识或模型类型无效');
  const primaryModelId = clean(raw.primaryModelId, 200); if (!primaryModelId) throw Error('主模型必填');
  const fallbackModelIds=array(raw.fallbackModelIds).map((value)=>clean(value,200)).filter(Boolean);if(new Set(fallbackModelIds).size!==fallbackModelIds.length||fallbackModelIds.includes(primaryModelId))throw Error('候补模型不能重复或与主模型相同');
  const director=operationId.startsWith('director.');
  if(director&&(kind!=='agent'||raw.userSelectable===true))throw Error('编导卡请指定后台对话模型');
  const available = await models(kind,director);
  for(const modelId of [primaryModelId,...fallbackModelIds]){
    const model=available.find(entry=>modelMatchesIdentifier(entry,modelId));
    if(!model)throw Error('模型不在主站可用目录中');
    if(raw.userSelectable===true&&kind!=='video'&&!isCuratedConfigurationSelectable(kind,modelId,model))throw Error('请选用主站已支持的对话或生图模型');
    if(director){
      const readiness=directorModelReadiness(model);
      if(!readiness.ready)throw Error(readiness.reason);
    }
  }
  const version = await nextVersion('commerce_operation_routes', 'operation_id', operationId);
  const capabilityRequirements={...object(raw.capabilityRequirements),...fixedOperationRequirements(operationId)};rejectExecutableConfiguration(capabilityRequirements,'能力要求');
  const result = await getSupabaseAdminClient().from('commerce_operation_routes').insert({ operation_id: operationId, version, label: clean(raw.label || operationId, 200), model_kind: kind, primary_model_id: primaryModelId, fallback_model_ids: fallbackModelIds, capability_requirements: capabilityRequirements, user_selectable: raw.userSelectable === true, status: 'draft', change_note: clean(raw.changeNote, 500), created_by: actorId }).select('*').single();
  if (result.error) throw Error(`保存功能路由失败：${result.error.message}`); return result.data;
}

export async function saveRouteDraftBatch(actorId: string, raw: Row) {
  const operationIds = [...new Set(array(raw.operationIds).map((value) => clean(value, 160)).filter(Boolean))];
  const primaryModelId = clean(raw.primaryModelId, 200);
  if (!operationIds.length) throw Error('请至少选择一个功能');
  if (operationIds.length > 50) throw Error('单次批量最多 50 个功能');
  if (!primaryModelId) throw Error('主模型必填');
  const db = getSupabaseAdminClient();
  const existing = await db.from('commerce_operation_routes').select('*').in('operation_id', operationIds).order('version', { ascending: false });
  if (existing.error) throw Error(`读取现有路由失败：${existing.error.message}`);
  const latestByOperation = new Map<string, Row>();
  for (const row of existing.data || []) { const key = String(row.operation_id || ''); if (key && !latestByOperation.has(key)) latestByOperation.set(key, row); }
  const results: { operationId: string; version?: number; error?: string }[] = [];
  for (const operationId of operationIds) {
    const prior = latestByOperation.get(operationId);
    try {
      const saved = await saveRouteDraft(actorId, {
        operationId,
        label: prior ? String(prior.label || operationId) : operationId,
        modelKind: prior ? String(prior.model_kind || 'agent') : 'agent',
        primaryModelId,
        fallbackModelIds: prior ? array(prior.fallback_model_ids) : [],
        userSelectable: prior ? prior.user_selectable === true : false,
        capabilityRequirements: prior ? object(prior.capability_requirements) : {},
        changeNote: clean(raw.changeNote, 500) || `批量设置主模型 ${primaryModelId}`,
      });
      results.push({ operationId, version: Number(saved.version) || undefined });
    } catch (error) {
      results.push({ operationId, error: error instanceof Error ? error.message : '保存失败' });
    }
  }
  return results;
}

async function rows(table: string, selectedIds: string[]): Promise<Row[]> { if (!selectedIds.length) return []; const result = await getSupabaseAdminClient().from(table).select('*').in('id', selectedIds); if (result.error || (result.data || []).length !== selectedIds.length) throw Error(`${table} 所选版本不完整`); return result.data || []; }

export async function validateReleaseManifest(manifest: CommerceReleaseManifest, migrationBaseline = false, reportMissingScore?: (id: string, issue: string) => void) {
  function missingScore(id: unknown, issue: string) {
    issues.push(issue);
    reportMissingScore?.(String(id), issue);
  }
  const issues: string[] = [];
  const warnings: string[] = [];
  if (manifest.schema !== 'commerce-config/v1') issues.push('配置协议版本无效');
  const [cards, prompts, knowledge, routes] = await Promise.all([rows('commerce_card_versions', ids(manifest.cardVersionIds)), rows('commerce_prompt_versions', ids(manifest.promptVersionIds)), rows('commerce_knowledge_documents', ids(manifest.knowledgeDocumentIds)), rows('commerce_operation_routes', ids(manifest.operationRouteIds))]);
  let bindings=new Map<string,RoleBinding>();
  if(prompts.some(row=>String(row.prompt_key).startsWith(rolePrefix))){
    const identities=await rows('commerce_cards',Array.from(new Set(cards.map(row=>String(row.card_id)))));
    try{bindings=releaseRoleIndex(prompts,cards,routes,new Map(identities.map(row=>[String(row.id),String(row.stable_key)])));}
    catch(error){issues.push(error instanceof Error?error.message:'角色绑定无效');}
    for(const card of cards){
      const id=String(card.card_id),key=identities.find(item=>String(item.id)===id)?.stable_key;
      if(card.executor_type==='director'&&bindings.has('director.'+key)&&object(card.model_policy).operationId!=='director.'+key)issues.push('卡片 '+key+' 与角色的功能路由不一致');
    }
  }
  const cardAcceptance=migrationBaseline?new Map<string,Row>():await commerceCardAcceptanceIndex();
  if (!cards.length) issues.push('至少需要一张卡片'); if (!prompts.length) issues.push('至少需要一个提示词版本'); if (!routes.length) issues.push('至少需要一条功能路由');
  const promptIds = new Set(prompts.map((row) => String(row.id))); const knowledgeIds = new Set(knowledge.map((row) => String(row.id)));
  for (const card of cards) {
    if (['disabled','archived'].includes(String(card.status))) issues.push(`卡片版本 ${card.id} 已停用或归档`);
    if (card.prompt_version_id && !promptIds.has(String(card.prompt_version_id))) issues.push(`卡片版本 ${card.id} 的提示词未进入同一发布`);
    for (const id of array(card.knowledge_document_ids).map(String)) if (!knowledgeIds.has(id)) issues.push(`卡片版本 ${card.id} 的知识版本未进入同一发布`);
    const testCases=array(card.test_cases);if (!migrationBaseline && (testCases.length < 3||testCases.some((item)=>object(item).status!=='passed'))) issues.push(`卡片版本 ${card.id} 的三个管理员测试案例尚未全部通过`);
    if(!migrationBaseline&&(!Object.keys(object(card.output_contract)).length||!Object.keys(object(card.quality_rules)).length))issues.push(`卡片版本 ${card.id} 缺少输出合同或质检规则`);
    const contractHash=cardContractHash(card,bindings.get(String(object(card.model_policy).operationId))?.versionId),standardEvidence=cardAcceptance.get(cardAcceptanceKey(String(card.id),contractHash,'standard'));
    if (!migrationBaseline && (!standardEvidence || Number(standardEvidence.overall_score) < 90)) missingScore(card.id, `卡片版本 ${card.id} 尚未达到 90 分并通过标准创作真实 canary`);
    if (!migrationBaseline && String(card.executor_type)==='director') {
      if(object(card.model_policy).operationId==='director.default-director'){
        const sources=prompts.map(p=>({id:String(p.id),version:Number(p.version),promptKey:String(p.prompt_key),content:String(p.content??'')}));
        for(const [target,binding] of bindings){
          if(!target.startsWith('scene.'))continue;
          const task=target.slice(6);
          if(!isDirectorScene(task))continue; // Unknown bindings are rejected by releaseRoleIndex.
          try{
            const scene=trialScene({stableKey:'default-director',executorType:'director',modelPolicy:object(card.model_policy)},task,sources);
            const hash=cardContractHash(card,binding.versionId,scene);
            for(const kind of ['standard','revision'] as const){
              const evidence=cardAcceptance.get(cardAcceptanceKey(String(card.id),hash,kind));
              if(!evidence||!(Number(evidence.overall_score)>=90))issues.push('场景「'+directorScenes[task].name+'」角色 v'+binding.version+' 缺少同场景通过的'+(kind==='revision'?'改稿':'标准创作')+'记录');
            }
          }catch(error){issues.push(error instanceof Error?error.message:'场景提示词配置无效');}
        }
      }
      const revisionEvidence=cardAcceptance.get(cardAcceptanceKey(String(card.id),contractHash,'revision'));
      if(!revisionEvidence||Number(revisionEvidence.overall_score)<90)missingScore(card.id, `编导卡片版本 ${card.id} 尚未达到 90 分并通过局部改稿真实 canary`);
    }
  }
  const operationIds=routes.map((route)=>String(route.operation_id));if(new Set(operationIds).size!==operationIds.length)issues.push('同一发布不能包含同一功能的多个路由版本');
  const catalogs=new Map<Kind,Awaited<ReturnType<typeof models>>>();for(const kind of ['agent','image','video'] as const)catalogs.set(kind,await models(kind));
  const directorModels=routes.some(row=>String(row.operation_id).startsWith('director.'))?await models('agent',true):[];
  const acceptance=await commerceModelAcceptanceIndex();
  const accepted=(model:Awaited<ReturnType<typeof models>>[number]|undefined)=>Boolean(model&&(usesCuratedMainCatalogDirectExecution(model.kind)&&curatedMainCatalogExecutionReadiness(model).ready||acceptance.has(commerceModelAcceptanceKey(model.kind,model.id,model.configHash))));
  for (const route of routes) {
    const kind = String(route.model_kind) as Kind;
    if(!['agent','image','video'].includes(kind)){issues.push(`路由 ${route.operation_id} 模型类型无效`);continue;}
    if(['disabled','archived'].includes(String(route.status)))issues.push(`路由 ${route.operation_id} 已停用或归档`);
    if(route.user_selectable===true&&kind!=='video'&&![String(route.primary_model_id),...array(route.fallback_model_ids).map(String)].every(modelId=>isCuratedConfigurationSelectable(kind,modelId,catalogs.get(kind)?.find(model=>modelMatchesIdentifier(model,modelId)))))issues.push(`路由 ${route.operation_id} 的普通用户选模超出带货 Agent 已审核白名单`);
    const fallbackIds=array(route.fallback_model_ids).map(String);if(new Set(fallbackIds).size!==fallbackIds.length||fallbackIds.includes(String(route.primary_model_id)))issues.push(`路由 ${route.operation_id} 的候补模型重复或与主模型相同`);
    const storedRequirements=object(route.capability_requirements),fixedRequirements=fixedOperationRequirements(String(route.operation_id));
    for(const [key,value] of Object.entries(fixedRequirements))if(storedRequirements[key]!==value)issues.push(`路由 ${route.operation_id} 缺少固定能力要求 ${key}`);
    const requirements={...storedRequirements,...fixedRequirements};
    const catalog=kind==='agent'&&String(route.operation_id).startsWith('director.')?directorModels:catalogs.get(kind)||[];for(const [index,modelId] of [String(route.primary_model_id),...fallbackIds].entries()){const model=catalog.find((entry)=>modelMatchesIdentifier(entry,modelId));issues.push(...modelRequirementIssues(`路由 ${route.operation_id} 的${index===0?'主模型':`候补模型${index}`} ${modelId}`,model,migrationBaseline,accepted(model),requirements,warnings,String(route.operation_id).startsWith('director.')));}
  }
  for (const kind of ['agent', 'image', 'video'] as const){const modelId=manifest.defaultModels[kind];if(!modelId)issues.push(`缺少 ${kind} 默认模型`);else{const model=catalogs.get(kind)?.find((entry)=>modelMatchesIdentifier(entry,modelId));issues.push(...modelRequirementIssues(`${kind} 默认模型 ${modelId}`,model,migrationBaseline,accepted(model),{},warnings));}}
  return { ok: issues.length === 0, issues, warnings: [...new Set(warnings)], counts: { cards: cards.length, prompts: prompts.length, knowledge: knowledge.length, routes: routes.length }, migrationBaseline, checkedAt: new Date().toISOString() };
}

export async function createReleaseDraft(actorId: string, raw: Row, scopedBase?: { releaseId: string | null; manifestSha256: string | null }) {
  const manifest: CommerceReleaseManifest = { schema: 'commerce-config/v1', cardVersionIds: ids(raw.cardVersionIds), promptVersionIds: ids(raw.promptVersionIds), knowledgeDocumentIds: ids(raw.knowledgeDocumentIds), operationRouteIds: ids(raw.operationRouteIds), defaultModels: object(raw.defaultModels) as CommerceReleaseManifest['defaultModels'] };
  const validation = await validateReleaseManifest(manifest, false);
  const { data: latest, error: latestError } = await getSupabaseAdminClient().from('commerce_config_releases').select('release_version').order('release_version', { ascending: false }).limit(1);
  if (latestError) throw Error('读取发布序号失败');
  const result = await getSupabaseAdminClient().from('commerce_config_releases').insert({ release_version: Number(latest?.[0]?.release_version || 0) + 1, status: validation.ok ? 'validated' : 'draft', is_current: false, manifest, validation_result: scopedBase ? {...validation, scopedBase} : validation, manifest_sha256: manifestHash(manifest), created_by: actorId }).select('*').single();
  if (result.error) throw Error(`创建发布候选失败：${result.error.message}`); return result.data;
}

const SCOPED_COLLECTIONS = [
  { field: 'cardVersionIds', table: 'commerce_card_versions', key: 'card_id' },
  { field: 'promptVersionIds', table: 'commerce_prompt_versions', key: 'prompt_key' },
  { field: 'knowledgeDocumentIds', table: 'commerce_knowledge_documents', key: 'knowledge_key' },
  { field: 'operationRouteIds', table: 'commerce_operation_routes', key: 'operation_id' },
] as const;

export function applySelectedCommerceVersions(
  base: string[],
  selected: Row[],
  baseRows: Row[],
  key: string,
  omitDisabled = false,
) {
  const chosenKeys = new Set<string>();
  const identityByVersionId = new Map(baseRows.map(row => [String(row.id), String(row[key] || '')]));
  const result = new Map<string, string>();
  for (const versionId of base) {
    const identity = identityByVersionId.get(versionId);
    if (!identity || result.has(identity)) throw Error('当前配置中的版本记录不完整');
    result.set(identity, versionId);
  }
  for (const row of selected) {
    const identity = String(row[key] || '');
    if (!identity || chosenKeys.has(identity)) throw Error('同一个功能只能选择一个版本');
    if (!['draft', 'pending_validation', 'validated'].includes(String(row.status))) throw Error('所选版本不是可发布草稿');
    chosenKeys.add(identity);
    if (omitDisabled && row.enabled === false) result.delete(identity);
    else result.set(identity, String(row.id));
  }
  return [...result.values()];
}

export async function createScopedReleaseDraft(actorId: string, raw: Row) {
  const {manifest, scopedBase} = await scopedReleaseSelection(raw);
  return createReleaseDraft(actorId, {...manifest}, scopedBase);
}

export async function scopedReleaseSelection(raw: Row) {
  const current = await getSupabaseAdminClient().from('commerce_config_releases')
    .select('id,manifest,manifest_sha256').eq('is_current',true).eq('status','published').maybeSingle();
  if (current.error) throw Error('无法读取当前发布版本');
  const currentId = current.data ? String(current.data.id) : null;
  if ((raw.baseReleaseId ?? null) !== currentId) throw Error('当前发布版本已变化，请刷新后重选');
  const base = current.data?.manifest as CommerceReleaseManifest | undefined;
  const changes = object(raw.versions);
  const allowed = new Set<string>(SCOPED_COLLECTIONS.map(item=>item.field));
  if (Object.keys(changes).some(key=>!allowed.has(key))) throw Error('配置范围包含无效版本类型');
  const selectedIds = SCOPED_COLLECTIONS.map(item=>ids(changes[item.field]));
  if (!selectedIds.some(values=>values.length)) throw Error('请选择本次要发布的草稿');
  const collections = await Promise.all(SCOPED_COLLECTIONS.map(async (item,index)=>{
    const before = ids(base?.[item.field]);
    if (!selectedIds[index].length) return [item.field,before] as const;
    const [currentRows,selected] = await Promise.all([rows(item.table,before),rows(item.table,selectedIds[index])]);
    return [item.field,applySelectedCommerceVersions(before,selected,currentRows,item.key,item.field==='knowledgeDocumentIds')] as const;
  }));
  const manifest = {schema:'commerce-config/v1', ...Object.fromEntries(collections),
    defaultModels:base?.defaultModels??raw.defaultModels} as CommerceReleaseManifest;
  return {manifest, scopedBase:{releaseId:currentId,manifestSha256:current.data ? String(current.data.manifest_sha256) : null}};
}

function scopedBaseMetadata(row: Row) {
  const scopedBase = object(row.validation_result).scopedBase;
  return scopedBase ? {scopedBase} : {};
}

export async function validateReleaseCandidate(releaseId:string){
  if(!UUID.test(releaseId))throw Error('发布版本 ID 无效');
  const db=getSupabaseAdminClient();const existing=await db.from('commerce_config_releases').select('*').eq('id',releaseId).maybeSingle();
  if(existing.error||!existing.data)throw Error('发布候选不存在');
  if(existing.data.is_current===true||!['draft','validated'].includes(String(existing.data.status)))throw Error('只能重新校验未发布候选');
  if(object(existing.data.validation_result).migrationBaseline===true)throw Error('迁移基线使用专门的只读发布门禁');
  const validation=await validateReleaseManifest(existing.data.manifest as CommerceReleaseManifest,false);
  const updated=await db.from('commerce_config_releases').update({status:validation.ok?'validated':'draft',validation_result:{...validation,...scopedBaseMetadata(existing.data)}}).eq('id',releaseId).eq('is_current',false).select('*').maybeSingle();
  if(updated.error||!updated.data)throw Error('发布候选在校验期间已经变化，请重新读取');
  return updated.data;
}

export async function createMigrationBaselineRelease(actorId: string, raw: Row) {
  const sourceReleaseId=clean(raw.sourceReleaseId,80);if(!UUID.test(sourceReleaseId))throw Error('迁移来源版本 ID 无效');
  const db=getSupabaseAdminClient();const [source,current]=await Promise.all([
    db.from('commerce_config_releases').select('*').eq('id',sourceReleaseId).maybeSingle(),
    db.from('commerce_config_releases').select('id').eq('is_current',true).limit(1).maybeSingle(),
  ]);
  if(source.error||!source.data||object(source.data.validation_result).migrationBaseline!==true||!object(source.data.validation_result).migrationSha256)throw Error('迁移来源不是已审计的首个配置草稿');
  if(current.error)throw Error('核对当前配置发布状态失败');if(current.data)throw Error('迁移基线只能在尚无当前发布版本时创建');
  const manifest:CommerceReleaseManifest={schema:'commerce-config/v1',cardVersionIds:ids(raw.cardVersionIds),promptVersionIds:ids(raw.promptVersionIds),knowledgeDocumentIds:ids(raw.knowledgeDocumentIds),operationRouteIds:ids(raw.operationRouteIds),defaultModels:object(raw.defaultModels) as CommerceReleaseManifest['defaultModels']};
  const validation=await validateReleaseManifest(manifest,true);const latest=await db.from('commerce_config_releases').select('release_version').order('release_version',{ascending:false}).limit(1);if(latest.error)throw Error('读取发布序号失败');
  const result=await db.from('commerce_config_releases').insert({release_version:Number(latest.data?.[0]?.release_version||0)+1,status:validation.ok?'validated':'draft',is_current:false,manifest,validation_result:{...validation,migrationBaseline:true,productionCanaryComplete:false,migrationSha256:object(source.data.validation_result).migrationSha256,sourceReleaseId},manifest_sha256:manifestHash(manifest),change_note:'首个共享配置迁移基线；只读验收，付费任务保持关闭',created_by:actorId}).select('*').single();
  if(result.error)throw Error(`创建迁移基线候选失败：${result.error.message}`);return result.data;
}

export async function createMigrationBaselinePatchRelease(actorId:string,raw:Row){
  const sourceReleaseId=clean(raw.sourceReleaseId,80);if(!UUID.test(sourceReleaseId))throw Error('迁移基线版本 ID 无效');
  const db=getSupabaseAdminClient();const [source,history]=await Promise.all([
    db.from('commerce_config_releases').select('*').eq('id',sourceReleaseId).eq('is_current',true).maybeSingle(),
    db.from('commerce_config_releases').select('id,validation_result').order('release_version',{ascending:true}).limit(100),
  ]);
  const sourceValidation=object(source.data?.validation_result);
  if(source.error||!source.data||sourceValidation.migrationBaseline!==true)throw Error('只有当前迁移基线可以创建修订版本');
  if(history.error)throw Error('迁移基线血缘暂不可读取');const provenance=(history.data||[]).find((row:Row)=>object(row.validation_result).migrationBaseline===true&&object(row.validation_result).migrationSha256);
  const migrationSha256=sourceValidation.migrationSha256||object(provenance?.validation_result).migrationSha256;if(!migrationSha256)throw Error('当前迁移基线缺少可验证血缘');
  const manifest:CommerceReleaseManifest={schema:'commerce-config/v1',cardVersionIds:ids(raw.cardVersionIds),promptVersionIds:ids(raw.promptVersionIds),knowledgeDocumentIds:ids(raw.knowledgeDocumentIds),operationRouteIds:ids(raw.operationRouteIds),defaultModels:object(raw.defaultModels) as CommerceReleaseManifest['defaultModels']};
  const validation=await validateReleaseManifest(manifest,true);const latest=await db.from('commerce_config_releases').select('release_version').order('release_version',{ascending:false}).limit(1);if(latest.error)throw Error('读取发布序号失败');
  const result=await db.from('commerce_config_releases').insert({release_version:Number(latest.data?.[0]?.release_version||0)+1,status:validation.ok?'validated':'draft',is_current:false,manifest,validation_result:{...validation,migrationBaseline:true,migrationBaselinePatch:true,productionCanaryComplete:false,migrationSha256,sourceReleaseId,...(!sourceValidation.migrationSha256&&provenance?.id?{migrationProvenanceRecoveredFrom:provenance.id}:{})},manifest_sha256:manifestHash(manifest),change_note:clean(raw.changeNote||'修复迁移基线配置；付费任务保持关闭',500),created_by:actorId}).select('*').single();
  if(result.error)throw Error(`创建迁移基线修订失败：${result.error.message}`);return result.data;
}

export async function previewReleaseDifference(releaseId:string):Promise<CommerceReleasePreview>{
  if(!UUID.test(releaseId))throw Error('发布版本 ID 无效');
  const db=getSupabaseAdminClient();
  const [candidate,current]=await Promise.all([
    db.from('commerce_config_releases').select('*').eq('id',releaseId).maybeSingle(),
    db.from('commerce_config_releases').select('*').eq('is_current',true).eq('status','published').limit(1).maybeSingle(),
  ]);
  if(candidate.error||!candidate.data)throw Error('发布候选不存在');
  if(current.error)throw Error(`读取当前发布失败：${current.error.message}`);
  if(candidate.data.is_current===true||!['draft','validated'].includes(String(candidate.data.status)))throw Error('只能预览未发布候选');
  const scopedBase = scopedBaseMetadata(candidate.data).scopedBase;
  if(scopedBase){
    const base=object(scopedBase);
    if(base.releaseId!==(current.data?.id??null)||base.manifestSha256!==(current.data?.manifest_sha256??null)){
      throw Error('此候选所基于的已发布版本已经变化，请刷新后重新组装');
    }
  }
  const candidateManifest=candidate.data.manifest as CommerceReleaseManifest;
  const currentManifest=current.data?.manifest as CommerceReleaseManifest|undefined;
  const value:Omit<CommerceReleasePreview,'previewSha256'>={
    schema:'commerce-release-preview/v1',
    current:current.data?{releaseId:String(current.data.id),releaseVersion:Number(current.data.release_version),manifestSha256:String(current.data.manifest_sha256)}:null,
    candidate:{releaseId:String(candidate.data.id),releaseVersion:Number(candidate.data.release_version),manifestSha256:String(candidate.data.manifest_sha256),status:String(candidate.data.status)},
    diff:diffCommerceReleaseManifests(currentManifest||null,candidateManifest),
  };
  return {...value,previewSha256:sha256(value)};
}

export async function publishRelease(actorId: string, releaseId: string, migrationBaseline = false, expectedPreviewSha256?:string) {
  if (!UUID.test(releaseId)) throw Error('发布版本 ID 无效');
  const preview=await previewReleaseDifference(releaseId);
  if(!expectedPreviewSha256||expectedPreviewSha256!==preview.previewSha256)throw Error('发布差异预览已缺失或过期，请重新预览后再发布');
  const db = getSupabaseAdminClient(); const existing = await db.from('commerce_config_releases').select('*').eq('id', releaseId).maybeSingle();
  if (existing.error || !existing.data) throw Error('发布候选不存在');
  if(String(existing.data.manifest_sha256)!==preview.candidate.manifestSha256)throw Error('发布候选在预览后已经变化，请重新预览');
  if (migrationBaseline && object(existing.data.validation_result).migrationBaseline !== true) throw Error('只有迁移脚本生成的首个基线候选可以使用迁移发布门禁');
  const manifest = existing.data.manifest as CommerceReleaseManifest; const validation = await validateReleaseManifest(manifest, migrationBaseline);const priorValidation=object(existing.data.validation_result);
  const publishedValidation=migrationBaseline?{...validation,migrationBaseline:true,productionCanaryComplete:false,...(priorValidation.migrationSha256?{migrationSha256:priorValidation.migrationSha256}:{}),...(priorValidation.sourceReleaseId?{sourceReleaseId:priorValidation.sourceReleaseId}:{}),...(priorValidation.migrationBaselinePatch?{migrationBaselinePatch:true}:{}),...(priorValidation.migrationProvenanceRecoveredFrom?{migrationProvenanceRecoveredFrom:priorValidation.migrationProvenanceRecoveredFrom}:{})}:{...validation,...scopedBaseMetadata(existing.data)};
  if (!validation.ok) { await db.from('commerce_config_releases').update({ status: 'draft', validation_result: publishedValidation }).eq('id', releaseId); throw Error(`发布校验未通过：${validation.issues.join('；')}`); }
  return commitCheckedRelease(actorId,preview,publishedValidation);
}

async function commitCheckedRelease(actorId: string, preview: CommerceReleasePreview, publishedValidation: Row) {
  const releaseId=preview.candidate.releaseId;
  const db=getSupabaseAdminClient();
  const staged=await db.from('commerce_config_releases').update({ status: 'validated', validation_result: publishedValidation }).eq('id',releaseId)
    .eq('manifest_sha256',preview.candidate.manifestSha256).eq('is_current',false).in('status',['draft','validated']).select('id,manifest_sha256').maybeSingle();
  if(staged.error||!staged.data||String(staged.data.manifest_sha256)!==preview.candidate.manifestSha256)throw Error('发布候选在校验后已经变化，请重新预览');
  const result = await db.rpc('publish_commerce_config_release_atomic', {
    p_release_id: releaseId,
    p_actor_id: actorId,
    p_expected_candidate_sha: preview.candidate.manifestSha256,
    p_expected_current_id: preview.current?.releaseId||null,
    p_expected_current_sha: preview.current?.manifestSha256||null,
  });
  if (result.error) throw Error(`原子发布失败：${result.error.message}`);
  const readback=await db.from('commerce_config_releases').select('id,status,is_current,manifest_sha256,release_version').eq('id',releaseId).maybeSingle();
  if(readback.error||!readback.data||readback.data.status!=='published'||readback.data.is_current!==true||String(readback.data.manifest_sha256)!==preview.candidate.manifestSha256)throw Error('原子发布后的数据库读回身份不一致');
  invalidatePublishedCommerceConfiguration();
  const runtime=await primePublishedCommerceConfiguration({force:true,required:true});
  if(!runtime||runtime.releaseId!==releaseId||runtime.manifestSha256!==preview.candidate.manifestSha256)throw Error('原子发布后的运行配置读回身份不一致');
  return readback.data;
}

// Local trials are independent of normal publish and migration approvals.
export async function activateLocalDirectors(request: import('next/server').NextRequest, actorId:string, raw:Row) {
  const {checkLocalDirectorTrial}=await import('./local-director-trial');
  const {preview,validation}=await checkLocalDirectorTrial(request,actorId,raw);
  return commitCheckedRelease(actorId,preview,validation);
}

export async function rollbackRelease(actorId: string, targetId: string) {
  if (!UUID.test(targetId)) throw Error('回滚目标 ID 无效');
  const db = getSupabaseAdminClient(); const target = await db.from('commerce_config_releases').select('*').eq('id', targetId).maybeSingle();
  if (target.error || !target.data) throw Error('回滚目标不存在');
  if(target.data.is_current===true||!['published','superseded'].includes(String(target.data.status)))throw Error('回滚目标必须是非当前的历史发布版本');
  const validation = await validateReleaseManifest(target.data.manifest as CommerceReleaseManifest, false);
  if (!validation.ok) throw Error(`回滚目标已不满足当前门禁：${validation.issues.join('；')}`);
  const latest = await db.from('commerce_config_releases').select('release_version').order('release_version', { ascending: false }).limit(1);
  const created = await db.from('commerce_config_releases').insert({ release_version: Number(latest.data?.[0]?.release_version || 0) + 1, status: 'validated', is_current: false, manifest: target.data.manifest, validation_result: { ...validation, rollbackTargetId: targetId }, manifest_sha256: target.data.manifest_sha256, rollback_target_id: targetId, created_by: actorId }).select('*').single();
  if (created.error) throw Error(`创建回滚版本失败：${created.error.message}`);
  return created.data;
}
