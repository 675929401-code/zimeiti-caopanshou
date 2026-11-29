import {transferableStaging} from './reference-staging';
import {spokenUnitLimit} from '../shared/spoken-timing';
import type {AssistSession} from './prompt-assist';
import {readAsset} from './assets';
import {offerClosing,requireCompleteOffer} from '../shared/group-buy-offer';
import {referenceScenes,referenceBriefVersion} from '../shared/reference-scenes';
import {copyCueLabels,rewriteAngles} from '../shared/reference-copy';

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
  const rhythm=breakdown.shots.map((shot,index)=>{
    const targetStart=targetSeconds(shot.start);
    const targetEnd=targetSeconds(shot.end);
    return {
      start:shot.start,end:shot.end,targetStart,targetEnd,
      staging:session.originalApproach?undefined:transferableStaging(shot,session.preparation?.evidence?.frames||[],timeScale),
      ...(!session.originalApproach&&shot.exitTransition?{exitTransition:{kind:shot.exitTransition.kind,start:targetSeconds(shot.exitTransition.start),end:targetSeconds(shot.exitTransition.end)}}:{}),
      roles:breakdown.semantics?.filter(beat=>beat.shotIndex===index).map(beat=>beat.role) || [],
      ...(session.videoSettings.generateAudio?{sourceSoundRoles:[...new Set((breakdown.confirmedCues||[])
        .filter(cue=>cue.source!=='subtitle'&&cue.start<shot.end&&cue.end>shot.start)
        .map(cue=>copyCueLabels[cue.source]))]}:{}),
      maxSpokenUnits:session.videoSettings.generateAudio?spokenUnitLimit(targetEnd-targetStart):0,
    };
  });
  return {
    task:(session.originalApproach?'根据拆解出的叙事作用重建原创短片。只迁移吸引注意、提出问题、兑现利益和收束等有证据的功能。使用当前商品和新人物动线重新设计每个镜头，不照搬原片机位、台词或动作。按目标时间交付全部镜头。':'以当前商品事实重写镜头。按 rhythm 的目标时间、叙事作用、机位与动作先后逐镜创作。fixed 表示固定机位，不能擅自环绕、推拉。保留 staging.angle 拍摄角度和 staging.framing 景别，例如俯拍特写不可改成平视。写出初态、主体动作、最终状态。demonstrate_current_product 表示原片此时开始演示，请根据当前商品重新选动作。上版仅作为同一商品的改稿基准，本轮新事实优先。')+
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
