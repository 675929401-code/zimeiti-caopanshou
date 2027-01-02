"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BadgeCheck, ChevronRight, CircleDollarSign, Clapperboard, Cpu, Gift, LockKeyhole, UsersRound, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { sections, type ReviewOverview, type ReviewSection } from "@/lib/operating-review";
import { OperatingReview } from "./index";
import css from "./cards.module.css";

type Props = {
  token: string; financeAllowed: boolean; unlocked: boolean; onUnlock: () => void;
  logs: boolean; cards?: boolean; models?: boolean; range: { start: string; end: string };
  source: string; revision: number;
};
type Detail = Exclude<ReviewSection,"faults">;
const icons: Record<ReviewSection,LucideIcon> = {
  orders:CircleDollarSign, jobs:Clapperboard, cards:Gift, retention:UsersRound, models:Cpu, faults:BadgeCheck,
};
const percent = (n:number|null) => n == null ? "待观察" : (100*n).toFixed(1)+"%";

function Tile({section, children, action, warn}:{
  section:ReviewSection; children:ReactNode; action?:ReactNode; warn?:boolean;
}) {
  const Icon=icons[section];
  return <article className={css.tile} data-kind={section} data-warn={warn||undefined}>
    <header><span className={css.icon}><Icon size={16} aria-hidden="true"/></span>
      <h2>{section==="faults"?"系统提醒":sections[section]}</h2>{action}
    </header>
    {children}
  </article>;
}

function Stat({value,label,detail}:{value:string|number; label:string; detail:string}) {
  return <><div className={css.stat}><strong>{value}</strong>{label}</div><p>{detail}</p></>;
}

function Details({section,settings}:{section:Detail;settings:Props}) {
  return <Dialog>
    <DialogTrigger className={css.action} aria-label={"查看"+sections[section]+"明细"}>
      明细<ChevronRight size={13} aria-hidden="true"/>
    </DialogTrigger>
    <DialogContent className={css.dialog} aria-describedby={undefined}>
      <DialogTitle className="sr-only">{sections[section]}明细</DialogTitle>
      <div className={css.scroll}>
        <OperatingReview initialSection={section} token={settings.token} financeAllowed={settings.financeAllowed}
          unlocked={settings.unlocked} onUnlock={settings.onUnlock} range={settings.range}
          source={settings.source} revision={settings.revision}/>
      </div>
    </DialogContent>
  </Dialog>;
}

export function OperatingCards(props:Props) {
  const {token,financeAllowed,unlocked,onUnlock,logs,cards,models,range,source,revision}=props;
  const finance=financeAllowed&&unlocked;
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{key:string;data:ReviewOverview|null}>();
  const body=JSON.stringify({section:"overview",...range,source,finance});
  const key=[token,body,revision,retry].join("|");
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/admin/operating-review",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body,cache:"no-store",signal:controller.signal})
      .then(async response=>{if(!response.ok)throw Error();return response.json() as Promise<ReviewOverview>;})
      .then(data=>{if(!controller.signal.aborted)setResult({key,data});})
      .catch(()=>{if(!controller.signal.aborted)setResult({key,data:null});});
    return ()=>controller.abort();
  },[token,body,key]);
  const data=result?.key===key?result.data:undefined;
  const reload=<button type="button" className={css.action} onClick={()=>setRetry(n=>n+1)}>重新读取</button>;
  if(data===null)return <p role="alert" className={css.error}>业务概况暂时无法读取 {reload}</p>;
  const unavailable=data===undefined?<span role="status" className={css.pending}>正在读取…</span>
    :<div className={css.error}>数据暂不可用 {reload}</div>;
  const {orders,jobs,cards:stock,retention,models:samples,notices}=data??{};
  const completed=samples?samples.delivered+samples.failed:0;
  const info=(section:Detail)=><Details section={section} settings={props}/>;
  const unlock=(name:string)=><button type="button" className={css.action} onClick={onUnlock}><LockKeyhole size={13}/>{name}</button>;
  const locked=!finance||data?.finance===false;
  const current=notices?.[0];
  const asOf=data?new Date(Date.parse(data.at)+8*3600000).toISOString().slice(11,16):"";
  return <section className={css.grid} aria-label="业务概况" aria-busy={data===undefined}>
    {financeAllowed&&<Tile section="orders" warn={!!(orders?.pending||orders?.refunds)}
      action={locked?unlock("解锁财务"):orders&&info("orders")}>
      {locked?<><strong className={css.message}>财务已锁定</strong><p>解锁后可查看待核对的付款和退款。</p></>
      :orders?<Stat value={orders.pending} label="笔付款待核对"
        detail={"涉及 ¥"+orders.amount.toFixed(2)+" · 退款待核对 "+orders.refunds+" 笔"}/>:unavailable}
    </Tile>}
    <Tile section="jobs" warn={!!(jobs?.overdue||jobs?.charged)} action={jobs&&info("jobs")}>
      {jobs?<Stat value={jobs.overdue} label="个任务超时待确认"
        detail={"超时标准 30 分钟"+(jobs.charged!=null?" · 已扣费未交付 "+jobs.charged+" 个":financeAllowed?" · 解锁财务可查看扣费情况":"")}/>:unavailable}
    </Tile>
    {cards&&financeAllowed&&<Tile section="cards" action={locked?unlock("解锁查看"):stock&&info("cards")}>
      {locked?<><strong className={css.message}>卡密数据已锁定</strong><p>解锁后可查看兑换数量、库存和到期情况。</p></>
      :stock?<Stat value={stock.redeemed} label="张卡在本期兑换" detail={"当前可用 "+stock.available+" 张 · 7 天内到期 "+stock.soon+" 张"}/>:unavailable}
    </Tile>}
    <Tile section="retention" action={retention&&info("retention")}>
      {!retention?unavailable:retention.registered?
        <Stat value={retention.created} label={"人已创作（本期新增 "+retention.registered+" 人）"}
          detail={"次日留存 "+percent(retention.nextDay)+" · 第 7 日留存 "+percent(retention.week)}/>
        :<><strong className={css.message}>本期没有新会员</strong><p>可选更长时间查看新会员的留存情况。</p></>}
    </Tile>
    {models&&<Tile section="models" action={samples&&info("models")}>
      {!samples?unavailable:completed?
        <Stat value={percent(samples.delivered/completed)} label="本期成功率"
          detail={"成功 "+samples.delivered+" 次 · 失败 "+samples.failed+" 次"}/>
        :<><strong className={css.message}>暂无已结束的任务</strong><p>任务完成后可查看本期成功率。</p></>}
    </Tile>}
    {logs&&source==="all"&&<Tile section="faults" warn={!!current} action={asOf&&<small className={css.asOf}>截至 {asOf}</small>}>
      {!notices?unavailable:current?
        <><strong className={css.message}>{current.title}</strong><p>{current.advice}</p></>
        :<><strong className={css.message}>近 1 小时暂无新异常</strong><p>历史记录见「安全审计 → 故障排查」。</p></>}
    </Tile>}
  </section>;
}
