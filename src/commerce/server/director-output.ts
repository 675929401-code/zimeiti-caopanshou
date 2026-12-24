import {bindDirectorPositions,directorPositionPattern,referenceNames,normalizeExplicitReferences,directorTagPattern} from '../shared/director-reference-names';
import {DIRECTOR_REFERENCE_LIMIT,type DirectorReply,type DirectorScript,type DirectorReference,type DirectorSettings,type DirectorOutputProtocol} from './director-conversation-schema';
import {assertDirectorVisibleOutputFormat} from './director-prompt-compiler';
import {spokenUnitLimit,spokenUnits} from '../shared/spoken-timing';
/** Old instructions retained as source documentation; saved jobs retain their own compiled version. */
export const legacyDirectorOutputContract=`按以下层次输出可直接应用的视频脚本，内容必须服务于本次选中的编导类型，不要只给一张泛泛的镜头表。
1. 素材分析：逐个参考编号记录可见的商品/人物/环境。商品列出能看清的品牌类别、外观、配色、结构与包装文字；辨认不出的文字和规格标为待确认。人物列出外观、服装与可见姿态；场景列出空间、光线、物件和风格。
2. 创意与营销方向：明确受众、使用情境、一个主要展示重点。把创意建议与商品事实区分，不能仅凭外观推断功效、材质、价格、认证或用户体验。
3. 剧情概述：用一段话串联人物目标、商品出场、展示动作和结尾。匹配用户指定时长。
4. 素材与职责：为每个参考编号说明它提供身份、商品外观、场景、动作还是声音。指出哪些属性必须继承，哪些只是灵感；不要把白底商品照片或证件照的静止姿态和背景原样搬进动态镜头，除非用户要求保留。
5. 主体与全片设定：统一人物身份、衣物、商品大小、手持方式、连续动作、画幅、环境、时间、主光方向、色彩及镜头节奏。声音区分人声、环境声、拟音与背景音乐。
6. 逐秒分镜：从 0 秒写到指定总时长，各段连续不重叠。每段写景别、机位与运动、人物和商品动作、空间关系、归属清楚的口播/对白、环境声与音乐变化；每个镜头标注实际存在的参考编号。口播字数与时间匹配，留出自然停顿。
7. 生成约束：商品结构与文字一致，人物身份不跳变，手与商品接触合理，动作与声音同步。明确用户是否要求字幕和原口播保持，不擅自增加字幕或广告承诺。
只使用本次实际提供的参考编号；没有参考音频时不能声称已识别音色。视频如果仅提供抽帧，不得伪称听到了原台词。修订时保留用户已确认且未要求修改的设定。用户选择“应用脚本”后，下游会使用这份完整内容。`;

export const DIRECTOR_OUTPUT_PROTOCOL='director-script/v2' as const;
export const LEGACY_DIRECTOR_OUTPUT_PROTOCOL='director-script/v1' as const;
export const directorOutputContract=`
【回复业务协议 director-script/v2】仅返回一个完整 JSON 对象，不用 Markdown 代码块或额外解释。字段固定：
{"schema":"director-script/v2","replyType":"needs_input或script","skillKey":"本轮真实编导key","durationSeconds":本轮总秒数,"spokenLanguage":"本轮语言原值","generateAudio":本轮布尔值,"questions":[],"script":null或脚本对象}。
缺少会改变商品承诺、交易规则、角色职责或冲突结局的资料，replyType=needs_input，questions写1–3个必要问题，script=null。非关键风格可作明确创意建议。不要把提问写成已完成脚本。资料足够才replyType=script、questions=[]。
script对象字段固定为：title、creativeDirection、factLedger、story、setting、characters、materials、productContinuity、shots、conversionClose、preserve、forbid。title、creativeDirection、story、setting、conversionClose均为完整非空字符串；factLedger至少一项，每项为{fact:事实或明确创意,source:user或reference或creative,evidence:来源说明}；characters可为空，每项为{id,identity,appearance,wardrobe,relationships,continuity}；materials数组每个参考编号恰好一次，条目为{referenceNumber:整数,observation:可见事实字符串,inherit:[应继承内容],exclude:[不得继承内容]}；productContinuity、preserve与forbid字符串数组均至少一项。
shots每项固定为{id:不重复镜头编号,start:起始秒数,end:结束秒数,visual:具体主体与商品动作/空间关系,camera:景别机位与运动,referenceNumbers:[本镜头实际引用的整数],speech:带说话人归属的台词字符串,ambient:环境声字符串,foley:拟音字符串,music:背景音乐字符串}。无某种声音就写空字符串，generateAudio=false时四个声音字段必须全为空字符串。
镜头id严格按顺序使用「镜头N｜本镜功能标题」。从0秒连续写到本轮durationSeconds，每段end大于start，不得空隙、重叠或超过总长。素材编号严格按本轮参考素材绑定的1开始顺序；materials覆盖每个编号，各镜头只用已有编号。保留身份、服装、品牌文字、商品结构、连续动作和空间关系。没有参考时materials与镜头referenceNumbers都为空数组。generateAudio=true时全片至少要有一项明确的台词、环境声、拟音或音乐计划。
observation只列看得见且能对应到该参考的内容，不能凭外观推断功效、材质、价格、认证。creativeDirection可以提出建议，但story/setting/shots只使用确认事实与明确允许的创意，不把待确认推断写成承诺。白底、原图静止姿态和背景只有明确指定才继承到动态镜头。无字幕不意味着去掉商品标签或实体店招。
先逐项核验 factLedger。无论 source 是 user、reference 还是 creative，每一项都必须同时填写 fact、source、evidence 三个字段。user 的 evidence 摘出本轮用户原话中的依据，reference 的 evidence 写明素材编号和实际看见的特征，creative 的 evidence 说明这是哪项拍摄选择。找不到来源的说法删除。不得向只有 fact 和 source 的条目空填 evidence 或省略 evidence。
factLedger必须把用户明确事实、素材可见事实和创意设定分开；characters必须锁定每个角色身份、外观、服装、关系和跨镜连续性；productContinuity逐项锁定商品结构、包装、文字、色彩、比例和使用状态；conversionClose必须写明最终可见动作与合规转化收尾。多轮修订保留历史已确认但本轮未要求改动的条件，返回一份完整新稿，不能只返回“已修改”或差异清单。关掉配乐不等于关闭全部声音。短口播留出自然停顿。字段中不写模型ID、费用、任务ID、JSON协议说明或自评分数。
用户未明确提供的方位、材质、性能、开合难易、比例、文字细节与体验，不得标成user或reference事实，也不得在商品一致性或镜头动作中写成既定商品属性。逐镜头必须给出唯一可执行的动作和状态，不能使用“二选一”“任选”“盖回或搭在”等让下游自行选择的描述。每个镜头的口播正文按每秒最多5个汉字或等量音节编排，并为商品动作和自然停顿留出时间。
逐镜回查 visual、camera、台词和声音是否引入了事实台账以外的商品物理属性。颜色和反光不能证明材质，未展示的内页版式、配件和背面结构保持未知，直接描写纸面、边缘或动作。镜头中发生交接时，递出者先拿着物件，接收者接稳后递出者才松手；后续镜头沿用最后一位持有人，换手或放下须有画面动作。
最后按成片时长试读台词。三秒镜头的一句中文口播以十至十二字为宜，把观众已经看见的动作留给画面。每个角色选定一种外观、每场选定一个地点；没有业务影响的造型细节可留白，人物和场景字段不列备选。原话、地点或造型已由用户指定时予以保留。
应用时服务器只编译素材职责、创意/剧情/全片设定、逐秒镜头和保持/禁止为生成正文；观察分析单独展示。它不等于已经生成视频。
`;
export class DirectorOutputError extends Error {constructor(message:string){super(message);this.name='DirectorOutputError';}}
const fail=(text:string):never=>{throw new DirectorOutputError(text);};
const emptyAudioPlaceholder=/^[\s（(]*(?:无(?:台词|对白|旁白|人声|环境声|拟音|音效|音乐|配乐|声音)?|无声|静音|none|n\/?a|not\s+applicable)[\s）)]*$/iu;
function record(v:unknown,keys:string[],label:string,annotations?:Readonly<Record<string,unknown>>):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))return fail(label+'必须为对象');
 const result:Record<string,unknown>=Object.create(null);
 for(const [rawKey,value] of Object.entries(v)){
  const key=rawKey.replace(/[\u200B\uFEFF]/gu,'');
  if(annotations&&rawKey===key&&Object.hasOwn(annotations,key)){
   const expected=annotations[key];
   if(value===expected||(expected===null&&value===''))continue;
  }
  if(!keys.includes(key)||Object.hasOwn(result,key))return fail(label+'字段不完整或含未知字段');
  result[key]=value;
 }
 if(keys.some(key=>!Object.hasOwn(result,key)))return fail(label+'字段不完整或含未知字段');
 return result;
}
function text(v:unknown,label:string,max=4000,empty=false):string{if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))return fail(label+'缺少完整正文或超过长度限制');return v;}
function array(v:unknown,label:string,max:number,min=0):unknown[]{if(!Array.isArray(v)||v.length<min||v.length>max)return fail(label+'数量无效');return v;}
function lines(v:unknown,label:string,min=0){return array(v,label,30,min).map(x=>text(x,label,2000));}
function number(v:unknown,label:string){if(typeof v!=='number'||!Number.isFinite(v))return fail(label+'不是有效数字');return v;}
function referenceNumber(v:unknown,count:number){const n=number(v,'素材编号');if(!Number.isInteger(n)||n<1||n>count)return fail('脚本引用了不存在的素材编号');return n;}
export function isStructuredDirectorOutput(raw:string){return /^\s*(?:\{|\[|```(?:json)?)/i.test(raw);}

// The provider occasionally adds a delimiter at a shot boundary. Only discard it
// at the parser's reported failure, then validate the entire document normally.
function parseDirectorJson(source:string,protocol?:DirectorOutputProtocol):unknown {
 let candidate=source;
 for(let attempt=0;attempt<=6;attempt++){
  try{return JSON.parse(candidate);}catch(error){
   if(protocol!==DIRECTOR_OUTPUT_PROTOCOL||!(error instanceof SyntaxError))break;
   const offset=error.message.match(/\bposition (\d+)\b/)?.[1];
   if(offset===undefined)break;
   const index=Number(offset),left=candidate.slice(0,index),right=candidate.slice(index);
   if(/^\}\s*$/u.test(right)&&/\}\s*$/u.test(left)){
    candidate=left;
    continue;
   }
   if(/[\]}]\s*$/u.test(left)&&/^[。，]\s*"\w+"\s*:/u.test(right)){
    candidate=left+','+right.slice(1);
    continue;
   }
   if(/\}\s*$/u.test(left)&&/^\}\s*\]/u.test(right)){
    candidate=left+right.slice(1);
    continue;
   }
   // A stray comma and opening quote after the final field of an object
   // makes its delimiters look like a property name. Remove only that pair.
   const boundary=left.match(/,\s*"(\s*\}\s*(?:,\s*\{|\]\s*,)\s*")$/u);
   if(!boundary||!/^[$\w]+"\s*:/u.test(right))break;
   candidate=left.slice(0,-boundary[0].length)+boundary[1]+right;
  }
 }
 return fail('回复不是完整的编导 JSON；原文已保留，请要求编导按新协议输出完整脚本');
}

/** Pure validation against the server's actual turn context, never model-declared authority. */
export function parseDirectorOutput(raw:string,settings:DirectorSettings,references:DirectorReference[],expectedProtocol?:DirectorOutputProtocol):DirectorReply{
 if(typeof raw!=='string'||raw.length>100000)return fail('脚本回复为空或过长');
 let clean=raw.trim();if(/^```json\s/i.test(clean)&&clean.endsWith('```'))clean=clean.replace(/^```json\s*/i,'').slice(0,-3).trim();
 const parsed=parseDirectorJson(clean,expectedProtocol);
 // A provider may repeat the script's constraint lists at the envelope level.
 // Elide only identical copies. Conflicting lists still fail strict validation.
 if(expectedProtocol===DIRECTOR_OUTPUT_PROTOCOL && parsed && typeof parsed==='object' && 'script' in parsed && parsed.script && typeof parsed.script==='object'){
  const envelope=parsed as Record<string,unknown>,script=parsed.script as Record<string,unknown>;
  for(const key of ['preserve','forbid']){
   const copy=envelope[key],original=script[key];
   if(Array.isArray(copy)&&Array.isArray(original)&&copy.length===original.length&&copy.every((value,i)=>typeof value==='string'&&value===original[i]))delete envelope[key];
  }
 }
 // Provider annotations cannot grant script application or change references.
 const r=record(parsed,['schema','replyType','skillKey','durationSeconds','spokenLanguage','generateAudio','questions','script'],'编导回复',expectedProtocol===DIRECTOR_OUTPUT_PROTOCOL?{referenceNumbersNote:null,applicationRequired:true,revisionTarget:null}:undefined);
 const protocol=String(r.schema) as DirectorOutputProtocol;
 if(![LEGACY_DIRECTOR_OUTPUT_PROTOCOL,DIRECTOR_OUTPUT_PROTOCOL].includes(protocol)||expectedProtocol&&protocol!==expectedProtocol||!['needs_input','script'].includes(String(r.replyType)))return fail('编导回复协议或业务类型无效');
 if(r.skillKey!==settings.skillKey||r.durationSeconds!==settings.durationSeconds||r.spokenLanguage!==settings.spokenLanguage||r.generateAudio!==settings.generateAudio)return fail('回复的编导场景、时长、语言或声音与本轮设置不一致');
 const questions=array(r.questions,'待补充问题',3).map(v=>text(v,'待补充问题',2000));
 if(r.replyType==='needs_input'){
  if(!questions.length||r.script!==null)return fail('追问必须包含问题且不能包含可应用脚本');
  return {schema:protocol,replyType:'needs_input',skillKey:settings.skillKey,durationSeconds:settings.durationSeconds,spokenLanguage:settings.spokenLanguage,generateAudio:settings.generateAudio,questions,script:null};
 }
 if(questions.length)return fail('完整脚本不能夹带尚未解决的追问');
 const v2=protocol===DIRECTOR_OUTPUT_PROTOCOL;
 const s=record(r.script,v2?['title','creativeDirection','factLedger','story','setting','characters','materials','productContinuity','shots','conversionClose','preserve','forbid']:['title','creativeDirection','story','setting','materials','shots','preserve','forbid'],'脚本');
 const factLedger=v2?array(s.factLedger,'事实台账',50,1).map(value=>{
  const row=record(value,['fact','source','evidence'],'事实台账');
  const source=row.source==='用户'?'user':row.source==='参考素材'?'reference':row.source==='创意'?'creative':row.source;
  if(source!=='user'&&source!=='reference'&&source!=='creative')return fail('事实台账来源无效');
  return {fact:text(row.fact,'事实台账',2000),source:source as 'user'|'reference'|'creative',evidence:text(row.evidence,'事实证据',2000)};
 }):undefined;
 const characters=v2?array(s.characters,'人物关系',10).map(value=>{const row=record(value,['id','identity','appearance','wardrobe','relationships','continuity'],'人物关系');return {id:text(row.id,'人物编号',80),identity:text(row.identity,'人物身份',1000),appearance:text(row.appearance,'人物外观',1000),wardrobe:text(row.wardrobe,'人物服装',1000),relationships:text(row.relationships,'人物关系',1000),continuity:text(row.continuity,'人物连续性',1000)};}):undefined;
 const productContinuity=v2?lines(s.productContinuity,'商品一致性',1):undefined;
 const conversionClose=v2?text(s.conversionClose,'转化收尾',2000):undefined;
 const seen=new Set<number>();const materials=array(s.materials,'素材职责',DIRECTOR_REFERENCE_LIMIT).map(v=>{
  const m=record(v,['referenceNumber','observation','inherit','exclude'],'素材职责'),n=referenceNumber(m.referenceNumber,references.length);
  if(seen.has(n))return fail('脚本重复描述同一素材编号');seen.add(n);
  return {referenceNumber:n,observation:text(m.observation,'素材观察'),inherit:lines(m.inherit,'继承内容',1),exclude:lines(m.exclude,'排除内容')};
 });
 if(seen.size!==references.length)return fail('脚本遗漏了本轮参考素材职责');
 let previous=0;const ids=new Set<string>();const shots=array(s.shots,'分镜',30,1).map((v,index)=>{
  const q=record(v,['id','start','end','visual','camera','referenceNumbers','speech','ambient','foley','music'],'分镜',v2?{referenceNumbersNote:null,cameraNote:null,speechLanguage:settings.spokenLanguage}:undefined);
  const id=text(q.id,'镜头编号',60);if(v2&&!new RegExp(`^镜头${index+1}｜\\S+`,'u').test(id))return fail('镜头编号必须按「镜头N｜本镜功能标题」连续排列');if(ids.has(id))return fail('分镜编号重复');ids.add(id);
  const start=number(q.start,'起始时间'),end=number(q.end,'结束时间');
  if(start<0||Math.abs(start-previous)>0.000001||end<=start||end>settings.durationSeconds+0.000001)return fail('分镜时间必须从0连续到目标时长，不可空隙、重叠或超时');previous=end;
  const referenceNumbers=array(q.referenceNumbers,'分镜参考',DIRECTOR_REFERENCE_LIMIT).map(x=>referenceNumber(x,references.length));
  if(new Set(referenceNumbers).size!==referenceNumbers.length)return fail('镜头中的素材编号重复');
  const audio={speech:text(q.speech,'台词',4000,true),ambient:text(q.ambient,'环境声',2000,true),foley:text(q.foley,'拟音',2000,true),music:text(q.music,'背景音乐',2000,true)};
  if(v2&&settings.generateAudio){
   for(const key of ['ambient','foley','music'] as const){
    if(emptyAudioPlaceholder.test(audio[key]))audio[key]='';
   }
  }
  if(!settings.generateAudio&&Object.values(audio).some(x=>x.trim()))return fail('无声脚本不能包含台词、环境声、拟音或音乐');
  return {id,start,end,visual:text(q.visual,'镜头动作'),camera:text(q.camera,'机位运镜'),referenceNumbers,...audio};
 });
 if(Math.abs(previous-settings.durationSeconds)>0.000001)return fail('分镜总时长与本轮目标时长不一致');
 if(v2&&settings.generateAudio&&!shots.some(shot=>[shot.speech,shot.ambient,shot.foley,shot.music].some(value=>value.trim())))return fail('有声脚本必须包含至少一项明确声音计划');
 const script:DirectorScript={title:text(s.title,'标题',200),creativeDirection:text(s.creativeDirection,'创意方向'),...(factLedger?{factLedger}:{}),story:text(s.story,'剧情概述'),setting:text(s.setting,'全片设定'),...(characters?{characters}:{}),materials,...(productContinuity?{productContinuity}:{}),shots,...(conversionClose?{conversionClose}:{}),preserve:lines(s.preserve,'保持约束',1),forbid:lines(s.forbid,'禁止约束',1)};
 if(v2)stripUnboundCastAnnotations(script,references);
 // Normalize explicit numbered references in the validated V2 script only.
 // Keep the original receipt and enforce the same index and shot checks.
 const source=JSON.stringify(script,(_key,value)=>v2&&typeof value==='string'
   ?normalizeExplicitReferences(value):value);
 for(const match of source.matchAll(directorPositionPattern)){
   const start=referenceNumber(Number(match[1]),references.length);
   if(match[2]&&referenceNumber(Number(match[2]),references.length)<start)return fail('参考素材编号范围无效');
 }
 // V1 image numbers are global file positions. In V2 each type has its own
 // counter, so a sixth file does not make @图片6 a valid user-facing tag.
 if(v2){
   const labels=new Set(referenceNames(references));
   for(const match of source.matchAll(directorTagPattern)){
     const tag='@'+match[1]+match[2];
     if(!labels.has(tag))return fail('脚本引用了不存在的素材 '+tag);
   }
 }else for(const match of source.matchAll(/@图片\s*(\d+)/g))referenceNumber(Number(match[1]),references.length);
 const reply:DirectorReply={schema:protocol,replyType:'script',skillKey:settings.skillKey,durationSeconds:settings.durationSeconds,spokenLanguage:settings.spokenLanguage,generateAudio:settings.generateAudio,questions:[],script:v2?JSON.parse(source) as DirectorScript:script};
 if(directorGenerationText(reply,references).length>20000)return fail('生成正文超过视频输入的20000字限制，请减少重复描述后再应用');
 return reply;
}

// The cast list is not an asset list. Some models decorate a fictional name
// with its cast ordinal even for product-only input. Remove only redundant
// annotations on a declared name. Do not guess who a standalone tag means,
// change evidence/lines, renumber files or repair an actual cast binding.
function stripUnboundCastAnnotations(script:DirectorScript,references:DirectorReference[]){
 const cast=script.characters||[];
 if(!cast.length||!references.length||referenceNames(references).some(tag=>tag.startsWith('@角色')))return;
 const names=cast.map(c=>c.id.trim()).filter(n=>n.length>=2&&!/[@＠]|^角色\d+$/u.test(n));
 const clean=(line:string)=>{
   const normalized=normalizeExplicitReferences(line);
   return normalized.replace(/[ \t]*(?:（@角色([1-9]\d*)）|\(@角色([1-9]\d*)\)|@角色([1-9]\d*))(?!\d)/gu,
     (token,wide,round,bare,offset:number)=>{
       if(Number(wide||round||bare)>cast.length)return token;
       const left=normalized.slice(0,offset);
       return names.some(name=>left.endsWith(name))?'':token;
     });
 };
 script.setting=clean(script.setting);
 script.story=clean(script.story);
 script.creativeDirection=clean(script.creativeDirection);
 for(const c of cast){
   c.identity=clean(c.identity);
   c.relationships=clean(c.relationships);
   c.continuity=clean(c.continuity);
 }
 for(const shot of script.shots){
   shot.visual=clean(shot.visual);
   shot.camera=clean(shot.camera);
 }
 script.preserve=script.preserve.map(clean);
 if(script.conversionClose)script.conversionClose=clean(script.conversionClose);
}

/** Deterministic quality blockers used before a director canary can be accepted. */
export function directorCanaryQualityIssues(reply:DirectorReply){
 if(reply.replyType!=='script'||!reply.script)return ['编导没有返回可应用完整脚本'];
 const issues:string[]=[];
 const actionAlternative=/或(?:者)?(?:放|搭|盖|置|用|使用|选择|保持|改|换)/u;
 const hasBranching=(value:string,actionOnly=false)=>value.split(/[。，,；;！？\n]/u).some((clause)=>{
  if(/(?:待确认|无法确认|不能确定|二选一|任选其一|任选)/u.test(clause))return true;
  const alternative=(actionOnly?actionAlternative:/或/u).exec(clause);
  if(!alternative)return false;
  const before=clause.slice(0,alternative.index);
  const negativeAction=/^(?:不(?:新增|添加|另行|额外|引入|增加|改变|改动|替换|显示|移动|切换|使用|插入|补造|补画|叠加|允许|出现|虚构|拍摄|编造|展示|旋转|打开|露出|外加|书写|改写|触碰|突出|提供|生成|放入|更换|放置|搭配|调整|拿起))/u;
  if (actionOnly && negativeAction.test(before.trim()) && !/(?:但是|随后|另外|然后|改为|可选|则|还是|也可|选择|改用|也能|但|却)/u.test(before)) return false;
  const prohibition=actionOnly?/(?:禁止|避免|不得|不要|不能|不可|不在|不被)/u:/(?:禁止|避免|不|无|没有)/u;
  return !prohibition.test(before);
 });
 for(const shot of reply.script.shots){
  const seconds=shot.end-shot.start;
  const units=spokenUnits(shot.speech);
  if(units>spokenUnitLimit(seconds))issues.push(`${shot.id}口播约${units}个音节，超过${seconds}秒镜头的自然口播上限`);
  if(hasBranching(shot.visual,true)||hasBranching(shot.camera,true))issues.push(`${shot.id}含二选一或待确认的生成动作`);
  for(const [label,value] of [['台词',shot.speech],['环境声',shot.ambient],['拟音',shot.foley],['背景音乐',shot.music]] as const){
   if(value.trim()&&emptyAudioPlaceholder.test(value))issues.push(`${shot.id}${label}使用无内容占位词，必须改为空字符串`);
  }
 }
 const deterministicFields:[string,string][]=[['全片设定',reply.script.setting]];
 for(const character of reply.script.characters||[]){deterministicFields.push([`${character.id}外观`,character.appearance],[`${character.id}服装`,character.wardrobe],[`${character.id}关系`,character.relationships],[`${character.id}连续性`,character.continuity]);}
 for(const [label,value] of deterministicFields){if(hasBranching(value))issues.push(`${label}含二选一或待确认状态`);}
 for(const [label,values] of [['商品一致性',reply.script.productContinuity||[]],['保持约束',reply.script.preserve]] as const){
  if(values.some(value=>hasBranching(value,true)))issues.push(`${label}含二选一或待确认状态`);
 }
 return issues;
}

function directorReferenceLabel(number:number,references:DirectorReference[],legacy=false){
 if(!legacy)return referenceNames(references)[number-1];
 const reference=references[number-1];
 const media=`${reference?.type||''} ${reference?.name||''}`.toLowerCase();
 const kind=media.includes('video')||/\.(?:mp4|mov|webm|mkv)$/u.test(media)?'视频':media.includes('audio')||/\.(?:mp3|wav|m4a|aac|flac)$/u.test(media)?'音频':'图片';
 return `@${kind}${number}`;
}

function directorShotTitle(id:string,index:number){
 return id.match(/^镜头\d+｜(.+)$/u)?.[1]?.trim()||`镜头${index+1}`;
}

function directorShotText(shot:DirectorScript['shots'][number],index:number,references:DirectorReference[],legacy=false){
 const referenceText=shot.referenceNumbers.length?`参考${shot.referenceNumbers.map(number=>directorReferenceLabel(number,references,legacy)).join('、')}`:'';
 const audio=[shot.music?`(${shot.music})`:'',[shot.ambient,shot.foley].filter(Boolean).length?`<${[shot.ambient,shot.foley].filter(Boolean).join('、')}>`:'',shot.speech?`{${shot.speech}}`:''].filter(Boolean).join(' ');
 const body=[shot.visual,referenceText,shot.camera,audio].filter(Boolean).join('；');
 return `**[镜头${index+1}：${shot.start}-${shot.end}s｜${directorShotTitle(shot.id,index)}]**\n\n"${body}"`;
}

/**
 * Deterministic visible/generation projection.
 *
 * The internal v2 JSON keeps stronger fact, continuity and validation fields,
 * while the public script follows the benchmark-observed five-section format.
 */
export function tidyDirectorJoins(text:string){
 // The model can finish a field with a full stop. Do not double the separator
 // when neighbouring fields are assembled into one sentence.
 return text.replace(/。+(?=[，、；。])/gu,'');
}

export function directorGenerationText(reply:DirectorReply,references:DirectorReference[]=[],savedText?:string){
 if(reply.replyType!=='script'||!reply.script)return '';
 const s=reply.script;
 const characters=s.characters?.length?s.characters.map(character=>`${character.id}（${character.identity}）：${character.appearance}；服装 ${character.wardrobe}；关系 ${character.relationships}；连续性 ${character.continuity}`).join('\n'):'本片无人物角色。';
 const keep=[s.setting,...(s.productContinuity||[]),...s.preserve].filter(Boolean).join('；');
 const oldAudio='按逐镜头标注同步生成人声、环境声、拟音与音乐。';
 const shotAudio='只生成各镜标明的声音。未标明的镜头静音。';
 const render=(audio:string,legacy=false)=>[
  '## 剧情梗概',
  `${s.story}\n\n创意核心与风格：${s.creativeDirection}`,
  '## 素材与职责',
  ...(s.materials.length?s.materials.map(material=>{
   const label=directorReferenceLabel(material.referenceNumber,references,legacy);
   return `- ${legacy?label.replace('@',''):label}：${material.observation}；采用 ${material.inherit.join('；')}；不采用 ${material.exclude.join('；')||'无额外排除项'}。`;
  }):['本轮没有外部参考素材，全部画面按用户已确认的文字设定生成。']),
  '## 主体与全片设定',
  `人物与关系：\n${characters}\n\n全片保持：\n${keep}${s.conversionClose?`\n\n转化收尾：\n${s.conversionClose}`:''}\n\n声音：\n${reply.generateAudio?audio:'全片无声，不生成口播、音乐、环境声或拟音。'}`,
  '## 镜头 / 时间轴',
  ...s.shots.map((shot,index)=>directorShotText(shot,index,references,legacy)),
  '## 始终禁止',
  s.forbid.join('；')
 ].join('\n\n');
 // Old applied scripts are hash-bound. Never trust saved text as input,
 // only preserve an exact match with the old projection of this same reply.
 if(savedText){
  for(const audio of reply.generateAudio?[shotAudio,oldAudio]:[shotAudio]){
   const original=render(audio);
   if(savedText===render(audio,true)||savedText===original||savedText===tidyDirectorJoins(original))return assertDirectorVisibleOutputFormat(savedText);
  }
 }
 const text=tidyDirectorJoins(render(shotAudio));
 return assertDirectorVisibleOutputFormat(reply.schema==='director-script/v2'?bindDirectorPositions(text,referenceNames(references)):text);
}

export function directorDisplayText(reply:DirectorReply,references:DirectorReference[]=[],currentScene=false){
 if(reply.replyType==='needs_input')return '请补充以下信息：\n\n'+reply.questions.map((question,index)=>`${index+1}. ${question}`).join('\n');
 const script=reply.script;
 if(!currentScene||!script||reply.schema!=='director-script/v2')return directorGenerationText(reply,references);
 const labelsByFile=referenceNames(references);
 const bind=(line:string)=>bindDirectorPositions(line,labelsByFile);
 const materials=[...script.materials].sort((a,b)=>a.referenceNumber-b.referenceNumber).map(m=>{
   const label=labelsByFile[m.referenceNumber-1];
   const observation=m.observation.replace('参考'+m.referenceNumber+'中可见','可见').replace(label,'').replace(/^[，：、: ]+/, '');
   return label+'：'+[observation,'采用 '+m.inherit.join('、'),m.exclude.length?'不采用 '+m.exclude.join('、'):''].filter(Boolean).join('。');
 });
 // Only infer a name from one explicit actor binding. Never assign by cast order.
 const actors=(script.characters||[]).flatMap(c=>{
   const explicit=labelsByFile.filter(t=>t.startsWith('@角色')&&new RegExp(t+'(?![0-9])').test(c.identity));
   const matches=explicit.length?explicit:script.materials.filter(m=>m.observation.includes(c.id))
     .map(m=>labelsByFile[m.referenceNumber-1]).filter(t=>t?.startsWith('@角色'));
   return matches.length===1&&c.id.length>1&&!c.id.includes('@')?[{name:c.id,label:matches[0]}]:[];
 });
 const linkPeople=(value:string,allowed?:string[])=>actors.reduce((line,{name,label})=>{
   if(!line.includes(name)||line.includes(label)||allowed&&!allowed.includes(label))return line;
   const tail=line.slice(line.indexOf(name)+name.length);
   if(/^\s*[(（]?\s*@角色/u.test(tail))return line;
   return line.replace(name,()=>name+' '+label+' ');
 },value);
 const cast=(script.characters||[]).map(c=>linkPeople([c.id===c.identity?c.identity:c.id+'（'+c.identity+'）',c.appearance,c.wardrobe,c.relationships,c.continuity].filter(Boolean).join('，')));
 const shots=script.shots.map((s,i)=>{
  const labels=s.referenceNumbers.map(n=>directorReferenceLabel(n,references));
  const audio=reply.generateAudio?[
   s.ambient&&'环境声 · '+s.ambient,s.foley&&'动作音效 · '+s.foley,s.music&&'配乐 · '+s.music,
  ].filter(Boolean).join('\n'):'';
  const action=linkPeople(bind(s.visual),labels),camera=linkPeople(bind(s.camera),labels);
  const remaining=labels.filter(t=>![action,camera,bind(audio)].some(text=>new RegExp(t+'(?![0-9])').test(text)));
  return [`**[镜头${i+1}｜${s.start}-${s.end}s｜${directorShotTitle(s.id,i)}]**`,
   '**表演与台词**',action,reply.generateAudio&&s.speech?'台词 · '+s.speech:'',
   '**摄影设计**',camera,
   audio?'**声音与配乐**':'',audio||(!reply.generateAudio?(i===0?'全片无声':''):!s.speech?'本镜静音':''),
   remaining.length?'本镜另用 '+remaining.join('、'):''].filter(Boolean).join('\n\n');
 });
 return bind(tidyDirectorJoins(['## 剧情概述',script.story,'## 素材与主体',
  materials.length?'- '+materials.join('\n- '):'使用用户确认的文字设定。',
  cast.length?'**主体与关系**\n\n- '+cast.join('\n- '):'',
  '## 场景与视觉设定',[linkPeople(script.setting),script.creativeDirection].filter(Boolean).join('\n\n'),
  '## 镜头/时间轴',...shots,'## 保持与禁止',
  '**始终保持**\n\n- '+[...(script.productContinuity||[]),...script.preserve].map(s=>linkPeople(s)).join('\n- '),
  '**始终禁止**\n\n- '+script.forbid.join('\n- '),script.conversionClose?'收尾要求：'+script.conversionClose:''].filter(Boolean).join('\n\n')));
}
