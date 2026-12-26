// Describe a visible change, its evidence and a way to finish the movement.
// A profile suggests a performance. It never certifies a feature of the SKU.
export type ActionProfile = {
  subject:string; match:RegExp; detail:string;
  opening:string; action:string; proof:string; landing:string;
  line:string;
};

const profiles:readonly ActionProfile[]=[
  {subject:'手机支架',match:/手机(?:桌面)?支架|桌面手机架|手机托架/,detail:'手机下沿与支架接触的位置',
    opening:'从侧面拍一只手举着手机，另一只手摊开笔记本，纸页又合上',
    action:'保持屏幕朝向，手机下沿落在支架上，手指依次松开',
    proof:'手机留在原位，一只手按住纸页，另一只手开始写字，让双手和手机同时入画',
    landing:'停在摊开的笔记本与支架侧影上，保留手机与支架的接触点',line:'手机放这儿，双手就能记笔记了。'},
  {subject:'马克杯',match:/马克杯|咖啡杯|瓷杯|茶杯|水杯/,detail:'杯沿弧线和杯身明暗交界',
    opening:'桌面上留一块侧光，杯沿从画面边缘进入亮处',
    action:'手托杯底把杯子放下，沿桌面轻转杯身，让侧光顺着杯壁移动',
    proof:'在同一侧光下看清杯口弧线、杯壁颜色和杯底落在桌上的接触影',
    landing:'手退出画面，让杯沿与开场光带对齐，完整杯身停在亮处',line:'转过来看，光会顺着杯壁走。'},
  {subject:'折叠伞',match:/折叠(?:雨|遮阳)?伞|折伞/,detail:'伞面的折线和收拢后的外轮廓',
    opening:'已经撑开的伞面朝向镜头，伞缘几乎填满画面',
    action:'握住伞柄收伞，沿折线拢起伞布，手不遮住折叠过程',
    proof:'收拢后的伞横放在桌面，同一构图里露出原先被伞面挡住的背包',
    landing:'手握折叠伞靠近包口，保留两者真实大小，不强行塞入',line:'从撑开到收好，看这一折。'},
  {subject:'雨伞',match:/(?<!折叠)(?:雨伞|遮阳伞|晴雨伞)/,detail:'伞缘弧线与伞面分区',
    opening:'收拢的伞面斜对镜头，伞尖朝画面上方',action:'伞柄留在原位，向上撑开伞面，伞缘逐步进入画面两侧',
    proof:'展开的伞面与伞缘同时可见，保留从中央到边缘的走势',landing:'停在完整伞面上，柄端仍在中央',line:'顺着伞柄往上看。'},
  {subject:'托特包',match:/托特包|帆布包|手提包|购物袋|手提袋/,detail:'提带与包身相接的轮廓',
    opening:'平放的包旁边放一张卡片，提带朝同一侧展开',
    action:'撑开包口，卡片沿开口放入，镜头保留包口与手的位置',
    proof:'手指从包口移至提带，提起包身，拍清从平放到自然下垂的变化',
    landing:'让包身摆动停下，定格提带和包面，维持原有花纹',line:'放进去，提起来就走。'},
  {subject:'双头眉笔',match:/双头(?:自动)?眉笔/,detail:'眉笔两端各自的形状',
    opening:'横放整支眉笔，先让两端在同一个画面里出现',
    action:'捏住笔杆中段，将第一端移到画面中央，再在指间把眉笔调头',
    proof:'把第二端停在第一端刚才的位置，对照两端外形，实物有盖就保留原状',
    landing:'把眉笔横放回原位，两端和笔身完整入画',line:'同一支眉笔，换一头看看。'},
  {subject:'笔',match:/(?<!双头)(?<!双头自动)眉笔|签字笔|钢笔|圆珠笔|铅笔|中性笔/,detail:'笔杆线条与笔端轮廓',
    opening:'笔斜放在纸页边，笔杆和纸边形成夹角',action:'手指在中段握起笔，将笔端移向纸边',
    proof:'让握笔的位置和露出的笔端落在同一焦平面',landing:'笔杆顺着纸边放回，画面停稳',line:'拿起来，看手指落在哪里。'},
  {subject:'鞋',match:/运动鞋|休闲鞋|跑鞋|皮鞋|帆布鞋|靴子|凉鞋/,detail:'鞋头轮廓与鞋底侧边',
    opening:'从鞋头一侧拍清前掌与地面的接触线',action:'把鞋转成侧向，鞋跟从画面深处转出',
    proof:'保持鞋底在同一水平线，露出鞋头到后跟的侧面',landing:'停在完整侧影，保留鞋底接触影',line:'从鞋头看到后跟，侧面是这样。'},
  {subject:'衣服',match:/衬衫|短袖|连衣裙|外套|卫衣|上衣|毛衣|T恤/i,detail:'领口线条和下摆走向',
    opening:'衣服平铺，领口与下摆同时出现',action:'指尖从领口旁轻抚到下摆，带动一条自然褶皱',
    proof:'松手停留，让侧光显出褶皱和衣片边缘',landing:'回到整件平铺的外形，图案方向不变',line:'看这一道自然落下的褶子。'},
  {subject:'收纳盒',match:/收纳盒|笔筒|桌面收纳架|置物盒/,detail:'开口边缘和物品摆放位置',
    opening:'桌面散放几枚回形针，收纳用品放在右侧',action:'手指把回形针移到收纳处，保持移入动作在画内',
    proof:'同一视角保留腾出的桌面和回形针去向',landing:'手退出，停在整理前后的同一构图',line:'刚才那几枚回形针，都在这儿。'},
  {subject:'瓶装商品',match:/瓶装|水瓶|保温瓶|香水瓶|精华瓶|玻璃瓶/,detail:'瓶口到瓶肩的转折',
    opening:'瓶底落在桌面的一条光带上，瓶身完整出现',action:'手扶瓶底将正面缓慢转到光下，保持瓶口原状',
    proof:'对焦瓶肩轮廓，再看正面可见的图案',landing:'瓶身停止转动，正面留在画面中央',line:'转到正面，再看瓶肩这道线。'},
];

const negated=/(?:不要|不用|别拍|删除|去掉|移除|排除|不拍|不展示|不是|换掉|避免|禁止|没有|取消|不需要)[^，,。；;\n]{0,24}$/u;
export function actionFor(text:string) {
  const focus=text.split(/(?:换成|替换成|主角是|商品是|主推)/u).at(-1)||'';
  const hits=profiles.filter(p=>{
    const pos=focus.search(p.match);
    return pos>=0&&!negated.test(focus.slice(0,pos));
  });
  // Avoid inventing a dominant product in bundles or comparisons.
  return hits.length===1?hits[0]:undefined;
}

// An unseen operator is not a source of force. Resolve the staging constraint
// before asking for the script, including when the customer forbids hands.
export function physicalStaging(text:string) {
  const c=videoConstraints(text);
  if(!c.noPeople)return '';
  const positive=text.replace(/(?:不要|不能|禁止|避免|无需|不许|严禁|不用|不|无)(?:出现|使用|加入|做成|用)?(?:悬浮|悬空|漂浮|魔法|定格动画|超现实|飞起|无重力|悬停)/gu,'');
  if(/悬浮|悬空|漂浮|魔法|定格动画|超现实|飞起|无重力|悬停/u.test(positive))return '';
  return [
    '实拍拍法。首帧商品就要有支撑，交代支撑面和接触阴影，镜间连续。禁止离地悬停、自行移动和定格动画。',
    c.staticOnly?'实物位置和朝向保持不变。':c.fixed?'需要转动时只允许与台面齐平的实拍转台带动整件商品。':
      '若需要展示不同角度，让机位绕行。若明确要求商品转动，使用与台面齐平的实拍转台，商品各部件一起转动。',
    /放回|放下|落回|归位|摆回/u.test(text)&&(c.one||c.staticOnly
      ?'不能拍到操作者，收尾用已稳放在原位的静止画面表达放回。'
      :'放回动作在前景遮挡时匹配剪接，接到商品已经稳放在原位的画面。不要拍商品离开支撑面的过程。'),
  ].filter(Boolean).join('');
}

const roles='顾客|客户|客人|买家|店员|店主|老板|店长|导购|主持人|主播|助理|记者|路人|模特|摄影师|采访者';
// A short position clause leaves the role unchanged across a comma.
const offCamera='(?:(?:站在|坐在|留在|位于|处于|在)(?:镜头|画面|画|镜)外(?:面)?[，,、]?[ \\t　]*)?';
const speakerCue=new RegExp('(?:^|，)(?:只有|只由|由|仅|让)?(?:这位)?[男女]?('+roles+')(?:本人|正面|直接|独自|面向镜头|面对镜头|看向镜头|对镜头?){0,3}(?:讲|说话|说[：“「"]|口播|报价|回答|介绍)','gu');
const silentRole=new RegExp('(^|，)[男女]?('+roles+')(?:本人|自己|始终|全程)?'+offCamera+'(?:(?:不出镜|不露脸|不露正脸)[、，]?)?(?:不说话|无台词|没有台词|无对白|没有对白)(?=[，、]|$)','gu');

// Remove a local ban from the whole-film check only when a different
// speaker is explicitly requested. The unmodified brief still goes to the model.
function wholeFilmSpeech(text:string){
  if(!/不说话|(?:无|没有)(?:台词|对白)/u.test(text))return text;
  const speakers=new Set(Array.from(text.matchAll(speakerCue),m=>m[1]));
  if(!speakers.size)return text;
  return text.replace(silentRole,(part,start:string,role:string)=>speakers.has(role)?part:start);
}

// Only whole-film choices may change the editor's audio switch. A pause inside
// a shot or a copied timeline is still part of a sound-enabled script.
function soundIntent(text:string) {
  const timeline=/(?:第[一二三四五六七八九十\d]+(?:个)?镜|[首尾末]镜|镜头\s*\d|开头|开场|片尾|结尾|中间|转场|切到|随后|之后|然后|最后|(?:第|前|后|到|[-–—~至])\s*[\d一二三四五六七八九十半.]+\s*(?:秒|s\b)|\d+\s*秒(?:处|时|后|前)|瞬间|突然)/iu;
  const all=/(?:全片|全程|整条|整片|整段)/u;
  const clauses=text.split(/[，,。；;\n]/u).map(part=>part.trim()).filter(Boolean);
  const scoped=clauses.filter((part,i)=>all.test(part)||
    (!timeline.test(part)&&(!i||!timeline.test(clauses[i-1]))));
  const global=scoped.join('，');
  const silent=/(?:全片|全程|整片|整条|整段)(?:都)?(?:无声|静音)|(?:^|，|\d\s*秒)全静音|无声(?:视频|短片|版)|(?:^|，)(?:无声|静音)(?=$|，)|不要(?:任何)?声音|关闭声音|不要音轨|无音频/u.test(global)
    &&!/(?:不要|取消|解除|不能|别|不)(?:全片|全程)?(?:静音|无声)/u.test(global);
  // “一句旁白，其余只留现场声” limits the remaining shots. Keep that
  // instruction in the brief without disabling speech across the entire film.
  const remainder=/(?:其余|其[他它]|剩下)(?:的)?(?:部分|片段|时间|时候|地方|镜头|段落|场景)?(?:都|就|则|一律)?\s*(?:只|仅)/u;
  const only=scoped.filter(part=>!remainder.test(part))
    .map(part=>part.match(/(?:只|仅)(?:要|需|保留|留|用|有|加|听|听到|播放|放)?(?:纯)?(背景音乐|配乐|音乐|BGM|环境声|现场声|拟音|音效|人声|对白|口播|旁白|台词)(?:即可|就好)?$/iu)?.[1]).filter(Boolean);
  const single=only.length===1?only[0]:'';
  const onlySound=!single?'':/音乐|配乐|BGM/iu.test(single)?'music':/环境声|现场声/u.test(single)?'ambient':/拟音|音效/u.test(single)?'foley':'speech';
  const requestedSpeech=/(?<!不|没|不要)(?:保留|加上|配上|要有|加入|需要|只用|有)(?:角色|人物|两人)?(?:人声|对白|口播|旁白|台词|对话)|(?:对白|口播|台词|旁白)[：:“「"]/u.test(text);
  // A ban on narration still permits characters to speak in the scene.
  const noNarration=/(?:无|不要|禁止|取消|不用|去掉|不需要|不加|没有|不配|别加|不带)(?:任何|额外的?)?(?:旁白|画外音|解说)/u.test(global);
  const noVoice=silent||(onlySound?onlySound!=='speech':!requestedSpeech&&/(?:无|不|不要|禁止|取消|不用|去掉|不需要|不加|没有)(?:任何|真人|人物)?(?:配音|台词|口播|人声|对白|说话)/u.test(wholeFilmSpeech(global)));
  const noMusic=(!!onlySound&&onlySound!=='music')||/(?:无|不要|禁止|取消|不用|去掉|不需要|不加|没有|关闭|关掉)(?:任何)?(?:配乐|背景音乐|音乐|BGM)/iu.test(global);
  return {silent,noVoice,noNarration,noMusic,onlySound};
}

// A restriction on a customer does not hide the presenter. Keep the original
// brief intact, including any additional shot-wide or whole-film exclusion.
function hideAllFaces(text:string) {
  const restriction=/不露脸|不露正脸|避开人脸|无正脸|不要露脸|只拍手|只露手|不出镜/u;
  if(!restriction.test(text))return false;
  const visible=new Set<string>();
  const cue=new RegExp('('+roles+')(?:本人|开场|先|正面|直接|需要|要|清晰|全程|单独|只|独自|的){0,3}(?:看镜头|面对镜头|面向镜头|看向镜头|对镜|出镜|露脸|正脸|脸部|脸|面部)','gu');
  for(const m of text.matchAll(cue))visible.add(m[1]);
  if(!visible.size)return true;
  const scoped=new RegExp('('+roles+')(?:本人|自己|始终|全程|单独|也|都|则|可以){0,3}'+offCamera+'(?:不出镜|不露脸|不露正脸|不要露脸)','gu');
  return restriction.test(text.replace(scoped,(clause,role:string)=>
    visible.size>1||!visible.has(role)?'':clause));
}

export function videoConstraints(text:string) {
  const {silent,noVoice,noNarration,noMusic,onlySound}=soundIntent(text);
  const noPeople=/(?:不要|不出现|没有|无|禁止|不拍|不需要|不展示|避免)(?:任何)?(?:人物|人像|人手|手部|手模|手入镜|真人|任何人)|无人(?:物|出镜|入镜)|纯静物|纯产品|只拍商品|只拍产品|不出手/u.test(text);
  const noFace=noPeople||hideAllFaces(text);
  const fixed=/固定(?:机位|镜头)|定机位|不运镜|镜头不动|固定拍摄/u.test(text);
  const one=/一镜到底|单镜头|不切镜|一镜拍完|一镜完成|长镜头到底/u.test(text)&&!/(?:不要|不用|避免)(?:一镜到底|单镜头)/u.test(text);
  const staticOnly=/静物|静止|保持不动|不移动|不转动|只(?:拍|展示|看)(?:外观|外形|细节)|不演示|不操作/u.test(text);
  return {silent,noVoice,noNarration,noMusic,onlySound,noPeople,noFace,fixed,one,staticOnly};
}
