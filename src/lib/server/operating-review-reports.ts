import { reviewPageSize, type ServiceNotice, type ReviewEvent, type ReviewMetric, type ReviewReport, type ReviewRow, type ReviewSection } from "@/lib/operating-review";
import { shanghaiToday } from "@/lib/operating-dashboard";

export interface ReviewInput {
  start: string; end: string; source: string; section: string; filter: string; group: string; page: number;
  side: string; operation: string; version: string; signature: string; q: string; finance: boolean;
}
type Stamp = string | null;
type Base = {id: string; stamp: string; state: string; kind: string; trace?: string};
export type Order = Base & {link: string; amount: number; created: string; provider: boolean; credited: boolean; confirmed: Stamp; booked: Stamp; refund: string; refundAt: Stamp; returned: Stamp; refundOk: boolean};
export type Job = Base & {model: string; channel: string; end: Stamp; sent: Stamp; ack: Stamp; saved: string; timeout: boolean;
  charged: number | null; chargedAt: Stamp; refunded: number|null; refundAt: Stamp; billing: string; wallet: string; quote: number|null; profit: number|null};
export type Card = Base & {batch: string; assigned: Stamp; expires: Stamp; used: Stamp; cash: number; points: number; legacy: boolean; admin: boolean; redeemed: boolean; unlinked: boolean; valid: boolean; ok: boolean};
export type Member = Base & {day: string; trial: Stamp; first: Stamp; formal: Stamp; d1: boolean|null; d7: boolean|null};
export type Fault = Base & {trace: string; side: string; page: string; operation: string; source: string; phase: string; duration: number|null; http: number;
  code: string; signature: string; version: string; build: string; recorded: string; task: string; request: string; fixed: Stamp; release: string; delivery: string; billing: string};
const time = (v: Stamp) => v ? new Date(Date.parse(v)+28800000).toISOString().slice(0,19).replace("T"," ") : "—";
const cash = (n: number) => "¥" + n.toFixed(2);
const exact = (n: number) => Number(n.toFixed(6)).toString();
const ratio = (n: number,d: number) => d ? (100*n/d).toFixed(1)+"%" : "样本不足";
const sum = <T,>(items: T[], read: (v:T)=>number) => items.reduce((s,v)=>s+read(v),0);
const groupBy = <T,>(items:T[], key:(v:T)=>string) => {
  const groups = new Map<string,T[]>();
  for (const row of items) {const k=key(row); const arr=groups.get(k); if (arr) arr.push(row); else groups.set(k,[row]);}
  return [...groups.entries()];
};
const status:Record<string,string> = {
  unsettled:"待核到账",refund:"退款待核实",settled:"已到账",returned:"已退",pending:"待确认",membership:"会员激活卡",recharge:"钱包充值卡",
  cash:"现金",credits:"积分",delivered:"已交付",failed:"交付失败",unknown:"待核实",running:"执行中",check:"待核实",
  partial:"部分退款",charged:"已扣费",available:"可用",assigned:"已发未兑",expired:"已过期",used:"已兑",
  open:"待处理",fixed:"已标记修复",recur:"复发",browser:"浏览器",server:"服务端",database:"数据库",worker:"后台任务",
  "auth.permission":"鉴权","database.read":"读取记录","upstream.wait":"渠道处理","response.settlement":"结算",
  "response.terminal":"返回结果",transport_error:"未收到响应",response:"请求响应",render:"页面渲染",
  failed_unknown:"结果未知",save_failed:"保存失败",reconciliation_required:"需要对账",
};
const label = (s:string) => status[s] || s || "待核实";
const elapsed = (stamp:string) => {
  const m = Math.max(0,Math.floor((Date.now()-Date.parse(stamp))/60000));
  return m<60 ? m+" 分钟" : m<1440 ? Math.floor(m/60)+" 小时" : Math.floor(m/1440)+" 天";
};
const metric = (section: ReviewSection,id:string,label:string,n:number,detail?:string):ReviewMetric => ({
  section,id,label,value:String(n),detail,attention:n>0&&["unsettled","refund","charged","timeout","open","recur","check"].includes(id),
});
function history(...facts: [Stamp,string][]):ReviewEvent[] {
  return facts.flatMap(([at,text])=>at?[{at,text}]:[]).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
}
function page(input:ReviewInput,metrics:ReviewMetric[],headers:string[],rows:ReviewRow[],hint:string): ReviewReport {
  const total=rows.length;
  const index=Math.min(input.page,Math.max(0,Math.ceil(total/reviewPageSize)-1));
  return {at:new Date().toISOString(),metrics,headers,rows:rows.slice(index*reviewPageSize,(index+1)*reviewPageSize),total,page:index,hint};
}
const warn = "结果未知时只查原单，核实前请勿重新提交、补发或退款。";
function orderRow(o:Order):ReviewRow {
  const member=o.kind==="membership";
  const credited=member?"套餐及赠额":"钱包与唯一账本";
  const events=history([o.created,"原单创建"],[o.state==="unsettled"&&!o.confirmed&&o.stamp!==o.created?o.stamp:null,"本地订单标记已付，渠道待核实"],[o.confirmed,o.provider?"渠道收款凭证相符":"渠道回执待核实"],
    [o.booked,credited+(o.credited?"已核对":"待核实")],[o.refundAt,"发起退款"],[o.returned,o.refundOk?"退款与账本已核对":"收到退款记录，待核实"]);
  return {id:o.id,lookup:o.id,cells:[o.id,member?"会员购买":label(o.kind),cash(o.amount),label(o.state),elapsed(o.stamp)],
    note:(member?"会员购买":label(o.kind)+"充值")+" "+cash(o.amount)+" · "+(o.provider?"渠道已确认":"渠道凭证不完整")+" · "+credited+(o.credited?"已核对":"待核实")+"。"+(o.state==="refund"?"退款回执或扣账待核实。":"")+warn,events};
}
export function ordersReport(input:ReviewInput,orders:Order[]) {
  const metrics=["unsettled","refund"].map((k,i)=>{
    const a=orders.filter(o=>o.state===k);
    const longest=a.map(o=>o.stamp).sort()[0];
    return metric("orders",k,i?"退款待核实":"已付款待到账",a.length,cash(sum(a,o=>o.amount))+(longest?" · 最久 "+elapsed(longest):""));
  });
  return page(input,metrics,["脱敏原单","类型","涉及金额","进度","等待"],orders.filter(o=>!input.filter||o.state===input.filter).map(orderRow),
    "本地标记已付不代表渠道确认收款。实时核对渠道回执、同一账户的钱包操作及唯一分录。会员购买另查套餐。历史凭证缺失也会列入待核实。");
}
function jobRow(j:Job,finance:boolean,models:boolean):ReviewRow {
  const unit=j.wallet==="credits"?" 积分":" 元";
  const amount=j.charged!=null ? exact(j.charged)+unit : "";
  const events=history([j.stamp,"已记录请求"],[j.sent,"已发往渠道"],[j.ack,"渠道已受理"],
    [finance?j.chargedAt:null,amount?"账本扣费 "+amount:"扣费凭证待核实"],
    [finance?j.refundAt:null,"已退 "+exact(j.refunded||0)+unit],
    [j.end,(j.saved==="saved"?"有保存记录 · ":j.saved==="provider"?"有结果地址 · ":"")+label(j.state)]);
  return {id:j.id,lookup:j.id,cells:[j.id,models?(j.model||"型号未记录"):j.kind,label(j.state),...(finance?[label(j.billing)+(amount?" · "+amount:"")]:[]),
    models?(j.end?Math.max(0,(Date.parse(j.end)-Date.parse(j.stamp))/1000).toFixed(1)+" 秒":"—"):elapsed(j.stamp)],
    events,note:[j.kind,(j.saved==="saved"?"已保存":j.saved==="provider"?"仅有结果地址":"保存待核实"),j.timeout?"超过 30 分钟未结":"",j.state==="delivered"?"":warn].filter(Boolean).join(" · ")};
}
const charged = (j:Job)=>["charged","partial"].includes(j.billing);
export function jobBuckets(jobs:Job[],finance:boolean) {
  const queue=jobs.filter(j=>j.state!=="cancelled" && j.state!=="delivered");
  const sets: Record<string,Job[]>={
    timeout:queue.filter(j=>j.timeout && j.billing!=="returned"),
    ...(finance?{charged:queue.filter(charged),returned:queue.filter(j=>j.billing==="returned"),check:queue.filter(j=>j.billing==="check")}:{})
  };
  return { queue, sets };
}
export function jobsReport(input:ReviewInput,jobs:Job[]) {
  const finance=input.finance;
  const {queue,sets}=jobBuckets(jobs,finance);
  const metrics=Object.entries(sets).map(([k,a])=>metric("jobs",k,({charged:"扣费未交付",timeout:"超时未结",returned:"未交付已退款",check:"扣账待核实"} as Record<string,string>)[k],a.length,
    k==="timeout"?"执行中或未知满 30 分钟":k==="charged"?"含部分退款，排除全退":undefined));
  const included=new Set(Object.values(sets).flat());
  const rows=input.filter?sets[input.filter]||[]:queue.filter(j=>included.has(j));
  return page(input,metrics,["任务编号","业务","进度",...(finance?["钱包"]:[]),"距提交"],rows.map(j=>jobRow(j,finance,false)),
    "实时按任务去重，排除正常取消。超时与扣费可重叠。未知结果先核原单，禁止自动重发。");
}

const cardRow=(c:Card):ReviewRow=>({id:c.id,lookup:c.id,cells:[c.id,label(c.kind),label(c.state)+(c.admin?" · 管理员自兑":""),
  cash(c.cash)+" · "+exact(c.points)+" 积分",time(c.used||c.expires)],
  events:history([c.stamp,"签发"],[c.assigned,"发放"],[c.used,c.ok?"核销与入账相符":"核销待核实"]),
  note:[label(c.kind),cash(c.cash)+" · "+exact(c.points)+" 积分",c.legacy?"旧版凭证":"",c.unlinked?"原账号当前不可关联":"",c.batch,"兑换截止 "+time(c.expires),"卡面权益不计入实收"].filter(Boolean).join(" · ")});
export function cardBuckets(input:ReviewInput,all:Card[]) {
  const sets:Record<string,Card[]>={};
  for(const key of ["available","assigned","used","expired","check"]) sets[key]=all.filter(c=>c.state===key);
  sets.soon=all.filter(c=>["assigned","available"].includes(c.state)&&c.expires&&Date.parse(c.expires)<=Date.now()+7*86400000);
  sets.admin=all.filter(c=>c.admin&&c.redeemed);
  sets.missing=all.filter(c=>c.unlinked);
  const within=(t:Stamp)=>t&&shanghaiToday(Date.parse(t))>=input.start&&shanghaiToday(Date.parse(t))<=input.end;
  sets.period=all.filter(c=>within(c.stamp));
  sets.redeemed=all.filter(c=>within(c.used));
  return sets;
}
export function cardsReport(input:ReviewInput,all:Card[]) {
  const sets=cardBuckets(input,all);
  const metrics=Object.entries(sets).map(([k,a])=>{
    const picked=a.filter(c=>c.kind==="membership").length;
    return metric("cards",k,({soon:"7 天内到期",admin:"管理员自兑",missing:"原账号无法关联",period:"区间签发",redeemed:"区间核销"} as Record<string,string>)[k]||label(k),a.length,
      ["redeemed","period","admin"].includes(k)?cash(sum(a,c=>c.cash))+" · "+exact(sum(a,c=>c.points))+" 积分":"会员 "+picked+" · 钱包 "+(a.length-picked));
  });
  const subset=sets[input.filter]||all;
  const groups=groupBy(subset,c=>c.batch+" · "+label(c.kind));
  const detail=input.group?groups.find(([k])=>k===input.group)?.[1]||[]:subset;
  const rows:ReviewRow[]=groups.map(([k,a])=>{
    const issued=a.filter(c=>c.valid);
    const used=issued.filter(c=>c.redeemed);
    const denom=all.filter(c=>c.batch===a[0].batch&&c.kind===a[0].kind&&c.valid);
    const redeemed=denom.filter(c=>c.redeemed);
    return {id:k,group:k,cells:[k,String(a.length),redeemed.length+" / "+denom.length,ratio(redeemed.length,denom.length),
      cash(sum(used,c=>c.cash))+" · "+exact(sum(used,c=>c.points))+" 积分"]};
  });
  const showGroups=!input.group&&(!input.filter||input.filter==="period");
  return page(input,metrics,showGroups?["签发批次 · 类型","筛选卡数","批次核销 / 有效签发","核销率","所选已兑权益"]:["卡编号","类型","状态","卡面权益","核销或截止"],
    showGroups?rows:detail.map(cardRow),"库存为当前状态，区间按签发或核销日期筛选。批次核销率以当前来源下有效签发卡为分母，剔除无签发依据的旧库存。赠额与调账不计实收。"+(input.source==="all"?"":"仅纳入已关联该来源会员的卡。"));
}
function retained(a:Member[],k:"d1"|"d7") {
  const eligible=a.filter(m=>m[k]!=null);
  return ratio(eligible.filter(m=>m[k]).length,eligible.length)+" · "+eligible.length+" 人可观察";
}
function conversion(a: Member[]) {
  const trials=a.filter(m=>m.trial);
  return ratio(trials.filter(m=>m.formal&&m.trial&&Date.parse(m.formal)>=Date.parse(m.trial)).length,trials.length)+" · "+trials.length+" 人试用";
}
export function retentionReport(input:ReviewInput,members:Member[]) {
  const metrics=[metric("retention","","注册人数",members.length,"按北京时间分批"),metric("retention","first","已首次创作",members.filter(m=>m.first).length),
    ...(["trial","d1","d7"] as const).map((k,i)=>{ const [value,detail]=(k==="trial"?conversion(members):retained(members,k)).split(" · ");
      return {...metric("retention",k,["试用转正","次日留存","第七日留存"][i],0,detail),value}; })];
  const subset=members.filter(m=>!input.filter||(input.filter==="first"?m.first:input.filter==="trial"?m.trial:input.filter==="d1"?m.d1!=null:m.d7!=null));
  const show=(v:boolean|null)=>v==null?"未满观察期":v?"有活跃":"未见活跃";
  const rows=input.group||input.filter?subset.filter(m=>!input.group||m.day===input.group).map(m=>({id:m.id,
    cells:[m.id,time(m.stamp),time(m.first),time(m.trial),time(m.formal),show(m.d1),show(m.d7)]}))
    :groupBy(subset,m=>m.day).map(([day,a])=>({id:day,group:day,cells:[day,String(a.length),String(a.filter(m=>m.first).length),conversion(a),retained(a,"d1"),retained(a,"d7")]}));
  return page(input,metrics,input.group||input.filter?["批次内编号","注册","首次创作","首次试用","首次转正","次日","第七日"]:["注册日期","注册","首次创作","试用转正","次日留存","第七日留存"],
    rows,"按区间内注册人群观察至今。创作按首次提交，转正以有试用凭证的人为分母。留存按对应北京时间自然日活跃，只计已完整度过该日的人。点击留存率查看分母。");
}
export function modelsReport(input:ReviewInput,jobs:Job[]) {
  const terminal=jobs.filter(j=>["delivered","failed"].includes(j.state));
  const finished=terminal.filter(j=>j.end&&Date.parse(j.end)>=Date.parse(j.stamp));
  const groups=groupBy(jobs,j=>[j.kind,j.channel||"渠道未记录",j.model||"型号未记录"].join(" · ")).sort((a,b)=>b[1].length-a[1].length);
  const metrics=[metric("models","","请求样本",jobs.length),metric("models","terminal","终态样本",terminal.length),metric("models","latency","有完成耗时",finished.length)];
  const source=input.filter==="latency"?finished:input.filter==="terminal"?terminal:jobs;
  const active=new Set(source);
  const rows=groups.flatMap(([k,g])=>{
    const a=g.filter(j=>active.has(j));if(!a.length)return [];
    const times=a.filter(j=>j.end&&Date.parse(j.end)>=Date.parse(j.stamp)).map(j=>(Date.parse(j.end!)-Date.parse(j.stamp))/1000).sort((x,y)=>x-y);
    const n=a.filter(j=>["delivered","failed"].includes(j.state)).length;
    const ok=a.filter(j=>j.state==="delivered").length;
    const total=(key:"quote"|"profit")=>{ const known=a.filter(j=>j[key]!=null);return known.length?"¥"+exact(sum(known,j=>j[key]!))+" · "+known.length+" 笔":"待核算"; };
    return [{id:k,group:k,cells:[k,String(a.length),ok+" / "+n,ratio(ok,n),times.length?times[Math.ceil(times.length*.95)-1].toFixed(1)+" 秒 · "+times.length+" 笔":"样本不足",
      ...(input.finance?[total("quote"),total("profit")]:[])]}];
  });
  const detail=groups.find(([k])=>k===input.group)?.[1].filter(j=>active.has(j))||[];
  return page(input,metrics,input.group?["任务编号","型号","结果",...(input.finance?["钱包"]:[]),"耗时"]:["业务 · 渠道 · 型号","请求","成功 / 终态","成功率","P95 耗时",...(input.finance?["报价差合计","成交毛利合计"]:[])],
    input.group?detail.map(j=>({...jobRow(j,input.finance,true),note:jobRow(j,input.finance,true).note+(input.finance?" · 报价差 "+(j.quote!=null?"¥"+exact(j.quote):"待核算")+" · 成交毛利 "+(j.profit!=null?"¥"+exact(j.profit):"待核算"):"")})):rows,
    "按提交日期统计。终态为成功和明确失败，P95 取有效终态耗时由小到大第 95 百分位。仅用当次记录，毛利只计有成交价、实际成本及账本且未退款的交付。");
}

const unique=(values:(string|undefined)[])=>[...new Set(values.filter((v):v is string=>!!v))];
const versionOf=(f:Fault)=>(f.version||"未知版本")+" / "+(f.build||"未知构建");
const stateOf=(f:Fault)=>!f.fixed?"open":f.recorded>f.fixed?"recur":"fixed";
const sideOf=(f:Fault)=>f.side==="admin"?"管理端":"用户端";
// Curated descriptions only. Do not pass raw actions, request IDs or free text into the overview.
function impact(f: Fault): [string, string] {
  const family = f.operation.split(".")[0];
  const symptom = f.code === "FETCH_NETWORK_ERROR" || f.phase === "transport_error" ? "未收到响应" : "出现异常";
  if (f.operation.startsWith("admin.cami") || family === "cami")
    return ["卡密操作" + symptom, "先核对兑换记录和钱包流水，避免重复发放。"];
  switch (family) {
    case "auth": return ["登录验证" + symptom, "如仍无法登录，请核对登录记录和网络连接。"];
    case "payment": case "credits": case "cash":
      return ["支付或钱包操作" + symptom, "请先核对原订单和到账记录，避免重复支付。"];
    case "image": case "cover": case "video": case "voice": case "voice-studio": {
      const kind = family === "video" ? "视频" : family.startsWith("voice") ? "语音" : "图片";
      return [kind + "服务" + symptom, "先查作品和扣费记录，结果未确认前请勿重复生成。"];
    }
    case "chat": case "llm": case "conversations":
      return ["对话服务" + symptom, "请先查看对话是否已有回复，再核对扣费情况。"];
    case "extract": case "segmenter":
      return ["文案处理" + symptom, "请先查看提取或分段结果是否已保存。"];
    case "storage": case "media-history":
      return ["作品读取" + symptom, "请先刷新作品记录，暂时看不到作品时请勿重复生成。"];
    case "storyboard": case "storyboard-workbench":
      return ["分镜操作" + symptom, "请在分镜项目中核对作品是否已保存。"];
    default:
      return [f.side === "admin" ? "后台操作" + symptom : "页面操作" + symptom, "如问题再次出现，请记下故障号和操作时间。"];
  }
}

export function serviceNotices(events: Fault[], since?: number): ServiceNotice[] {
  const latest = new Map<string, ServiceNotice>();
  for (const event of events) {
    if (stateOf(event) === "fixed" || (since != null && Date.parse(event.stamp) < since)) continue;
    const [title, advice] = impact(event);
    const area = title.replace(/未收到响应$|出现异常$/, "");
    const previous = latest.get(area);
    if (!previous || Date.parse(previous.last) < Date.parse(event.stamp)) latest.set(area, { title, advice, last: event.stamp });
  }
  return [...latest.values()].sort((a,b) => Date.parse(b.last) - Date.parse(a.last));
}
function faultText(f:Fault) {
  return [sideOf(f),label(f.source),f.page,f.operation,label(f.phase),f.code,f.duration!=null?f.duration+" ms":"",f.delivery&&label(f.delivery),f.billing&&label(f.billing)].filter(Boolean).join(" · ");
}
export function faultReport(input:ReviewInput,all:Fault[]) {
  const filtered=all.filter(f=>(!input.side||sideOf(f)===input.side)&&(!input.operation||input.operation===f.operation)
    &&(!input.version||versionOf(f)===input.version)&&(!input.signature||f.signature===input.signature));
  const hour=Date.now()-3600000;
  const sets: Record<string,Fault[]>={open:filtered.filter(f=>stateOf(f)!=="fixed"),recur:filtered.filter(f=>stateOf(f)==="recur"),
    recent:filtered.filter(f=>Date.parse(f.recorded)>=hour),fixed:filtered.filter(f=>stateOf(f)==="fixed")};
  const metrics=Object.entries(sets).map(([k,a])=>{
    const n=unique(a.map(f=>f.trace)).length;
    return metric("faults",k,k==="recent"?"近一小时新增":label(k),n,a.length+" 条记录 · "+unique(a.map(f=>f.task)).length+" 个关联编号");
  });
  const hot=groupBy(filtered,f=>f.operation).map(([k,g])=>({k,n:unique(g.map(x=>x.trace)).length})).sort((a,b)=>b.n-a.n)[0];
  const names:Record<string,string>={"video.request":"视频请求","image.request":"图片请求","media-history.request":"媒体历史","admin.request":"后台请求","auth.request":"登录验证","chat.model_request":"对话请求","image.generation":"图片生成","video.generation":"视频生成","voice.request":"语音请求","payment.request":"支付请求"};
  if(hot) metrics.push(metric("faults","hot","高频操作",hot.n,names[hot.k]||hot.k));
  const selected=input.filter==="hot"?filtered.filter(f=>f.operation===hot?.k):sets[input.filter]||filtered;
  const grouped=groupBy(selected,f=>f.signature+"@"+versionOf(f));
  const rows: ReviewRow[]=input.group?groupBy(grouped.find(([k])=>k===input.group)?.[1]||[],f=>f.trace).map(([trace,g])=>({
    id:trace,lookup:trace,cells:[trace,label(stateOf(g[0])),g[0].code,String(g.length),time(g[0].stamp)],
    events:g.map(f=>({at:f.stamp,text:faultText(f)})).reverse(),note:warn
  })):grouped.map(([key,g])=>{
    const f=g[0];const recent=g.reduce((a,b)=>a.recorded>b.recorded?a:b);
    const n=unique(g.map(x=>x.trace)).length;
    const tasks=unique(g.filter(x=>x.operation.indexOf("payment.")!==0).map(x=>x.task)).length;
    return {id:key,group:key,signature:f.signature,seen:stateOf(recent)!=="fixed"?recent.recorded:undefined,
      cells:[sideOf(f)+" · "+f.operation+" · "+f.code,label(stateOf(recent))+(f.release?" · "+f.release:""),n+" / "+g.length+" / "+(tasks||"—"),
        versionOf(f),time(g[g.length-1].stamp)+" 至 "+time(f.stamp)]};
  });
  const result=page(input,metrics,input.group?["追踪号","状态","故障码","记录","最近一次"]:["来源 · 业务操作 · 故障码","状态 · 修复版","请求 / 记录 / 任务","源码版 / 构建","首次至最近"],rows,
    "请求按追踪号去重，明细按错误指纹与运行版本分组。不同组可能涉及同一请求。任务仅计已关联编号，无法据此推算人数。故障保留 90 天，历史缺失字段保持未知。");
  result.notices = serviceNotices(all);
  result.options={side:unique(all.map(sideOf)),operation:unique(all.map(f=>f.operation)).sort(),version:unique(all.map(versionOf)),signature:unique(all.map(f=>f.signature))};
  return result;
}
export function timelineReport(input:ReviewInput,faults:Fault[],jobs:Job[],orders:Order[],cards:Card[],receipts:Base[]) {
  const events=[...faults.map(f=>({at:f.stamp,text:faultText(f)+" · "+versionOf(f)+" · 追踪号 "+f.trace+(f.request?" · 故障号 "+f.request:"")})),
    ...receipts.map(r=>({at:r.stamp,text:"收到反馈 · "+r.id+" · "+label(r.state)}))];
  const business=[...jobs.map(j=>jobRow(j,input.finance,false)),...orders.map(orderRow),...cards.map(cardRow)];
  for(const row of business) for(const e of row.events||[]) events.push({at:e.at,text:row.id+" · "+e.text});
  events.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const last=events[events.length-1];
  // Stable ordering preserves the business sequence for events sharing a transaction timestamp.
  const milestone=business.flatMap(b=>b.events||[]).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).at(-1);
  const report=page(input,[],["北京时间","已记录的步骤"],events.map((e,i)=>({id:String(i),cells:[time(e.at),e.text]})),
    "精确编号跨日期查找。只显示有凭证的步骤，未出现的鉴权、渠道、扣费、保存或交付状态均待核实。"+warn);
  const latest=milestone?"最近业务凭证 · "+time(milestone.at)+" "+milestone.text:"业务结果待核实";
  const supplement=business.map(b=>b.note?.replace(warn,"")).filter(Boolean).join(" ");
  report.note=last?[latest,supplement].filter(Boolean).join("。"):"未找到可见记录，请核对编号、来源和查看权限。";
  return report;
}
