import {directorRoleFocus,roleFields,type RoleGuidance} from '../shared/commerce-roles';

// Keyed by execution target, never by the mutable title. The actual method
// comes from the corresponding director, image, chat or production module.
const brief=(mission:string,evidence:string,adaptation:string,review:string):RoleGuidance=>
  ({mission,evidence,adaptation,review});
const focusEvidence:Record<string,string>={
  'scene.art-form':'以轮廓、色块和实际支点定构图。明暗只能说明可见形状，不说明材质等级。',
  'scene.art-motion':'先确定前景、主体、可见面及遮挡边界。只凭一张正面照不能补出背面结构。',
  'scene.lux-form':'光斑与细纹来自可见表面。高光不证明贵金属、产地或价格。',
  'scene.lux-motion':'近摄只放大能辨认的纹理。移焦前后不得添加刻印、宝石或工艺细节。',
  'scene.turn-product':'同一件商品的同一处细节解释两次所见。误会不能建立在虚构性能上。',
  'scene.turn-store':'门外线索与店内实际服务相互印证。无资料不填客流、地址或优惠。',
  'scene.turn-proof':'把当事人的推测与能直接复看的证据分开。核对前后保持商品和比较条件一致。',
  'scene.thai-heart':'情节可设计，善举和受益经历不得写成店铺真实事迹。',
  'scene.thai-comedy':'笑点来自反应与预期的落差。夸张表现不能充当性能测试。',
  'scene.thai-visual':'记录造成错觉的距离、角度和遮挡。视错觉不改变实物尺寸。',
  'director.ecommerce-spoken-selling':'引用原话时保留限定词、款号和单位。未经确认的直播口号不当作体验。',
  'director.ecommerce-promotion-conversion':'核实活动对应款式、数量、原价依据、期限和叠加规则。缺项不算最终价。',
  'director.ecommerce-scene-seeding':'区分策划情境和真实使用经历。只展示资料支持的用法。',
  'director.ecommerce-pain-point-solution':'固定起始条件，只改变一个可见因素。主观感受不能证明结果。',
  'director.ecommerce-function-demo':'先核实开关、受力方向和操作限制。没有操作依据只展示可见结构。',
  'director.local-store-discovery':'地址、入口和营业时间以门店确认为准。未知时不许承诺通行时间。',
  'director.local-store-visit-record':'区分拍摄安排、商家介绍和访客原话。没有采访记录不代写顾客评价。',
  'director.local-store-signature-experience':'只描述能够核实的服务步骤和交付品，不能自行添加独家、排名或销量。',
  'director.local-store-group-buy-conversion':'核对适用分店、人数、预约时段、额外费用和核销条件，不能照搬他店套餐。',
};

const story=brief('用一次选择表现人物经历的变化。','经历、日期与原话须可追溯，情景重现要与记录分开。','借选择前后的反差，以当事人自己的动作代替案例台词。','查清谁做了决定，能否看见后果，省掉虚构履历。');
const diary=brief('跟拍同一件小事的起止。','按提供的时间顺序使用记录，未发生的部分只作拍摄设想。','借重复构图，改用本次生活中的时间标记。','对比开头和结尾，同一物件的状态变化应清楚。');
const advice=brief('让观众能跟做并自行检查一步操作。','讲清适用前提、步骤来源和停止条件，经验不冒充普遍规律。','借纠错次序，重做本次操作的错误示范与修正。','每个动作有核对方法，失败时知道退回哪一步。');
const opinion=brief('讲清一个有适用范围的判断。','把主张、事实和推测分开，不虚构统计或他人立场。','借正反例的组织方式，换成本次议题可核查的情境。','反例是否真正限制结论，结尾能否提出具体问题。');
const selling=brief('让商品改变人物的一次选择。','产品作用只取自已知特点，剧情不作买家见证。','保留两人目标的差异，重写决定性的实物动作。','拿掉商品后人物的选择应有变化，结局回应最初顾虑。');
const thai=brief('让一个日常动作在结尾显露另一层动机。','区分戏剧情境与真实公益、服务或品牌经历。','借先误会再理解的节奏，另写付出者和受益者的行动。','回看时能指出线索，删掉煽情旁白仍能理解。');
const absurd=brief('用一条想象规则突出商品的真实用处。','区分夸张想象与已证实的用途，不能夸大效果。','借意外升级的结构，换成本品独有的动作或形状。','解除夸张设定后，观众仍能说出实物如何用。');
const reverseAd=brief('从意外结果倒推被忽略的条件。','区分相关与因果，没有验证不得归功于商品功效。','借撤去干扰的顺序，另设符合本品的线索。','检查结果、误判和揭晓能否在同一条件下解释。');
const reversal=brief('让人物依据新发现修正判断。','开头质疑是猜测，结尾必须能在画面里找到依据。','只借误判的原因，重新设计同一对象的验证动作。','证据出现后应改变先前的具体选择，不能只靠表情。');
const guides:Record<string,RoleGuidance>={
  'director.default-director':brief('把业务线索或故事整理成能直接拍摄的分镜。','分开商家原话、素材所见和拍摄设想。没有依据不补价格、功效或真实经历。','先判断要保留原故事还是只借叙事关系。跨行业时另写人物、动作与证据。','逐镜核对动作能否完成、对白能否读完、结尾是否回答了开头的问题。'),
  'director.store-fitting-pair':brief('让顾客在同条件下看清两款上身差异。','按款号分别核对尺码、单位和衣长。参数截图不能代替外观图。','借同角度对照的拍法，按本次试穿者和款式重做观察动作。','同一人、机位、动作与光位，指认差异时能回到对应款号。'),
  'director.face-slap-reversal':reversal,
  'director.advertising-brand-proposition':brief('用可见行为解释一项品牌主张。','主张来自用户确认，不能自行添加荣誉或市场地位。','借展示次序，换成品牌自己的选择及执行动作。','把品牌名遮住后，仍能从行为辨认主张。'),
  'director.advertising-brand-story':brief('让一个真实选择串起品牌故事。','核对年份、人物和品牌事件，未知的创业经历不代编。','借案例的时间跳转，选自己的物件连接前后场景。','每个时间点可对应资料，故事落回今天的实际行动。'),
  'director.advertising-lifestyle':brief('把产品放进一个具体生活习惯。','使用场景可设计，不能虚构使用者身份或体验。','取生活节奏，重写本地人物与物件的接触方式。','从使用前到离开画面，产品出现应有自然理由。'),
  'director.advertising-creative-concept':brief('用一个视觉比喻点明品牌特点。','比喻和特效不作产品能力或实测依据。','借形状或动作呼应，换成本品的视觉母题。','去掉比喻后仍能认出商品，结尾不混入参考品牌。'),
  'director.pcc62f09b-6a69c3':selling,'director.pcc62f09b-6d3d7e':thai,'director.pcc62f09b-c92a82':absurd,'director.pcc62f09b-d5eb08':reverseAd,
  'director.test-characterstories':story,'director.test-dailydocumentary':diary,'director.test-experience':advice,'director.test-opinion':opinion,
  'director.short-drama-dialogue':brief('用一次对话改变两人的决定。','区分虚构台词和指定原话，不代替真实人物作承诺。','保留立场冲突，另写彼此的具体诉求和回应。','删掉无效寒暄，每次回应都改变对方下一步。'),
  'director.short-drama-reversal':brief('让同一动作在结尾有第二种合理解释。','线索必须在揭晓前可见，不能临时添加隐藏事实。','换掉案例中的物件与关系，用目标行业动作制造误会。','回看开场能验证结尾，不靠旁白临时解释。'),
  'director.short-drama-suspense':brief('围绕一个异常逐步缩小答案范围。','只用观众已经看见或听见的条件推断。','借信息出现次序，重做异常与排除动作。','检查每条提示都推动推理，结尾有答案。'),
  'director.short-drama-emotional':brief('用人物的小选择表达没有说出口的心意。','情绪动机是创作设想，不当作当事人原话。','迁移情绪变化，另设能反复出现的日常动作。','去掉配乐后仍看得出关系的变化。'),
  'director.short-drama-product-placement':brief('让人物自然用到商品并推进情节。','物件只承担已确认的功能，不虚构购买反馈。','借故事里的阻力，换成产品能参与的动作。','出现时机符合人物目标，露出不打断剧情。'),
  'scene.personal-story':story,'scene.personal-diary':diary,'scene.personal-advice':advice,'scene.personal-opinion':opinion,
  'scene.reversal-payoff':reversal,'scene.drama-selling':selling,'scene.thai-selling':thai,'scene.absurd-selling':absurd,'scene.reverse-attribution-ad':reverseAd,
  'scene.brand-product-showcase':brief('让人从全貌认出实物，再看清关键部位。','确认外观比例和结构，未展示的背面不补画成事实。','借远近变化，重选商品本身的辨认点。','镜头拉开后能找到刚才的局部，实物没有换款。'),
  'scene.brand-benefit':brief('把一个已知属性讲成适用条件明确的好处。','参数与型号、单位和条件一同引用，不把卖点演成实验。','借问题与解答次序，按本品参数重建使用情境。','逐句对照资料，删去无法证明的结果和比较。'),
  'scene.brand-creative-ad':brief('用统一的视觉变化突出商品识别点。','颜色与造型来自实物，创意幻象不声称实际功能。','只借转场思路，以新的商品轮廓建立连接。','结尾回到可辨认的本品，特效前后形态一致。'),
  'scene.alien-tutor':brief('从陌生视角解释一个日常现象。','分开可复现的观察与虚构设定，未知原理不硬说。','保留先预测再验证的关系，更换生活实验。','观众能复述实际观察，分得清笑点与结论。'),
  'scene.drama-reclaim':brief('用独立完成的任务表现成长。','能力须有练习或经历铺垫，不编造成就背书。','借被低估的处境，重做练习与兑现动作。','解决问题用到了前面练过的能力。'),
  'scene.drama-inherit':brief('通过承担责任揭示人物身份。','资格线索属于情节设定，不作现实权属证明。','借身份误读的结构，另设责任与信物。','身份揭晓能解释开场行为，责任有明确归属。'),
  'scene.drama-fantasy':brief('让人物在同一幻想规则下重新选择。','虚构规则不能作为真实产品能力。','仅借再次选择的机会，改写世界规则和代价。','前后两次选择遵守同一限制，后果不同。'),
  'scene.drama-office':brief('把职场分歧落实到一次交付。','工作痕迹和权限前后一致，不引用真实机密。','借目标冲突，换成新团队的任务和文件。','关键记录在揭晓前出现，责任能从交付过程判断。'),
  'scene.drama-campus':brief('用一次协作表现成长。','情节为创作设想，不冒用真实学生的经历。','重写任务和受挫原因，只借相互支持的关系。','角色通过行动尊重对方，合作有可见结果。'),
  'scene.drama-village':brief('从一件日用品写出生活处境。','年代、地域和用具相互吻合，不把推测当史实。','借劳动顺序，用相符的本地物件重做场面。','用具前后用途清楚，人物亲手解决问题。'),
  'scene.drama-palace':brief('用一次取舍说明两人的利益冲突。','剧情设定与可靠史实分开，物件来源要交代。','借信息差，另设人物关系和早已出现的信物。','回看物件传递顺序能解释最后的决定。'),
  'scene.drama-family':brief('从日常分工看见家人各自的需要。','不把虚构矛盾当成真实家庭经历。','借双方误会，另写一项反复出现的家务。','双方行为都可理解，结尾有具体分工变化。'),
  'scene.drama-mystery':brief('让观众与人物一起排除错误解释。','线索必须出现在画面或可听信息中。','借推理顺序，按新场景重建时间和位置。','答案无需补设定，时间和物件去向能复核。'),
  'scene.drama-vow':brief('用承诺前后的行动表现信任变化。','只引用用户指定的原话，其他对白作为虚构。','借承诺与兑现的落差，重写双方处境。','人物根据行动自行决定，避免羞辱式收场。'),
  'scene.drama-return':brief('通过熟悉环境的变化表现归来。','旧景与现状须能区分，不冒充真实地标变迁。','借故地重访结构，替换当地独有的小细节。','同一位置有前后照应，归来者因此做出选择。'),
  'scene.drama-healer':brief('围绕虚构能力的限制安排抉择。','幻想情节不得演成真实疗效或商品功效。','借选择代价，重设世界和能力边界。','结局遵守前述限制，观众能分辨虚构设定。'),
  'scene.drama-kids':brief('用亲子间不同理解制造轻松反差。','由成人承担操作和购买责任，不代写儿童消费见证。','借视角差异，另设安全的日常物件和动作。','双方反应自然，笑点不依赖危险模仿。'),
  'scene.drama-silver':brief('让长者主动选择并解决问题。','经验以资料为准，不能用年龄推定能力。','借认知反差，用个人习惯和实际经验重写。','长者有自己的目标，行动改变结局。'),
  'scene.drama-system':brief('让人物在已知规则内找到意外解法。','任务规则为虚构设定，不能冒作真实奖励。','借限制下的选择，重写任务和判定条件。','规则前后一致，解法无需临时例外。'),
  'scene.drama-romance':brief('让一次小帮助带来双向回应。','情节为设想，不虚构现实人物关系。','借误会与主动回应，重做相遇场合与帮助方式。','对方能拒绝或接受，关系变化有行动依据。'),

  'image.default':brief('按要求交付一张主题明确的画面。','分清实物依据和可自由设计的区域。','只取指定构图或光色，替换主体和背景。','缩小后仍能识别主体，字样与要求一致。'),
  'image.face-turnaround':brief('交付同一张脸的不同观察角度。','五官以指定人物为准，不以示例补身份。','只借头像排布和灯位。','核对左右耳、发际线和各视图眼平线。'),
  'image.character-sheet':brief('交付角色造型一致的多视图。','锁定服装、体型和配饰方向，未知细节从简。','借排列与比例线，另用本次造型。','各视角能对应同一套衣服与同一个人。'),
  'image.change-face':brief('按人脸素材替换面部与发型，指定保留的部分沿用底图。','目标脸取自人物参考，动作和表情取自底图要求。','只借光线方向，不引入样例人物。','面部与颈部衔接自然，原遮挡未丢失。'),
  'image.face-fusion':brief('按指定特征合成单一面部。','逐图确认特征来源和允许变动的范围。','只借融合位置，按目标角度调整。','五官无双影，肤色与光向一致。'),
  'image.change-cloth':brief('让指定模特穿上参考款式。','人物和服装分别按图号确定，不混用邻款花纹。','借展示姿态时仍保留指定人物的身体关系。','检查肩缝、门襟、袖口和手部遮挡。'),
  'image.product-use':brief('展示一次可辨认的使用动作。','核实接触点和用法，未证明的效果不作画面结论。','用本品真实结构重排操作与视角。','手势、受力方向和反馈匹配实际结构。'),
  'image.white-background':brief('交付轮廓完整的商品白底图。','保留原图标识和透明部件，不补标签。','取留白比例，不移植道具和广告字。','边缘干净，细带与孔洞保留，主体未裁切。'),
  'image.clothing-redesign':brief('只改指定服装设计部位。','区分现有版型和拟改区域，面料信息须有依据。','参考局部设计语言，不复制整套图案。','检查接缝、褶皱和未改区域的连续性。'),
  'image.background-change':brief('替换场景并保留前景主体。','确认主体边界、地面和透视来源。','借环境氛围，重算本图落影与反射。','脚底接地，细发和透明边缘无旧景残留。'),
  'image.portrait-realism':brief('还原自然的人像细节。','保持身份、年龄和表情，不添加新特征。','只借照明质感，保留本人五官。','肤质有层次，眼睛高光与光源一致。'),
  'image.image-refine':brief('修整指定瑕疵并保留原件。','不可读的文字和刻度仍按原状处理。','只取修饰强度，按本图处理局部。','放大比较修复范围外的纹理和包装标识。'),
  'image.script-storyboard':brief('把脚本转成顺序明确的分镜格。','以已确认的剧情、格数和人物造型为准。','借分格方式，重画本稿的动作和道具。','每格一个时刻，相邻视线和动作能接续。'),
  'image.storyboard-replace':brief('只替换分镜中点名的对象。','逐格确定原对象和替换图的对应关系。','沿用镜头顺序与景别，重新匹配目标透视。','逐格核对占比、边界和未改人物。'),
  'image.video-first-frame':brief('为后续动作准备起始画面。','起始状态来自脚本，结尾状态不得提前出现。','借构图，按本次运动方向预留空间。','画面只有一个时间点，主体朝向与下镜一致。'),
  'image.product-consistency':brief('在不同场景中保持同一款商品。','按图锁定标识、结构、颜色与附件。','只换指定场景和光位，产品不随示例变化。','跨图比对轮廓和关键标记，不增减部件。'),
  'agent.chat':brief('把本轮需求变成可接着修改的答复或草案。','依据最新确认和更正，资料不足时不替用户作决定。','取用户想保留的表达方式，改用当前业务事实。','先满足本轮要求，只追问阻碍继续的一件事。'),
  'agent.video-dub':brief('交付可按段配音的译稿。','原文与时码来自提供的字幕，不推测未听到的话。','参考语速和停顿，不借示例的品牌和台词。','逐段试读，起止时间、段号和术语与原文对应。'),
  'agent.voice-localize':brief('让目标地区的听众自然理解原意。','称谓、专名和币种依原文，音色不能证明身份。','借语气和停顿，按目标语重写惯用表达。','核对同一说话人的称谓和相邻段落语气。'),
  'agent.speech-correction':brief('仅修正用户指出的口误。','按原句、出现位置与正确读法定位。','借纠错格式，不套用他人的替换词。','同词多次出现时只改命中的一次，其他句子不动。'),
  'agent.subtitle-translate':brief('交付逐段对应的目标语字幕。','保留原文数值、否定关系、单位与专名。','借目标语的断句习惯，保持原段含义。','逐段检查顺序、时码、换行和可读时长。'),
  'agent.titles':brief('根据正文提供适合指定渠道的标题。','标题中的结果、数字和矛盾必须能回到正文。','借提问或揭晓次序，换成本稿真实信息。','逐条查重，核对数量与首段能否兑现标题。'),
  'agent.douyin-stream':brief('定位最值得先改的一处运营问题。','分开统计窗口、样本与流量来源，互动不能推定转化。','同类内容找对照，只迁移可验证的动作。','提出一个可观察的改动及复验指标，缺数据标明假设。'),
  'agent.site-design':brief('围绕一个核心操作设计页面。','分清已实现功能、演示状态与待接入服务。','取层级与操作顺序，重写本业务的内容和反馈。','检查主要入口、空态、错误和键盘返回路径。'),
  'agent.sheet-analysis':brief('让使用者能按原表复算结论。','标明粒度、币种、缺失值和分母来源。','只借分析思路，列名和口径回到本表。','抽一行手算并比对汇总，空分母不填零。'),
  'prompt-assist.analyze':brief('整理可用于创作的商品事实。','逐图保留原文、款号、数值和单位，疑点待核。','借信息分类方法，不迁移其他商品参数。','每条卖点有出处，主款与对照款没有混用。'),
  'prompt-assist.script':brief('把需求和已确认的卖点写成可拍脚本。','分开直播原话和已证实的承诺，不补优惠。','借顾虑和解答关系，另写本品操作与反馈。','动作有时间完成，口播与镜头一一对应。'),
  'prompt-assist.breakdown':brief('按证据还原原片的信息变化。','区分抽样帧、核对过的台词与分析判断。','提取节奏和转折原因，保留原片事实边界。','每个结论能追溯到时段，缺失部分标明未知。'),
  'prompt-assist.remix-script':brief('把原片讲法改成适合新商品的原创稿。','新卖点只来自目标资料，原片不能证明新商品。','借注意力转移的原因，以新行业动作重写开场与兑现。','逐镜排查旧品牌和台词，多稿的选择与证明动作有区别。'),
  'detail-set.analyze':brief('按购买疑问规划每一屏。','分清主款、可选规格与示意版面。','借信息次序，改用本品可证实的内容。','每屏回答一个问题，跨屏参数与单位一致。'),
  'detail-set.generate':brief('绘制确认过的单屏详情图。','只用本款外观和本屏核准文案。','借版面层次，保留套图的商品与配色。','对照本屏文字、留白和相邻屏，不拼入他屏信息。'),
  'video.generate':brief('按已确认的镜头制作本段。','服从本段时码与素材编号。','仅借指定节奏，不增写场景。','核对首尾姿态、声轨和动作衔接。'),
  'depth-video-clone.generate':brief('按原片节奏替换指定主体。','按编号区分原片、替换对象和声音。','借原片动作，不继承原品牌和台词。','逐段核对替换身份、动作时点与声音职责。'),
};

const custom=brief('按自定义卡片的业务要求安排可拍动作。','只采用当前卡片与商家确认的事实。','有案例时沿用指定关系，用本次素材重写。','核对卡片要求、动作连续性和交付格式。');
export function roleGuidance(key:string):RoleGuidance{
  const focus=directorRoleFocus(key);
  if(focus&&Object.hasOwn(focusEvidence,key))return {...focus,evidence:focusEvidence[key]};
  if(Object.hasOwn(guides,key))return guides[key];
  if(key.startsWith('director.'))return custom;
  throw Error('未配置入口创作要求 '+key);
}

export function builtinRolePrompt(key:string,method:string){
  const fields={...roleGuidance(key),method};
  return roleFields.map(([field,label])=>label+'。'+fields[field]).join('\n');
}
