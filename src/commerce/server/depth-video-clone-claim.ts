import {numberedDepthImages} from '../shared/depth-direction';
import {commerceDepthCloneAcceptanceIssues,commerceModelAcceptanceIndex,commerceModelAcceptanceKey} from './model-acceptance';
import type {AssistSession} from './prompt-assist';
import {buildShotTiming} from '../shared/depth-shot-timing';
import {videoReferenceIssue} from './video-reference-capabilities';
import {assertDepthPoolModelReady} from './prequote-model-selection';
import {createHash} from 'node:crypto';import {get,put} from './store';import {bindVerifiedDepthSelection,operationFor} from './operation-routing';import {template} from './prompts';import {modelIdentity,ModelChangedBeforeDispatch} from './model-identity';import {modelMatchesIdentifier,type Model} from './models';import type {JobInput} from './jobs';import {DEPTH_PURPOSE,depthSpokenTake,validateDepthModel,validateDepthRemix,type DepthSession,type DepthSnapshot} from './depth-video-clone-schema';import {readDepthPrepared,depthOwnedBytes} from './depth-video-preprocess';import {stableJson} from './configuration-platform';
import type {VideoTokenQuoteSnapshot} from '@/lib/video-token-billing';
export type DepthQuote={tokenCheckout?:VideoTokenQuoteSnapshot;id:string;owner:string;sessionId:string;revision:number;expiresAt:number;input:JobInput;inputFingerprint:string;modelId:string;modelConfigHash:string;modelFingerprint:string;routeFingerprint:string;modelName:string;unitPrice:number;unitCost:number;estimatedTotalCost:number;payableTotal:number;releaseId?:string;releaseVersion?:number;manifestSha256?:string;jobId?:string};
export function depthRouteFingerprint(input:JobInput){const route=operationFor(input),p=template(route.promptId);return createHash('sha256').update(JSON.stringify({id:route.id,revision:route.revision,defaultModelId:route.modelId,promptId:p.id,version:p.version,content:p.content})).digest('hex');}
export function depthInputFingerprint(input:JobInput,tokenCheckout?:VideoTokenQuoteSnapshot){return createHash('sha256').update(stableJson(tokenCheckout?{input,tokenCheckout}:input)).digest('hex');}
function marked(input:JobInput){return input.purpose===DEPTH_PURPOSE||!!input.depthQuoteId||!!input.depthSnapshot;}
function readQuote(owner:string,input:JobInput){const q=get<DepthQuote>('depth-video-quotes',input.depthQuoteId||'',owner);if(input.kind!=='video'||input.purpose!==DEPTH_PURPOSE||!q||q.inputFingerprint!==depthInputFingerprint(input,q.tokenCheckout)||JSON.stringify(q.input)!==JSON.stringify(input)||!q.jobId&&q.expiresAt<Date.now())throw Error('深度复刻需要有效的独立费用确认');return q;}
export function assertDepthSelection(model:Model,snapshot:DepthSnapshot){
 const route=operationFor({kind:'video',purpose:DEPTH_PURPOSE});
 const listed=[route.modelId,...(route.fallbackModelIds||[])].some(id=>modelMatchesIdentifier(model,id));
 if(!listed&&(route.userSelectable!==true||model.source!=='main'||snapshot.config.modelId!==model.id))
   throw Error('复刻模型已变更，请重新选择并报价');
 if(model.source==='main')assertDepthPoolModelReady(model,route.capabilityRequirements);
 const issue=videoReferenceIssue(model.capabilities,{images:snapshot.references.filter(ref=>ref.slot!=='voice').length,
   videos:1,audios:snapshot.config.generateAudio===false?0:snapshot.references.filter(ref=>ref.slot==='voice').length});
 if(issue)throw Error(issue);
}
// Check current ownership and the bound breakdown only before the order is created.
// Paid jobs retain their immutable plan and must not depend on a mutable analysis workspace.
export function assertDepthAnalysis(owner:string,sourceId:string|null,sha256:string|null,config:DepthSession['config'],snapshot?:DepthSnapshot){
 const timing=config.shotTiming,frozen=snapshot?.config.shotTiming;
 if(snapshot&&(timing||frozen)&&(!timing||!frozen||snapshot.config.remixMethod!=='shots'||snapshot.config.duration!==timing.seconds||
   snapshot.prepared.range.end!==timing.seconds||snapshot.source.assetId!==sourceId||snapshot.source.sha256!==sha256||
   frozen.projectId!==timing.projectId||frozen.jobId!==timing.jobId||frozen.seconds!==timing.seconds||frozen.text!==timing.text))
  throw Error('分镜时间表、原片或时长已变化，请重新报价。');
 const a=timing??config.analysis;
 if(!a)return;
 const linked=get<AssistSession>('prompt-assists',a.projectId,owner);
 if(!sourceId||!sha256||!linked||linked.id!==a.projectId||linked.owner!==owner||linked.referenceVideo?.assetId!==sourceId||
    linked.referenceVideo.sha256!==sha256||linked.breakdownJobId!==a.jobId||!linked.breakdown?.shots?.length)
  throw Error(timing?'分镜拆解与当前视频不匹配，请重新应用或取消时间表。':'原片分析已变化或与当前视频不匹配，请重新分析后再使用创作方案');
 if(timing){
  const evidence=linked.preparation?.evidence;
  if(config.remixMethod!=='shots'||config.duration!==timing.seconds||linked.preparation?.status!=='succeeded'||
     !evidence||evidence.assetId!==sourceId||evidence.sha256!==sha256)
   throw Error('分镜时间表缺少当前原片的有效证据，请重新应用或取消时间表。');
  const rebuilt=buildShotTiming(linked.breakdown,evidence,timing.seconds);
  if(rebuilt.length>1600)throw Error('分镜时间表超过 1600 字，请缩短时长后重新应用。');
  if(!rebuilt||rebuilt!==timing.text)throw Error('分镜时间表与原片拆解不一致，请重新应用或取消时间表。');
 }
}
/** Bind only the confirmed take, never the editing source. Legacy auto quotes keep their original prompt. */
export function assertDepthSpokenBinding(input:JobInput,current:DepthSession['config'],beforeSubmission=true){
 const snapshot=input.depthSnapshot;
 if(!snapshot)throw Error('深度复刻报价缺少冻结输入');
 const frozen=depthSpokenTake(snapshot.config),selected=depthSpokenTake(current);
 const soundChanged=snapshot.config.generateAudio!==current.generateAudio||
   (input.generateAudio!==undefined&&input.generateAudio!==snapshot.config.generateAudio);
 if((beforeSubmission&&soundChanged)||frozen?.spokenMode!==selected?.spokenMode||frozen?.spokenScript!==selected?.spokenScript||
    (frozen&&(input.generateAudio!==true||input.prompt!==compileDepthInput(snapshot)))){
   throw Error('口播稿或生成声音设置已变化，请重新报价');
 }
}
export function verifyDepthDispatch(owner:string,input:JobInput,model:Model){if(!marked(input))return;const q=readQuote(owner,input);if(modelIdentity(model)!==q.modelFingerprint||depthRouteFingerprint(input)!==q.routeFingerprint)throw new ModelChangedBeforeDispatch();const s=get<DepthSession>('depth-video-clones',q.sessionId,owner),snapshot=input.depthSnapshot!;if(!s||(q.jobId?s.activeJobId!==q.jobId:s.revision!==q.revision))throw new ModelChangedBeforeDispatch();if(!q.jobId){validateDepthRemix(snapshot.config,snapshot.references,true);assertDepthAnalysis(owner,s.sourceAssetId,s.sourceSha256,s.config,snapshot);}assertDepthSpokenBinding(input,s.config,!q.jobId);if(s.sourceAssetId!==snapshot.source.assetId||s.sourceSha256!==snapshot.source.sha256||s.preparation?.result?.id!==snapshot.prepared.id)throw Error('深度复刻来源版本已变化');if(q.releaseId&&(!q.jobId||model.billingUnit==='output_second'))assertDepthSelection(model,snapshot);validateDepthModel(model,snapshot);}
export async function verifyDepthBytes(owner:string,input:JobInput){if(!marked(input))return;const q=readQuote(owner,input);const snap=input.depthSnapshot;if(!snap)throw Error('深度复刻来源快照缺失');const current=await readDepthPrepared(owner,snap.prepared.id);if(JSON.stringify(current)!==JSON.stringify(snap.prepared))throw Error('原片或leading片段快照已变化');for(const ref of snap.references){
   if(snap.config.generateAudio===false&&ref.slot==='voice')continue;
   await depthOwnedBytes(owner,ref.id,ref.sha256);
 }
 if(q.releaseId){
   if(q.modelId!==input.modelId||q.id!==input.depthQuoteId||q.id!==input.requestId)throw new ModelChangedBeforeDispatch();
   const index=await commerceModelAcceptanceIndex(Boolean(q.jobId));
   const issues=commerceDepthCloneAcceptanceIssues(index.get(commerceModelAcceptanceKey('video',q.modelId,q.modelConfigHash)));
   if(issues.length)throw Error('当前复刻模型的素材联合验收已失效，请重新选择模型');
   if(snap.config.modelId===q.modelId)bindVerifiedDepthSelection(input,q.modelId);
 }
}
export function claimDepthClone(owner:string,input:JobInput,id:string,model:Model){if(!marked(input))return;verifyDepthDispatch(owner,input,model);const q=readQuote(owner,input),s=get<DepthSession>('depth-video-clones',q.sessionId,owner)!;if(q.jobId||q.expiresAt<Date.now()||s.activeJobId||s.revision!==q.revision)throw Error('深度复刻内容已变更或已有原任务，请重新读取');s.activeJobId=id;s.history.push(id);s.revision++;s.updatedAt=Date.now();s.error=undefined;q.jobId=id;put('depth-video-clones',s.id,owner,s);put('depth-video-quotes',q.id,owner,q);}
export function compileDepthInput(snapshot:DepthSnapshot){
 const take=depthSpokenTake(snapshot.config);
 const spoken=take?{
   spokenMode:take.spokenMode,spokenScript:take.spokenScript,
   spokenInstruction:'口播只读 spokenScript 中的最终口播稿，逐字按原顺序朗读，勿增删、改写或重复。不得沿用原片对白、旁白或其他台词。声音参考只作音色参考，不能照读参考音频内容。补充说明只约束画面，与口播冲突时以最终口播稿为准。原声未经转写，不推断其内容。'
 }:{};
 const {remixMethod,targets,analysis,shotTiming}=snapshot.config;
 const method=remixMethod==='shots'?'按原片镜序、切点、景别和节奏，用新素材重新演绎分镜':
  remixMethod==='original'?'依据已核对的独立方案重构开场、冲突、行动和结尾，避免复制原片镜头与台词':undefined;
 const numbered=numberedDepthImages(snapshot.references).map((r,index)=>({number:'@图片'+(index+1),role:r.slot,assetId:r.id,name:r.name}));
 const replacements=targets?.map(t=>({image:numbered.find(r=>r.assetId===t.id)?.number,source:t.source,scope:t.scope}));
 return JSON.stringify({task:method||(snapshot.config.elementMode?'按用户标记的参考角色做局部元素替换。只替换有对应参考的商品、人物或背景，保持原片镜头、动作、节奏、未选区域及相互遮挡关系。':'使用真实参考视频进行深度复刻，生成一条新视频'),
  ...(remixMethod==='shots'&&shotTiming?{shotTiming:shotTiming.text}:{}),
  ...(replacements?.length?{replacements}:{}),...(remixMethod==='original'&&analysis?{creativePlan:analysis.plan}:{}),sourceSnapshot:snapshot.source,sourceRange:snapshot.prepared.range,preparedSha256:snapshot.prepared.clip.sha256,referenceImages:numbered,voiceReference:snapshot.config.generateAudio===false?null:snapshot.references.find(r=>r.slot==='voice')||null,generateAudio:snapshot.config.generateAudio,extraInstruction:snapshot.config.extraInstruction,mentionDocument:snapshot.config.mentions,keepPolicy:remixMethod==='original'?'参考原片的叙事动机，自编镜头与行动；商品事实不能编造':'动作、镜头顺序与节奏以源片区间为参考；未指定替换部分保持原结构，商品事实不能编造',audioUnderstanding:'unknown',privatePromptAcquired:false,...spoken});}
