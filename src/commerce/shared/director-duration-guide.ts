// Script timing is an editorial hint. Only the video quote and job services
// can authorize segments, choose a route, or price them.
export function normalizeDirectorSegments(input:unknown,seconds:number){
  if(!Array.isArray(input)||input.length<2||input.length>90)return;
  if(!input.every(s=>typeof s==='number'&&Number.isFinite(s)&&s>=1&&s<=30&&Math.abs(s*1000-Math.round(s*1000))<1e-7))return;
  if(Math.abs(input.reduce((sum,s)=>sum+s,0)-seconds)>1e-6)return;
  return [...input] as number[];
}

export function directorTimingGuide(seconds:number,segments?:number[]){
  const plan=normalizeDirectorSegments(segments,seconds);
  if(!plan&&seconds<=15)return '';
  let end=0;
  const spans=plan?.map(length=>{
    const from=end;
    end=Math.round((end+length)*1000)/1000;
    return from+'–'+end;
  });
  return [
    '成片总长 '+seconds+' 秒。参考片只提供可见线索和节奏，不能把原片秒数误当成片秒数。素材较短时，按角色增加有用的新动作、选择、细节与结果。严禁循环原片、慢放凑时、复述台词、编造功效或用空镜填时长。',
    spans?'预计视频生成区间为 '+spans.join('、')+' 秒。用一条从 0 秒到 '+seconds+' 秒的全局时间轴，每个区间可有多镜。各段边界安排在完整镜头结束处，人物单句、产品关键操作与字幕不要跨边界。不得每段从 0 重新计时。':'按每个动作所需时长安排一条完整的全局时间轴。不要推测模型单次上限。',
    '开场只交代一次目标，后续逐步解决顾虑。段末交代手势、视线、商品朝向和环境声音，下一段从同一状态推进新动作，不重拍上段。人物、空间、光线和音色保持一致。最后一段才给最终选择或行动。用户明确指定逐字稿、镜头顺序或单镜时优先保留。'
  ].join('\n');
}
