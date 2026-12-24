import {COMMERCE_VIDEO_MAX_TOTAL_DURATION} from './video-generation-capabilities';

// Only interpret directions written by the merchant. Neither a price sheet nor
// a quoted line of dialogue is permission to choose a tool or change a quote.
export function merchantDirection(text:string){
  return text.split('【本次核对的商品事实】',1)[0].normalize('NFKC')
    .replace(/“[^”]*”|「[^」]*」|『[^』]*』|《[^》]*》|"[^"]*"|‘[^’]*’/gu,' ')
    .replace(/[\r\n]+/gu,'，').replace(/\s+/gu,'');
}

export function positiveDirections(text:string){
  return text.replace(/(?:不需要|不要|无需|不想|不用|禁止|别|不)(?:再|去|帮我|给我|直接)?(?:照着|按|参考|仿照)?(?:这条|这段|原)?(?:视频|素材|原片)?(?:重新拍摄|重新拍|重拍|另拍|拍摄|拍|保留|剪辑|剪|混剪|拼接|合并|用原片|写脚本|生成|制作|做|出)(?:一条|一个|个)?(?:(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十百]+)(?:秒|s)的?)?(?:原片|原视频|视频|新片|成片|短片)?/giu,'，');
}

// The capture is a decimal or a spoken count, never a partial match of a
// longer number. Invalid or out-of-range targets must not select a default.
export const secondsToken=String.raw`(?:\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百]+)`;
export function readSeconds(word:string){
  if(/^\d+(?:\.\d+)?$/u.test(word))return Number(word);
  const s=word.replaceAll('两','二').replaceAll('〇','零');
  const digit=(v:string)=>'零一二三四五六七八九'.indexOf(v);
  if(s.length===1&&digit(s)>=0)return digit(s);
  const m=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(s);
  return m?(m[1]?digit(m[1]):1)*10+(m[2]?digit(m[2]):0):NaN;
}

const durationToken=new RegExp('('+secondsToken+')(?:秒钟?|s(?![a-z]))','giu');
const labelled=/(?:目标(?:成片)?时长|成片(?:总?时长|长度)?|新片(?:总?时长)?|目标片长|最终时长|总时长|全片|片长)(?:设为|改为|改成|控制在|为|是|约|:)?$/u;
const make=/(?:重新拍|拍摄|拍|制作|生成|输出|做成|做|出)(?:一条|一个|一支|个|条)?(?:约|为|:)?$/u;
const film=/^(?:的)?(?:竖屏|横屏)?(?:带货|商品)?(?:新)?(?:短视频|视频|新片|短片|广告|成片|口播)(?!脚本|文案|稿)/u;
const source=/(?:参考|原片|原视频|素材|输入|上次|之前|已有|旧版|旧片|上一条|样片|上一个)(?:这条|这段|这个|的)?(?:参考片|成片|新片|视频|短片|原片)?(?:总?时长|片长|长度)?(?:为|是|约|:)?$/u;
const nextDuration=new RegExp('^(?:至|到|或|[-–—~、/])'+secondsToken+'(?:秒钟?|s(?![a-z])|分钟?|小时|$|[，,。;！!？?])','iu');
const competing='成片时长有不同说法，请保留一个目标时长。';

export function outputLength(text:string){
  const request=positiveDirections(merchantDirection(text));
  const goals:number[]=[];
  for(const match of request.matchAll(durationToken)){
    const left=request.slice(Math.max(0,match.index-36),match.index);
    const right=request.slice(match.index+match[0].length,match.index+match[0].length+48);
    if(source.test(left)||/(?:第|开头|片头|前|最后|末尾|后|镜头|分镜|片段|特写)$/u.test(left))continue;
    const label=labelled.test(left);
    const standalone=/(?:^|[，,、;。!])$/u.test(left)&&film.test(right);
    if(!label&&!make.test(left)&&!standalone)continue;
    if(!label&&/^(?:的)?(?:原片|参考|素材|特写|片段|镜头|空镜|开场|脚本|文案)/u.test(right))continue;
    // A list can continue with 9:16, 720P or a shot count. Only another
    // duration (or an explicit range with a shared unit) competes with this one.
    if(nextDuration.test(right))return {seconds:undefined,issue:competing};
    goals.push(readSeconds(match[1]));
  }
  if(/(?:成片|全片|目标时长|新片|片长|拍|做|生成|制作)(?:总?时长|一条|一个|个|为|约|:)?(?:\d+(?:\.\d+)?|[一二两三四五六七八九十]+)(?:至|到|或|[-–—~、/])(?:\d+|[一二两三四五六七八九十]+)(?:秒|s)/iu.test(request))return {seconds:undefined,issue:competing};
  const seconds=goals[0] as number|undefined;
  const issue=new Set(goals).size>1?competing:seconds!==undefined&&
    (!Number.isFinite(seconds)||seconds<1||seconds>COMMERCE_VIDEO_MAX_TOTAL_DURATION)
    ?'请把成片时长调整到 1 至 '+COMMERCE_VIDEO_MAX_TOTAL_DURATION+' 秒。':'';
  return {seconds:issue?undefined:seconds,issue};
}

// A read-only screenshot has no visual role. A different kind of asset
// cannot satisfy a request to reference a specific source.
export function visualRequestIssue(text:string,images:number,videos:number){
  const instruction=merchantDirection(text).replace(/(?:不需要|不用|不要|无需|别|不)(?:参考|照着|借鉴|仿照|根据)/gu,'');
  if(!videos&&/(?:参考|照着|借鉴|仿照|根据)(?:这条|这个|这段|上传的|我的|上面那条)?(?:(?:\d+(?:\.\d+)?|[一二两三四五六七八九十]+)(?:秒|s)的?)?(?:原视频|视频|原片|样片)/iu.test(instruction))
    return '请添加要参考的视频，或改成按图片拍摄。';
  if(!images&&/(?:参考|照着|借鉴|仿照|根据)(?:这张|这幅|这个|上传的|我的)?(?:商品图|产品图|实拍图|参考图|照片|图片|图(?=拍|生|做|重|[,，。]|$))/u.test(instruction))
    return '请添加要参考的图片。只读参数截图不会用作商品外观。';
  return '';
}

export function outputLengthIssue(text:string,duration?:number){
  const {seconds,issue}=outputLength(text);
  if(issue)return issue;
  if(seconds!==undefined&&duration!==undefined&&seconds!==duration)
    return '要求中是 '+seconds+' 秒，视频设置为 '+duration+' 秒。请先统一时长再报价。';
  return '';
}
