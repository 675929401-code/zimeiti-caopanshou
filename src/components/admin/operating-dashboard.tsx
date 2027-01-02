'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { OperatingCards } from './operating-review/cards';
import { CurrentModelSignals } from './current-model-signals';
import { Activity, Banknote, CalendarDays, CircleDollarSign, Clapperboard, LockKeyhole, RefreshCw, UserRoundPlus, UsersRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { offsetDashboardDate, shanghaiToday, validDashboardRange, type OperatingDashboard as Report } from '@/lib/operating-dashboard';
import { deliveryReasons, type DeliveryReport } from "@/lib/storyboard-delivery-health";
import styles from './operating-dashboard.module.css';

const count = (n: number) => n.toLocaleString('zh-CN');
const money = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const presets = ['今日','昨日','近 7 天','近 30 天'] as const;
function dateRange(label: typeof presets[number]) {
  const today = shanghaiToday();
  const end = label === '昨日' ? offsetDashboardDate(today,-1) : today;
  return { start: offsetDashboardDate(end,label === '近 7 天' ? -6 : label === '近 30 天' ? -29 : 0), end };
}
function Card({ title, value, unit, detail, icon: Icon, tone, daily }: {
  title: string; value: string; unit: string; detail: string; icon: LucideIcon; tone: 'jade' | 'blue' | 'amber' | 'purple'; daily?: number[];
}) {
  const hasTrend = daily && daily.length > 1;
  const trendMax = hasTrend ? Math.max(1, ...daily) : 1;
  const points = hasTrend ? daily.map((v, i) => (2 + i * 74 / (daily.length - 1)) + "," + (23 - v * 19 / trendMax)).join(" ") : "";
  return <article className={styles.card} data-tone={tone}>
    <div className={styles.cardTitle}><span className={styles.iconTile}><Icon size={16} aria-hidden="true"/></span><h2>{title}</h2></div>
    <div className={styles.metricRow}>
      <div className={styles.value}><span className={styles.metricNumber} key={value}>{value}</span><small>{unit}</small></div>
      {hasTrend && <svg className={styles.miniTrend} viewBox="0 0 78 26" aria-hidden="true"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></svg>}
    </div>
    <p>{detail}</p>
  </article>;
}
function managementScale(maximum: number, management: boolean) {
  return management ? Math.max(4, Math.ceil(maximum / 4) * 4) : Math.max(1, maximum);
}
type Trend = 'jobs'|'active'|'newMembers'|'paid';
const labels: Record<Trend,string> = { jobs:'创作次数', active:'活跃人数', newMembers:'新增会员', paid:'充值实收' };

function StoryboardDelivery({ token }: { token: string }) {
  const [report, setReport] = useState<DeliveryReport | null>();
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const read = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const result = await fetch("/api/admin/storyboard-delivery", {
          headers: { Authorization: "Bearer " + token }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        });
        const value = result.ok ? await result.json() : null;
        if (!controller.signal.aborted) setReport(value);
      } catch {
        if (!controller.signal.aborted) setReport(null);
      } finally { busy = false; }
    };
    void read();
    const timer = window.setInterval(read, 60_000);
    document.addEventListener("visibilitychange", read);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", read); };
  }, [token]);
  const state = report === undefined ? "读取中" : !report ? "未收到近期巡检结果，请检查媒体工作进程"
    : report.partial ? "巡检不完整，请检查媒体工作进程" : report.count ? `${report.count} 项需要处理`
    : report.images + report.videos === 0 ? "暂无近期任务" : "未发现异常";
  return <section className={styles.delivery} aria-label="分镜作品交付" data-alert={report === null || !!(report?.partial || report?.count)}>
    <div><strong>分镜作品交付</strong><span role="status">{state}</span>
      {report && <small>近 72 小时及更早未结视频 · 图片 {report.images} · 视频 {report.videos} · 本轮抽查 {report.checkedFiles} 份文件
        {report.recovered > 0 && ` · 已恢复 ${report.recovered} 项`} · {new Date(report.checkedAt).toLocaleTimeString("zh-CN")} 更新</small>}</div>
    {!!report?.issues.length && <details><summary>查看异常记录{report.count > report.issues.length ? "（前 20 项）" : ""}</summary>
      <ul>{report.issues.map(i => <li key={i.kind+i.id+i.reason}>{i.kind === "image" ? "图片" : "视频"} · {deliveryReasons[i.reason]} <code>{i.id}</code></li>)}</ul>
      <small>请按任务编号核对原记录。保存和费用确认期间请勿重提生成。</small>
    </details>}
  </section>;
}

export function OperatingDashboard({ token, openModelPool, deliveryAllowed, cardsAllowed, modelsAllowed, financeAllowed, unlocked, onUnlock, partnerScope, reportPage, portal=false }: {
  openModelPool?: () => void; deliveryAllowed?: boolean; cardsAllowed?: boolean; modelsAllowed?: boolean; partnerScope?: string; portal?: boolean; reportPage?: "overview" | "analysis" | "daily";
  token: string; financeAllowed: boolean; unlocked: boolean; onUnlock: () => void;
}) {
  const [source,setSource] = useState('all');
  const [range,setRange] = useState(() => dateRange('近 7 天'));
  const [draft,setDraft] = useState(range);
  const [custom,setCustom] = useState(false);
  const [invalid,setInvalid] = useState('');
  const [revision,refresh] = useState(0);
  const [trend,setTrend] = useState<Trend>('jobs');
  const [chartMode,setChartMode] = useState<'bars'|'line'>('bars');
  const [selectedDay,setSelectedDay] = useState<string | null>(null);
  const [result,setResult] = useState<{ key:string; data?:Report; error?:string } | null>(null);
  const withFinance = financeAllowed && unlocked;
  const key = [token,range.start,range.end,withFinance,revision,partnerScope,source].join('|');
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ ...range, finance: withFinance ? '1' : '0' });
    if (partnerScope === undefined) params.set("source",source);
    const endpoint = partnerScope === undefined ? '/api/admin/operating-dashboard?' : (portal ? '/api/partner' : '/api/admin/white-label/operations')+'?mode=dashboard&' + partnerScope + '&';
    fetch(endpoint + params,{ headers:token ? { Authorization:'Bearer ' + token } : {},cache:'no-store',signal:controller.signal })
      .then(async res => { const body = await res.json(); if (!res.ok) throw Error(body.error || '读取失败'); return body as Report; })
      .then(data => { if (!controller.signal.aborted) setResult({ key,data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key,error:'运营数据读取失败，请重新读取。' }); });
    return () => controller.abort();
  },[range,token,withFinance,key,partnerScope,portal,source]);
  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key && result.error;
  const apply = (dates:typeof range) => { setRange(dates);setDraft(dates);setSelectedDay(null);setInvalid(''); };
  const m = data?.members, t = data?.period;
  const f = withFinance ? t?.finance : null;
  const metric = trend === 'paid' && !f ? 'jobs' : trend;
  const series = (data?.days ?? []).map(day=>({ date:day.date,value:metric==='paid' ? day.finance?.paid ?? 0 : day[metric] }));
  const seriesMaximum = Math.max(0, ...series.map(d=>d.value));
  const peak = managementScale(seriesMaximum, partnerScope === undefined);
  const focus = series.find(d=>d.date===selectedDay) ?? series[series.length-1];
  const focusIndex = focus ? series.indexOf(focus) : -1;
  const difference = focusIndex > 0 ? focus.value - series[focusIndex - 1].value : null;
  const linePoints = series.map((day,index) =>
    ((index + .5) * 100 / series.length) + ',' + (100 - day.value / peak * 100)
  ).join(' ');
  const trendUnit = metric==='paid'?'元':metric==='jobs'?'次':'人';
  const format = (v:number) => metric==='paid'?money(v):count(v);
  const locked = !financeAllowed ? '当前账号没有财务查看权限' : unlocked ? '该区间的财务数据暂不可用' : '解锁财务数据后可查看';
  const amount = (value: number | undefined) => value == null ? '—' : '¥' + money(value);
  const completed = (t?.delivered ?? 0) + (t?.failed ?? 0);
  const deliveryRate = completed && t ? Math.round(t.delivered / completed * 100) + '%' : '—';
  const rangeText = range.start === range.end ? range.start : range.start + ' 至 ' + range.end;
  const management = partnerScope === undefined;
  return <section className={styles.dashboard} data-management={management || undefined} aria-label="运营仪表台" aria-busy={!data && !error}>
    <header className={styles.header}>
      <div><h1>{partnerScope===undefined ? '运营仪表台' : reportPage==='daily' ? '每日明细' : reportPage==='analysis' ? '创作与资金构成' : '运营概览'}</h1><p className={styles.range}><CalendarDays size={13} aria-hidden="true"/>{rangeText}<span>北京时间</span></p></div>
      <div className={styles.toolbar}>{partnerScope===undefined && <select className={styles.sourceSelect} aria-label="会员注册来源" value={source} onChange={e=>{setSource(e.target.value);setSelectedDay(null);}}><option value="all">全站 · 全部来源</option><option value="main">仅主站会员</option><option value="partner">仅贴牌会员</option></select>}<div className={styles.presets} role="group" aria-label="统计周期">{presets.map(label=>{
        const dates=dateRange(label);
        return <button key={label} type="button" aria-pressed={!custom && dates.start===range.start && dates.end===range.end}
          onClick={()=>{setCustom(false);apply(dates);}}>{label}</button>;
      })}<button type="button" aria-pressed={custom} onClick={()=>{setDraft(range);setInvalid('');setCustom(true);}}>自定义</button></div>
        {partnerScope===undefined&&financeAllowed&&<Link prefetch={false} className={styles.refresh} href="/integrations/feishu/operations">会员充值与成本毛利</Link>}
        <button type="button" className={styles.refresh} onClick={()=>refresh(v=>v+1)}><RefreshCw size={14}/>刷新</button>
      </div>
    </header>
    {custom && <form className={styles.custom} onSubmit={e=>{e.preventDefault();if (!validDashboardRange(draft.start,draft.end)) {setInvalid('请选择截至今天、最多 366 天的有效日期范围。');return;}apply({...draft});}}>
      <label>开始日期 <input type="date" required value={draft.start} max={shanghaiToday()} onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
      <label>结束日期 <input type="date" required value={draft.end} max={shanghaiToday()} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
      <button type="submit">应用日期</button>{invalid && <span role="alert">{invalid}</span>}</form>}
    {data && m && t && (!reportPage || reportPage==="overview") && <div className={styles.cards}>
        <Card title="会员总数" value={count(m.total)} unit="位学员" icon={UsersRound} tone="jade" detail={`正式 ${m.formal} · 试用 ${m.trial} · 未激活 ${m.inactive} · 已过期 ${m.expired}`}/>
        <Card title="新增会员" value={count(t.newMembers)} unit="人" icon={UserRoundPlus} tone="blue" daily={management ? data.days.map(day=>day.newMembers) : undefined} detail={`本期首次转正式 ${count(t.firstFormal)} 人`}/>
        <Card title="活跃会员" value={count(t.active)} unit="人" icon={Activity} tone="amber" daily={management ? data.days.map(day=>day.active) : undefined} detail={`区间去重 · 其中实际创作 ${count(t.creators)} 人`}/>
        <Card title="创作使用量" value={count(t.jobs)} unit="次" icon={Clapperboard} tone="purple" daily={management ? data.days.map(day=>day.jobs) : undefined} detail={`成功 ${count(t.delivered)} · 失败 ${count(t.failed)} · 进行中 ${count(t.running)}` + (t.cancelled?` · 取消 ${t.cancelled}`:'') + (t.unknown?` · 待核实 ${t.unknown}`:'')}/>
      </div>}
    {management && !portal && <OperatingCards key={[source,range.start,range.end,unlocked].join("|")} token={token} financeAllowed={financeAllowed}
      unlocked={unlocked} onUnlock={onUnlock} logs={!!deliveryAllowed} cards={cardsAllowed} models={modelsAllowed} range={range} source={source} revision={revision}/>}
    {deliveryAllowed && partnerScope === undefined && !portal && <StoryboardDelivery token={token} />}
    {error ? <p role="alert" className={styles.message}>{error} <button onClick={()=>refresh(v=>v+1)}>重试</button></p> : !data || !m || !t ? <div role="status" className={styles.message}>正在读取运营数据…{management && <div className={styles.loadingMetrics} aria-hidden="true"><span/><span/><span/><span/></div>}</div> : <>
      {(!reportPage || reportPage==="overview") && <>
      {management && <div className={styles.insights}>
        <div className={styles.signals}>
          <strong>区间转化</strong>
          <span>活跃会员创作率 {t.active ? (t.creators / t.active * 100).toFixed(1) + "%" : "—"}</span>
          <span>人均创作 {t.creators ? (t.jobs / t.creators).toFixed(1) + " 次" : "—"}</span>
          {f && <span>活跃会员充值率 {t.active ? (f.payers / t.active * 100).toFixed(1) + "%" : "—"}</span>}
          <span data-warning={t.unknown + t.failed > 0 || undefined}>失败 {count(t.failed)} · 待核实 {count(t.unknown)}</span>
          <small>按区间去重人数计算，人均创作仅计提交过创作的会员。</small>
        </div>
        {openModelPool && withFinance && f && <CurrentModelSignals key={revision} token={token} onOpen={openModelPool} />}
      </div>}
      <div className={styles.analysis}>
        <section className={styles.panel}><div className={styles.panelHead}>
          <h2>每日趋势</h2><div className={styles.chartTools}>
            {management && <div className={styles.presets} role="group" aria-label="趋势图形">
              <button type="button" aria-pressed={chartMode==='bars'} onClick={()=>setChartMode('bars')}>柱状</button>
              <button type="button" aria-pressed={chartMode==='line'} onClick={()=>setChartMode('line')}>折线</button>
            </div>}
            <select aria-label="趋势指标" value={metric} onChange={e=>setTrend(e.target.value as Trend)}>{(Object.keys(labels) as Trend[]).filter(k=>k!=='paid'||f).map(k=><option key={k} value={k}>{labels[k]}</option>)}</select>
          </div></div>
          <div className={styles.readout}><span>{focus?.date}</span><strong>{focus?format(focus.value):'—'} <small>{trendUnit}</small></strong>
            {management && difference !== null && <span className={styles.delta}>较前一日 {difference === 0 ? '持平' : (difference > 0 ? '+' : '−') + format(Math.abs(difference)) + trendUnit}</span>}
          </div>
          <div className={styles.plot}><div className={styles.ticks} aria-hidden="true">{(management ? [peak,peak * .75,peak * .5,peak * .25,0] : [peak,0]).map(value=><span key={value}>{format(value)}</span>)}</div>
            <div className={styles.chartScroll}><div role="group" className={styles.chart} data-mode={chartMode} style={{minWidth:series.length>45?series.length*10:undefined}} aria-label={labels[metric]+'逐日统计'}>
              {chartMode==='line' && series.length>1 && <svg className={styles.linePlot} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline points={linePoints} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
              </svg>}
              {series.map((d,index)=><button type="button" key={d.date} className={styles.column} data-admin-chart-point tabIndex={index===focusIndex?0:-1} aria-pressed={d.date===focus?.date} aria-label={d.date+' '+labels[metric]+' '+format(d.value)+trendUnit}
                onKeyDown={event=>{
                  const destinations: Partial<Record<string, number>> = { ArrowLeft: index-1, ArrowRight: index+1, Home: 0, End: series.length-1 };
                  const next = destinations[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  const buttons = event.currentTarget.parentElement?.querySelectorAll('button');
                  buttons?.[Math.max(0,Math.min(series.length-1,next))]?.focus();
                }}
                onFocus={()=>setSelectedDay(d.date)} onMouseEnter={()=>setSelectedDay(d.date)} onClick={()=>setSelectedDay(d.date)}>
                <i style={{height:(d.value/peak*100)+'%',minHeight:d.value>0?3:0}}/></button>)}
            </div></div></div>
          <div className={styles.axis}><span>{range.start}</span>{range.end!==range.start && <span>{range.end}</span>}</div>
          {management && series.length > 0 && seriesMaximum === 0 && <p className={styles.zeroNotice}>所选日期内，「{labels[metric]}」每日均为 0 {trendUnit}。</p>}
        </section>
        <section className={styles.finance}><div className={styles.panelHead}><h2><Banknote size={16} aria-hidden="true"/>充值概览</h2>
          {!f && financeAllowed && !unlocked && <button type="button" className={styles.unlock} onClick={onUnlock}><LockKeyhole size={13}/>解锁财务数据</button>}</div>
          <dl className={styles.amounts}><div><dt>充值实收</dt><dd>{amount(f?.paid)}</dd>{f && <p>{count(f.payers)} 人 · {count(f.payments)} 笔</p>}</div>
            <div><dt>净充值</dt><dd>{amount(f?.net)}</dd>{f && <p>已退 {amount(f.refund)} · {count(f.refunds)} 笔</p>}</div></dl>
          {f ? <div className={styles.lifetime}><span>累计充值实收</span><strong>{amount(data.lifetimePaid ?? undefined)}</strong></div> :
              <p className={styles.locked}>{locked}</p>}
        </section>
      </div>
      </>}
      {(!reportPage || reportPage==="analysis") && <div className={styles.support}>
        <section className={styles.panel}><div className={styles.panelHead}><h2>创作分布</h2><span title="成功交付数 ÷（成功交付数 + 失败数）">交付成功率 <b>{deliveryRate}</b></span></div>
          {data.categories.length && t.jobs>0 ? <div className={styles.ranks}>{data.categories.map(row=><div key={row.category}><div className={styles.rankLabel}><strong>{row.category}</strong><span>{count(row.creators)} 人 · {count(row.jobs)} 次 · {Math.round(row.jobs/t.jobs*100)}%</span></div><div className={styles.track}><i style={{width:(row.jobs/t.jobs*100)+'%'}}/></div></div>)}</div> : <p className={styles.empty}><Clapperboard size={18} aria-hidden="true"/>所选日期内暂无创作提交</p>}</section>
        <section className={styles.panel}><div className={styles.panelHead}><h2><CircleDollarSign size={15} aria-hidden="true"/>资金构成</h2>{f && <span>本期</span>}</div>
        {f ? <dl className={styles.breakdown}>
          {[['现金充值实收',amount(f.cashPaid)],['购买积分实收',amount(f.creditsPaid)],['平均每笔充值',f.payments?amount(f.paid/f.payments):'—'],['赠送积分',count(f.gift)+' 积分'],['后台现金调额',amount(f.manualCash)],['后台积分调额',count(f.manualCredits)+' 积分']].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl> :
          <p className={styles.empty}><LockKeyhole size={16} aria-hidden="true"/>{locked}</p>}</section>
      </div>}
      {(!reportPage || reportPage==="daily") && <section className={styles.panel}><div className={styles.panelHead}><h2>每日明细</h2><span>按日期倒序</span></div><div className={styles.tableScroll}>
        <table><thead><tr>{['日期','新增','首次转正','活跃','创作人数','提交','成功交付',...(f?['充值实收','已退金额','净充值']:[])].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{[...data.days].reverse().map(d=><tr key={d.date} data-selected={management && d.date === focus?.date || undefined}><th scope="row">{management ? <button type="button" aria-label={"在趋势中查看 " + d.date} onClick={()=>setSelectedDay(d.date)}>{d.date}</button> : d.date}</th>{[d.newMembers,d.firstFormal,d.active,d.creators,d.jobs,d.delivered].map((n,i)=><td key={i}>{count(n)}</td>)}{f && [d.finance?.paid,d.finance?.refund,d.finance?.net].map((n,i)=><td key={i}>{n==null?'—':'¥'+money(n)}</td>)}</tr>)}</tbody></table></div></section>}
      <details className={styles.definitions}><summary>统计口径与数据范围</summary>
        <p>会员总数取当前学员名单，排除管理员和已识别的测试账号。其他指标按所选日期（含首尾两天）统计。首次转正按最早的正式激活、套餐或兑换记录归日。{m.undatedFormal>0?`当前有 ${m.undatedFormal} 位正式会员缺少历史转正日期，未计入按日转正。`:''}</p>
        <p>有效行为含成功登录、发送对话、创建分镜或漫剧项目、提交创作及成功充值。活跃人数按学员在整个区间去重。创作覆盖有业务原单的对话、图片、视频、语音、文案提取与分段，按提交日统计当前交付状态。进度查询和重复回调不计次数。交付成功率按成功交付数除以成功和失败总数计算，进行中、待核实和取消单列。</p>
        <p>充值只统计学员成功支付的现金充值与积分订单，按支付日归集。旧成功订单缺少渠道实付字段时使用订单金额。退款按完成日冲减，允许净充值为负。累计实收为历史收款总额。线下学费、套餐和卡密赠额、后台调额均不计入充值实收。</p>
      </details>
    </>}
  </section>;
}
