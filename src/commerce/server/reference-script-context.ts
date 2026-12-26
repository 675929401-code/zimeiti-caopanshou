import {transferableStaging} from './reference-staging';
import {spokenUnitLimit} from '../shared/spoken-timing';
import type {AssistSession} from './prompt-assist';
import {readAsset} from './assets';
import {offerClosing,requireCompleteOffer} from '../shared/group-buy-offer';
import {referenceScenes,referenceBriefVersion} from '../shared/reference-scenes';
import {angleBriefs,checkedAngles,copyCueLabels,rewriteAngles,type SemanticBeat} from '../shared/reference-copy';
import {actionFor,videoConstraints} from '../shared/product-direction';

const transfer:Record<SemanticBeat['role'],string>={
  hook:'用当前商品制造一个可见的悬念，先不揭晓',
  context:'交代使用者、摆放位置及动作方向',
  problem:'表现操作前的具体不便，不虚构竞品缺陷',
  demonstration:'只演示一处有依据的动作，保持接触点可见',
  proof:'回到操作前的参照物，拍清改变后的状态',
  turn:'让已出现的同一处线索改变观众的判断',
  action:'回扣开场，只给一个有依据的下一步',
};

// Assign a job to each cut, not a phrase from the source. The target feature
// is a composition cue. Only supplied facts can authorize a functional claim.
function transferPlan(session:AssistSession,roles:SemanticBeat['role'][],index:number,count:number){
  const profile=actionFor(session.analysis!.product);
  const opening=session.rewriteAngle==='demonstration'?'动作起手即入画':
    session.rewriteAngle==='scene'?angleBriefs.scene:'从使用者要完成的事切入';
  const tasks=[...new Set(roles)].map(role=>transfer[role]);
  if(!tasks.length)tasks.push(index===0?'交代主体位置':index===count-1?'展示操作完成的状态':'承接上一镜的物品位置，推进一次动作');
  if(index===0)tasks.unshift(opening);
  if(profile&&(roles.includes('proof')||roles.includes('demonstration')||index===count-1))
    tasks.push('图中能确认时对焦'+profile.detail);
  return tasks.join('，');
}

export function referenceScriptInput(session: AssistSession) {
  const breakdown=session.breakdown;
  if (!breakdown || !session.referenceVideo || !session.analysis) throw Error('请先核对参考结构和当前商品');
  if (session.config.sceneKey==='offer'&&!session.offer) throw Error('请先补充团购资料');
  if (session.offer) requireCompleteOffer(session.offer);
  const base=session.versions?.find(version=>version.id===(session.currentVersionId || session.revisionBaseId));
  const sameProduct=base?.sourceAnalysisJobId===session.analysisJobId && base?.analysis?.product===session.analysis.product
    && base?.sourceBreakdownJobId===session.breakdownJobId && JSON.stringify(base?.references)===JSON.stringify(session.references);
  // Pass only evidence-bound timing, narrative roles and product-neutral motion.
  const timeScale=session.videoSettings.duration/breakdown.sourceDurationSeconds;
  const targetSeconds=(seconds:number)=>Math.round(100*seconds*timeScale)/100;
  const constraints=videoConstraints(session.config.extraInstruction||'');
  const speechAllowed=session.videoSettings.generateAudio&&!constraints.noVoice;
  const rhythm=breakdown.shots.map((shot,index)=>{
    const targetStart=targetSeconds(shot.start);
    const targetEnd=targetSeconds(shot.end);
    if(targetEnd<=targetStart)throw Error('目标时长不足以保留所有参考镜头，请延长视频或精简原片');
    const roles=breakdown.semantics?.filter(beat=>beat.shotIndex===index).map(beat=>beat.role)||[];
    return {
      start:shot.start,end:shot.end,targetStart,targetEnd,
      staging:session.originalApproach?undefined:transferableStaging(shot,session.preparation?.evidence?.frames||[],timeScale),
      ...(!session.originalApproach&&shot.exitTransition?{exitTransition:{kind:shot.exitTransition.kind,start:targetSeconds(shot.exitTransition.start),end:targetSeconds(shot.exitTransition.end)}}:{}),
      roles,objective:transferPlan(session,roles,index,breakdown.shots.length),
      ...(session.videoSettings.generateAudio?{sourceSoundRoles:[...new Set((breakdown.confirmedCues||[])
        .filter(cue=>cue.source!=='subtitle'&&cue.start<shot.end&&cue.end>shot.start)
        .map(cue=>copyCueLabels[cue.source]))]}:{}),
      maxSpokenUnits:speechAllowed&&targetEnd-targetStart>=.6?spokenUnitLimit(targetEnd-targetStart):0,
    };
  });
  return {
    task:(session.originalApproach?'根据拆解出的叙事作用重建原创短片。只迁移吸引注意、提出问题、兑现利益和收束等有证据的功能。使用当前商品和新人物动线重新设计每个镜头，不照搬原片机位、台词或动作。按目标时间交付全部镜头。':'以当前商品事实重写镜头。按 rhythm 的目标时间、叙事作用、机位与动作先后逐镜创作。fixed 表示固定机位，不能擅自环绕、推拉。保留 staging.angle 拍摄角度和 staging.framing 景别，例如俯拍特写不可改成平视。写出初态、主体动作、最终状态。demonstrate_current_product 表示原片此时开始演示，请根据当前商品重新选动作。上版仅作为同一商品的改稿基准，本轮新事实优先。')+
      '每镜结合 objective 与当前已核实商品设计动作，收尾状态是下一镜的起点。不要照抄 objective、原片商品、文案或文件名。只引用该镜实际需要的图片 ID。maxSpokenUnits 为零时 voiceover 必须留空。'+
      'exitTransition 使用相邻两个新镜头叠加，不能在两镜之间插入空白或额外时长。系统单列转场及秒数，镜头正文只写画面衔接所需的动作。镜内数字推近保留在同镜。sourceSoundRoles 只提示该镜原片经用户核对的声音用途。以当前商品重新安排口播、配乐和音效，原片音频和原台词不复用。audioDesign 写新作品的配乐、拟音或环境声安排，不需要就留空。voiceover 只填写要说出的内容，按每镜 maxSpokenUnits 取舍，留出动作和停顿。每个中文汉字及以空格分隔的英文单词计一单位，标点不计。短镜头可以没有口播，只留空字符串。'+
      '商品动作须有当前事实支持：能看见外形、盖子或透明外壳，不代表能开合、按压、喷出、回弹，也不代表里面有液体。未经明确核实的部件、功能、内部状态、规格与功效不得写入画面或台词。需要演示时用拿起、摆放、转向、手势指示或光线呈现已核实的外观；不移植原品部件、宣传用语或用法。只返回 outputSchema。'+
      (session.offer?'套餐的固定交易口播、字幕、核销结尾由工作台从已确认资料合成。请为末镜留足时间，其余正文仅设计场景、展示与动作，不另写交易条款。':''),
    projectId:session.id, referenceRevision:session.referenceRevision, sourceBreakdownJobId:session.breakdownJobId,
    sourceVideoAssetId:session.referenceVideo.assetId, sourceVideoSha256:session.referenceVideo.sha256,
    sourceAnalysisJobId:session.analysisJobId, analysisPayloadSnapshot:session.analysis, analysisEdited:session.analysisEdited,
    referenceElements:session.references.map((ref,i)=>({id:ref.id,slot:ref.slot,mentionLabel:'@图片'+(i+1),fileName:readAsset(ref.id,session.owner)?.name})),
    videoSettings:session.videoSettings, ...session.config, rewriteAngle:rewriteAngles[session.rewriteAngle||'problem'],
    candidateCount:1, rhythm, sceneBrief:session.config.sceneKey?{key:session.config.sceneKey,version:referenceBriefVersion,objective:referenceScenes[session.config.sceneKey][2]}:undefined, sourceStyle:{shootingMethod:breakdown.shootingMethod,contentType:breakdown.contentType},
    ...(sameProduct&&base?{previousScript:{versionId:base.id,text:base.script,previousFacts:base.analysis,previousOffer:base.offer}}:{}),
    ...(session.offer?{offer:session.offer,closing:offerClosing(session.offer,session.videoSettings.generateAudio)}:{}),
    outputSchema:{style:'基于当前商品的风格和连续性',targetDurationSeconds:session.videoSettings.duration,shots:rhythm.map(beat=>({
      start:beat.targetStart,end:beat.targetEnd,prompt:'新商品的具体镜头和动作',referenceAssetIds:session.references.map(ref=>ref.id),
      sound:session.videoSettings.generateAudio?'planned':'none',voiceover:'',audioDesign:'',
    }))},
  };
}

// Share verified facts and shot timings across the set. Each direction gets
// its own objectives, without importing a previous draft as the creative brief.
export function referenceBatchInput(session:AssistSession, requested:unknown) {
  const candidateAngles=checkedAngles(requested);
  const base=referenceScriptInput(session);
  const {previousScript, rewriteAngle, ...shared}=base;
  void previousScript;
  void rewriteAngle;
  return {
    ...shared,
    task:base.task+' 本次一次返回所有候选，按 candidateAngles 的顺序为每个角度写一份独立完整的脚本。'
      +'每份用各自的 objectives 对应同序镜头。开场的可见动作与构图必须不同，中段改变演示或呈现依据的方法，收尾回扣各自开场。'
      +'不要仅替换形容词、改写台词或调换素材编号。每份都要用到全部商品图片，遵守同一时间轴、机位、动作约束和确认的商品事实。'
      +'每镜只写必要的可见动作、衔接和声音，严格按 outputSchema.candidates 返回，不要附加解释。',
    candidateCount:candidateAngles.length, candidateAngles,
    rhythm:base.rhythm.map(({objective,...timing})=>{void objective;return timing;}),
    directions:candidateAngles.map(angle=>({
      angle, brief:angleBriefs[angle],
      objectives:base.rhythm.map((beat,index)=>transferPlan({...session,rewriteAngle:angle},beat.roles,index,base.rhythm.length)),
    })),
    outputSchema:{candidates:candidateAngles.map(angle=>({angle,...base.outputSchema}))},
  };
}
