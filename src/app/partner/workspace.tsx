"use client";
import {IntentRouteLink} from '@/components/intent-route-link';
import {RebateStatement} from '@/components/white-label-rebates';
import {useState} from "react";
import {OperatingDashboard} from "@/components/admin/operating-dashboard";
import {Members} from "@/components/white-label-members";
import {ProgramPanel} from "@/components/white-label-program-panel";
import type {ManagedSite} from "@/lib/server/white-label-program";
import "@/components/admin/white-label-readiness.css";
import "@/components/admin/white-label-console.css";
const screens={overview:"运营概览",analysis:"创作与资金",daily:"每日明细",members:"注册会员",rebates:"充值返点",settings:"注册与主题"} as const;
export default function PartnerWorkspace({rows}:{rows:ManagedSite[]}){
  const [partner,setPartner]=useState(rows[0].partner_id),[site,setSite]=useState("");
  const [screen,tab]=useState<keyof typeof screens>("overview");
  const mine=rows.filter(r=>r.partner_id===partner && r.profile_id);
  const options=new Map(rows.map(r=>[r.partner_id,r.partner_name]));
  const scope=new URLSearchParams({partner,...(site?{site}:{})}).toString();
  return <main className="wl-admin wlc wlc-portal"><header className="wl-admin-header"><div><h1>代理工作台</h1><p>{options.get(partner)}</p></div><IntentRouteLink className="wl-action" href="/">返回会员工作台</IntentRouteLink></header>
    <nav aria-label="代理工作台页面" className="wlc-mainnav">{(Object.keys(screens) as (keyof typeof screens)[]).map(id=><button key={id} aria-current={screen===id?"page":undefined} onClick={()=>tab(id)}>{screens[id]}</button>)}</nav>
    <div className="wlc-scope"><label>代理商<select value={partner} onChange={e=>{setPartner(e.target.value);setSite("");}}>{[...options].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>品牌站点<select value={site} onChange={e=>setSite(e.target.value)}><option value="">全部名下站点</option>{mine.map(r=><option key={r.profile_id} value={r.profile_id!}>{r.brand_name} · {r.hostname}</option>)}</select></label></div>
    {screen==="rebates"?<RebateStatement key={scope} partner={partner} site={site} siteNames={Object.fromEntries(mine.map(r=>[r.profile_id!,r.brand_name || r.hostname || "品牌站点"]))} portal/>:screen==="settings"?site?<ProgramPanel key={site} portal site={site} partner={partner}/>:<p className="wlc-card">请在上方选择一个具体站点，查看注册条件和默认主题。</p>:
      screen==="members"?<Members key={scope} portal scope={scope} token=""/>:<OperatingDashboard token="" portal partnerScope={scope} reportPage={screen} financeAllowed unlocked onUnlock={()=>{}}/>}
    </main>;
}
