import type {DirectorNavCard} from '@/commerce/components/commerce-agent/director-nav';
import {selectedOpening} from '@/commerce/shared/director-openings';
import {referenceMentions} from '@/commerce/shared/director-reference-names';
import {beatRoles} from '@/commerce/shared/reference-copy';
import type {ReferenceBreakdown} from '@/commerce/server/reference-video-schema';

// Extra entry points compose an editable first turn. They never introduce a
// model route, a card version, a new paid operation or a backend identity.
export const creativeWorkflows = [
  {key:'source-replay', name:'爆款原片复刻', category:'复刻与超越', director:'default-director',
    description:'按原片拆解保留剧情、镜头节奏和已确认台词，指定要换的人、物或声音。',
    guide:'用 Agent 的「爆款视频复刻」拆解原片，或直接粘贴原片复刻包、分镜和已核对的台词。替换素材按需添加，多人时请用 @ 标清谁演谁、谁用哪个声音。',
    direction:'按已给分镜顺序复刻。保留动作、机位、转场时点和已确认台词，逐镜只改指定的角色、商品、场景或声音。用户另给口播稿时以新稿为准，明确要求改写才改口播，避免重复原片对白。原台词未确认时不推测。原时长与设置冲突时先问清，不能偷偷删戏。'},
  {key:'creative-remake', name:'爆款超越二创', category:'复刻与超越', director:'default-director',
    description:'从参考创意提取冲突，重新设计开场、推进和结尾。',
    guide:'用 Agent 的「爆款视频复刻」提取创意，或直接粘贴创意投喂包，写下想换的主题。可以只讲故事，也可以添加自己的商品图、人物和声音。',
    direction:'提取参考故事能留住观众的原因。换一个可拍的首镜钩子，用新行动推进冲突，改写结尾回扣。不要沿用原片对白、人物设定或卖点。明确有新商品时让真实用途自然参与解决冲突，否则只讲故事，不加品牌与购买引导。'},
  {key:'comic-reveal', name:'反转搞笑1.0', category:'自然流反转', director:'turn-product',
    description:'用生活误会铺垫笑点，让观众看清商品怎么用。',
    guide:'请先添加商品图，再说说谁会用、怎么用。可以补一句人物把它错当成了什么。',
    direction:'设计一场善意的生活误会，先留下一个看得见的线索，再让人物顺势做出错误判断。用商品一次真实操作揭晓用途，最后用人物反应回扣开场。只用已知功能，缺关键用法先问，不靠夸大效果或羞辱人物制造笑点。'},
] as const;
export type CreativeWorkflow=typeof creativeWorkflows[number];
export type PackProduct={id:string;type:string;name:string};
export type PackContext={products:PackProduct[];sourceSeconds:number;targetSeconds:number;generateAudio:boolean;aspectRatio:string;resolution:string};
export type PackKey=Exclude<CreativeWorkflow['key'],'comic-reveal'>;
export const creativeWorkflow=(key:string)=>creativeWorkflows.find(item=>item.key===key);

export function activeWorkflow<T extends DirectorNavCard>(key:string,cards:readonly T[]){
  const flow=creativeWorkflow(key);
  if(!flow || cards.some(card=>card.key===key||card.name===flow.name))return;
  const card=cards.find(item=>item.key===flow.director);
  if(!card||card.pendingActivation)return;
  return {flow,card};
}
export function creativeEntries<T extends DirectorNavCard>(cards:readonly T[]):DirectorNavCard[]{
  return creativeWorkflows.flatMap(({key})=>{
    const entry=activeWorkflow(key,cards);
    if(!entry)return [];
    const {flow,card}=entry;
    return [{key,name:flow.name,category:flow.category,description:flow.description,icon:card.icon,modelLabel:card.modelLabel}];
  });
}

// Labels in a reference package describe a different project. Never let
// them silently bind to new files that happen to have the same ordinal.
function sourceText(value:string){
  let text='',offset=0;
  for(const mention of referenceMentions(value)){
    text+=value.slice(offset,mention.index)+'原片'+mention.tag.slice(1).replace(/(\d+)$/u,'[$1]');
    offset=mention.end;
  }
  return text+value.slice(offset);
}
// Only translate generated evidence annotations. A product code or a spoken
// line can legitimately contain "c1", and the user's copy must stay intact.
function readableReferenceNote(note:string){
  return note
    .replace(/(口播|台词|对白|旁白|字幕|音效|配乐)(?:内容)?(?:仅|只)?(?:引用|使用)\s*c\d+\b(?:[、，,和及\s]+c\d+\b)*/gu,'$1仅使用已核对的内容')
    .replace(/videoSettings中的(\d+(?:\.\d+)?)秒属于生成设置，不用于延长原片分析时间轴/gu,'目标时长为$1秒，拆解仍按原片时长')
    .replace(/\bvideoSettings\.duration\b/gu,'目标时长')
    .replace(/\bvideoSettings\b/gu,'视频生成设置')
    .replace(/\bframe-(\d+)\b/gu,'第 $1 帧');
}

// Old first turns embed the package in a free-form user message. Project its
// generated notes only, without mutating saved turns or subsequent instructions.
export function referenceTurnDisplay(text:string){
  if(!/^【(?:爆款原片复刻|爆款超越二创)】\r?\n/u.test(text) ||
    !/\n创作资料与要求\r?\n(?:原片复刻包|创意投喂包)（原片 [\d.]+ 秒）\r?\n/u.test(text))return text;
  const split=text.search(/\r?\n替换与创作要求\r?\n/u);
  const pack=split<0?text:text.slice(0,split);
  return pack.replace(/^第\d+镜 [^\r\n]*/gmu,line=>readableReferenceNote(line)).replace(/^待核对 ([^\r\n]*)/gmu,(_,note:string)=>'待核对 '+readableReferenceNote(note))+
    (split<0?'':text.slice(split));
}

export function composeReferencePack(mode:PackKey,source:ReferenceBreakdown,confirmedCopy=''){
  if(!source.shots.length)throw Error('原片还没有可用的分镜，请先完成拆解。');
  const title=mode==='source-replay'?'原片复刻包':'创意投喂包';
  // One saved breakdown supplies both cards. Keep the verified dialogue verbatim.
  const beats=new Map<number,string[]>();
  const cues=new Map((source.confirmedCues||[]).map(cue=>[cue.id,cue]));
  for(const beat of source.semantics||[]){
    const notes=beats.get(beat.shotIndex)||[];
    const linked=beat.cueIds.flatMap(id=>cues.get(id)||[]);
    const when=linked.length?Math.min(...linked.map(c=>c.start))+'–'+Math.max(...linked.map(c=>c.end))+'秒':'';
    // Dialogue is listed once below. Keep an uncued beat's own visual instruction.
    notes.push(beatRoles[beat.role]+' · '+(when||readableReferenceNote(beat.explanation)));
    beats.set(beat.shotIndex,notes);
  }
  const lines=[title+'（原片 '+source.sourceDurationSeconds+' 秒）',readableReferenceNote(source.script),
    ...source.shots.map((shot,index)=>[
      '第'+(index+1)+'镜 '+shot.start+'–'+shot.end+'秒',...[shot.visualText,shot.action,shot.camera,shot.transition].map(v=>readableReferenceNote(v||'')),
      ...(beats.get(index)||[])
    ].filter(Boolean).join(' · ')),
    confirmedCopy.trim()?'已核对文案（只把明确属于对白的部分当作台词） '+confirmedCopy.trim():'未提供已确认原话，请勿推断台词。',
    ...source.uncertainties.filter(item=>!/^素材时长为[\d.]+秒[；;]videoSettings中的[\d.]+秒属于生成设置/u.test(item)||!source.confirmedCues?.length)
      .map(item=>'待核对 '+readableReferenceNote(item))];
  const text=sourceText(lines.filter(Boolean).join('\n'));
  if(text.length>7500)throw Error('拆解内容较长，请选择需要的镜头复制到编导。原片和完整拆解已保留。');
  return text;
}

// Transfer only the project images from the owner-checked asset view. Product
// positions in unsent editor text cannot be rebound to a different set of images.
export function projectPackInputs(mode:PackKey,context:PackContext,slot:{key:string;max?:number}|undefined,
  earlier:readonly {serverId?:string;type:string;slot:string}[]){
  const products=context.products;
  if(products.length&&(!slot||products.length>(slot.max??9)))throw Error('当前编导无法接收这些商品图，请调整商品图后再交给编导。');
  if(products.some(p=>!p.id||!p.type.startsWith('image/')))throw Error('有商品图不可用，请在原项目重新选择。');
  const oldImages=earlier.filter(r=>r.type.startsWith('image/')&&r.slot===slot?.key);
  const matches=products.length===oldImages.length&&products.every((p,i)=>p.id===oldImages[i].serverId);
  const seconds=mode==='source-replay'?context.sourceSeconds:context.targetSeconds;
  if(!Number.isFinite(seconds)||seconds<=0)throw Error('请核对原片和目标时长。');
  return {matches,scriptDuration:Math.ceil(seconds),materials:products.map(({id,name,type})=>({serverId:id,name,type,slot:slot!.key}))};
}

/** A new package starts a fresh thread. Only a draft explicitly prepared for
 * this workflow can bring its new images/voices and unsent instructions. */
export function packDraft<T>(pack:string,source:{sameWorkflow:boolean;hasTurn:boolean;isBound:boolean;text:string;materials:T[]}){
  const carry=source.sameWorkflow&&!source.hasTurn&&!source.isBound;
  const note=carry?source.text.trim():'';
  const oldPackage=/^(?:原片复刻包|创意投喂包)（原片 /u.test(note);
  const samePackage=note===pack||note.startsWith(pack+'\n');
  const helperPrompt=samePackage?note:!note||oldPackage?pack:pack+'\n\n替换与创作要求\n'+note;
  if(helperPrompt.length>7500)throw Error('已有要求和拆解合计过长，请先精简。原内容已保留。');
  return {helperPrompt,materials:carry&&(!oldPackage||samePackage)?source.materials:[]};
}

// The comic entry needs a product photo even if the underlying director accepts other media.
export function creativeProductRequirement(flow:CreativeWorkflow|undefined,minimum:number,pictures:number){
  const required=flow?.key==='comic-reveal';
  const count=Math.max(1,minimum);
  return {required,issue:required&&pictures<count?(count===1?'请先添加商品图':'请至少添加 '+count+' 张商品图'):''};
}

export function creativeFirstTurn(flow:CreativeWorkflow,brief:string,tags:readonly string[]){
  const text=brief.trim();
  const product=creativeProductRequirement(flow,1,tags.filter(tag=>tag.startsWith('@图片')).length);
  if(product.issue)return {issue:product.issue};
  // A preset sets the tone but carries no source material of its own.
  const sourceBrief=text.split('\n').filter(line=>!selectedOpening(line.trim())).join('\n');
  if(flow.key!=='comic-reveal'&&sourceBrief.replace(/\s|[，。？！：]/gu,'').length<6)return {issue:flow.key==='source-replay'?'请先提供原片分镜或已确认的原片文稿':'请先提供参考创意或原片拆解'};
  const actors=tags.filter(tag=>tag.startsWith('@角色'));
  const voices=tags.filter(tag=>tag.startsWith('@声音'));
  const tagged=new Set(Array.from(referenceMentions(text),mention=>mention.tag));
  if(actors.length>1||voices.length>1){
    const missing=[...actors,...voices].filter(tag=>!tagged.has(tag));
    if(missing.length)return {issue:'请在要求中说明人物和声音对应关系，还需标注 '+missing.join('、')};
  }
  const message=['【'+flow.name+'】',flow.direction,
    tags.length?'当前素材 '+tags.join('、')+'。按本次标注对应，不得把原片编号套给新素材。':'',
    text?'创作资料与要求\n'+text:''].filter(Boolean).join('\n');
  if(message.length>8000)return {issue:'资料与创作要求合计超出 '+(message.length-8000)+' 字，请精简后发送'};
  return {message,issue:''};
}
