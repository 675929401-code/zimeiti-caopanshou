import {clipSequence,type ClipRange} from '../../features/commerce-studio/clip-sequence';
import {readSeconds,secondsToken} from './creation-brief';

const unit='(?:秒钟?|s)';
const between=new RegExp('^(?:从)?(?:第)?('+secondsToken+')'+unit+'?(?:到|至|[-–—~])(?:第)?('+secondsToken+')'+unit+'$','iu');
const edge=new RegExp('^(剪掉|去掉|切掉|剪去|删掉|删除|取|保留|截取|只截取|只取|只留|只保留)(开头|片头|前面?|结尾|片尾|最后|后面?)('+secondsToken+')'+unit+'$','iu');
const original='(?:我上传的|这条|这段|这个|我的)?(?:原片|原视频|原画面|这段视频|这条视频|视频)';
const intro=new RegExp('^(?:请|麻烦)?(?:帮我|给我)?(?:(?:保留|剪辑|只剪|剪|用|把)?'+original+'(?:中|的)?[,、:。]?)?');
const directions=/^请?(?:帮我|给我)?(?:分别|依次|按顺序)?(?:只保留|只取|取出|取|截取|剪出|保留|导出|留下|只留|选取|选|切出)[:]?/u;

// Recognize a closed instruction, never pick isolated numbers out of a story,
// subtitle or product sheet. A partial match must not silently lose a cut.
export function previewClipBrief(note:string,duration:number):{cuts:ClipRange[];issue:string}{
  const empty={cuts:[],issue:''};
  if(!Number.isFinite(duration)||duration<=0||!note.trim())return empty;
  const text=note.split('【本次核对的商品事实】',1)[0].normalize('NFKC').replace(/[\r\n]+/gu,',').replace(/\s+/gu,'')
    .replace(/[。!;,]+$/u,'').replace(intro,'')
    .replace(/(?:[,。;、]?(?:保留原声|原声保留|保留原有声音|不要变速|不变速|分开导出|分别导出|按顺序导出|不裁剪画面))+$/u,'');
  const source=Math.min(300,Math.floor(duration*1000)/1000);
  const bounds=edge.exec(text);
  const cuts:ClipRange[]=[];
  if(bounds){
    const remove=/掉|剪去|删除/u.test(bounds[1]);
    const front=/^(?:开头|片头|前)/u.test(bounds[2]);
    const n=readSeconds(bounds[3]);
    if(!Number.isFinite(n)||n<=0||n>source)return {cuts:[],issue:'请在原片时长内指定要剪掉或保留的秒数。'};
    const split=front?n:Math.round((source-n)*1000)/1000;
    cuts.push(front===remove?{start:split,end:source}:{start:0,end:split});
  }else{
    const body=text.replace(directions,'');
    const parts=body.split(/(?:[,、;。](?:然后|再)?|以及|和|然后|再)/u);
    for(const part of parts){
      const match=between.exec(part.replace(directions,''));
      if(!match)return empty;
      cuts.push({start:readSeconds(match[1]),end:readSeconds(match[2])});
    }
  }
  if(duration>300.01)return {cuts:[],issue:'请先选择不超过 5 分钟的原片。'};
  if(cuts.length>16)return {cuts:[],issue:'一次最多选择 16 段，请减少段数。'};
  for(const [index,cut] of cuts.entries()){
    if(!Number.isFinite(cut.start)||!Number.isFinite(cut.end)||cut.start<0||cut.end>source||cut.end-cut.start<.09999)
      return {cuts:[],issue:'第 '+(index+1)+' 段时间无效。请在原片 '+source+' 秒内选择至少 0.1 秒。'};
  }
  try{return {cuts:clipSequence(cuts),issue:''};}
  catch(error){return {cuts:[],issue:(error as Error).message};}
}
