import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {runFFmpeg} from './media-tools';
import {storeAsset,assetBytes,deleteAsset,readAsset,privateJobAsset,publishPaidAsset,readIdempotentAsset,type Asset} from './assets';
import {runtimeDir,put,transaction} from './store';
import {createJob,runJob,refreshJob,recoverSavingJob,job,type Job,type JobInput} from './jobs';
import {getJobBillingState,providerCost,publicBillingState,settleDeliveredCash} from './billing';
import {ensureProviderReference} from './media-reference';
import {COMMERCE_ROLLING_SEGMENT_SECONDS,planCommerceVideoSegments} from '../shared/video-generation-capabilities';

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
export const ROLLING_SEGMENT_SECONDS=COMMERCE_ROLLING_SEGMENT_SECONDS;
export function zeroCostRollingFixtureEnabled(){return process.env.NODE_ENV!=='production'&&process.env.COMMERCE_ALLOW_ZERO_COST_ROLLING_FIXTURE==='1';}

export type RollingExecutionPermit={isCurrent:()=>boolean};

class RollingLeaseLostError extends Error{constructor(){super('滚动任务执行租约已经失效，旧执行器已停止写入');this.name='RollingLeaseLostError';}}

function permitCurrent(permit?:RollingExecutionPermit){return permit?.isCurrent()!==false;}

export function rollingRequestId(parentId:string,segmentIndex:number,kind:'segment'|'retake'='segment',attempt=0):string{
  const hex=crypto.createHash('sha256').update(`commerce-rolling/v1:${parentId}:${kind}:${segmentIndex}:${attempt}`).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

export function planSegments(duration:number,nativeDurations:number|readonly number[]):number[]|null{
  const supported=Array.isArray(nativeDurations)
    ? nativeDurations
    : Array.from({length:Math.max(0,Math.min(ROLLING_SEGMENT_SECONDS,Math.floor(Number(nativeDurations)))-3)},(_,index)=>index+4);
  return planCommerceVideoSegments(duration,supported);
}

export function rollingIncurredCost(value:Job,owner:string){
  const children=(value.rollingState?.childIds||[]).map((id)=>job(id,owner)).filter((child):child is Job=>Boolean(child?.dispatchedAt));
  return Math.round(children.reduce((sum,child)=>sum+providerCost(child).amount,0)*10000)/10000;
}

type StructuredRollingPrompt={story:string;materials:string;setting:string;shots:{start:number;end:number;title:string;body:string}[];forbid:string};
function section(text:string,title:string,nextTitles:string[]){
  const start=text.indexOf(`## ${title}`);if(start<0)return '';
  const bodyStart=start+`## ${title}`.length;
  const ends=nextTitles.map(next=>text.indexOf(`## ${next}`,bodyStart)).filter(value=>value>=0);
  return text.slice(bodyStart,ends.length?Math.min(...ends):text.length).trim();
}
export function parseStructuredRollingPrompt(text:string):StructuredRollingPrompt|null{
  const story=section(text,'剧情梗概',['素材与职责']);
  const materials=section(text,'素材与职责',['主体与全片设定']);
  const setting=section(text,'主体与全片设定',['镜头 / 时间轴']);
  const timeline=section(text,'镜头 / 时间轴',['始终禁止']);
  const forbid=section(text,'始终禁止',[]);
  if(!story||!materials||!setting||!timeline||!forbid)return null;
  const shots:StructuredRollingPrompt['shots']=[];
  // Read one block at a time. A damaged header must never swallow the following shot.
  const blocks=timeline.split(/(?=^[ \t]*(?:\*\*)?\[镜头)/gmu);
  for(const block of blocks){
    const match=/^\*\*\[镜头\d+：(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)s｜([^\]\n]+)\]\*\*\s*\n\s*"([\s\S]+)"$/u.exec(block.trim());
    if(!match||!match[4].trim()||Number(match[1])!==(shots.at(-1)?.end??0)||!(Number(match[2])>Number(match[1])))
      throw Error('编导脚本第 '+(shots.length+1)+' 镜的正文或时间轴不完整，请检查起止时间。');
    shots.push({start:Number(match[1]),end:Number(match[2]),title:match[3].trim(),body:match[4].trim()});
  }
  return {story,materials,setting,shots,forbid};
}
function seconds(value:number){return Number.isInteger(value)?String(value):String(Math.round(value*1000)/1000);}
// Both the director and the quick brief can span provider segment boundaries.
// Use identical cut points on each side of a boundary, keeping words intact.
function clipAction(body:string,from:number,to:number,start:number,end:number){
  if(from>=start&&to<=end)return body;
  const action=body.replace(/\{([^{}\n]+)\}|。画外音“([^”\n]+)”/gu,(_,dialogue:string|undefined,voice:string|undefined)=>{
    const line=dialogue||voice||'';
    const speaker=dialogue?line.match(/^[^：:\n]{1,20}[：:]/u)?.[0]||'':'';
    const chunks=line.slice(speaker.length).match(/(?:@(?:图片|角色|声音|视频|音频)\d+|[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*|[^\s])\s*/gu)||[];
    const offset=(time:number)=>Math.round(chunks.length*Math.max(0,Math.min(1,(time-from)/(to-from))));
    const part=chunks.slice(offset(start),offset(end)).join('').trim();
    if(!part||/^[\p{P}]+$/u.test(part))return '';
    return dialogue?'{'+speaker+part+'}':'。画外音“'+part+'”';
  });
  return [from<start?'承接上段动作，不重演起点':'',action,to>end?'只拍到本段结束，动作留待下段继续':''].filter(Boolean).join('；');
}

function sliceTimedBrief(text:string,start:number,end:number,totalDuration:number){
  const lines=text.split(/\r?\n/u);
  // An edited, human-readable script may have multi-line shots and a shared footer.
  const headings=lines.flatMap((line,index)=>{
    const match=/^\s*(?:#{1,5}\s*)?(?:\*\*)?[[【]?镜头\s*\d+\s*[：:|｜]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~至→]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)\s*(?:[|｜：:]\s*)?(.*)$/iu.exec(line);
    return match?[{index,from:Number(match[1]),to:Number(match[2]),title:match[3].replace(/[\]】*]+$/u,'').trim()}]:[];
  });
  if(headings.length){
    if(headings.at(-1)!.to!==totalDuration||headings.some((h,i)=>h.to<=h.from||h.from!==(headings[i-1]?.to??0))||
      lines.filter(line=>/^\s*(?:#{1,5}\s*)?(?:\*\*)?[[【]?镜头\s*\d+\s*[：:|｜]/u.test(line)).length!==headings.length)
      throw Error('镜头时间轴与视频时长不一致，请检查漏镜、重叠或总时长。');
    const footer=lines.findIndex((line,i)=>i>headings.at(-1)!.index&&/^\s*[#*\s]*(?:保持与禁止|始终保持|始终禁止|全片约束)[：:*]*\s*$/u.test(line));
    const tail=footer<0?lines.length:footer;
    const selected=headings.flatMap(({index,from,to,title},i)=>{
      const body=lines.slice(index+1,headings[i+1]?.index??tail).join('\n').trim();
      if(!body&&!title)throw Error('第 '+(i+1)+' 镜缺少内容。');
      if(from>=end||to<=start)return [];
      return [seconds(Math.max(from,start)-start)+'–'+seconds(Math.min(to,end)-start)+'秒  '+title,clipAction(body,from,to,start,end)];
    });
    return [...lines.slice(0,headings[0].index),'只执行以下本段时间轴，时码从本段起点计算。',...selected,...lines.slice(tail)].join('\n');
  }
  const timed=lines.flatMap((line,index)=>{
    const match=/^\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[–—~至→-]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)\s+(.+)$/iu.exec(line);
    return match?[{index,from:Number(match[1]),to:Number(match[2]),body:match[3]}]:[];
  });
  // A fragment of a user-authored timeline is not a complete shot list.
  if(!timed.length||timed.at(-1)!.to!==totalDuration||timed.some((item,i)=>item.to<=item.from||
     item.from!==(i?timed[i-1].to:0)||(i>0&&item.index!==timed[i-1].index+1)))return text;
  const selected=timed.filter(item=>item.from<end&&item.to>start).map(({from,to,body})=>
    seconds(Math.max(from,start)-start)+'–'+seconds(Math.min(to,end)-start)+'秒  '+clipAction(body,from,to,start,end));
  return [...lines.slice(0,timed[0].index),'只执行以下本段时间轴，时码从本段起点计算。',...selected,...lines.slice(timed.at(-1)!.index+1)].join('\n');
}

export function sliceStructuredRollingPrompt(text:string,start:number,end:number,isLast:boolean){
  const parsed=parseStructuredRollingPrompt(text);if(!parsed)return null;
  const selected=parsed.shots.filter(shot=>shot.start<end&&shot.end>start);
  if(!selected.length)throw Error(`结构化导演脚本在 ${start}-${end} 秒没有可执行镜头`);
  const setting=isLast?parsed.setting:parsed.setting.replace(/\n\n转化收尾：\n[\s\S]*?(?=\n\n声音：|$)/u,'');
  const shots=selected.map((shot,index)=>{
    const localStart=Math.max(start,shot.start)-start,localEnd=Math.min(end,shot.end)-start;
    return `**[镜头${index+1}：${seconds(localStart)}-${seconds(localEnd)}s｜${shot.title}]**\n\n"${clipAction(shot.body,shot.start,shot.end,start,end)}"`;
  });
  return ['## 剧情梗概',parsed.story,'## 素材与职责',parsed.materials,'## 主体与全片设定',setting,'## 镜头 / 时间轴',...shots,'## 始终禁止',parsed.forbid].join('\n\n');
}

export function compileSegmentPrompt(user:string,index:number,total:number,start:number,end:number,totalDuration:number,hasReferences=false,hasTailFrame=index>1,generateAudio=true):string{
  const structured=sliceStructuredRollingPrompt(user,start,end,index===total);
  if(structured&&index===total&&parseStructuredRollingPrompt(user)?.shots.at(-1)?.end!==totalDuration)throw Error('编导脚本的结束时间与全片时长不一致');
  if(structured)return [
    structured,
    '',
    `## 本段执行边界`,
    `本段为全片第 ${index}/${total} 段，覆盖全片 ${start}-${end} 秒；上方镜头时码已经换算为本段 0-${end-start} 秒。`,
    hasReferences?'按输入顺序持续使用原始商品、人物和场景参考，不得交换素材职责。':'本段没有原始外部参考素材。',
    ...(hasTailFrame?['最后一张 last-frame 是上一段真实尾帧，只约束本段开头最多5帧的构图、人物位置、动作趋势、服装、场景、光线与色调；必须立即自然续接新动作，不得冻结、复制、循环或长时间复现该尾帧。',generateAudio?'声音必须延续上一段的说话人音色、语速、环境底噪与背景音乐节拍，不得重新开场、淡入或重复上一句。':'全片无声，续接画面时也保持静音。']:[]),
    index===total?'这是最后一段，按已确认脚本执行转化收尾。':'这不是最后一段，不得提前执行转化收尾。',
  ].join('\n');
  return [
    '## 素材与职责','',hasReferences?'按输入顺序持续使用原始商品、人物和场景参考，不得交换素材职责。':'无参考素材。',
    ...(hasTailFrame?['','最后一张 last-frame 是上一段真实尾帧，只约束本段开头最多5帧的构图、人物位置、动作趋势、服装、场景、光线与色调；必须立即自然续接新动作，不得冻结、复制、循环或长时间复现该尾帧，也不得用它替换原商品事实。']:[]),'',
    '## 主体与全片设定','',
    `以下主体、场景、人物与风格在全部 ${total} 段中保持完全一致，全片总时长 ${totalDuration} 秒。`,'',
    '# 镜头 / 时间轴','',
    `## [镜头${index}｜${start}-${end}s｜镜头内容]`,'',
    `- 主体与内容：${sliceTimedBrief(user,start,end,totalDuration)}`,
    `- 本段为全片第 ${index}/${total} 段，覆盖 ${start}-${end} 秒。`,
    '- 只拍当前区间。按原有时间轴和动作顺序推进，短参考仅供借鉴，不得循环原片、复述整篇文案或慢放凑时长。缺少逐秒安排时，'+(index===1?'先建立主体和目标，不提前给最终结果。':index===total?'完成已有动作并回扣目标，不另起一个故事。':'推进当前阶段的新动作或可见细节，保留下一步，不重复开头或提前收尾。'),
    index>1?'- 衔接要求：本段紧接上一段结束画面顺势继续，人物位置、动作趋势、服装、场景、光线与色调完全一致，动作自然延续，不得重新开场。':'- 开场要求：自然进入场景，交代主体与环境。',
    generateAudio?'- 真实感：以原有拍摄和声音要求为准，不额外添加台词。':'- 全片无声，不添加口播、音乐或环境声。','',
    '# 保持与禁止','','## 始终保持','',
    '依照原稿保持人物身份、商品外观、场景和光线连续。原稿明确要求的变化按对应时间执行。','',
    '## 始终禁止','',
    '擅自增加字幕、水印、转场、换装或场景跳变，或加入与原稿无关的新主体。',
  ].join('\n');
}

function rollingPart(input:JobInput,i:number){
  const segments=input.rollingPlan?.segments;
  if(!segments?.length||!Number.isInteger(i)||i<0||i>=segments.length||segments.some(n=>!Number.isInteger(n)||n<=0))
    throw Error('滚动视频缺少有效的分段计划');
  const total=segments.reduce((a,b)=>a+b,0);
  if(total!==input.duration)throw Error('分段计划与全片时长不一致');
  const start=segments.slice(0,i).reduce((a,b)=>a+b,0);
  const duration=segments[i];
  const prompt=compileSegmentPrompt(input.prompt,i+1,segments.length,start,start+duration,total,Boolean(input.references?.length),i>0,input.generateAudio!==false);
  return {duration,prompt};
}

export function rollingSegmentInput(value:Pick<Job,'id'|'input'>,i:number,previousTail?:string):JobInput{
  if((i>0)!==Boolean(previousTail))throw Error('续接尾帧与视频分段不匹配');
  const {modelId,aspectRatio,resolution,generateAudio}=value.input;
  // A native last-frame is an end target. This frame guides the start of
  // the next clip, alongside the original character, product and audio files.
  const references=[...(value.input.references||[]),...(previousTail?[{id:previousTail,slot:'continuation'}]:[])];
  return {requestId:rollingRequestId(value.id,i),kind:'video',modelId,...rollingPart(value.input,i),aspectRatio,resolution,generateAudio,references,rollingChild:true,rollingParentJobId:value.id,rollingSegmentIndex:i};
}

export function preflightRollingJob(value:Pick<Job,'input'>){
  const plan=value.input.rollingPlan;if(!plan?.segments.length)throw Error('滚动视频缺少分段计划');
  return plan.segments.map((_,i)=>rollingPart(value.input,i).prompt);
}

async function persist(value:Job,owner:string,stage?:string,permit?:RollingExecutionPermit){
  transaction(()=>{
    if(permit&&!permit.isCurrent())throw new RollingLeaseLostError();
    value.updatedAt=Date.now();
    if(stage)value.events=[...(value.events||[]),{at:Date.now(),stage}];
    put('jobs',value.id,owner,value);
  });
}

export async function cleanupRollingTailAssets(value:Job,owner:string,permit?:RollingExecutionPermit){
  const state=value.rollingState;if(!state)return;
  const ids=[...new Set(state.tailFrameAssetIds||[])];
  state.temporaryAssetsCleanupStatus='pending';state.temporaryAssetsCleanupAttempts=Number(state.temporaryAssetsCleanupAttempts||0)+1;state.temporaryAssetsCleanupRetryAt=undefined;state.temporaryAssetsCleanupError=undefined;value.rollingState={...state};await persist(value,owner,'rolling-tail-cleanup-pending',permit);
  try{for(const id of ids){if(!permitCurrent(permit))throw new RollingLeaseLostError();if(readAsset(id,owner))await deleteAsset(owner,id,{parentJobId:value.id,...(permit?{isCurrent:permit.isCurrent}:{})});}state.tailFrameAssetIds=[];state.temporaryAssetsCleanupStatus='complete';state.temporaryAssetsCleanedAt=Date.now();state.temporaryAssetsCleanupRetryAt=undefined;state.temporaryAssetsCleanupError=undefined;value.rollingState={...state};await persist(value,owner,'rolling-tail-cleanup-done',permit);}
  catch(error){if(error instanceof RollingLeaseLostError)throw error;state.temporaryAssetsCleanupStatus='failed';state.temporaryAssetsCleanupRetryAt=Date.now()+Math.min(300_000,15_000*2**Math.min(Number(state.temporaryAssetsCleanupAttempts||1)-1,4));state.temporaryAssetsCleanupError=error instanceof Error?error.message:'临时尾帧清理失败';value.rollingState={...state};await persist(value,owner,'rolling-tail-cleanup-failed',permit);}
}

export async function runRollingJob(value:Job,owner:string,permit?:RollingExecutionPermit){
  if(!permitCurrent(permit))return;
  const plan=value.input.rollingPlan!;
  const state=value.rollingState??{childIds:[],segmentIndex:0,segmentAssetIds:[],tailFrameAssetIds:[]};
  state.tailFrameAssetIds||=[];
  if(!value.rollingState){value.rollingState=state;await persist(value,owner,'rolling-start',permit);}
  state.segmentIndex=state.segmentAssetIds.length;
  for(let i=state.segmentIndex;i<plan.segments.length;i++){
    if(!permitCurrent(permit))return;
    let previousTail=i>0?state.tailFrameAssetIds[i-1]:undefined;
    let child=null as Job|null;
    try{
      if(i>0&&(!previousTail||!readAsset(previousTail,owner))){
        previousTail=(await extractLastFrameAsset(value,owner,state.segmentAssetIds[i-1],i-1,permit)).id;
        state.tailFrameAssetIds[i-1]=previousTail;
        value.rollingState={...state};
        await persist(value,owner,`rolling-segment-${i}-tail-recovered`,permit);
      }
      if(!permitCurrent(permit))return;
      const childInput=rollingSegmentInput(value,i,previousTail);
      child=await createJob(owner,childInput,undefined,{rollingParentId:value.id,segmentIndex:i});
    }catch(error){
      if(error instanceof RollingLeaseLostError)throw error;value.status='failed';value.error=`滚动生成第 ${i+1} 段任务创建失败：${(error as Error).message}`;await persist(value,owner,`rolling-segment-${i+1}-create-failed`,permit);return;
    }
    state.childIds[i]=child.id;state.segmentIndex=i;
    value.rollingState={...state};
    await persist(value,owner,`rolling-segment-${i+1}-queued`,permit);
    if(child.status==='queued')void runJob(child.id,owner).catch(()=>{});
    let cursor=job(child.id,owner);
    for(let tries=0;tries<120;tries++){
      if(!permitCurrent(permit))return;
      if(cursor?.status==='saving')await recoverSavingJob(child.id,owner).catch(()=>{});else await refreshJob(child.id,owner).catch(()=>{});
      cursor=job(child.id,owner);
      if(!cursor||['succeeded','failed','save_failed','unknown'].includes(cursor.status))break;
      await sleep(15000);
    }
    if(cursor?.status==='unknown'){
      value.status='unknown';value.error=`滚动生成第 ${i+1}/${plan.segments.length} 段结果待核对；已固定原子任务 ${cursor.id.slice(0,8)}，不会创建替代任务或重复扣费`;
      await persist(value,owner,`rolling-segment-${i+1}-unknown`,permit);return;
    }
    if(!cursor||cursor.status!=='succeeded'||!cursor.assetIds.length){
      value.status='failed';value.error=`滚动生成第 ${i+1}/${plan.segments.length} 段未完成：${cursor?.error||'结果未知'}（已完成的分段保留在任务队列，未完成段不重复计费前请先核对原任务）`;
      await persist(value,owner,`rolling-segment-${i+1}-failed`,permit);return;
    }
    state.segmentAssetIds[i]=cursor.assetIds[0];
    if(i<plan.segments.length-1)state.tailFrameAssetIds[i]=(await extractLastFrameAsset(value,owner,cursor.assetIds[0],i,permit)).id;
    state.segmentIndex=i+1;
    value.rollingState={...state};
    await persist(value,owner,`rolling-segment-${i+1}-done`,permit);
  }
  if(!permitCurrent(permit))return;
  // Once every segment exists, a restart must resume the local delivery path.
  if(value.cashOnResult)value.status='saving';
  await persist(value,owner,'rolling-stitch',permit);
  try{
    const final=await stitchSegments(value,owner,state.segmentAssetIds,permit);
    if(!permitCurrent(permit))return;
    value.assetIds=[final.id];
    value.status='succeeded';value.error=undefined;
    value.rollingState={...state,finalEvidence:value.rollingState?.finalEvidence,restitchRetryAt:undefined,temporaryAssetsCleanupStatus:'pending'};
    await persist(value,owner,'rolling-done',permit);
    await cleanupRollingTailAssets(value,owner,permit);
  }catch(error){
    if(error instanceof RollingDeliveryPending){await deferRollingDelivery(value,owner,permit);return;}
    value.status='save_failed';value.error=`滚动分段已全部生成，拼接失败：${(error as Error).message}`;
    value.rollingState={...state,restitchAttempts:Number(state.restitchAttempts||0),restitchRetryAt:Date.now()+15_000};
    if(error instanceof RollingLeaseLostError)throw error;await persist(value,owner,'rolling-stitch-failed',permit);
  }
}

function verifiedRollingSegmentAssets(value:Job,owner:string){
  const plan=value.input.rollingPlan;
  const state=value.rollingState;
  if(!plan||!state||state.segmentAssetIds.length!==plan.segments.length||state.childIds.length!==plan.segments.length)throw Error('滚动父任务缺少完整分段，不能重新拼接');
  for(let index=0;index<plan.segments.length;index++){
    const child=job(state.childIds[index],owner);
    const asset=readAsset(state.segmentAssetIds[index],owner);
    if(!child||child.input.rollingParentJobId!==value.id||child.input.rollingSegmentIndex!==index||child.status!=='succeeded'||child.assetIds[0]!==state.segmentAssetIds[index])throw Error(`第 ${index+1} 段不是父任务已成功的原分段，不能重新拼接`);
    if(!asset||!asset.type.startsWith('video/'))throw Error(`第 ${index+1} 段视频资产已不存在，不能重新拼接`);
  }
  return [...state.segmentAssetIds];
}

/** Retry only the local concat/persistence stage. It never creates a child job,
 * submits a provider request, or changes the immutable parent quote. */
export async function restitchRollingJob(value:Job,owner:string,permit?:RollingExecutionPermit){
  const current=job(value.id,owner);
  if(!current||current.input.rollingChild||!current.input.rollingPlan)throw Error('滚动父任务不存在');
  if(current.status==='succeeded')return current;
  if(!['save_failed','saving'].includes(current.status))throw Error('滚动父任务当前不需要重新拼接');
  if(!permitCurrent(permit))return current;
  // An already materialized final belongs to the original parent, even if a
  // temporary segment has since expired. Validate children only for re-encoding.
  const attempts=Number(current.rollingState?.restitchAttempts||0)+1;
  current.status='saving';
  current.error=undefined;
  current.rollingState={...current.rollingState!,restitchAttempts:attempts,restitchRetryAt:undefined};
  await persist(current,owner,`rolling-restitch-${attempts}-started`,permit);
  try{
    const final=await stitchSegments(current,owner,undefined,permit);
    if(!permitCurrent(permit))return job(current.id,owner)||current;
    current.assetIds=[final.id];
    current.status='succeeded';
    current.error=undefined;
    current.rollingState={...current.rollingState!,restitchRetryAt:undefined,temporaryAssetsCleanupStatus:'pending'};
    await persist(current,owner,`rolling-restitch-${attempts}-done`,permit);
    await cleanupRollingTailAssets(current,owner,permit);
  }catch(error){
    if(error instanceof RollingDeliveryPending){
      current.rollingState!.restitchAttempts=attempts-1;
      await deferRollingDelivery(current,owner,permit);return current;
    }
    current.status='save_failed';
    current.error=`滚动分段保留完好，第 ${attempts} 次重新拼接失败：${(error as Error).message}`;
    current.rollingState={...current.rollingState!,restitchRetryAt:Date.now()+Math.min(300_000,15_000*2**Math.min(attempts,4))};
    if(error instanceof RollingLeaseLostError)throw error;await persist(current,owner,`rolling-restitch-${attempts}-failed`,permit);
  }
  return current;
}

async function extractLastFrameAsset(parent:Job,owner:string,videoAssetId:string,segmentIndex:number,permit?:RollingExecutionPermit){
  const asset=readAsset(videoAssetId,owner);
  if(!asset||!asset.type.startsWith('video/'))throw Error(`第 ${segmentIndex+1} 段结果不是可提取尾帧的视频`);
  const directory=path.join(runtimeDir(),'rolling',`${parent.id}-tail-${segmentIndex}-${Date.now()}`);
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  const source=path.join(directory,'segment.mp4'),output=path.join(directory,'tail.jpg');
  try{
    await fs.writeFile(source,await assetBytes(asset));
    await runFFmpeg(['-hide_banner','-nostdin','-y','-sseof','-0.12','-i',source,'-map','0:v:0','-an','-frames:v','1','-q:v','2',output],60_000);
    const bytes=await fs.readFile(output);
    return await ensureProviderReference(await storeAsset(owner,bytes,'image/jpeg',`滚动衔接尾帧-${segmentIndex+1}-${parent.id.slice(0,8)}.jpg`,'generated',parent.id,{kind:'rolling-tail',parentJobId:parent.id,segmentIndex},`rolling-tail:${parent.id}:${segmentIndex}`,permit?.isCurrent),permit?.isCurrent);
  }finally{
    await fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
  }
}

class RollingDeliveryPending extends Error {}
async function deferRollingDelivery(value:Job,owner:string,permit?:RollingExecutionPermit){
  const state=getJobBillingState(value);
  if(state)value.billing=publicBillingState(state);
  value.status='saving';value.cashRetryAt=Date.now()+60_000;
  value.error='成片已保存，正在核对原单结算并恢复素材。请勿重新生成。';
  await persist(value,owner,'rolling-delivery-pending',permit);
}

async function stitchSegments(value:Job,owner:string,segmentAssetIds:string[]|undefined,permit?:RollingExecutionPermit){
  // Preserve a completed stitch across a wallet timeout. No repeated
  // generation, no second final output and no charge per child segment.
  const key='rolling-final:'+value.id;
  const settle=async (asset:Asset)=>{
    if(!value.cashOnResult)return asset;
    if(!permitCurrent(permit))throw new RollingLeaseLostError();
    try{
      value.billing=publicBillingState(await settleDeliveredCash(value,asset.id));
      if(!permitCurrent(permit))throw new RollingLeaseLostError();
      const result=privateJobAsset(owner,value.id,key)?await publishPaidAsset(asset,permit?.isCurrent):asset;
      delete value.cashRetryAt;
      return result;
    }catch(error){
      if(error instanceof RollingLeaseLostError)throw error;
      throw new RollingDeliveryPending();
    }
  };
  if(value.cashOnResult){
    const ready=privateJobAsset(owner,value.id,key)||readIdempotentAsset(owner,key);
    if(ready){
      if(ready.jobId!==value.id||ready.type!=='video/mp4')throw Error('拼接结果不属于本次任务');
      await assetBytes(ready);return settle(ready);
    }
  }
  segmentAssetIds??=verifiedRollingSegmentAssets(value,owner);
  const directory=path.join(runtimeDir(),'rolling',value.id+'-stitch-'+Date.now());
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  try{
    const listFile=path.join(directory,'concat.txt');
    const lines:string[]=[];
    for(let i=0;i<segmentAssetIds.length;i++){
      const asset=readAsset(segmentAssetIds[i],owner);
      if(!asset)throw Error(`分段素材 ${i+1} 已不存在`);
      const part=path.join(directory,`segment-${i+1}.mp4`);
      await fs.writeFile(part,await assetBytes(asset));
      lines.push(`file '${part.replace(/\\/g, '/')}'`);
    }
    await fs.writeFile(listFile, lines.join('\n'));
    const output=path.join(directory,'rolling-film.mp4');
    const audioArgs=value.input.generateAudio===false
      ?['-an']
      :['-map','0:a?','-c:a','aac','-ar','48000','-ac','2','-af','aresample=48000:async=1:first_pts=0'];
    await runFFmpeg(['-hide_banner','-nostdin','-y','-f','concat','-safe','0','-i',listFile,'-map','0:v:0',...audioArgs,'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-r','24','-fps_mode','cfr','-movflags','+faststart',output],600000);
    const probe=await runFFmpeg(['-hide_banner','-nostdin','-i',output,'-map','0:v:0','-frames:v','1','-f','null','-'],60_000);
    const clock=probe.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/),fpsMatch=probe.match(/(?:,|\s)(\d+(?:\.\d+)?)\s+fps(?:,|\s)/);
    if(!clock||!fpsMatch)throw Error('拼接成片缺少可验证的时长或帧率');
    const durationSeconds=Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]),fps=Number(fpsMatch[1]),hasAudio=/Audio:\s/.test(probe);
    if(Math.abs(durationSeconds-value.input.rollingPlan!.segments.reduce((a,b)=>a+b,0))>1||!Number.isFinite(fps)||fps<=0)throw Error('拼接成片时长或帧率不符合父任务合同');
    if(value.input.generateAudio===true&&!hasAudio)throw Error('父任务要求声音，但拼接成片没有音轨');
    value.rollingState={...(value.rollingState||{childIds:[],segmentIndex:segmentAssetIds.length,segmentAssetIds}),finalEvidence:{durationSeconds,fps,hasAudio,segmentOrder:[...segmentAssetIds]}};
    const bytes=await fs.readFile(output);
    const total=segmentAssetIds.length?value.input.rollingPlan!.segments.reduce((a,b)=>a+b,0):0;
    return await settle(await storeAsset(owner,bytes,'video/mp4',`滚动成片-${total}s-${value.id.slice(0,8)}.mp4`,'generated',value.id,undefined,key,permit?.isCurrent,value.cashOnResult));
  }finally{
    await fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
  }
}

export async function retakeSegment(value:Job,owner:string,segmentIndex:number){
  if(!zeroCostRollingFixtureEnabled())throw Error('长视频分段重拍的独立报价与精确扣款尚未完成，当前已停止付费重拍');
  const plan=value.input.rollingPlan!;
  if(!(segmentIndex>=0&&segmentIndex<plan.segments.length))throw Error('分段序号无效');
  if(!value.rollingState||value.rollingState.segmentAssetIds.length!==plan.segments.length)throw Error('仅支持已全部完成的滚动成片重拍分段');
  const state=value.rollingState;
  if(state.retakeChildId&&state.retakingSegment===segmentIndex){const current=job(state.retakeChildId,owner);if(current&&['queued','running','processing','saving','unknown'].includes(current.status))throw Error(`第 ${segmentIndex+1} 段已有重拍任务 ${current.id.slice(0,8)}，请先核对原任务`);}
  let previousTail=segmentIndex>0?state.tailFrameAssetIds?.[segmentIndex-1]:undefined;
  if(segmentIndex>0&&(!previousTail||!readAsset(previousTail,owner))){previousTail=(await extractLastFrameAsset(value,owner,state.segmentAssetIds[segmentIndex-1],segmentIndex-1)).id;state.tailFrameAssetIds||=[];state.tailFrameAssetIds[segmentIndex-1]=previousTail;}
  const {references,prompt}=rollingSegmentInput(value,segmentIndex,previousTail);
  const attempt=Number(state.retakeAttempt||0)+1;
  state.retakeAttempt=attempt;state.retakingSegment=segmentIndex;
  value.rollingState={...state};
  await persist(value,owner,`retake-segment-${segmentIndex+1}-claimed`);
  const child=await createJob(owner,{requestId:rollingRequestId(value.id,segmentIndex,'retake',attempt),kind:'video',modelId:value.model.id,prompt,duration:plan.segments[segmentIndex],aspectRatio:value.input.aspectRatio,resolution:value.input.resolution,generateAudio:value.input.generateAudio,references,rollingChild:true,rollingParentJobId:value.id,rollingSegmentIndex:segmentIndex},undefined,{rollingParentId:value.id,segmentIndex});
  value.rollingState={...state,retakeChildId:child.id};
  await persist(value,owner,`retake-segment-${segmentIndex+1}-queued`);
  if(child.status==='queued')void runJob(child.id,owner).catch(()=>{});
  let cursor=job(child.id,owner);
  for(let tries=0;tries<120;tries++){
    await refreshJob(child.id,owner).catch(()=>{});
    cursor=job(child.id,owner);
    if(!cursor||['succeeded','failed','save_failed','unknown'].includes(cursor.status))break;
    await sleep(15000);
  }
  if(!cursor||cursor.status!=='succeeded'||!cursor.assetIds.length)throw Error(`第 ${segmentIndex+1} 段重拍未完成：${cursor?.error||'结果未知'}`);
  state.segmentAssetIds[segmentIndex]=cursor.assetIds[0];
  state.tailFrameAssetIds||=[];
  if(segmentIndex<plan.segments.length-1)state.tailFrameAssetIds[segmentIndex]=(await extractLastFrameAsset(value,owner,cursor.assetIds[0],segmentIndex)).id;
  value.rollingState={...state};
  await persist(value,owner,`retake-segment-${segmentIndex+1}-done`);
  const final=await stitchSegments(value,owner,state.segmentAssetIds);
  value.assetIds=[final.id];
  value.status='succeeded';
  await persist(value,owner,'retake-restitched');
  await cleanupRollingTailAssets(value,owner);
  return value;
}
