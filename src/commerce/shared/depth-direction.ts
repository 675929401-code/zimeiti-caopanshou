import type {DepthConfig,DepthPrepared,DepthReference} from '../server/depth-video-clone-schema';

// A single order for numbered images, user review and provider inputs. Never
// sort a customer's images within a role. A voice does not take an image number.
export function numberedDepthImages<T extends DepthReference>(refs:readonly T[]):T[]{
  return (['product','person','background'] as const).flatMap(slot=>refs.filter(ref=>ref.slot===slot));
}

export function depthDirection(c:DepthConfig,clip:DepthPrepared){
  const seconds=clip.range.end;
  const timeline=clip.facts?.timeline;
  const sourceCuts=timeline?.cuts.filter(t=>t>0&&t<seconds);
  const cuts=sourceCuts?.length&&sourceCuts.length===timeline?.cutCount
    ? '原片约 '+sourceCuts.map(t=>+t.toFixed(2)).join('、')+' 秒有画面变化。先对照原片，真实切镜才切，镜内动作不另切。':'';
  const direction=c.elementMode
    ? '逐帧跟随指定对象的位置、大小、光照和遮挡。对象出画时同步消失，再入画时恢复同一身份。'
    : c.remixMethod==='original'
    ? '只借鉴吸引观众的原因。按确认方案用新情境开场，以可见动作展示商品，用实际结果收尾。'
    : c.remixMethod==='shots'
    ? (c.shotTiming?'按已确认的分镜时间表执行。':'按原片逐镜复现景别、切点和动作节拍，镜间保持上一镜的持物状态。')
    : '按原片起势、动作转折和结束姿态重新表演，保留手与商品的接触位置，按新主体的真实比例调整构图。';
  return {
    direction,
    timing:c.remixMethod==='original'||c.shotTiming?'':cuts,
    audio:!c.generateAudio?'全片静音。':c.spokenMode==='custom'||c.spokenMode==='rewrite'
      ?'只使用已选终稿，不增加台词。'
      :'自由生成口播：根据新画面和已确认的商品信息，用自然中文说出对应动作或可见细节，'+
       seconds+' 秒内约 '+seconds*3+'–'+seconds*5+' 字，留出停顿。'+
       '同一说话人，出镜时口型同步，商品特写时延续画外音。不照搬原片台词，不编造功效或价格。用户明确要求无人声时只保留环境声。',
  };
}

export function depthInstructionExample(c:DepthConfig){
  if(c.elementMode)return '例如，只替换桌上的白色杯子，保留手势、反光和其他物品。';
  if(c.remixMethod==='shots')return '例如，保留原片的推近和切镜时点，特写时让新商品正面朝向镜头。';
  if(c.remixMethod==='original')return '例如，先展示使用结果，再回到操作过程，结尾用近景呈现变化。';
  return '例如，沿用原片拿起商品的动作，换成我上传的人物、商品和背景。';
}
