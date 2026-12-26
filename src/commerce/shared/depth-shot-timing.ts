import type {ReferenceBreakdown, ReferenceEvidenceSummary} from '../server/reference-video-schema';
import {transferableStaging} from '../server/reference-staging';

const moves={fixed:'固定机位',push_in:'推近',pull_back:'拉远',pan:'横摇',follow:'跟拍',handheld:'手持',unspecified:''};
const actions={hold:'保持当前姿态',hand_enters:'手入画',grasp:'握住',lift:'举起',place:'放回原位',rotate:'转动',slide:'滑动',release:'松手',hand_leaves:'手离开',reveal:'展示',demonstrate_current_product:'按新商品实际用法演示'};
const stamp=(seconds:number)=>Number(seconds.toFixed(2))+'秒';

// This editor trims a leading interval. Never compress the unused tail into it.
// Copy neutral staging from verified frames, never copy the source transcript or brand.
export function buildShotTiming(b:ReferenceBreakdown,ev:ReferenceEvidenceSummary|undefined,duration:number):string{
  if(!ev||!Array.isArray(ev.frames)||!Number.isInteger(duration)||duration<1||
    !Number.isFinite(ev.durationSeconds)||!Number.isFinite(b.sourceDurationSeconds)||
    duration>Math.min(ev.durationSeconds,b.sourceDurationSeconds)+0.05)return '';
  const frames=new Map(ev.frames.map(f=>[f.id,f.timeSeconds]));
  if(!frames.size||frames.size!==ev.frames.length)return '';
  const lines:string[]=[];
  for(const shot of b.shots){
    const end=Math.min(shot.end,duration);
    if(shot.start>=duration)break;
    if(!Number.isFinite(shot.start)||!Number.isFinite(end)||shot.start<0||end<=shot.start)return '';
    if(!shot.frameIds?.length||shot.frameIds.some(id=>!Number.isFinite(frames.get(id)))||
      shot.staging?.beats.some(beat=>!shot.frameIds.includes(beat.frameId)))return '';
    const {camera,angle,framing,beats}=transferableStaging(shot,ev.frames,1);
    const movesInTime:string[]=[];
    for(const beat of beats){
      const at='targetAt' in beat&&typeof beat.targetAt==='number'?beat.targetAt:undefined;
      if(at!==undefined&&(at<shot.start-0.01||at>=end))continue;
      if(at===undefined&&shot.end>duration)continue;
      const action=actions[beat.action as keyof typeof actions];
      if(!action)continue;
      if(at!==undefined&&at-shot.start>=1.5&&movesInTime.length===0&&beat.action==='grasp')
        movesInTime.push('开头保持原片起始姿态，不提前抓握或举起');
      movesInTime.push((at===undefined?'':'约'+stamp(at))+action);
    }
    lines.push('镜头'+(lines.length+1)+'（'+stamp(shot.start)+'至'+stamp(end)+'）'+
      [angle,framing,moves[camera],...movesInTime].filter(Boolean).join('，'));
  }
  return lines.join('\n');
}
