import {commerceProductInputIssue,videoReferenceIssue,type VideoReferences} from '../server/video-reference-capabilities';
import {commerceVideoNativeDurationOptions} from './video-generation-capabilities';

type Shape={duration?:number|null;resolution?:string;aspectRatio?:string;generateAudio?:boolean};
type CardModel={memberBilling?:{unit?:string};generationReady?:boolean;capabilities:Record<string,unknown>};

/** A card submits a single native request. No rolling, implicit trimming or usage-price conversion. */
export function cardVideoIssue(model:CardModel,settings:Shape,refs?:VideoReferences){
  if(model.memberBilling?.unit!=='output_second')return '请选择按输出秒计费的模型';
  return singleVideoInputIssue(model,settings,refs);
}

export function singleVideoInputIssue(model:CardModel,settings:Shape,refs?:VideoReferences){
  const c=model.capabilities;
  if(model.generationReady===false||c.available===false||c.executionSupported===false)return '当前模型暂不可用';
  try{
    if(refs){
      const issue=videoReferenceIssue(c,refs)||commerceProductInputIssue(c,!!refs.firstFrame,Boolean(refs.images+refs.audios+refs.videos));
      if(issue)return issue;
    }
    if(settings.generateAudio!==undefined&&c.supportsGenerateAudioToggle!==true)return '当前模型不支持声音开关';
    if(settings.duration!=null&&!commerceVideoNativeDurationOptions(c).includes(settings.duration))return '不支持当前单段时长，请调整秒数';
    if(settings.aspectRatio&&Array.isArray(c.aspectRatios)&&c.aspectRatios.length&&!c.aspectRatios.includes(settings.aspectRatio))return '不支持当前画幅';
    if(settings.resolution&&Array.isArray(c.resolutionOptions)&&c.resolutionOptions.length
      &&!c.resolutionOptions.some(v=>String(v).toLowerCase()===settings.resolution?.toLowerCase()))return '不支持当前分辨率';
  }catch{return '模型素材或时长配置不完整，请更换模型';}
  return '';
}
