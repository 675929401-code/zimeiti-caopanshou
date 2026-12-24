import {merchantDirection,outputLength,positiveDirections,visualRequestIssue} from './creation-brief';
import {builtinSkills} from '../../features/commerce-studio/member-skills';

export const VIDEO_SOUND_REFERENCE='video-sound';
export const FACTS_ONLY='facts-only';
export type CreationGoal='script'|'video'|'reference'|'edit'|'mix';
export type Intent=CreationGoal|'auto'|'clarify'|'unknown';
type Source={type:string;slot?:string;id?:string;serverId?:string};
type Tool={
  goal:CreationGoal;command:string;name:string;operation:string;version?:string;
  input:string;output:string;cost:string;action:string;skillId?:string;path?:string;
};
// Some edits can retain the entire source frame. The current mix tool
// always covers the output, so a different aspect ratio would remove edges.
export const mixCropNotice='混剪会按成片比例居中裁切。原片与成片比例不同时，边缘的商品和文字可能被裁掉。';
export function needsFullFrame(prompt:string){
  const text=prompt.split('【本次核对的商品事实】',1)[0].replace(/\s+/gu,'');
  return /(?:不要|不允许|禁止|不许|不能|别|不)(?:对画面进行)?(?:裁切|裁剪(?:画面|原画面|边缘)?|裁掉(?:文字|字幕|商品|边缘|画面))|完整保留(?:原)?画面|保留(?:完整|全部)(?:原)?画面|(?:原)?画面(?:要|需|必须)?完整|保留原始比例/u.test(text);
}

export function fullFrameRatio(sources:readonly {width:number;height:number}[],prompt:string){
  const ratios=['9:16','16:9','1:1'] as const;
  const ratio=ratios.find(v=>{
    const [w,h]=v.split(':').map(Number);
    return sources.length>0&&sources.every(s=>s.width>0&&s.height>0&&s.width*h===s.height*w);
  });
  if(!ratio)throw Error('混剪会裁掉部分画面。单条请选原片剪辑，多条请先统一为同一种比例（9:16、16:9 或 1:1）。');
  const goal=prompt.split('【本次核对的商品事实】',1)[0].replace(/\s+/gu,'').replaceAll('：',':');
  const target=/(?:做成|成片(?:画幅|比例)?|输出|转成|改成)(?:为|是|用|:)?(\d{1,2}:\d{1,2}|竖屏|横屏|方形)/u.exec(goal)?.[1];
  const required=target==='竖屏'?'9:16':target==='横屏'?'16:9':target==='方形'?'1:1':target;
  if(required&&required!==ratio)throw Error('要完整保留原片，请把成片比例改为 '+ratio+' 后再混剪。');
  return ratio;
}

function editor(goal:'edit'|'mix',id:string,command:string):Tool{
  const skill=builtinSkills.find(v=>v.id===id);
  return {goal,command,name:skill?.name||command,operation:id,skillId:id,path:skill?.route,version:skill?.referenceVersion,
    input:goal==='edit'?'1 条原片，最长 5 分钟':'1 到 3 条原片',output:goal==='edit'?'在时间线上选段，保留原画面':mixCropNotice,
    cost:'本站免费剪辑',action:goal==='edit'?'带到剪辑台':'带到混剪台'};
}
// Only registered operations can be offered. A model can suggest a plan but
// cannot supply a new path, authorize a tool or substitute a model.
export const creationTools:readonly Tool[]=[
  {goal:'script',command:'只写脚本',name:'文字脚本',operation:'agent.chat',input:'创作要求，可附参考图或视频',
    output:'本轮只写脚本，不创建图片或视频制作单。',cost:'按对话计费',action:'发送写稿要求'},
  {goal:'video',command:'视频方案',name:'视频方案',operation:'agent.chat',input:'目标和可选参考素材',
    output:'先出视频方案，核对素材和报价后再制作。',cost:'按对话计费，制作另行报价',action:'发送方案要求'},
  {goal:'reference',command:'参考拍新片',name:'参考拍新片',operation:'video.generate',input:'至少 1 张参考图或 1 条参考视频',
    output:'在视频创作中拍新画面，不剪原片',cost:'先填草稿，生成前另行报价',action:'带到视频'},
  editor('edit','content-clips','原片剪辑'),editor('mix','video-mix','视频混剪')
];
export const creationTool=(goal:Intent)=>creationTools.find(v=>v.goal===goal);
const gap='(?=$|[\\s，,。！!：:、；;])';
const prefix=new RegExp('^@('+creationTools.map(t=>t.command).join('|')+'|保留原片剪辑|内容切片)'+gap,'u');
export function stripCreationCommand(text:string){
  if(!prefix.test(text.trimStart()))return text;
  return text.trimStart().replace(prefix,'').replace(/^[，,。!！:：、；;\s]+/u,'');
}
function namedGoal(label:string):CreationGoal{
  return creationTools.find(v=>v.command===label)?.goal||'edit';
}
export function selectCreationGoal(text:string,goal:CreationGoal){
  let content=text.trimStart();
  while(prefix.test(content))content=stripCreationCommand(content);
  if(detectCreationGoal(content)==='unknown')content=content.replace(/^@[^@\s，,。!！:：、；;]*/u,'').trimStart();
  return '@'+creationTool(goal)!.command+' '+content;
}

// Read the merchant's instruction, never OCR, a file name or quoted examples.
// Restrict implicit decisions to clear requests. Unrelated chat stays untouched.
export function detectCreationGoal(prompt:string,hasVideo=false):Intent{
  const line=prompt.trimStart().split('【本次核对的商品事实】',1)[0].trim();
  const tag=prefix.exec(line);
  if(tag){
    const extra=prefix.exec(stripCreationCommand(line));
    return extra&&namedGoal(extra[1])!==namedGoal(tag[1])?'clarify':namedGoal(tag[1]);
  }
  if(/^@(?!图片\s*\d|图\s*\d|素材\s*\d|视频\s*\d|音频\s*\d|角色\s*\d)[^\s，,。！!:：、]{0,35}(?:$|[\s，,。！!:：、])/u.test(line))return 'unknown';
  const s=positiveDirections(merchantDirection(line.slice(0,600)));
  if(/^(?:解释|分析|为什么|怎么区分|什么是|请问|对比|翻译|示例|引用|原文|台词|文案里)/u.test(s))return 'auto';
  const script=/^(?:请|帮我|请帮我|麻烦|我想|我想要|我)?(?:先)?(?:只|仅)(?!参考|借鉴|保留|按照|照着|用)(?:需要|要|帮我|给我|写|出|生成|做|改|写个|给|(?=脚本|文案|口播稿))[^，,。！？]{0,18}(?:口播稿?|脚本|文案)/u.test(s)
    ||/(?:^|[，,。；;])(?:本次|这次)?(?:只写|只要|只出|仅写|只给|只需要)(?:一份|一段|一条|个)?(?:口播稿?|脚本|文案)/u.test(s);
  const writing=/(?:^|[，,。;；])(?:(?:帮我|给|替|请|想|需要|要|为|麻烦|只|仅|再|先|参考|借鉴|照着|根据|按照)[^，,。！？]{0,42})?(?:写|改写|编写|拟|出)(?:一条|一段|一份|一个|个)?[^，,。！？]{0,18}(?:口播稿|脚本|带货文案)/u.test(s);
  const remix=/(?:混剪|拼接|合并|剪在一起|拼成一条)/u.test(s)&&/(?:原片|原视频|视频|素材|片段|镜头|混剪)/u.test(s);
  const edit=/(?:保留|剪|只剪|剪辑|剪一剪|剪掉|截取|裁剪|剪短|剪一下|修剪)(?:这条|这个|这段|我的|我上传的|上传的)?(?:原片|原视频|原画面|原始画面|实拍素材)|(?:原片|原视频|这段视频|这条视频|这个视频).{0,16}(?:剪掉|剪辑|裁剪|剪成|截取|剪去|剪短|剪出|剪一下|切片|去掉|调速|加速|放慢|变速)/u.test(s)
    ||/^(?:请|帮我|请帮我)?(?:把)?(?:只剪|剪掉|剪去|剪短|切掉|截取|剪一下|去掉片头|去掉开头)(?:视频|片段|开头|前|后|结尾|中间|第|片头|片尾|\d|$)/u.test(s)
    ||hasVideo&&/^(?:请|帮我|请帮我)?(?:只剪|剪掉|剪去|剪短|切掉|截取|剪一下|保留第|去掉片头|去掉开头|原片变速|变速|调速)/u.test(s)
    ||hasVideo&&/^(?:请|帮我|请帮我)?(?:分别|依次|按顺序)?(?:取|只取|只留|只保留|保留|剪出|导出|去掉)(?:第|开头|结尾|片头|片尾|最后|前|后)?(?:\d|[零一二两三四五六七八九十])+(?:\.\d+)?(?:秒|s|[-–—~]|至|到)/iu.test(s);
  const reference=/(?:参考|照着|仿照|借鉴|按照|根据|照这)/u.test(s);
  const film=/(?:重拍|另拍|重新拍|拍新|拍一|再拍|拍条|生成|做一条|做个|做一个|制作|拍摄|做成|拍\d|拍[一二两三四五六七八九十])[^，,。;；]{0,24}(?:视频|短片|新片|成片|广告)(?!脚本|文案|方案|稿)/u.test(s);
  const fresh=reference&&(film||/(?:重新拍|重拍|另拍|拍一条新的|拍个新的|拍新片|再拍一条|做一条新的|做个新的)(?!脚本|文案|方案)/u.test(s))
    ||/(?:重新拍|重拍|拍一条新|生成一条新).{0,16}同款/u.test(s);
  const plan=/(?:先|帮我|请|给我|做个|给个|写个|出个)(?:写|出|做|生成|给我)?(?:一个|一份|个)?视频(?:制作)?方案/u.test(s);
  if(script||writing&&!plan){
    if(/(?:然后|再帮我|同时|并且|并|再)(?:生成|制作|剪辑|拍)/u.test(s)||fresh||edit||remix)return 'clarify';
    return 'script';
  }
  if(plan&&!edit&&!remix)return 'video';
  if((fresh||plan)&&(edit||remix))return 'clarify';
  if(remix)return 'mix';
  if(edit)return 'edit';
  if(fresh)return 'reference';
  if(hasVideo&&/^(?:帮我|请|请帮我|我想)?(?:做|处理|改|弄|剪)(?:一下|一条|一个|个)?(?:这段|这个|这条)?(?:视频|片子)?[。！!？?]?$/u.test(s))return 'clarify';
  return 'auto';
}

export function routeConflict(goal:Intent,skillId?:string){
  if(goal==='clarify')return '请明确这次要写脚本、拍新画面还是剪原片。请选择一种交付方式。';
  if(goal==='unknown')return '没有找到这个指令，请选择下方工具，或移除开头的 @ 指令再对话。';
  if(goal==='auto')return '';
  const tool=creationTool(goal)!;
  if(skillId&&skillId!==tool.skillId)return '要求和当前技能不一致，请移除技能或修改要求。';
  return '';
}
export function creationMaterials(items:readonly Source[]){
  const visual=items.filter(v=>v.slot!==FACTS_ONLY);
  return {images:visual.filter(v=>v.type.startsWith('image/')).length,
    videos:visual.filter(v=>v.type.startsWith('video/')).length,
    sounds:visual.filter(v=>v.type.startsWith('audio/')&&v.slot===VIDEO_SOUND_REFERENCE).length,
    readOnly:items.filter(v=>v.slot===FACTS_ONLY).length};
}
// A source duration, shot timing or price must never become the output length.
export function targetLength(prompt:string){
  return outputLength(stripCreationCommand(prompt));
}
export function creationIntake(prompt:string,items:readonly Source[],skillId?:string){
  const counts=creationMaterials(items);
  const intent=detectCreationGoal(prompt,counts.videos>0);
  const bound=creationTools.find(v=>v.skillId&&v.skillId===skillId);
  const goal=bound&&intent==='auto'?bound.goal:intent;
  const tool=creationTool(goal);
  const length=goal==='reference'?targetLength(prompt):undefined;
  let issue=routeConflict(goal,skillId);
  if(!issue&&tool){
    const text=stripCreationCommand(prompt);
    const {videos,images}=counts;
    if(tool.skillId&&(!tool.path||!tool.version))issue='当前剪辑工具未开放，请保留草稿。';
    else if((goal==='script'||goal==='video')&&!text&&!items.length)issue='请写一句商品或创作要求，或添加参考素材。';
    else if(goal==='reference'){
      if(!images&&!videos)issue='请添加参考图或参考视频。只读参数截图不会作为画面。';
      else issue=visualRequestIssue(text,images,videos)||length?.issue||
        (text.length>12000?'请将视频创作要求精简到 12000 字以内。':'');
    }else if(goal==='edit'||goal==='mix'){
      if(/变速|调速|倍速|放慢|加速|慢放|拉长到|延长到|慢动作/u.test(text.replace(/(?:无需|不用|不要|不|别)(?:变速|调速|放慢|加速|慢放)/gu,'')))issue='当前剪辑台不支持改速。可以按原速选段，请先修改要求。';
      else if(!videos)issue='请添加要剪的原视频。';
      else if(goal==='edit'&&videos>1)issue='单片剪辑只接收 1 条视频。请留下 1 条，或选择视频混剪。';
      else if(goal==='mix'&&videos>3)issue='混剪最多使用 3 条原片，请移除多余视频。';
      else if(!skillId&&items.some(v=>v.type.startsWith('audio/')))issue='请先移除录音。配乐需在混剪台单独选择，声音参考不会变成配乐。';
      else if(images)issue='请移除普通图片。只读参数截图可以留在对话。';
      else if(text.length>12000)issue='请将剪辑要求精简到 12000 字以内。';
    }
  }
  return {goal,tool,counts,issue,seconds:length?.seconds};
}

export const firstVideoSettings={aspectRatio:'9:16',resolution:'720P',duration:10,generateAudio:true};
type VideoDraft=typeof firstVideoSettings&{modelId:string};
// Preferences apply to new tasks. An open editor is relevant only when it
// belongs to this very task. Its automatically picked model is not a preference.
export function referenceVideoSettings(preference:{model:string;ratio:string;resolution:string;duration:string},
  seconds?:number,current?:VideoDraft){
  const defaults=firstVideoSettings;
  return {
    modelId:current?.modelId||preference.model||'',
    aspectRatio:current?.aspectRatio||preference.ratio||defaults.aspectRatio,
    resolution:current?.resolution||preference.resolution||defaults.resolution,
    duration:seconds??(current?.duration||Number(preference.duration)||defaults.duration),
    generateAudio:current?.generateAudio??defaults.generateAudio,
  };
}

export type RouteModel={id:string;selectionId?:string;displayName:string;generationReady?:boolean;modeCompatible?:boolean;
  selectionCompatible?:boolean;modeIncompatibleReasons?:string[];selectionIncompatibleReasons?:string[];
  memberPrice?:string;readinessMessage?:string;verified?:boolean};
export type RouteCatalog={models:RouteModel[];defaultCompatibleModelId?:string;defaultModelId?:string;configurationReady:boolean;
  userSelectable?:boolean;routeVersion?:number;releaseVersion?:number};
export function checkRouteModel(catalog:RouteCatalog,selection:string){
  const id=selection||catalog.defaultCompatibleModelId||catalog.defaultModelId;
  const model=catalog.models.find(v=>v.id===id||v.selectionId===id);
  const issue=!catalog.configurationReady?'此功能暂无可用的发布配置。':
    catalog.userSelectable===false&&selection&&catalog.defaultModelId&&selection!==catalog.defaultModelId&&model?.id!==catalog.defaultModelId?'当前入口已绑定其他模型，请先核对模型设置。':
    !model?selection?'所选模型与这批素材或设置不匹配，请在视频创作中核对。':'当前素材没有可用的模型，请调整素材或设置。':
    model.modeCompatible===false||model.selectionCompatible===false?
      model.modeIncompatibleReasons?.[0]||model.selectionIncompatibleReasons?.[0]||'当前素材与模型能力不匹配。':
    model.generationReady!==true?model.readinessMessage||'所选模型暂时无法使用。':
    !model.memberPrice?'所选模型当前无法计价，请先核对设置。':'';
  return {model,issue,selection:model?.selectionId||model?.id||selection};
}

export function creationDispatchIssue(goal:Intent,operation:string){
  if(operation!=='agent.chat'&&operation!=='video.generate')return '';
  if(goal==='clarify'||goal==='unknown'&&operation==='agent.chat')return routeConflict(goal);
  if(goal==='edit'||goal==='mix')return '保留原画面需要使用剪辑工具，请回到带货对话选择原片剪辑或视频混剪。';
  if(operation==='agent.chat'&&goal==='reference')return '参考拍新片需要先进入视频创作核对素材。';
  if(operation==='video.generate'&&(goal==='script'||goal==='video'))return '本轮只需要文字或方案，请带回对话后发送。';
  return '';
}
