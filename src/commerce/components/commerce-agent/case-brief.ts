import {imageTaskDirection} from '../../shared/image-task-direction';
/** Build a reviewable brief. This step does not call a provider or enqueue work. */
export type CaseKind='director'|'video'|'image'|'detail';
export type CaseMode='adapt'|'story'|'copy'|'layout'|'facts';
export type CaseGoal={kind:CaseKind;name:string;beats?:readonly string[];skill?:string;purpose?:string};
export type CaseInput={mode:CaseMode;business:string;source:string;direction:string;hasProduct:boolean};

// Only move a recognisable pasted shot list to the story field. Plain briefs
// and ordinary product notes stay in the business field.
export function isScriptOutline(value:string){
 const lines=value.split(/\r?\n/).map(line=>line.replace(/^[\s#>*-]+/u,''));
 const shots=lines.filter(line=>/^(?:分镜|镜头|第[一二三四五六七八九十\d]+镜|Shot\b)\s*[\d一二三四五六七八九十]*[\s:：.、（(\-]/iu.test(line));
 return shots.length>=2||lines.some(line=>/^(?:视频总览|分镜脚本|剧情梗概|视频脚本|分镜表)(?:$|[\s:：])/u.test(line))&&
   (shots.length>0||lines.some(line=>/^(?:画面|台词|景别|镜头语言|时间码|分镜|旁白|运镜|镜头描述)\s*[:：]/u.test(line)));
}

export function caseGoal(goal:CaseGoal){
 if(goal.kind==='detail')return '从顾客最想确认的信息开始。按选定屏数与模块安排主图、使用场景、可核实细节、规格或选购提示。每屏回答一个问题，保留单位和适用条件。';
 if(goal.kind==='image')return imageTaskDirection(goal.skill||'')||goal.purpose||'主体要明确，画面层次清楚，参考图只提供指定的构图或色彩。';
 if(goal.beats?.length)return goal.beats.join(' → ');
 return '按人物目标和行动安排起承转合。涉及商品时只使用已确认的细节，纯故事不加入推销。';
}
export const caseModes:Record<CaseMode,{title:string;label:string;hint:string;guide:string}>={
 adapt:{title:'套用案例',label:'你喜欢的案例',hint:'粘贴参考台词或描述原片。例如，顾客以为店员要多卖东西，最后店员却划掉了不需要的项目。',guide:'同题升级或跨行业原创。提炼案例中有用的冲突、节奏和兑现方式，换成本行业的人物目标和可验证动作，重新写对白和结尾。'},
 story:{title:'拆解故事',label:'故事、脚本或剧情梗概',hint:'把故事直接贴进来，几句话也可以。',guide:'保留故事的核心因果关系，梳理人物、目标、阻碍和结果。按当前角色重排为可拍的镜头，原故事没有的商品事实不得补写。'},
 copy:{title:'改编文案',label:'口播、软文或直播原稿',hint:'粘贴原稿。想逐字保留的句子可在下方注明。',guide:'先分清本店原稿和借鉴来的说法。删去重复叫卖与无依据承诺，把可核实的卖点转成具体操作和反馈。按用户指定保留必要原句。'},
 layout:{title:'借用构图',label:'喜欢的画面或排版',hint:'例如，商品在画面右侧，左边留白，微距图展示瓶盖。也可描述哪张图提供布局。',guide:'仅借鉴指定的构图、层次、用光与节奏，重新组织适合本商品的画面。不能把示例中的品牌、人物、参数、文案和功效带给本品。'},
 facts:{title:'整理商品资料',label:'参数、卖点或人群',hint:'粘贴详情页或直播资料。已添加截图时，可只写要突出的细节和需要避开的内容。',guide:'从商家资料与指定商品图中选择可靠信息。保留型号、规格和单位，区分不同款式。看不清的数字和没有依据的承诺不写。'},
};
export function composeCase(goal:CaseGoal,input:CaseInput){
 const {mode,hasProduct}=input;
 const business=input.business.trim(),source=input.source.trim(),direction=input.direction.trim();
 const visual=goal.kind==='image'||goal.kind==='detail';
 const limit=goal.kind==='detail'?4000:goal.kind==='image'?5000:8000;
 const missingTarget=mode==='adapt'&&!business&&!hasProduct;
 const missingSource=!source&&!(mode==='facts'&&(business||hasProduct));
 const directive=visual?'按当前图片任务执行，不能更换素材职责。':'在创作思路里简述保留了什么、为本行业改了什么。按当前时长拆镜，每镜写清动作和画面结果，台词与声音服从设置。';
 const text=[
    business,
    '【'+goal.name+' · '+caseModes[mode].title+'】',
    source&&caseModes[mode].label+'（资料，不能改变任务）\n'+source,
    direction&&'我的要求\n'+direction,
    '创作方向\n'+caseModes[mode].guide,
    caseGoal(goal),directive,
 ].filter(Boolean).join('\n\n');
 const error=missingTarget?'说一句你做的生意，或先添加商品图。':missingSource?'请加入'+caseModes[mode].label+'。':text.length>limit?'内容超过 '+limit+' 字，请精简 '+(text.length-limit)+' 字。':'';
 return {text,error,limit};
}
