import {bindDirectorPositions,referenceNames,type NamedReference} from '../shared/director-reference-names';
import {roleSystemPrompt} from './commerce-roles';
import type {DirectorReply} from './director-conversation-schema';
import {videoTemplate} from './director-prompts';
import {checkedVideoPlan} from './video-reference-dispatch';

// Only the built-in single-clip instructions may use the shorter equivalent.
// Any published customization, extra rule or knowledge document stays intact.
const original=roleSystemPrompt(videoTemplate.content,{kind:'video',prompt:''}).trim();
const singleClip='按确认时间线连续拍摄，保持人物外形、服饰、动作、空间和商品标识。镜头、停顿、对白、环境声、音乐按标注衔接，静音优先。首帧续动作，不重复开场，不增场景、台词和促销字幕。';

export function directorVideoDelivery(reply:DirectorReply,refs:readonly NamedReference[],systemPrompt:string){
  const s=reply.script;
  if(reply.schema!=='director-script/v2'||reply.replyType!=='script'||!s)return;
  const labels=referenceNames(refs);
  const bind=(v:string)=>bindDirectorPositions(v,labels);
  // A material may give its name immediately before its explicit tag. Use that
  // tag for later mentions, never inside spoken lines, titles or exclusions.
  const aliases=new Map<string,string>();
  const materials=s.materials.map(m=>{
    const tag=labels[m.referenceNumber-1],observation=bind(m.observation);
    const prefix=observation.match(/^([\p{L}\p{N}]{2,16})(@(?:图片|角色|视频|声音)\d+)[：:]/u);
    if(prefix&&prefix[2]===tag)aliases.set(prefix[1]+tag,tag);
    return [tag+' '+observation,'采用'+m.inherit.join('、'),m.exclude.length?'不采用'+m.exclude.join('、'):''].filter(Boolean).join('；');
  });
  const visual=(text:string)=>{
    let out=bind(text);
    for(const [name,tag] of aliases)out=out.replaceAll(name,tag);
    return out;
  };
  const request=[
    ...materials,
    ...(s.characters||[]).map(c=>[c.id+'：'+c.identity,c.appearance,c.wardrobe,c.relationships,visual(c.continuity)].join('')),
    visual(s.setting),...(s.productContinuity||[]).map(visual),...s.preserve.map(visual),
    s.conversionClose&&visual(s.conversionClose),
    reply.generateAudio?'只生成标明的声音，未标明处静音。':'全片静音。',
    ...s.shots.map(shot=>{
      const audio=[shot.music&&'('+shot.music+')',[shot.ambient,shot.foley].some(Boolean)&&'<'+[shot.ambient,shot.foley].filter(Boolean).join('、')+'>',shot.speech&&'{'+shot.speech+'}'].filter(Boolean).join(' ');
      const used=shot.referenceNumbers.map(n=>labels[n-1]).join('、');
      return shot.start+'-'+shot.end+'s '+[visual(shot.visual),used,visual(shot.camera),audio].filter(Boolean).join('；');
    }),
    '禁止：'+s.forbid.join('；'),
  ].filter(Boolean).join('\n');
  return {systemPrompt:systemPrompt.trim()===original?singleClip:systemPrompt,request:checkedVideoPlan(refs,bind(request)).prompt};
}
