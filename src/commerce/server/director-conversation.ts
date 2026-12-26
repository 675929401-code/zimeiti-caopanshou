import {creativeWorkflows} from '../../features/commerce-studio/creative-workflows';
import {referenceNames} from '../shared/director-reference-names';
import {isDeepStrictEqual} from 'node:util';
import {db,get,put,transaction} from './store';
import type {JobInput,Job,Conversation} from './jobs';
import {createCommerceJobQuote} from './quotes';
import {findDirectorCard} from './director-catalog';
import {hasMerchantBrief} from '../shared/merchant-brief';
import {directorScenes,isDirectorScene} from '../shared/director-scenarios';
import {directorBeats} from '../shared/director-beats';
import {readAsset} from './assets';
import {DIRECTOR_OUTPUT_PROTOCOL,directorDisplayText,directorGenerationText,tidyDirectorJoins} from './director-output';
import {DirectorConflict,directorSourceConfigurationHash,requireDirector,synchronizeDirector,inspectDirectorMessage,validateDirectorReferences,validateDirectorSelections,verifyDirectorAudioReferences} from './director-turn-claim';
import type {DirectorApplication,DirectorConversation,DirectorPage,DirectorReference,DirectorSettings,DirectorTurnContext,DirectorVideoSettings} from './director-conversation-schema';
import {DIRECTOR_SCRIPT_MIN,DIRECTOR_SCRIPT_MAX,DIRECTOR_LANGUAGES} from '../shared/director-parameters';
import {COMMERCE_VIDEO_MAX_TOTAL_DURATION} from '../shared/video-generation-capabilities';

const uuid=(value:unknown)=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
import {normalizeDirectorSegments} from '../shared/director-duration-guide';

export function directorSettings(value:unknown):DirectorSettings {
  return readDirectorSettings(value,DIRECTOR_SCRIPT_MAX);
}
function readDirectorSettings(value:unknown,maximum:number):DirectorSettings {
  const raw=value as Partial<DirectorSettings>|null;
  const spec=findDirectorCard(raw?.skillKey||'');
  if(!raw||!spec||!Number.isInteger(raw.durationSeconds)||Number(raw.durationSeconds)<DIRECTOR_SCRIPT_MIN||Number(raw.durationSeconds)>maximum||!DIRECTOR_LANGUAGES.some(lang=>lang===raw.spokenLanguage)||typeof raw.generateAudio!=='boolean')throw new DirectorConflict(`请选择有效的编导场景、语言、声音和${DIRECTOR_SCRIPT_MIN}–${maximum}秒时长`,'DIRECTOR_SETTINGS_INVALID',400);
  const selections=raw.selections||{};
  if(typeof selections!=='object'||Array.isArray(selections)||Object.keys(selections).length>20||JSON.stringify(selections).length>8000||Object.entries(selections).some(([k,v])=>!k||k.length>80||!['string','boolean','number'].includes(typeof v)&&!(Array.isArray(v)&&v.every(x=>typeof x==='string'))||typeof v==='number'&&!Number.isFinite(v)))throw new DirectorConflict('编导选择项格式不正确','DIRECTOR_SELECTIONS_INVALID',400);
  if(raw.sceneTask!==undefined&&(!isDirectorScene(raw.sceneTask)||spec.key!=='default-director'))throw new DirectorConflict('创作场景与执行编导不匹配','DIRECTOR_SETTINGS_INVALID',400);
  const scriptSegments=normalizeDirectorSegments(raw.scriptSegments,raw.durationSeconds!);
  if(raw.scriptSegments!==undefined&&!scriptSegments)throw new DirectorConflict('分段时长与脚本总长不符，请重新核对时长','DIRECTOR_SETTINGS_INVALID',400);
  const settings={skillKey:spec.key,...(scriptSegments?{scriptSegments}:{}),...(raw.sceneTask?{sceneTask:raw.sceneTask}:{}),selections,spokenLanguage:raw.spokenLanguage!,durationSeconds:raw.durationSeconds!,generateAudio:raw.generateAudio};
  validateDirectorSelections(settings,spec);
  return settings;
}
export function openDirector(owner:string,id:string,settings:unknown) {
  if(!uuid(id))throw new DirectorConflict('会话编号无效','DIRECTOR_ID_INVALID',400);
  const normalized=directorSettings(settings);
  return transaction(()=>{
    const current=get<DirectorConversation>('director-conversations',id,owner);
    if(current){if(current.settings.sceneTask!==normalized.sceneTask)throw new DirectorConflict('请为不同创作场景新建会话','DIRECTOR_SKILL_CHANGED');return synchronizeDirector(owner,current);}
    if(db().prepare("SELECT id FROM records WHERE bucket='director-conversations' AND id=?").get(id))throw new DirectorConflict('会话不存在','DIRECTOR_NOT_FOUND',404);
    const now=Date.now();const value:DirectorConversation={id,createdAt:now,updatedAt:now,latestScriptMessageId:null,activeJobId:null,settings:normalized,messages:[]};
    // Existing same-owner conversations can be reopened; their actual completed jobs remain the source of truth.
    const legacy=get<Conversation>('conversations',id,owner);
    for(const m of legacy?.messages||[]){if(!m.jobId)continue;const j=get<Job>('jobs',m.jobId,owner);if(!j||j.input.purpose!=='director')continue;
      const settings=readDirectorSettings({skillKey:j.input.director||normalized.skillKey,selections:{},spokenLanguage:j.input.spokenLanguage||normalized.spokenLanguage,durationSeconds:j.input.scriptDuration||normalized.durationSeconds,generateAudio:j.input.generateAudio??true},COMMERCE_VIDEO_MAX_TOTAL_DURATION);
      const refs=(j.input.references||[]).map(r=>{const a=readAsset(r.id,owner);return {...r,instanceId:r.id,name:a?.name||'已失效素材',type:a?.type||''};});
      if(m.role==='assistant'&&j.status!=='succeeded')continue;
      value.messages.push({id:m.id,sequence:value.messages.length,role:m.role,content:m.content,status:'completed',jobId:j.id,operationId:j.input.requestId,baseMessageId:value.latestScriptMessageId,createdAt:j.createdAt,settings,references:refs,billing:{status:'unconfirmed'}});
      if(m.role==='assistant')value.latestScriptMessageId=m.id;
      else if(['queued','running','processing','unknown'].includes(j.status)){
        if(value.activeJobId&&value.activeJobId!==j.id)throw new DirectorConflict('旧会话有多个未结束任务，请先核对原任务','DIRECTOR_LEGACY_ACTIVE');
        value.messages.push({id:crypto.randomUUID(),sequence:value.messages.length,role:'assistant',content:j.text||'',status:j.status==='unknown'?'unknown':j.status==='queued'?'pending':'streaming',jobId:j.id,operationId:j.input.requestId,baseMessageId:value.latestScriptMessageId,createdAt:j.createdAt,settings,references:refs,billing:{status:'unconfirmed'}});value.activeJobId=j.id;
      }
    }
    return synchronizeDirector(owner,value);
  });
}
// These presets share the executor and its original billing identity. Only
// the generated two-line opening of the first user turn identifies the entry.
// Resolve it before slicing a conversation or filtering a page of history.
const workflowSignatures=creativeWorkflows.map(({director,name,direction,key})=>({
  key,director,prefix:'【'+name+'】\n'+direction+'\n',
}));
function conversationWorkflow(value:DirectorConversation){
  const first=value.messages[0];
  if(value.settings.sceneTask||first?.role!=='user')return;
  return workflowSignatures.find(item=>item.director===value.settings.skillKey&&(first.content+'\n').startsWith(item.prefix))?.key;
}
function workflowProjection(column:'value'|'c.value'){
  const rule=workflowSignatures.map(()=>`
    WHEN json_extract(${column},'$.settings.skillKey')=?
      AND instr(json_extract(${column},'$.messages[0].content')||char(10),?)=1 THEN ?`).join(' ');
  return {
    expression:`CASE WHEN coalesce(json_extract(${column},'$.settings.sceneTask'),'')=''
      AND json_extract(${column},'$.messages[0].role')='user' THEN CASE ${rule} ELSE '' END ELSE '' END`,
    args:workflowSignatures.flatMap(item=>[item.director,item.prefix,item.key]),
  };
}
/** One row per submitted turn. Never return raw replies or another owner's assets. */
export function recentDirectorTurns(owner:string,offset:number){
  if(!Number.isSafeInteger(offset)||offset<0)throw new DirectorConflict('记录页码无效','DIRECTOR_PAGE_INVALID',400);
  const workflow=workflowProjection('c.value');
  const rows=db().prepare(`SELECT j.id jobId, COALESCE(json_extract(j.value,'$.createdAt'),j.updated) AS time,
    json_extract(j.value,'$.input.conversationId') id,
    json_extract(j.value,'$.input.directorTurn.settings.skillKey') skill,
    json_extract(j.value,'$.input.directorTurn.settings.sceneTask') scene,
    substr(json_extract(j.value,'$.input.prompt'),1,80) title,
    json_extract(j.value,'$.status') status,
    ${workflow.expression} AS workflowKey
    FROM records j JOIN records c ON c.owner=j.owner AND c.bucket='director-conversations'
      AND c.id=json_extract(j.value,'$.input.conversationId')
    WHERE j.bucket='jobs' AND j.owner=?
      AND json_extract(j.value,'$.input.purpose')='director'
      AND json_extract(j.value,'$.input.directorTurn.settings.skillKey') IS NOT NULL
    ORDER BY time DESC,j.id DESC LIMIT 13 OFFSET ?`).all(...workflow.args,owner,offset);
  return {items:rows.slice(0,12),more:rows.length>12};
}

// Cancel a queued or preflight director job under the same write lock as dispatch.
// Never mark a dispatched order failed or refund it on a client timeout.
export function stopDirectorTurn(owner:string,id:string,jobId:string){
  return transaction(()=>{
    const conversation=requireDirector(owner,id);
    if(conversation.activeJobId!==jobId)throw new DirectorConflict('本轮状态已更新，请查看最新回复','DIRECTOR_JOB_CHANGED');
    const task=get<Job>('jobs',jobId,owner);
    if(!task||task.input.conversationId!==id||task.input.purpose!=='director')throw new DirectorConflict('未找到本次编导任务','DIRECTOR_JOB_MISSING');
    if(!task.dispatchedAt&&!task.billing&&task.directorBillsOnResult&&['queued','running'].includes(task.status)){
      task.status='failed';task.updatedAt=Date.now();task.error='已停止，本轮未提交给模型。';
      task.events=[...(task.events||[]),{at:task.updatedAt,stage:'cancelled-before-dispatch'}];
      put('jobs',jobId,owner,task);
    }
    const current=synchronizeDirector(owner,conversation);
    return {conversation:{...directorPage(current),...directorBillingView(owner,current)}};
  });
}

/** Only project the current member's visible conversation summaries. */
export function directorHistory(owner:string,skill:string,scene:string,offset:number,workflowKey='') {
  const presets=scene?[]:workflowSignatures.filter(item=>item.director===skill);
  if(workflowKey&&!presets.some(item=>item.key===workflowKey))throw new DirectorConflict('编导入口不匹配','DIRECTOR_PAGE_INVALID',400);
  const workflow=presets.length?workflowProjection('value'):undefined;
  if(!skill||skill.length>160||scene.length>160||!Number.isSafeInteger(offset)||offset<0)
    throw new DirectorConflict('会话筛选条件无效','DIRECTOR_PAGE_INVALID',400);
  const rows=db().prepare(`SELECT id,
    substr(json_extract(value,'$.messages[0].content'),1,100) AS title,
    json_extract(value,'$.messages[#-1].createdAt') AS time,
    json_extract(value,'$.messages[#-1].status') AS status
    FROM records WHERE bucket='director-conversations' AND owner=?
    AND json_extract(value,'$.settings.skillKey')=?
    AND coalesce(json_extract(value,'$.settings.sceneTask'),'')=?
    AND json_array_length(value,'$.messages')>0
    ${workflow?'AND ('+workflow.expression+')=?':''}
    ORDER BY time DESC,id DESC LIMIT 26 OFFSET ?`).all(owner,skill,scene,...(workflow?[...workflow.args,workflowKey]:[]),offset);
  return {items:rows.slice(0,25),more:rows.length>25};
}
export function readDirector(owner:string,id:string) {return transaction(()=>synchronizeDirector(owner,requireDirector(owner,id)));}
// Sum the whole conversation, once per job, independent of pagination and the
// number of replies on screen. RMB sale prices are not credit amounts.
export function directorSpend(owner:string,conversation:DirectorConversation){
  const ids=new Set(conversation.messages.filter(m=>m.role==='assistant'&&m.jobId&&m.status==='completed').map(m=>m.jobId!));
  let hundredths=0;
  for(const id of ids){
    const receipt=get<{status:string;creditsCharged?:number;refundedAt?:number}>('billing',id,owner);
    if(receipt?.refundedAt)continue;
    if(receipt?.status!=='revenue_recorded'||typeof receipt.creditsCharged!=='number'||
       !Number.isFinite(receipt.creditsCharged)||receipt.creditsCharged<0)return undefined;
    hundredths+=Math.round(receipt.creditsCharged*100);
  }
  return hundredths/100;
}
export function directorBillingView(owner:string,conversation:DirectorConversation){
  const latest=conversation.messages.at(-1);
  const id=latest?.role==='assistant'&&latest.status==='failed'?latest.jobId:undefined;
  const receipt=id?get<{status:string;amount?:number;creditsCharged?:number}>('billing',id,owner):undefined;
  const noCharge=receipt?.status==='not_charged'&&receipt.amount===0&&(receipt.creditsCharged??0)===0;
  return {settledCredits:directorSpend(owner,conversation),notChargedJobId:noCharge?id:undefined};
}
// Resolve an exact round before slicing. A recent item can be much older
// than the last page, including when several turns have the same brief.
export function directorTurnPage(value:DirectorConversation,jobId:string):DirectorPage {
  const index=value.messages.findIndex(message=>message.role==='user'&&message.jobId===jobId);
  if(index<0)throw new DirectorConflict('此轮记录已不可用，请刷新最近记录','DIRECTOR_TURN_MISSING',404);
  const messages=value.messages.slice(index,index+2).filter(m=>m.jobId===jobId);
  return {...directorPage({...value,messages}),workflowKey:conversationWorkflow(value)};
}
export function directorPage(value:DirectorConversation,before?:string|null,limit=20):DirectorPage {
  if(!Number.isInteger(limit)||limit<1||limit>50)throw new DirectorConflict('历史分页数量无效','DIRECTOR_PAGE_INVALID',400);
  const end=before?value.messages.findIndex(m=>m.id===before):value.messages.length;
  if(end<0)throw new DirectorConflict('历史消息游标失效，请重新读取','DIRECTOR_CURSOR_INVALID',400);
  const start=Math.max(0,end-limit),messages=value.messages.slice(start,end).map(message=>{
    // Read-only projection for both newly created and historical independent cards.
    const b=message.business,reply=b?.reply;
    if(message.role!=='assistant'||b?.state!=='ready'||reply?.schema!=='director-script/v2'||!reply.script)return message;
    return {...message,business:{...b,displayText:directorDisplayText(reply,message.references,true)}};
  });
  return {...value,workflowKey:conversationWorkflow(value),messages,hasMore:start>0,nextCursor:start>0?messages[0]?.id||null:null};
}
function directorTurnInput(owner:string,body:Record<string,unknown>,preflight=false) {
  if(!uuid(body.id)||!uuid(body.operationId)||!(body.expectedScriptMessageId===null||uuid(body.expectedScriptMessageId))||typeof body.message!=='string'||body.message.length>8000)throw new DirectorConflict('编导消息参数无效','DIRECTOR_TURN_INVALID',400);
  const settings=directorSettings(body.settings),references=validateDirectorReferences(owner,settings,body.references,body.message);
  const spec=findDirectorCard(settings.skillKey)!;
  const current=readDirector(owner,String(body.id));
  if(!current.latestScriptMessageId&&!references.length&&!hasMerchantBrief(body.message))throw new DirectorConflict('请补一句具体的生意或商品，或添加一张参考图。','DIRECTOR_SUBJECT_REQUIRED',400);
  if(preflight){
    if(current.activeJobId)throw new DirectorConflict('此编导会话仍有未结束任务，请查看原任务','DIRECTOR_ACTIVE');
    if(current.latestScriptMessageId!==body.expectedScriptMessageId)throw new DirectorConflict('脚本已更新，请读取最新版本后再修改','DIRECTOR_STALE_SCRIPT');
  }
  if(current.settings.skillKey!==settings.skillKey||current.settings.sceneTask!==settings.sceneTask)throw new DirectorConflict('请为不同编导场景新建会话','DIRECTOR_SKILL_CHANGED');
  const context:DirectorTurnContext={conversationId:String(body.id),expectedScriptMessageId:body.expectedScriptMessageId as string|null,operationId:String(body.operationId),settings,references,outputProtocol:DIRECTOR_OUTPUT_PROTOCOL};
  const input:JobInput&{directorTurn:DirectorTurnContext}={requestId:String(body.operationId),kind:'agent',modelId:'',prompt:body.message,purpose:'director',director:spec.key,conversationId:String(body.id),spokenLanguage:settings.spokenLanguage,scriptDuration:settings.durationSeconds,generateAudio:settings.generateAudio,references:references.map(r=>({id:r.id,slot:r.slot})),directorTurn:context};
  return input;
}
export function prepareDirectorScene(owner:string,body:Record<string,unknown>){
  const input=directorTurnInput(owner,{...body,operationId:crypto.randomUUID()},true);
  const {settings,references,expectedScriptMessageId}=input.directorTurn;
  const spec=findDirectorCard(settings.skillKey)!;
  const scene=settings.sceneTask?directorScenes[settings.sceneTask]:undefined;
  const names=referenceNames(references);
  return {scene:scene?.name||spec.name,executor:settings.skillKey,stages:scene?.fields||directorBeats(settings.skillKey),duration:settings.durationSeconds,revision:expectedScriptMessageId,
    question:input.prompt.trim()?'':scene?.question||'',references:references.map((r,i)=>({number:i+1,name:r.name||'参考素材',role:names[i]}))};
}
export async function quoteDirectorTurn(owner:string,body:Record<string,unknown>){const input=directorTurnInput(owner,body,true);await verifyDirectorAudioReferences(owner,input.directorTurn.settings,input.directorTurn.references,input.prompt);return createCommerceJobQuote(owner,input);}
/** Legacy server-only compatibility. New browser clients must quote and confirm through /api/commerce/jobs. */
export function applyDirector(owner:string,body:Record<string,unknown>):DirectorApplication {
  return transaction(()=>{
    const value=synchronizeDirector(owner,requireDirector(owner,String(body.id||'')));
    if(value.activeJobId)throw new DirectorConflict('当前脚本仍在生成或待核对，请等待原任务','DIRECTOR_ACTIVE');
    if(value.latestScriptMessageId!==body.expectedScriptMessageId||body.messageId!==value.latestScriptMessageId)throw new DirectorConflict('请先读取并应用最新完成的脚本','DIRECTOR_STALE_SCRIPT');
    const message=value.messages.find(m=>m.id===body.messageId&&m.role==='assistant');
    if(!message||message.status!=='completed'||!message.content.trim())throw new DirectorConflict('此消息尚未完成，不能应用','DIRECTOR_NOT_COMPLETED');
    const business=inspectDirectorMessage(message);
    if(business.state!=='ready'||!business.generationText||business.sourceContentHash!==message.business?.sourceContentHash)throw new DirectorConflict('这条回复尚不是通过校验的完整脚本；追问或旧格式不能直接应用','DIRECTOR_SCRIPT_NOT_READY');
    const source=get<Job>('jobs',message.jobId,owner);
    if(!source||source.status!=='succeeded'||source.input.purpose!=='director'||source.input.conversationId!==value.id||source.text!==message.content)throw new DirectorConflict('来源脚本任务不存在或已经变化','DIRECTOR_APPLICATION_CHANGED');
    const supplied=validateDirectorReferences(owner,message.settings,body.references,source.input.prompt);
    // Local preview handles may be recreated on restore. Only ordered, owned
    // asset IDs and their published roles determine script references. Always
    // return the frozen originals below, never adopt the caller's handles.
    const fingerprint=(refs:DirectorReference[])=>refs.map(r=>[r.id,r.slot,r.sceneRole??null]);
    const requested=readDirectorSettings(body.settings,Math.max(DIRECTOR_SCRIPT_MAX,message.settings.durationSeconds));
    const original=message.settings;
    const changed=[
      !isDeepStrictEqual(fingerprint(supplied),fingerprint(message.references))&&'素材、顺序或用途',
      (requested.skillKey!==original.skillKey||requested.sceneTask!==original.sceneTask)&&'编导场景',
      requested.durationSeconds!==original.durationSeconds&&'时长',
      requested.generateAudio!==original.generateAudio&&'声音',
      requested.spokenLanguage!==original.spokenLanguage&&'语言',
      !isDeepStrictEqual(requested.selections,original.selections)&&'编导选项',
    ].filter(Boolean);
    if(changed.length)throw new DirectorConflict('当前'+changed.join('、')+'与原稿不同。可以使用原稿的素材和设置，无需重新生成。','DIRECTOR_APPLICATION_CHANGED');
    const suppliedVideo=body.videoSettings as Partial<DirectorVideoSettings>|null;
    if(!suppliedVideo||typeof suppliedVideo.aspectRatio!=='string'||!/^\d{1,3}:\d{1,3}$/.test(suppliedVideo.aspectRatio)||typeof suppliedVideo.resolution!=='string'||suppliedVideo.resolution.length>40)throw new DirectorConflict('视频画幅或分辨率设置无效','DIRECTOR_VIDEO_SETTINGS_INVALID',400);
    const videoSettings:DirectorVideoSettings={aspectRatio:suppliedVideo.aspectRatio,resolution:suppliedVideo.resolution,duration:message.settings.durationSeconds,generateAudio:message.settings.generateAudio};
    const application:DirectorApplication={id:crypto.randomUUID(),conversationId:value.id,messageId:message.id,jobId:message.jobId,script:business.generationText,displayText:business.reply&&tidyDirectorJoins(business.generationText)===directorGenerationText(business.reply,message.references)?directorDisplayText(business.reply,message.references,true):undefined,settings:message.settings,sourceReferences:message.references,references:message.references.map(r=>({id:r.id,slot:r.sceneRole==='character'?'character':r.type?.startsWith('audio/')?'sound':'reference'})),videoSettings,createdAt:Date.now(),outputProtocol:message.outputProtocol,sourceContentHash:business.sourceContentHash,sourceConfigurationHash:directorSourceConfigurationHash(source)};
    put('director-applications',application.id,owner,application);return application;
  });
}
