import { petFlowTemplate, restrictFlow, type TrackFlow } from "./square-track-flow";
import { BIP_CATEGORY, BIP_STEPS, TASK_CATEGORIES } from "./business-ip/catalog";

// Customer navigation only. The caller supplies the already-authorized cards and published
// previews. Never use a square tab or a collection as a membership grant.
const card = (id: string, keywords: string, aliases = "") => ({ id, keywords, aliases });
const cards = {
  position: card(BIP_STEPS[0].id, "确定账号方向"), // 商业IP定位
  profile: card(BIP_STEPS[1].id, "账号主页包装"), // 账号主页包装
  benchmark: card(BIP_STEPS[2].id, "研究对标账号的内容"), // 对标账号拆解
  plan: card(BIP_STEPS[3].id, "规划两周选题", "选题 排期 栏目"), // 内容选题策划
  script: card(BIP_STEPS[4].id, "把选题写成口播"), // 短视频文案成稿
  reply: card(BIP_STEPS[5].id, "回复顾客私信"), // 咨询回复与跟进
  review: card(BIP_STEPS[6].id, "查流失环节"), // 运营数据复盘
  energy: card("agent-1786843330392-emdjv2", "快节奏分镜", "生图 视频提示词 分镜"), // 3D故事导演｜高能版
  cinema: card("agent-1786633444187-594spj", "连续叙事", "生图 视频提示词 分镜"), // 3D故事导演｜电影叙事
  comedy: card("agent-1793171231055-r9qzu6", "喜剧反转", "生图 视频提示词 分镜 搞笑"), // 爆梗分镜导演
  flat: card("agent-1785658026345-k6yy99", "二维动画", "生图 视频提示词 分镜 2D"), // 2D文案影像架构师 (升级)
  depth: card("agent-1785688061259-4xww99", "三维动画", "生图 视频提示词 分镜 3D"), // 3D文案影像架构师 (升级)
  original: card("agent-1793173660476-ci8pl8", "原版微调测试", "生图 视频提示词 分镜"), // 3D故事导演｜原版微调测试版
  rewrite: card("agent-1781753171961-mlipi7", "换个角度重写", "改写 改稿 二创"), // 爆款文案重构师V3.3
  structure: card("agent-1781376474670-84op7u", "借结构，换行业案例", "二创 改稿"), // 跨赛道文案改写 A版
  idea: card("agent-1784431659001-8h40vr", "提炼观点，用新素材写", "二创 改稿"), // 跨赛道文案改写 B版
  petSales: card("agent-1780839293491-ggk5ys", "宠物带货改稿", "宠物 带货文案 猫 狗"), // 爆单文案重构师
  check: card("agent-1780929078162-olr3no", "检查逻辑和语感"), // 文案质检专家
  seo: card("agent-1780923067268-063x5v", "完整文案 → 标题与封面文案", "SEO 关键词 搜索词 标题 封面"), // SEO标题封面制作
  hook: card("agent-1781459095746-3r59sc", "优化开头三秒", "前三秒 钩子"), // 抖音爆点钩子专家 v4.0
  soft: card("agent-1787079708064-40po66", "自然植入产品"), // 软植入带货编导
  paid: card("agent-1787079708453-3k46xq", "千川投放", "带货 投流"), // 千川投流文案师
  outline: card("agent-1787161738630-t7qtxj", "分层讲观点"), // 总分总文案师
  debate: card("agent-1787161739033-vdpg7f", "从分歧切入"), // 观点冲突文案师
  twist: card("agent-1787161739326-1vu8l4", "故事有反转"), // 故事反转文案师
  empathy: card("agent-1787161739634-db5opi", "用场景引共鸣"), // 场景共鸣文案师
  list: card("agent-1787161739944-9tpsus", "整理干货清单"), // 清单干货文案师
  plot: card("agent-aiweb-e1bef1a338d7", "搭建故事框架"), // 故事脚本架构
  food: card("agent-1787153460050-6nbk0a", "餐饮门店", "饭店 餐厅"), // 餐饮门店爆款编导
  building: card("agent-1787153460725-uvpg57", "装修选材与施工", "建材 装修 工地"), // 建材装修获客编导
  teach: card("agent-aiweb-dc515d975daa", "想讲清一个知识点"), // 知识爆款铸造
  fashion: card("agent-1787153460424-bolgy6", "服装穿搭", "服饰 试穿"), // 服装门店种草编导
  retail: card("agent-1787153461118-iomt7t", "社区零售"), // 小店零售引流编导
  beauty: card("agent-1787153461391-mvf2t9", "美业预约", "美容 美发"), // 美业门店获客编导
  car: card("agent-1787153461664-okmn6z", "汽车维修保养", "汽修 汽车"), // 汽车门店获客编导
  home: card("agent-1787153461938-u3qwii", "家政与维修", "保洁"), // 家政维修接单编导
  school: card("agent-1787153462225-md7pdv", "教培亲子", "教育 培训 招生"), // 教培亲子招生编导
  hotel: card("agent-1787153462517-rw8z92", "酒店民宿", "民宿 酒店"), // 酒店民宿获客编导
  petStore: card("agent-1787153462804-ph8kxr", "宠物洗护与寄养", "宠物 猫 狗 洗护 寄养"), // 宠物门店获客编导
  petTopics: card("agent-1780772008253-ovbfuh", "猫狗日常选题", "宠物 选题 猫 狗"), // 宠物赛道口播策划助手
  expand: card("agent-1780939599011-hjfgxi", "从爆款延伸新题", "选题 裂变"), // 爆款裂变选题
  sales: card("agent-1781339687003-4xl879", "有产品，从头写稿"), // 带货营销助手
  motivation: card("agent-aiweb-ffdcb333b52a", "理解购买顾虑"), // 心理学用户洞察
  reach: card("agent-aiweb-6facd43bb0bb", "从大众话题切入", "选题 泛流量"), // 泛流量选题师
  convert: card("agent-aiweb-bd647c4a4adf", "写成交口播", "带货文案 成交"), // 三维成交引擎
  start: card("agent-aiweb-acc625791107", "门店账号起步", "门店 实体店"), // 实体号起盘师
  store: card("agent-aiweb-780dd9d21bb2", "通用到店文案"), // 门店获客引擎
  brand: card("agent-aiweb-1a6d2786c028", "AI 产品定位", "AI产品定位"), // AI品牌铸造
  audience: card("agent-1781436844473-9zws4v", "确定目标客群"), // 人群画像洞察
  roof: card("agent-1782871432953-wx87x4", "陶瓷瓦与屋顶", "建材 装修 陶瓷瓦 屋顶 自建房 盖瓦"), // 盖瓦小玲子智能体
  strength: card("agent-1787158019361-luhpqn", "盘点个人优势"), // 个人优势盘点助手
  proof: card("agent-1787079707691-c5d7nr", "先整理卖点和证据"), // 卖点证据提炼师
  difference: card("agent-1787158019786-j1eah4", "找出账号差异"), // 对标账号差异分析
  trust: card("agent-1787158020426-97mzw2", "整理信任素材"), // 专业信任素材助手
  event: card("agent-1787160182838-dtffew", "设计活动方案"), // 营销活动方案助手
  monetize: card("agent-1787158020744-6hgopa", "设计产品与变现"), // 产品与变现设计助手
  trial: card("agent-1787158021072-bwsuu5", "验证账号定位"), // 账号定位试跑助手
  follow: card("agent-1787160183517-6ofqqk", "整个团队怎么跟进"), // 客户跟进流程助手
  compare: card("agent-1787160183824-6gb7lr", "对比营销方案"), // 营销方案对比助手
};
type Ref = keyof typeof cards;

export const TOPICS = "square:topics";
export const COPY = "task:文案创作";
export const DIRECTORS = "task:影像编导";
export const SEO = "square:seo";
export const SALES = "square:sales";
export const GROWTH = "task:获客转化";
export const INDUSTRIES = "square:industry";
export const PET = "square:pet";
// First-run assignments only. Once a layout is saved its destinations and order win.
const defaults = (key: string, label: string, ...refs: Ref[]) => ({key, label, ids: refs.map(r => cards[r].id)});
const tabs = [
  defaults(BIP_CATEGORY, "商业定位", "position", "profile", "benchmark", "plan", "script", "reply", "review"),
  defaults(TOPICS, "选题策划", "expand", "reach", "petTopics"),
  defaults(COPY, "文案创作", "teach", "plot", "rewrite", "structure", "idea", "hook", "check", "outline", "debate", "twist", "empathy", "list"),
  defaults(DIRECTORS, "影像编导", "energy", "cinema", "comedy", "flat", "depth", "original"),
  defaults(SEO, "标题封面 SEO", "seo"),
  defaults(SALES, "带货文案", "sales", "soft", "convert", "petSales", "paid", "proof"),
  defaults(GROWTH, "运营转化", "follow", "event", "compare", "strength", "audience", "motivation", "difference", "trust", "monetize", "trial"),
  defaults(INDUSTRIES, "行业专区", "petStore", "building", "roof", "food", "fashion", "retail", "beauty", "car", "home", "school", "hotel", "brand", "start", "store"),
];
export const isBusinessTab = (key: string) => tabs.some(tab => tab.key === key);
const legacy = new Set<string>([BIP_CATEGORY, ...TASK_CATEGORIES.map(c => c.key)]);
const byId = new Map(Object.entries(cards).map(([ref, c]) => [c.id, ref as Ref]));
const primary = new Map(tabs.flatMap(t => t.ids.map(id => [id, t.key] as const)));
const order = new Map([...primary.keys()].map((id, i) => [id, i]));
export type SquareEntry = { id: string; categoryKey: string };
export type SquareSection = { key: string; label: string; ids: string[] };
export type SquareTab = { key: string; label: string; sections: SquareSection[]; flow?: TrackFlow };

// Seed existing pet tracks once on read. Saving a custom guide, switching it off,
// or renaming the track keeps the explicit configuration, including an empty guide.
export function petTrackFlow(ids: string[]) {
  const refs = (pick: Ref[]) => pick.map(ref => cards[ref].id).filter(id => ids.includes(id));
  return petFlowTemplate(refs(["rewrite", "petSales"]), refs(["energy", "cinema", "original", "comedy", "flat", "depth"]));
}

export function reconcileTrackFlow(tab: SquareTab) {
  const ids = tab.sections.flatMap(s => s.ids);
  if (tab.flow) tab.flow = restrictFlow(tab.flow, new Set(ids));
  else if (tab.key === PET || /^(宠物赛道专区|宠物赛道|宠物专区)$/.test(tab.label.trim())) tab.flow = petTrackFlow(ids);
}
export const sectionKey = (tab: string, section: string) => tab + "::" + section;

export type SquareLayout = { tabs: SquareTab[]; tracks: SquareTab[]; order: string[] };
export const standardSquareKeys = tabs.map(t => t.key);
export const isBusinessEntry = (key: string) => legacy.has(key);
export function squareCardName(id: string, name: string) {
  if (id === cards.brand.id && name === "AI品牌铸造") return "AI 产品定位";
  if (id === cards.start.id && name === "实体号起盘师") return "门店账号起步";
  return name;
}

function singleTab(key:string, label:string, ids:string[], section="main"):SquareTab {
  return {key,label,sections:[{key:section,label,ids}]};
}
export function initialSquareLayout(entries: SquareEntry[]): SquareLayout {
  const eligible = entries.filter(e => legacy.has(e.categoryKey));
  const ids = [...new Set(eligible.map(e => e.id))].sort((a,b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  const fallback = new Map(eligible.map(e => [e.id, e.categoryKey]));
  return {
    tabs: tabs.map(t => singleTab(t.key,t.label,ids.filter(id => (primary.get(id) ?? fallback.get(id)) === t.key))),
    tracks: [], order: ids,
  };
}

// Read the old nested layout without mutating the saved revision. Preserve manual
// placements, names and ordering. The next explicit save stores the flat layout.
export function singleLevelSquareLayout(layout:SquareLayout):SquareLayout {
  const positions = new Map<string, string[]>();
  const ip = layout.tabs.find(t=>t.key===BIP_CATEGORY);
  const tools = new Set(ip?.sections.find(s=>s.key==="special")?.ids);
  const keys = new Set(layout.tabs.map(t=>t.key));
  const idsIn = (t:SquareTab) => [...new Set(t.sections.flatMap(s=>s.ids))];
  for(const t of layout.tabs)for(const id of idsIn(t)) {
    const refs=positions.get(id)??[];
    refs.push(t.key);
    positions.set(id,refs);
  }
  const owner = new Map<string,string>();
  for(const [id,refs] of positions){
    const preferred=primary.get(id);
    const custom=refs.find(key=>!isBusinessTab(key));
    // Only move the old supplemental tools out of the former built-in group.
    // Never repopulate deleted tabs or reverse a later manual assignment.
    const other=tools.has(id)?refs.find(key=>key!==BIP_CATEGORY):undefined;
    const relocated=tools.has(id)&&preferred&&preferred!==BIP_CATEGORY&&keys.has(preferred)?preferred:undefined;
    owner.set(id,custom??other??relocated??(preferred&&refs.includes(preferred)?preferred:refs[0]));
  }
  const flatten=(t:SquareTab,track:boolean)=>{
    const ids=idsIn(t).filter(id=>track||owner.get(id)===t.key);
    if(!track)for(const id of tools)if(owner.get(id)===t.key&&!ids.includes(id))ids.push(id);
    const label=!track&&t===ip&&t.label==="商业IP"&&t.sections.some(s=>s.key==="steps"||s.key==="special")?"商业定位":t.label;
    const result = singleTab(t.key,label,ids,t.sections.length===1?t.sections[0].key:"main");
    if (track) {
      if (t.flow) result.flow = t.flow;
      reconcileTrackFlow(result);
    }
    return result;
  };
  return {tabs:layout.tabs.map(t=>flatten(t,false)),tracks:layout.tracks.map(t=>flatten(t,true)),order:[...layout.order]};
}

// Independently intersect every placement with the current directory, including after a permission change.
export function projectSquareLayout(layout: SquareLayout, ids: Set<string>, keepEmpty = false): SquareLayout {
  const project = (list: SquareTab[]) => list.map(t => ({
    ...t, ...(t.flow ? { flow: restrictFlow(t.flow, new Set(t.sections.flatMap(s => s.ids).filter(id => ids.has(id)))) } : {}),
    sections: t.sections.map(s => ({ ...s, ids: s.ids.filter(id => ids.has(id)) }))
      .filter(s => keepEmpty || s.ids.length),
  })).filter(t => keepEmpty || t.sections.length);
  return {
    tabs: project(layout.tabs), tracks: project(layout.tracks),
    order: [...new Set([...layout.order.filter(id => ids.has(id)), ...ids])],
  };
}

export function buildSquareCatalog(entries: SquareEntry[], saved?: SquareLayout) {
  const eligible = entries.filter(e => legacy.has(e.categoryKey));
  const allowed = new Set(eligible.map(e => e.id));
  const visible = projectSquareLayout(saved ? singleLevelSquareLayout(saved) : initialSquareLayout(entries), allowed);
  const categories = visible.tabs;
  const tracks = visible.tracks;
  const main = new Map<string, string>();
  const positions = new Map(visible.order.map((id, i) => [id, i]));
  const labels = new Map<string, Set<string>>();
  for (const tab of [...categories, ...tracks]) {
    for (const section of tab.sections) for (const id of section.ids) {
      if (categories.includes(tab)) main.set(id, tab.key);
      const set = labels.get(id) ?? new Set<string>();
      set.add(tab.label).add(section.label);
      labels.set(id, set);
    }

  }
  for (const e of eligible) if (!main.has(e.id)) main.set(e.id, e.categoryKey);
  const routes = [...categories, ...tracks];
  function select(key: string, _searching: boolean) {
    const [base, part] = key.split("::");
    const tab = routes.find(t => t.key === base);
    if (!tab) return;
    const section = tab.sections.find(s => s.key === part) ?? tab.sections[0];
    const across = false;
    const ids = section.ids;
    const rank = new Map(ids.map((id, index) => [id, index]));
    return { tab, section, rank, across };
  }
  function cardName(id: string, name: string) {
    return main.has(id) ? squareCardName(id, name) : name;
  }
  function terms(id: string) {
    if (!main.has(id)) return "";
    const ref = byId.get(id);
    const c = ref && cards[ref];
    return [c?.keywords, c?.aliases, ...Array.from(labels.get(id) ?? [])].join(" ").toLowerCase();
  }
  function priority(id: string, q: string) {
    if (!main.has(id)) return Infinity;
    const first = q === "选题" ? TOPICS : q === "文案" ? COPY : undefined;
    return (first && main.get(id) !== first ? positions.size : 0) + (positions.get(id) ?? positions.size);
  }
  return { categories, tracks, main, select, cardName, terms, priority };
}
export type SquareCatalog = ReturnType<typeof buildSquareCatalog>;
export type SquareSelection = ReturnType<SquareCatalog["select"]>;
