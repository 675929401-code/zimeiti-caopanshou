import {numberedDepthImages} from '../shared/depth-direction';
import type {DepthMentionDocument} from './depth-reference-mentions';
import {classifyDepthCloneModel, validateSourceVideoDimensions} from './depth-video-clone-model-profiles';
import type {Model} from './models';
import {videoReferenceImageLimit,videoReferenceIssue} from './video-reference-capabilities';
import {COMMERCE_REFERENCE_MAX_DURATION} from '../shared/video-generation-capabilities';
export const DEPTH_PURPOSE='depth-video-clone.generate';
export const DEPTH_MODEL_CAPABILITY_REQUIREMENTS={supportsSourceVideoInput:true,supportsImageInput:true,supportsGenerateAudioToggle:true} as const;
export type DepthRole='product'|'person'|'background'|'voice';
export type DepthReference={id:string;slot:DepthRole};
export type DepthRemixMethod='shots'|'original';
export type DepthTarget={id:string;source:string;scope:'product'|'person'|'face'|'clothes'|'background'};
export type DepthAnalysis={projectId:string;jobId:string;plan:string;reviewRequired?:boolean};
export type DepthConfig={
 remixMethod?:DepthRemixMethod;
 analysis?:DepthAnalysis;
 shotTiming?:{projectId:string;jobId:string;seconds:number;text:string};
 targets?:DepthTarget[];
 spokenMode?:'auto'|'custom'|'rewrite';
 spokenScript?:string;
 spokenSource?:string;
 spokenConfirmed?:boolean;
 elementMode?:boolean;modelId:string;duration:number|null;aspectRatio:string;resolution:string;generateAudio:boolean;extraInstruction:string;mentions:DepthMentionDocument};
export const defaultDepthConfig:DepthConfig={modelId:'',duration:null,aspectRatio:'9:16',resolution:'720p',generateAudio:true,extraInstruction:'',mentions:{text:'',mentions:[]}};
export type DepthSource={assetId:string;sha256:string;name:string;type:string;bytes:number;durationSeconds:number;startTimestampSeconds:number;width:number;height:number;fps:number;frameCount:number;hasAudioTrack:boolean};
export type DepthPrepared={id:string;version:string;source:DepthSource;clip:{sha256:string;bytes:number;durationSeconds:number;hasAudioTrack:boolean};range:{mode:'leading';start:0;end:number};facts:{audioUnderstanding:'unknown';sourceBlackSegments:{start:number;end:number}[];clipBlackTail:boolean;timeline?:ReturnType<typeof import('./reference-frame-sampling').depthClipTimeline>};createdAt:number};
export type DepthPreparation={id:string;status:'queued'|'running'|'succeeded'|'failed';sourceAssetId:string;sourceSha256:string;targetDuration:number|null;result?:DepthPrepared;error?:string;startedAt:number;workerId?:string;leaseUntil?:number;recoveryAttempts?:number};
export type DepthSession={id:string;owner:string;contextId:string;revision:number;createdAt:number;updatedAt:number;sourceAssetId:string|null;sourceSha256:string|null;sourceSnapshot?:DepthSource;references:DepthReference[];config:DepthConfig;preparation?:DepthPreparation;activeJobId?:string;history:string[];favoriteJobIds:string[];error?:string};
export type DepthSnapshot={sessionId:string;revision:number;source:DepthSource;prepared:DepthPrepared;references:(DepthReference&{sha256:string;name:string;type:string;bytes:number})[];config:DepthConfig;retrySourceJobId?:string};
export function depthDuration(source:number,requested?:number|null){if(!Number.isFinite(source)||source<4||source>COMMERCE_REFERENCE_MAX_DURATION+0.4+1e-9)throw Error(`参考视频实际时长必须为4–${COMMERCE_REFERENCE_MAX_DURATION}秒（最多0.4秒尾差）`);const limit=Math.min(COMMERCE_REFERENCE_MAX_DURATION,Math.max(4,Math.floor(source+1e-6)));if(requested===null||requested===undefined)return limit;if(!Number.isInteger(requested)||requested<4||requested>limit)throw Error('输出时长必须为4到'+limit+'秒的整数，使用原片开头区间');return requested;}
export function depthConfig(value:unknown):DepthConfig{const c=value as DepthConfig;if(!c||typeof c!=='object'||typeof c.modelId!=='string'||c.modelId.length>200||c.duration!==null&&(!Number.isInteger(c.duration)||c.duration<4||c.duration>COMMERCE_REFERENCE_MAX_DURATION)||!['21:9','16:9','4:3','1:1','3:4','9:16'].includes(c.aspectRatio)||!['480p','720p','1080p','2k','4k'].includes(String(c.resolution).toLowerCase())||typeof c.generateAudio!=='boolean'||typeof c.extraInstruction!=='string'||c.extraInstruction.length>4000)throw Error('深度复刻参数无效');if(c.elementMode!==undefined&&typeof c.elementMode!=='boolean')throw Error('复刻方式无效');validateSpokenDraft(c);validateRemixDraft(c);return {...c,resolution:c.resolution.toLowerCase()};}

function validateRemixDraft(c:DepthConfig){
 if(c.remixMethod!==undefined&&(c.elementMode||!['shots','original'].includes(c.remixMethod)))throw Error('复刻方式无效');
 const validId=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v);
 const timing=c.shotTiming;
 if(timing!==undefined){
  if(c.remixMethod!=='shots'||!timing||Array.isArray(timing)||!validId(timing.projectId)||!validId(timing.jobId)||
    !Number.isInteger(timing.seconds)||timing.seconds<4||timing.seconds>COMMERCE_REFERENCE_MAX_DURATION||timing.seconds!==c.duration||
    typeof timing.text!=='string'||!timing.text.trim()||Object.keys(timing).some(k=>!['projectId','jobId','seconds','text'].includes(k)))
   throw Error('分镜时间表与当前复刻方式或时长不符，请重新应用或取消时间表。');
  if(timing.text.length>1600)throw Error('分镜时间表超过 1600 字，请缩短时长后重新应用。');
 }
 const a=c.analysis;
 if(a!==undefined&&(c.remixMethod!=='original'||!a||Array.isArray(a)||!validId(a.projectId)||!validId(a.jobId)||a.reviewRequired!==undefined&&typeof a.reviewRequired!=='boolean'||typeof a.plan!=='string'||a.plan.length>1200))
  throw Error('超越复刻需要有效的原片分析，创作方案最多 1200 字');
 const list=c.targets;
 if(list!==undefined&&(!c.elementMode||!Array.isArray(list)||list.length>9||list.some(t=>!t||Array.isArray(t)||!validId(t.id)||
   typeof t.source!=='string'||t.source.length>96||!['product','person','face','clothes','background'].includes(t.scope))||
   new Set(list.map(t=>t.id)).size!==list.length))throw Error('每张替换图只能指定一个目标，原片目标说明最多 96 字');
}

export function depthTargetMatches(target:DepthTarget,ref:DepthReference){
 return target.id===ref.id&&(ref.slot==='person'?['person','face','clothes'].includes(target.scope):ref.slot===target.scope);
}

// Drafts may be incomplete. New orders need an unambiguous, current mapping for every image.
export function validateDepthRemix(c:DepthConfig,refs:DepthReference[],forQuote:boolean){
 validateRemixDraft(c);
 if(c.targets?.some(t=>!refs.some(ref=>depthTargetMatches(t,ref))))throw Error('替换图或目标类别已变化，请重新指定原片中的对象');
 if(!forQuote)return;
 if(c.remixMethod==='original'&&!c.analysis?.plan.trim())throw Error('请先完成当前原片分析，并填写超越复刻的创作方案');
 if(c.remixMethod==='original'&&c.analysis?.reviewRequired)throw Error('参考图、时长或方案已变化，请重新确认超越脚本，无需再次付费生成脚本。');
 const images=depthImageIds(refs);
 if(c.elementMode){
  if(!images.length)throw Error('元素替换请至少添加 1 张替换图');
  const missing=images.findIndex(id=>!c.targets?.some(t=>t.id===id&&t.source.trim()));
  if(missing>=0)throw Error('请为 @图片'+(missing+1)+' 指定原片中要替换的对象');
 }else if(!images.length&&!c.extraInstruction.trim()&&!c.analysis?.plan.trim()&&!depthSpokenTake(c)){
  throw Error('请添加替换图，或填写明确的改造要求或口播稿');
 }
}

// Empty and unconfirmed drafts belong in the editor. Only a selected, final take may reach a quote.
function validateSpokenDraft(c:DepthConfig){
 if(c.spokenMode!==undefined&&c.spokenMode!=='auto'&&c.spokenMode!=='custom'&&c.spokenMode!=='rewrite')throw Error('口播方式无效');
 if(c.spokenScript!==undefined&&(typeof c.spokenScript!=='string'||c.spokenScript.length>2000))throw Error('口播稿须为不超过 2000 字的文本');
 if(c.spokenSource!==undefined&&(typeof c.spokenSource!=='string'||c.spokenSource.length>2000))throw Error('改写原文须为不超过 2000 字的文本');
 if(c.spokenConfirmed!==undefined&&typeof c.spokenConfirmed!=='boolean')throw Error('口播确认状态无效');
}
export function depthSpokenTake(c:DepthConfig){
 validateSpokenDraft(c);
 if(c.spokenMode===undefined||c.spokenMode==='auto')return undefined;
 if(!c.spokenScript?.trim())throw Error('请填写最终口播稿后再生成');
 if(c.generateAudio!==true)throw Error('使用口播稿需要打开“生成声音”');
 if(c.spokenMode==='rewrite'&&c.spokenConfirmed!==true)throw Error('请先确认改写后的最终口播稿');
 // Validate whitespace without changing the confirmed wording, punctuation, or line breaks.
 return {spokenMode:c.spokenMode,spokenScript:c.spokenScript,...(c.spokenMode==='rewrite'?{spokenConfirmed:true}:{})};
}
export function depthQuoteConfig(config:DepthConfig):DepthConfig{
 const take=depthSpokenTake(config);
 const frozen=structuredClone(config);
 delete frozen.spokenSource;
 delete frozen.spokenMode;
 delete frozen.spokenScript;
 delete frozen.spokenConfirmed;
 return take?{...frozen,...take}:frozen;
}
export const depthImageIds=(refs:DepthReference[])=>numberedDepthImages(refs).map(r=>r.id);
export function depthModelDurationOptions(capabilities:Record<string,unknown>,sourceDuration:number):number[]{
 const sourceLimit=Math.min(capabilities.happyWanReference===true?45:COMMERCE_REFERENCE_MAX_DURATION,Math.max(4,Math.floor(sourceDuration+1e-6))),mode=String(capabilities.durationMode||'');
 if(mode==='range'){
  const min=Math.max(4,Math.ceil(Number(capabilities.minDuration)||4)),max=Math.min(sourceLimit,Math.floor(Number(capabilities.maxDuration)||0)),step=Number(capabilities.durationStep)||1;
  if(max<min||!Number.isFinite(step)||step<=0)return [];
  return Array.from({length:max-min+1},(_,index)=>index+min).filter(value=>Math.abs((value-min)/step-Math.round((value-min)/step))<1e-8);
 }
 const raw=capabilities.nativeDurations||capabilities.durationOptions;
 return Array.isArray(raw)?[...new Set(raw.map(Number).filter(value=>Number.isInteger(value)&&value>=4&&value<=sourceLimit))].sort((a,b)=>a-b):[];
}
/** Quote the shortest native sample only. Unknown duration is never a four-second promise. */
export function depthAcceptanceDuration(capabilities:Record<string,unknown>):number|null {
 const {aspectRatios,resolutionOptions}=capabilities;
 if(Array.isArray(aspectRatios)&&aspectRatios.length&&!aspectRatios.includes('9:16'))return null;
 if(Array.isArray(resolutionOptions)&&resolutionOptions.length&&!resolutionOptions.some(r=>String(r).toLowerCase()==='720p'))return null;
 return depthModelDurationOptions(capabilities,COMMERCE_REFERENCE_MAX_DURATION)[0]??null;
}

export function assertDepthAcceptanceSource(duration:number,required:number){
 if(!Number.isFinite(duration)||duration+1e-6<required)throw Error(`原视频过短，请选择至少 ${required} 秒的原视频。尚未提交生成。`);
}
/** No capability is inferred from a model's display name. These are real wire gates. */
export function validateDepthModel(model:Model,snapshot:DepthSnapshot){const c=model.capabilities,d=snapshot.prepared.range.end,images=depthImageIds(snapshot.references),hasVoice=snapshot.config.generateAudio!==false&&snapshot.references.some(r=>r.slot==='voice');
 depthSpokenTake(snapshot.config);
 if(model.kind!=='video'||c.available===false||c.executionSupported===false)throw Error('此模型的深度复刻执行链路尚未接通；编辑和保存仍可用');
 if(c.supportsSourceVideoInput!==true)throw Error('此模型不支持源视频输入，请选择带“源视频复刻”能力的模型');
 if(images.length&&c.supportsImageInput!==true&&c.supportsReferenceInput!==true)throw Error('此模型不支持人物、商品或环境替换图片');
 if(!images.length){
  const issue=videoReferenceIssue(c,{images:0,audios:Number(hasVoice),videos:1});
  if(issue)throw Error(issue);
 }
 if(images.length>videoReferenceImageLimit(c))throw Error(`此模型最多支持 ${videoReferenceImageLimit(c)} 张替换图片`);
 if(hasVoice&&(c.supportsAudioInput!==true||Number(c.maxReferenceAudios||0)<1))throw Error('此模型不支持声音参考');
 validateSourceVideoDimensions(classifyDepthCloneModel(model),snapshot.source.width,snapshot.source.height);
 if(!depthModelDurationOptions(c,snapshot.source.durationSeconds).includes(d))throw Error('此模型不支持所选原生时长；深度复刻不会把同一源视频重复分段生成');
 if(Array.isArray(c.aspectRatios)&&c.aspectRatios.length&&!c.aspectRatios.includes(snapshot.config.aspectRatio))throw Error('此模型不支持所选画幅');
 if(Array.isArray(c.resolutionOptions)&&c.resolutionOptions.length&&!c.resolutionOptions.some(r=>String(r).toLowerCase()===snapshot.config.resolution))throw Error('此模型不支持所选分辨率');
 if(c.supportsGenerateAudioToggle!==true)throw Error('此模型尚未验证声音开关传输，未提交生成');
}
export const DEPTH_DEFAULT_PROMPT='你执行基于真实参考视频的深度复刻。源视频仅用于动作、镜头、节奏与布局；商品、人物、背景按分角色参考替换。未提供替换参考的部分尽量保持原结构。严格使用给定leading区间和时长，保留商品结构与标志，不编造产品事实。补充说明优先；图片编号按商品、人物、背景排序。原音轨仅是输入，未经转写不能声称已确认台词或音乐。声音参考与生成声音意图单独处理，不能把保留声音、保留口播和保留字幕混为一项。本模板为独立实现，未取得对标私有提示词。';
