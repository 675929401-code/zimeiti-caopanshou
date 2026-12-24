import {actionFor,physicalStaging,videoConstraints,type ActionProfile} from './product-direction';
import type {FrameGuide} from './product-frame-guide';
import {spokenUnits,spokenUnitLimit} from './spoken-timing';
import {normalizeExplicitReferences} from './director-reference-names';

// A reference to a sound alone gives the model no visual instruction. Preserve
// authored instructions exactly, including punctuation and full-width numbers.
export function audioOnlyReferenceIssue(prompt:string,files:readonly {type:string}[]){
  if(!files.length||!files.every(item=>item.type.startsWith('audio/')))return '';
  const normalized=normalizeExplicitReferences(prompt);
  return /@声音[0-9]+/u.test(normalized)&&!normalized.replace(/@声音[0-9]+/gu,'').replace(/[\s\p{P}\u200b\ufeff]/gu,'')
    ?'目前只有声音引用，请描述想要的画面或添加图片、视频。':'';
}

type Reference={type:string;slot:string};
export type DirectVideoInput = {
  prompt:string; duration:number; generateAudio:boolean;
  references:readonly Reference[];
  frame?:FrameGuide;
};
export const PRODUCT_VIDEO_DEFAULT = '按参考图展示商品，保留原有外观、包装和标识，不添加图中没有的文字、价格或功效。';

export function isDirectProductImage(ref:Reference){
  return ref.type.startsWith('image/')&&['reference','product','first-frame','商品','商品图'].includes(ref.slot);
}
const validDuration=(seconds:number)=>Number.isInteger(seconds)&&seconds>=1&&seconds<=600;
const timeline=/(?:^|\n)\s*(?:#+\s*)?(?:(?:镜头|分镜)\s*[一二三四五六七八九十\d]+|\d+(?:\.\d+)?\s*(?:秒|s)?\s*(?:–|—|-|~|至|→)\s*\d+(?:\.\d+)?\s*(?:秒|s)|素材职责|剧情梗概)/iu;
const authored=/(?:按原文|保持原文|不(?:要)?(?:扩写|改写|拆分|拆镜)|原样(?:输出|生成)|逐字|原封不动|照稿)/u;
// Direct mode preserves the exact draft across estimate, quote and submission.
// Only an empty product-image request needs a default brief.
export function directVideoPrompt(input:DirectVideoInput){
  if(input.prompt.trim())return input.prompt;
  return validDuration(input.duration)&&input.references.some(isDirectProductImage)?composeShotBrief(input):'';
}

function orderedActions(text:string){
  const action=/^(?:先|首先|然后|接着|随后|再|最后|结尾|末尾|开场|开头|镜头|从|拍|切|给|特写|展示|放|拿|打开|把|用)/u;
  const parts=text.split(/(?:[，,；;。\n]|(?=然后|接着|随后|最后|再(?=展示|切|转|到|看|拍|演示|打开|拿|用|放|合|收|把)))/u)
    .map(s=>s.trim()).filter(s=>s&&action.test(s)&&!/^(?:拍一条|给我|用.*(?:秒|画幅)$|从.*角度出发)/u.test(s));
  return parts.length>=2?parts:[];
}

function binding(r:Reference,index:number){
  const label='参考'+(index+1);
  if(r.type.startsWith('audio/'))return label+'只作声音参考';
  if(r.type.startsWith('video/'))return label+'只借动作和节奏，不沿用原片商品与文案';
  if(['角色','character','scene-character','model','face'].includes(r.slot))return label+'只锁定人物身份和造型';
  if(r.slot==='first-frame')return label+'从首帧构图起步';
  if(r.slot==='last-frame')return label+'在尾帧构图停稳';
  if(isDirectProductImage(r))return label+'保留可见外观和原有标识';
  return label+'按指定用途使用';
}

function appearance(frame:FrameGuide|undefined,profile:ActionProfile|undefined,fixed:boolean){
  const path=frame?.axis==='vertical'?'从上沿到下沿':frame?.axis==='horizontal'?'从左缘到右缘':'从外轮廓到正面';
  const detail=profile?.detail||frame?.detail||'同一侧的边缘和正面纹理';
  return [
    '先给完整正面，'+(frame?.placement||'四周留出窄边')+'，轮廓与背景分开',
    (fixed?'机位不动，侧光':'取景保持在可见面，焦点')+path+'缓缓移过',
    '让'+detail+'清晰停留，保留可见区域原有色差',
    '恢复开场的明暗关系，保持正面方向，完整轮廓停稳',
  ];
}

function demonstrable(profile:ActionProfile|undefined,text:string){
  if(profile){
    // Do not impose a location or props when a specific action is already supplied.
    const request=text.split(/[，,。；;]/u).map(x=>x.trim()).find(x=>/^(?:手持|将|把|拿起|放下|放回|握住|转动|演示如何|演示怎么|特写|拍清|对准|对焦)/u.test(x));
    if(request)return ['完整交代'+profile.subject+'的位置与朝向',request,'动作停稳，保留'+profile.detail,'留出完整轮廓收尾'];
    return [profile.opening,profile.action,profile.proof,profile.landing];
  }
  if(/探店|门店|到店|团购|餐厅|店铺|餐馆/.test(text))return ['从门口交代入口位置','沿入口进入，保留左右方位','近看已说明的菜品或服务过程','回到入口方向，不添加门店地址或套餐'];
  return appearance(undefined,undefined,false);
}

function referenceRules(refs:readonly Reference[],sound:boolean){
  return refs.map((r,i)=>!sound&&r.type.startsWith('audio/')?'':binding(r,i)).filter(Boolean).join('。');
}

function actsFor(input:DirectVideoInput,profile:ActionProfile|undefined){
  const text=input.prompt.trim();
  const c=videoConstraints(text);
  const order=orderedActions(text);
  if(order.length)return order;
  // A reference alone gives us framing, not permission to invent the hidden side
  // or simulate a mechanism. Component names come only from an explicit brief.
  const directed=text.split(/[，,。；;]/u).map(s=>s.trim())
    .find(s=>/^(?:把|将|手持|手指|单手|双手|拉开|旋转|翻开|拿起|按下|倒入|装入|取出|放入|放回|推开|移到|挂在|取下|拧开|扣上)/u.test(s));
  if(directed&&!c.noPeople&&!c.staticOnly){
    return ['交代操作前的位置，接触点留在画面内',directed,'动作结束后保持位置，拍清变化发生的地方','用开场角度展示动作完成后的全貌'];
  }
  const noProps=c.staticOnly||c.noPeople||/不(?:要)?(?:手|放|拿|转|开|收|动|加道具|折|提|撑|写|出现|展示)|禁止|不许|别(?:加|拍)|只(?:能|需|允许|展示|拍)|不使用|不要(?:有|出现|添加)/u.test(text);
  if(profile&&!noProps&&input.duration<=3){
    return [input.duration<2?'保持'+profile.detail+'清晰，停留到结束':profile.action];
  }
  const frames=noProps||!text||!profile&&!/门店|探店|到店|团购|店铺|餐厅|餐馆/.test(text)
    ?appearance(input.frame,profile,c.fixed):demonstrable(profile,text);
  if(/品牌广告|品牌片|创意广告|TVC/i.test(text)){
    const motif=profile?.detail||input.frame?.detail||'主体的外轮廓';
    return ['从商品的外轮廓开场，一束侧光勾出边缘',frames[1],frames[2],'回到开场光位，让观众看清'+motif+'，留出完整商品收尾'];
  }
  if(/反转|误会/.test(text)&&profile&&!noProps){
    return ['用前景暂时遮住关键物件，'+frames[0],'同一动作延续到遮挡边缘，'+frames[1],
      '露出先前挡住的部分，'+frames[2],'重复开场视角，给出变化后的全貌。'+frames[3]];
  }
  return frames;
}

// Keep the proof of use even at short durations. Distribute authored actions in
// order and give the demonstration more screen time than an establishing shot.
export function composeShotBrief(input:DirectVideoInput){
  const {prompt,duration,generateAudio,references}=input;
  if(!validDuration(duration))throw Error('请先选择有效的视频时长');
  if(timeline.test(prompt)||authored.test(prompt))return prompt;
  const text=prompt.trim()||(references.some(isDirectProductImage)?PRODUCT_VIDEO_DEFAULT:'');
  if(!text)return '';
  const c=videoConstraints(prompt);
  const hasAudio=generateAudio&&!c.silent;
  const profile=actionFor(prompt);
  const actions=actsFor(input,profile);
  const count=c.one||duration<4?1:Math.min(actions.length,duration<7?2:duration<12?3:4);
  const weights=count===1?[1]:count===2?[1,1]:count===3?[1,2,1]:[2,3,3,2];
  const parts=Array.from({length:count},()=>[] as string[]);
  actions.forEach((s,i)=>parts[Math.round(i*(count-1)/Math.max(1,actions.length-1))].push(s));
  const voice=hasAudio&&!c.noVoice&&/口播|讲解|说话|解说|旁白/u.test(text)
    &&!/(?:无|不|不要|禁止|取消|不用|去掉|不需要|不加|没有)(?:任何)?(?:口播|旁白|画外音|解说)/u.test(text);
  const knownLine=text.match(/(?:台词|口播|说|旁白)[：:为]?\s*[“「"]([^”」"]+)[”」"]/u)?.[1];
  const line=knownLine||(profile&&actions.includes(profile.action)?profile.line:undefined);
  const voiceIndex=count===4?2:count===3?1:count-1;
  let start=0,used=0;
  const total=weights.reduce((a,b)=>a+b,0);
  const phases=parts.map((part,index)=>{
    used+=weights[index];
    const end=Math.round(duration*used/total);
    const speech=voice&&index===voiceIndex&&line&&spokenUnits(line)<=spokenUnitLimit(end-start)?'。画外音“'+line+'”':'';
    const shot=start+'–'+end+'秒  '+part.join('，')+speech;
    start=end;
    return shot;
  });
  const direction=[c.one?'全程连续拍摄，不切镜':'',c.fixed?'机位和景别固定':'',c.noPeople?'画内只有物品和环境':c.noFace?'构图避开脸部':'',
    references.some(isDirectProductImage)?'只呈现已确认的结构，保持商品比例和朝向连续':''].filter(Boolean).join('，');
  return [text,referenceRules(references,hasAudio),direction,c.noPeople&&!c.staticOnly&&orderedActions(prompt).length>0?physicalStaging(prompt):'',...phases,
    !hasAudio?'全片无声。':c.onlySound?'只使用用户指定的声音，不另加其他声音。':c.noVoice?'不加人声，按原要求保留非人声部分。':voice?'台词只说画面或原文能证明的内容。':'按原要求处理声音，未指定声音时以环境声为主。',
  ].filter(Boolean).join('\n');
}
