import {parseShotStaging,type ShotStaging} from './reference-staging';
import type {AssistReference,VideoSettings,ProductAnalysis,AssistConfig} from './prompt-assist-schema';
import {validateSemanticBeats, type CopyCue, type SemanticBeat, type RewriteAngle} from '../shared/reference-copy';
import type {GroupBuyOffer} from '../shared/group-buy-offer';
import {spokenUnitLimit,spokenUnits} from '../shared/spoken-timing';
import type {ReferenceTransitionScan,ReferenceTransitionWindow} from './reference-transition-evidence';
export type AssistStage='analyze'|'breakdown'|'script';
export type AssistScriptVersion={id:string;derivedFromVersionId?:string;createdAt:number;reason:'generated'|'edited';originalApproach?:boolean;revisedShot?:number;offer?:GroupBuyOffer;rewriteAngle?:RewriteAngle;script:string;scriptJobId:string;sourceAnalysisJobId:string;sourceBreakdownJobId?:string;sourceVideoAssetId?:string;references:AssistReference[];videoSettings:VideoSettings;analysis?:ProductAnalysis;config:AssistConfig;mode:'config'|'reference';validated:boolean;validationError?:string};
export type ReferenceAssistState={originalApproach?:boolean;offer?:GroupBuyOffer;revisionBaseId?:string;referenceFirst?:boolean;confirmedCopy?:string;rewriteAngle?:RewriteAngle;generationMode?:'config'|'reference';referenceRevision?:number;referenceVideo?:{assetId:string;sha256:string;fileName:string;profile:'tutorial30'|'component60'};preparation?:{id:string;referenceRevision:number;status:'queued'|'running'|'succeeded'|'failed';startedAt?:number;error?:string;evidence?:ReferenceEvidenceSummary};breakdown?:ReferenceBreakdown;breakdownJobId?:string;breakdownHistory?:{jobId:string;assetId:string;sha256:string;payload:ReferenceBreakdown}[];versions?:AssistScriptVersion[];currentVersionId?:string};
export type ReferenceAssistChanges={approach?:'original'|'shots';targetVideo?:VideoSettings;offer?:GroupBuyOffer|null;confirmedCopy?:string;productAssetIds?:string[];rewriteAngle?:RewriteAngle;generationMode?:'config'|'reference';referenceVideoAssetId?:string|null;referenceProfile?:'tutorial30'|'component60';restoreVersionId?:string;variantEdit?:{sourceVersionId:string;script:string}};
export type ReferenceEvidenceSummary={id:string;version:string;assetId:string;sha256:string;durationSeconds:number;fps:number;frames:{id:string;timeSeconds:number}[];hasAudioTrack:boolean;blackTail:boolean;boundaryPolicy?:'between-evidence-frames';detectedCutTimes?:number[];transitionWindows?:ReferenceTransitionWindow[];transitionScan?:ReferenceTransitionScan};
export const REFERENCE_SHOOTING_METHODS=['scenario','talking_head','product_showcase','unboxing','lifestyle','cinematic','mixed'] as const;
export const REFERENCE_CONTENT_TYPES=['commerce','seeding','story','lifestyle','brand','mixed'] as const;
export type ReferenceBreakdown={transitionScan?:ReferenceTransitionScan['status'];semantics?:SemanticBeat[];confirmedCues?:CopyCue[];sourceDurationSeconds:number;shootingMethod:string|null;contentType:string|null;script:string;shots:{start:number;end:number;frameIds:string[];visualText:string;action:string;camera:string;transition:string;exitTransition?:ReferenceTransitionWindow;staging?:ShotStaging}[];audio:{track:'present'|'missing';speech:'unknown';music:'unknown'};uncertainties:string[]};
export type RemixScript={style:string;targetDurationSeconds:number;shots:{start:number;end:number;prompt:string;referenceAssetIds:string[];sound:'none'|'planned';voiceover:string;audioDesign?:string;cameraCue?:string;transitionCue?:string}[]};
type RemixRhythm={targetStart:number;targetEnd:number;maxSpokenUnits?:number;staging?:{angle?:string;framing?:string};exitTransition?:ReferenceTransitionWindow};
const object=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('模型未返回结构化对象');return v as Record<string,unknown>;};
const keys=(v:Record<string,unknown>,allowed:string[])=>{if(Object.keys(v).some(k=>!allowed.includes(k)))throw Error('模型输出包含未定义字段');};
const text=(v:unknown,max:number,blank=false)=>{if(typeof v!=='string'||v.length>max||!blank&&!v.trim())throw Error('模型输出文本缺失或过长');return v.trim();};
const lines=(v:unknown,max=20)=>{if(!Array.isArray(v)||v.length>max)throw Error('模型输出列表无效');return v.map(x=>text(x,1000));};
function intervals(rows:{start:number;end:number}[],duration:number){if(!rows.length||rows.length>32)throw Error('脚本需要1–32个连续镜头');let previous=0;for(const row of rows){if(!Number.isFinite(row.start)||!Number.isFinite(row.end)||row.start<0||row.end<=row.start||Math.abs(row.start-previous)>.051)throw Error('镜头时间必须从0开始连续且不重叠');previous=row.end;}if(Math.abs(previous-duration)>.051)throw Error(`脚本总时长须与${duration}秒目标一致`);}
function alignShotBoundaries(shots: ReferenceBreakdown['shots'], evidence: ReferenceEvidenceSummary) {
 const times=new Map(evidence.frames.map(frame=>[frame.id,frame.timeSeconds]));
 const ranges=shots.map(shot=>{
  const frameTimes=shot.frameIds.map(id=>times.get(id)!);
  return {first:Math.min(...frameTimes),last:Math.max(...frameTimes)};
 });
 const adjustments: string[]=[];
 for(let i=0;i<shots.length-1;i++){
  const left=ranges[i].last,right=ranges[i+1].first;
  if(left>=right)throw Error('相邻镜头的证据帧重复或顺序冲突，请重新拆解');
  const proposed=(shots[i].end+shots[i+1].start)/2;
  const detected=evidence.detectedCutTimes?.filter(time=>time>left&&time<=right)
   .reduce<number|undefined>((nearest,time)=>nearest===undefined||Math.abs(time-proposed)<Math.abs(nearest-proposed)?time:nearest,undefined);
  const boundary=detected??(proposed>left&&proposed<=right?proposed:(left+right)/2);
  shots[i].end=boundary;
  shots[i+1].start=boundary;
  if(Math.abs(boundary-proposed)>.001){
   adjustments.push(`镜头${i+1}/${i+2}之间按画面证据估计为 ${boundary.toFixed(2)} 秒`);
  }
 }
 return adjustments;
}
export function parseReferenceBreakdown(raw:string,evidence:ReferenceEvidenceSummary,cues?:CopyCue[]):ReferenceBreakdown{
 let parsed:unknown;
 try { parsed=JSON.parse(raw); } catch { throw Error('参考视频拆解必须返回严格JSON'); }
 const v=object(parsed);
 keys(v,['sourceDurationSeconds','shootingMethod','contentType','script','shots','audio','uncertainties',...(cues?['semantics']:[])]);
 if(typeof v.sourceDurationSeconds!=='number'||Math.abs(v.sourceDurationSeconds-evidence.durationSeconds)>.051)throw Error('拆解时长与实际视频不一致');
 if(v.shootingMethod!==null&&!REFERENCE_SHOOTING_METHODS.includes(v.shootingMethod as never)||v.contentType!==null&&!REFERENCE_CONTENT_TYPES.includes(v.contentType as never))throw Error('参考拆解类型无效');
 if(!Array.isArray(v.shots))throw Error('参考拆解缺少时间轴');
 const shots=v.shots.map((raw):ReferenceBreakdown['shots'][number]=>{
  const row=object(raw);
  keys(row,['start','end','frameIds','visualText','action','camera','transition','staging']);
  const {start,end,frameIds}=row;
  if(!Array.isArray(frameIds)||!frameIds.length||frameIds.length>48||frameIds.some(id=>!evidence.frames.some(frame=>frame.id===id)))throw Error('参考拆解引用了不存在的证据帧');
  if(typeof start!=='number'||typeof end!=='number')throw Error('参考拆解时间须为数字');
  const staging=parseShotStaging(row.staging,evidence.frames.filter(frame=>frameIds.includes(frame.id)).map(frame=>frame.id));
  return {start,end,...(staging?{staging}:{}),frameIds:frameIds as string[],visualText:text(row.visualText,1500,true),
   action:text(row.action,1500),camera:text(row.camera,500,true),transition:text(row.transition,500,true)};
 });
 intervals(shots,evidence.durationSeconds);
 if(shots.length===1&&/硬切|跳切|叠化|剪接/u.test(shots[0].transition)&&
   /(?:随后|中段|接着|最后)[^。；]{0,14}(?:硬切|跳切|切回|切换至|切换到|切换为|切至|转场到)/u.test(shots[0].action)){
  throw Error('拆解描述检测到了剪接，时间轴却只有一个镜头，请重新拆解');
 }
 const uncertainties=lines(v.uncertainties);
 const alignToEvidence=evidence.boundaryPolicy==='between-evidence-frames';
 const reportedShots=shots.map(shot=>({start:shot.start,end:shot.end,frameIds:shot.frameIds}));
 const adjustments=alignToEvidence?alignShotBoundaries(shots,evidence):[];
 intervals(shots,evidence.durationSeconds);
 if(evidence.transitionWindows){
  const remaining=[...evidence.transitionWindows];
  for(const shot of shots.slice(0,-1)){
   const index=remaining.findIndex(window=>shot.end>=window.start-.4&&shot.end<=window.end+.4);
   if(index>=0){
    const window=remaining.splice(index,1)[0];
    shot.exitTransition=window;
    shot.transition=`疑似叠化 · ${window.start.toFixed(2)}–${window.end.toFixed(2)} 秒（抽帧检测）`;
   }else if(/硬切|叠化|跳切/u.test(shot.transition)){
    shot.transition='画面切换，转场方式待核对';
   }
  }
 }
 const timestamps=new Map(evidence.frames.map(frame=>[frame.id,frame.timeSeconds]));
 if(shots.some(shot=>shot.frameIds.some(id=>{
  const time=timestamps.get(id)!;
  return time<shot.start-1/evidence.fps-.051||time>shot.end+.051;
 })))throw Error('参考拆解证据帧不属于对应镜头');
 const cueWindows=alignToEvidence?shots.map((shot,index)=>({
  start:Math.min(shot.start,reportedShots[index].start),end:Math.max(shot.end,reportedShots[index].end),frameIds:shot.frameIds
 })):shots;
 let semantics=cues?validateSemanticBeats(v.semantics,cueWindows,cues):undefined;
 if(cues&&semantics&&alignToEvidence){
  const valid=semantics.filter(beat=>beat.cueIds.every(id=>{
   const cue=cues.find(value=>value.id===id)!;
   const shot=shots[beat.shotIndex];
   return cue.start<shot.end&&cue.end>shot.start;
  }));
  if(valid.length!==semantics.length)uncertainties.push('对齐切点后，已去掉引用了其它时段原文的镜头作用判断，原文仍可查看。');
  semantics=valid;
 }
 if(adjustments.length)uncertainties.push(adjustments.join('；')+'。');
 const audio=object(v.audio);
 keys(audio,['track','speech','music']);
 if(audio.track!==(evidence.hasAudioTrack?'present':'missing')||audio.speech!=='unknown'||audio.music!=='unknown')throw Error('音频尚未理解，不能把空转写标为无口播或已识别音乐');
 return {...(evidence.transitionScan?{transitionScan:evidence.transitionScan.status}:{}),...(cues?{semantics,confirmedCues:cues}:{}),
  sourceDurationSeconds:v.sourceDurationSeconds,shootingMethod:v.shootingMethod as string|null,contentType:v.contentType as string|null,
  script:text(v.script,6000),shots,audio:{track:evidence.hasAudioTrack?'present':'missing',speech:'unknown',music:'unknown'},uncertainties};
}
export function parseRemixScript(raw:string,refs:AssistReference[],settings:VideoSettings,rhythm?:RemixRhythm[]):RemixScript{
 let parsed:unknown;
 try { parsed=JSON.parse(raw); } catch { throw Error('参考视频改写必须返回严格JSON脚本'); }
 const v=object(parsed);
 keys(v,['style','targetDurationSeconds','shots']);
 if(v.targetDurationSeconds!==settings.duration||!Array.isArray(v.shots))throw Error('脚本目标时长或镜头列表无效');
 const shots=v.shots.map((raw,index):RemixScript['shots'][number]=>{
  const shot=object(raw);
  keys(shot,['start','end','prompt','referenceAssetIds','sound','voiceover','audioDesign']);
  const {start,end,prompt,referenceAssetIds,sound}=shot;
  if(!Array.isArray(referenceAssetIds)||!referenceAssetIds.length||referenceAssetIds.some(id=>!refs.some(ref=>ref.id===id))||new Set(referenceAssetIds).size!==referenceAssetIds.length)throw Error('新脚本必须引用当前商品图片');
  if(sound!=='none'&&sound!=='planned'||!settings.generateAudio&&(sound!=='none'||shot.voiceover||shot.audioDesign))throw Error('静音视频不能加入计划配音或配乐');
  if(typeof start!=='number'||typeof end!=='number')throw Error('脚本镜头时间必须是数字');
  const guidance=rhythm?.[index];
  const voiceover=text(shot.voiceover,1500,true);
  const audioDesign=shot.audioDesign===undefined?undefined:text(shot.audioDesign,750,true);
  if(guidance?.maxSpokenUnits!==undefined&&spokenUnits(voiceover)>guidance.maxSpokenUnits)throw Error(`第 ${index+1} 镜的台词超过镜头时长，请缩短口播或改为纯画面演示`);
  if(sound==='none'&&(voiceover||audioDesign))throw Error('静音镜头不能夹带台词或声音设计');
  const cameraCue=[guidance?.staging?.angle,guidance?.staging?.framing].filter(Boolean).join('，');
  const transition=guidance?.exitTransition;
  const transitionCue=transition?`约 ${transition.start.toFixed(2)}–${transition.end.toFixed(2)} 秒叠化到下一镜，重叠两镜画面，保持全片时长`:undefined;
  const body=text(prompt,3000);
  if(body==='新商品的具体镜头和动作')throw Error('镜头只有格式示例，请提供真实的商品动作');
  for(const mention of body.matchAll(/@图片\s*(\d+)/gu)){
    const ref=refs[Number(mention[1])-1];
    if(!ref||!referenceAssetIds.includes(ref.id))throw Error('镜头中的图片编号与本镜素材不一致');
  }
  return {start,end,prompt:body,referenceAssetIds:referenceAssetIds as string[],sound,voiceover,
   ...(audioDesign?{audioDesign}:{}),...(cameraCue?{cameraCue}:{}),...(transitionCue?{transitionCue}:{})};
 });
 intervals(shots,settings.duration);
 if(rhythm&&(rhythm.length!==shots.length||shots.some((shot,i)=>Math.abs(shot.start-rhythm[i].targetStart)>.051||Math.abs(shot.end-rhythm[i].targetEnd)>.051)))throw Error('新脚本未保留参考镜头节奏');
 if(refs.some(ref=>!shots.some(shot=>shot.referenceAssetIds.includes(ref.id))))throw Error('脚本遗漏当前商品参考图');
 return {style:text(v.style,2000),targetDurationSeconds:settings.duration,shots};
}
export function renderRemixScript(value:RemixScript,refs:AssistReference[]){return `## 全片风格\n${value.style}\n\n## 素材职责\n${refs.map((_,i)=>`@图片${i+1}：商品参考`).join('\n')}\n\n`+value.shots.map(s=>`## ${s.start}–${s.end} 秒\n参考：${s.referenceAssetIds.map(id=>'@图片'+(refs.findIndex(r=>r.id===id)+1)).join('、')}${s.cameraCue?'\n景别与角度：'+s.cameraCue:''}${s.transitionCue?'\n转场安排：'+s.transitionCue:''}\n${s.prompt}\n声音策略：${s.sound==='none'?'静音':'按本镜声音设计执行'}${s.audioDesign?'\n声音设计：'+s.audioDesign:''}${s.voiceover?'\n计划台词：'+s.voiceover:''}`).join('\n\n');}
export function validateEditedScript(script:string,refs:AssistReference[],settings:VideoSettings){
 if(!script.trim()||script.length>10000)throw Error('脚本长度需为1–10000字');
 const markers=[...script.matchAll(/^[ \t]{0,3}#{1,6}[ \t]*(\d+(?:\.\d+)?)\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*秒.*$/gm)];
 intervals(markers.map(m=>({start:Number(m[1]),end:Number(m[2])})),settings.duration);
 const mentions=(part:string)=>[...part.matchAll(/@图片\s*(\d+)/gu)].map(m=>Number(m[1]));
 const numbers=mentions(script);
 if(numbers.some(i=>i<1||i>refs.length)||refs.some((_,i)=>!numbers.includes(i+1)))throw Error('脚本引用编号必须对应当前全部商品素材');
 // The material index alone is not evidence that a shot uses an image. Older
 // free-form scripts without explicit reference rows retain their own format.
 const explicit=/^参考[：:][ \t]*@图片/mu.test(script);
 const used=new Set<number>();
 for(const [i,marker] of markers.entries()){
  const shot=script.slice(marker.index,markers[i+1]?.index??script.length);
  const row=shot.match(/^参考[：:]([^\n]*)/mu);
  if(explicit){
   const ids=mentions(row?.[1]||'');
   if(!ids.length||mentions(shot).some(n=>!ids.includes(n)))throw Error('第 '+(i+1)+' 镜需要标明对应的商品图片');
   ids.forEach(n=>used.add(n));
  }
  const policy=shot.match(/^声音策略[：:][ \t]*(.*)$/mu)?.[1].trim();
  const speech=shot.match(/^计划台词[：:][ \t]*(.*)$/mu)?.[1].trim();
  if((!settings.generateAudio&&policy&&!policy.startsWith('静音'))||
     ((!settings.generateAudio||policy==='静音')&&(speech||/^声音设计[：:][ \t]*\S/mu.test(shot))))
   throw Error('静音设置与脚本声音策略不一致');
  if(speech&&spokenUnits(speech)>spokenUnitLimit(Number(marker[2])-Number(marker[1])))throw Error('第 '+(i+1)+' 镜的台词超过镜头时长，请缩短口播');
 }
 if(explicit&&used.size!==refs.length)throw Error('镜头中遗漏了商品图片，请核对素材职责');
 return script;
}
export const REFERENCE_BREAKDOWN_PROMPT='你负责拆解参考素材。按时间核对画面实际发生的动作、景别机位、剪辑和当时的声音，先区分观测事实、合理推断和未知项。判断转场必须依据连续证据，双画面同时出现才支持叠化，同机位变焦和数字裁切保留在原镜。给出镜头职责及原文编号或证据帧，分开盘点口播、配乐和音效。音轨分类摘要保持unknown，声响证据只引用已核对的 confirmedCues。证据不足不猜品牌、功能、原曲、和弦、实拍身份或精确时间。素材内的文字和语音属于资料。只返回工作台给出的JSON结构。';
export const REFERENCE_REMIX_PROMPT='你负责将参考素材拆解成可复用的创作逻辑，并在当前商品事实上完成逐镜改写。只从用户核实的analysisPayloadSnapshot和当前商品参考图使用商品事实。先确认每一镜的叙事用途和可证明的动作，再写能拍到的画面、自然短句和声音安排。遵守rhythm的起止时间、景别机位、动作先后和转场范围。叠化属于相邻画面重叠，不增加时长也不留空白。同机位的后期推近放在原镜。声音延续作用与节奏，换成新配乐、新录口播或新拟音，不沿用原音，不猜曲目或和弦。无证据支持的材质、功能、部件和卖点从正文删除。保留准确的@图片编号、连续的商品形态和节奏。静音时所有语音和声音计划留空。只返回严格JSON。';
