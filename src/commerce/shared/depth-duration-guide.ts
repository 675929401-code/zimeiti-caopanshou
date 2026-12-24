import {depthModelDurationOptions} from '../server/depth-video-clone-schema';
import {COMMERCE_REFERENCE_MAX_DURATION} from './video-generation-capabilities';

// Use the same per-channel capabilities as validation and quoting. A family
// profile can cover several channels with different native durations.
export function depthDurationGuide(caps:Record<string,unknown>|undefined,source?:number,selected?:number|null){
  const all=caps?depthModelDurationOptions(caps,COMMERCE_REFERENCE_MAX_DURATION):[];
  const first=all[0], last=all.at(-1);
  const continuous=all.length>1 && all.every((seconds,i)=>seconds===first+i);
  const label=!all.length?'时长待确认':(continuous?first+'–'+last:all.join('、'))+' 秒';
  const options=source!==undefined&&caps?depthModelDurationOptions(caps,source):[];
  const tooShort=source!==undefined && !!first && options.length===0;
  const valid=options.includes(Number(selected));
  const suggested=valid?undefined:options.at(-1);
  const sourceHint=first?first+'–'+COMMERCE_REFERENCE_MAX_DURATION+' 秒':'请先选择可用模型';
  const reason=!caps?'':!all.length?'当前渠道未提供可用时长，请更换模型。':
    tooShort?'原片仅 '+source!.toFixed(3)+' 秒，当前模型至少需要 '+first+' 秒。请换一段更长的原片。':
    suggested?'请选择生成时长，最多可用原片开头 '+suggested+' 秒。':'';
  return {all,first,last,label,sourceHint,options,tooShort,valid,suggested,reason};
}
