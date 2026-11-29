"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Building2, ChartNoAxesColumn, Globe2, UsersRound, Plus, RefreshCw } from "lucide-react";
import { ProgramPanel } from "@/components/white-label-program-panel";
import { RebateStatement } from "@/components/white-label-rebates";
import SiteEditor from "./WhiteLabelReadinessPanel";
import { OperatingDashboard } from "./operating-dashboard";
import type { WhiteLabelProfileSummary as Site } from "@/lib/server/white-label-profile";
import { Members, Pager, read } from "@/components/white-label-members";
import "./white-label-console.css";

const base="/api/admin/white-label", ops=base+"/operations";
type Partner={id:string;name:string;contact:string;phone:string;note:string;revision:number};
type Directory={partners:Partner[];sites:Site[];links:{profile_id:string;partner_id:string}[]};
type Props={token:string;financeAllowed:boolean;rebateWriteAllowed?:boolean;unlocked:boolean;membersAllowed:boolean;onRequestUnlock:()=>void;onDirtyChange:(value:boolean)=>void};
const pages={partners:"代理商档案",sites:"贴牌站点",overview:"运营概览",analysis:"创作与资金",daily:"每日明细",members:"注册会员",partner:"代理商资料",edit:"站点配置",policy:"站点活动",rebates:"充值返点"} as const;
const parts=["brand","appearance","contact","assets","domain","release"] as const;
type LocationState={view:keyof typeof pages;partner:string;site:string;edit:string;part:typeof parts[number]};
function locationState():LocationState {
  const q=new URLSearchParams(window.location.search);
  const page=q.get("wlView") as LocationState["view"],part=q.get("wlPart") as LocationState["part"];
  return {view:Object.hasOwn(pages,page)?page:"partners",partner:q.get("wlPartner") || "",site:q.get("wlSite") || "",
    edit:q.get("wlEdit") || "",part:parts.includes(part)?part:"brand"};
}
function writeUrl(next:LocationState,replace=false) {
  const url=new URL(window.location.href);
  for (const [k,v] of Object.entries({wlView:next.view,wlPartner:next.partner,wlSite:next.site,wlEdit:next.edit,wlPart:next.view==="edit"?next.part:""}))
    if (v) url.searchParams.set(k,v); else url.searchParams.delete(k);
  window.history[replace?"replaceState":"pushState"](null,"",url);
}
function PartnerForm({item,sites,onSave,onDirty,token,onUnlock}:{token:string;onUnlock:()=>void;item?:Partner;sites:Site[];onSave:(body:Record<string,unknown>)=>Promise<void>;onDirty:(value:boolean)=>void}){
  const [form,set]=useState<Partner>(()=>item || {id:crypto.randomUUID(),name:"",contact:"",phone:"",note:"",revision:0});
  const [account,setAccount]=useState(""); const [operators,setOperators]=useState<{user_id:string;users:{display_name:string;username:string}}[]>([]);
  const [rev,refreshOperators]=useState(0);
  useEffect(()=>{if(!item)return;const ctrl=new AbortController();read<{operators:typeof operators}>(base+"/program?partner="+item.id,token,ctrl.signal).then(b=>{if(!ctrl.signal.aborted)setOperators(b.operators);}).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});return()=>ctrl.abort();},[item?.id,token,rev]);
  const revoke=async(id:string)=>{if(!window.confirm("撤销该会员对此代理商的管理权限？"))return;setBusy(true);try{const r=await fetch(base+"/program",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action:"revoke",partner:item?.id,user:id})});if(r.status===428)onUnlock();if(!r.ok)throw Error("撤销失败，请核对管理权限。");refreshOperators(n=>n+1);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  const [site,setSite]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const update=(k:keyof Partner,v:string)=>{set({...form,[k]:v});onDirty(true);};
  const submit=async(link:boolean)=>{setBusy(true);setError("");try {await onSave(link?{action:"link",id:form.id,site}:{action:"save",...form,account});}
    catch(e){setError(e instanceof Error?e.message:"保存失败");}finally{setBusy(false);}};
  return <div className="wlc-card"><h2>{item?"编辑代理商档案":"录入代理商"}</h2><form className="wlc-form" onSubmit={e=>{e.preventDefault();void submit(false);}}>
    <label>代理商名称<input autoFocus required maxLength={120} value={form.name} onChange={e=>update("name",e.target.value)}/></label>
    <label>商务联系人<input maxLength={80} value={form.contact} onChange={e=>update("contact",e.target.value)}/></label>
    <label>商务联系电话<input type="tel" maxLength={60} value={form.phone} onChange={e=>update("phone",e.target.value)}/></label>
    <label>{item?"新增管理会员（选填）":"绑定管理会员"}<input required={!item} placeholder="已注册会员的账号、手机号或邮箱" value={account} onChange={e=>{setAccount(e.target.value);onDirty(true);}}/></label>
    <label>内部备注<input maxLength={500} value={form.note} onChange={e=>update("note",e.target.value)}/></label>
    <button className="wl-action wl-primary" disabled={busy || !form.name.trim()}>保存档案</button></form>
    {item && <div className="wlc-operators"><h3>已绑定的管理会员</h3>{operators.length?operators.map(o=><p key={o.user_id}>{o.users.display_name} · {o.users.username} <button type="button" disabled={busy} onClick={()=>void revoke(o.user_id)}>撤销管理权限</button></p>):<p>暂无管理会员</p>}</div>}
    {item && <div className="wlc-link"><h3>关联贴牌站点</h3><p>归入代理商后，该站点已有及后续注册的学员均计入其运营汇总。</p>
      <select aria-label="待关联站点" value={site} onChange={e=>setSite(e.target.value)}><option value="">{sites.length?"选择尚未归属的站点":"暂无可关联的站点"}</option>
      {sites.map(s=><option value={s.profileId} key={s.profileId}>{s.brandName} · {s.hostname}</option>)}</select>
      <button className="wl-action" disabled={busy || !site || !!account || JSON.stringify(form)!==JSON.stringify(item)} onClick={()=>void submit(true)}>确认关联</button></div>}
    {error && <p role="alert">{error}</p>}</div>;
}
export default function WhiteLabelConsole({token,financeAllowed,rebateWriteAllowed=false,unlocked,membersAllowed,onRequestUnlock,onDirtyChange}:Props) {
  const [loc,setLoc]=useState(locationState);const [dir,setDir]=useState<Directory>();const [error,setError]=useState("");
  const [notice,setNotice]=useState("");const [busy,setBusy]=useState(false);const [term,search]=useState("");const [page,paginate]=useState(1);
  const dirty=useRef(false);const req=useRef(0);
  const mark=useCallback((v:boolean)=>{dirty.current=v;onDirtyChange(v);},[onDirtyChange]);
  const sync=useCallback(async()=>{
    const n=++req.current;setBusy(true);setError("");
    try {const [catalog,business]=await Promise.all([read<{state:{profiles:Site[]}}>(base,token),read<Pick<Directory,"partners"|"links">>(ops,token)]);
      const value={...business,partners:business.partners.sort((a,b)=>a.name.localeCompare(b.name,"zh")),sites:catalog.state.profiles};
      if(n===req.current)setDir(value);return value;
    }catch(e){if(n===req.current)setError(e instanceof Error?e.message:"读取失败");throw e;}finally{if(n===req.current)setBusy(false);}
  },[token]);
  useEffect(()=>{void sync().catch(()=>{});return ()=>{req.current++;};},[sync]);
  useEffect(()=>{const back=()=>{setLoc(locationState());mark(false);setNotice("");search("");paginate(1);};window.addEventListener("popstate",back);
    const leaving=(e:BeforeUnloadEvent)=>{if(dirty.current)e.preventDefault();};window.addEventListener("beforeunload",leaving);
    return ()=>{window.removeEventListener("popstate",back);window.removeEventListener("beforeunload",leaving);};},[mark]);
  const go=(delta:Partial<LocationState>,force=false)=>{
    const next={...loc,...delta};
    if (!(loc.view==="edit" && next.view==="edit" && loc.edit===next.edit)){
      if(!force && dirty.current && !window.confirm("放弃未保存的修改？"))return;
      mark(false);
    }
    writeUrl(next);setLoc(next);search("");paginate(1);setNotice("");
  };
  const scope=new URLSearchParams();
  if(loc.partner)scope.set("partner",loc.partner);if(loc.site)scope.set("site",loc.site);
  const partners=dir?.partners || [],sites=dir?.sites || [],links=dir?.links || [];
  const owner=new Map(links.map(l=>[l.profile_id,l.partner_id]));
  const inPartner=sites.filter(s=>!loc.partner || owner.get(s.profileId)===loc.partner);
  const group=loc.view==="partner"?"partners":(loc.view==="edit" || loc.view==="policy")?"sites":loc.view==="analysis" || loc.view==="daily"?"overview":loc.view;
  const overview=group==="overview", editing=loc.view==="edit" || loc.view==="partner" || loc.view==="policy";
  const filtered=group==="partners"?partners.filter(p=>(!loc.partner || p.id===loc.partner) && [p.name,p.contact,p.phone].join(" ").includes(term)):
    inPartner.filter(s=>(!loc.site || loc.site===s.profileId) && [s.brandName,s.hostname].join(" ").toLowerCase().includes(term.toLowerCase()));
  const activePartner=partners.find(p=>p.id===loc.edit);
  async function save(body:Record<string,unknown>){
    const r=await fetch(ops,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const b=await r.json();if(r.status===428)onRequestUnlock();if(!r.ok)throw Error(b.error || "操作失败");
    const fresh=await sync();
    if(body.action==="link"?!fresh.links.some(l=>l.profile_id===body.site && l.partner_id===body.id):
      !fresh.partners.some(p=>p.id===body.id && p.revision===Number(body.revision)+1))throw Error("请刷新确认保存结果");
    go({view:"partners",partner:String(body.id),site:"",edit:""},true);setNotice(body.action==="link"?"站点归属已保存。":"代理商档案已保存。");
  }
  const listNew=()=>go(group==="partners"?{view:"partner",edit:""}:{view:"edit",edit:"",part:"brand"});
  const scopeValid=(!loc.partner || partners.some(p=>p.id===loc.partner)) && (!loc.site || inPartner.some(s=>s.profileId===loc.site));
  return <section className="wl-admin wlc"><header className="wl-admin-header"><div><h1>域名与贴牌</h1><p>代理商档案、品牌站点与会员运营</p></div>
    <button className="wl-action" disabled={busy} onClick={()=>void sync().catch(()=>{})}><RefreshCw size={15}/>刷新名录</button></header>
    <nav className="wlc-mainnav" aria-label="贴牌管理模块">{([["partners",Building2],["sites",Globe2],["overview",ChartNoAxesColumn],["members",UsersRound],["rebates",ChartNoAxesColumn]] as const)
      .filter(([v])=>v==="rebates"?financeAllowed:membersAllowed || (v!=="overview" && v!=="members")).map(([v,Icon])=><button key={v} aria-current={group===v?"page":undefined} onClick={()=>go({view:v,edit:"",...(v==="partners"?{site:""}:{})})}><Icon size={16}/>{pages[v]}</button>)}</nav>
    {error && <p className="wl-feedback wl-feedback-error" role="alert">{error}</p>}{notice && <p className="wl-feedback" role="status">{notice}</p>}
    {!dir ? !error && <p role="status">正在读取代理商和站点…</p> : <>
    {!editing && <div className="wlc-scope"><label>代理商<select value={loc.partner} onChange={e=>go({partner:e.target.value,site:""})}><option value="">全部代理商</option>{partners.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {group!=="partners" && <label>贴牌站点<select value={loc.site} onChange={e=>go({site:e.target.value})}><option value="">全部贴牌站点</option>{inPartner.map(s=><option key={s.profileId} value={s.profileId}>{s.brandName} · {s.hostname}</option>)}</select></label>}
      {(loc.partner || loc.site) && <button onClick={()=>go({partner:"",site:""})}>清除筛选</button>}</div>}
    {editing && <button className="wlc-back" onClick={()=>go({view:group as "partners"|"sites",edit:""})}><ArrowLeft size={15}/>返回{pages[group]}</button>}
    {!scopeValid && !editing?<p role="alert">所选代理商或站点不存在，或站点不属于该代理商。请清除筛选后重选。</p>:
    loc.view==="partner" ? (loc.edit && !activePartner?<p role="alert">代理商不存在</p>:<PartnerForm token={token} onUnlock={onRequestUnlock} key={loc.edit || "new"} item={activePartner} sites={sites.filter(s=>!owner.has(s.profileId))} onSave={save} onDirty={mark}/>):
    loc.view==="policy"? <ProgramPanel key={loc.edit} site={loc.edit} token={token} onUnlock={onRequestUnlock}/>:loc.view==="edit"? <SiteEditor key={loc.edit || "new"} token={token} profileId={loc.edit || null} section={loc.part} onSectionChange={part=>go({part})}
      onDirtyChange={mark} onRequestUnlock={onRequestUnlock} onSaved={id=>{void sync().catch(()=>{});if(!loc.edit){const next={...loc,edit:id};writeUrl(next,true);setLoc(next);setNotice("站点已保存，可在代理商档案中关联站点。");}}}/>:
    loc.view==="rebates"? (financeAllowed && (unlocked?<RebateStatement key={scope.toString()} token={token} partner={loc.partner} site={loc.site} siteNames={Object.fromEntries(sites.map(s=>[s.profileId,s.brandName]))} canWrite={rebateWriteAllowed} onUnlock={onRequestUnlock}/>:<button className="wl-action" onClick={onRequestUnlock}>解锁查看返点账单</button>)):
    loc.view==="members"? (membersAllowed && <Members key={scope.toString()} token={token} scope={scope.toString()}/>):
    overview? (membersAllowed && <><nav className="wlc-subnav" aria-label="运营报表">{(["overview","analysis","daily"] as const).map(v=><button key={v} aria-current={loc.view===v?"page":undefined} onClick={()=>go({view:v})}>{pages[v]}</button>)}</nav>
      <OperatingDashboard token={token} financeAllowed={financeAllowed} unlocked={unlocked} onUnlock={onRequestUnlock} partnerScope={scope.toString()} reportPage={loc.view as "overview"|"analysis"|"daily"}/></>):
    <div className="wlc-card"><div className="wlc-listhead"><div><h2>{group==="partners"?"代理商名录":"贴牌站点名录"}</h2><p>{group==="partners"?"管理合作方的商务资料和名下站点。":"管理品牌资料、域名验证和公开访问。"}</p></div>
      <button className="wl-action wl-primary" onClick={listNew}><Plus size={15}/>{group==="partners"?"录入代理商":"新建站点"}</button></div>
      <input className="wlc-search" aria-label="搜索名录" placeholder={group==="partners"?"搜索名称、联系人或电话":"搜索品牌或域名"} value={term} onChange={e=>{search(e.target.value);paginate(1);}}/>
      <div className="wlc-table"><table><thead><tr>{(group==="partners"?["代理商名称","商务联系人","联系电话","名下站点","操作"]:["品牌 / 域名","所属代理商","上线状态","操作"]).map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{filtered.slice((page-1)*8,page*8).map(row=>"profileId" in row?<tr key={row.profileId}><td><strong>{row.brandName}</strong><small>{row.hostname}</small></td>
        <td>{partners.find(p=>p.id===owner.get(row.profileId))?.name || "独立站点"}</td><td>{row.paused?"访问暂停":row.accessCheck?.code==="ACCESS_VERIFIED"?"访问已验证":row.publishedReleaseId?"已发布":row.ownershipStatus==="verified"?"域名已验证":"草稿"}</td><td>
        <button onClick={()=>go({view:"edit",edit:row.profileId,part:"brand"})}>品牌与域名</button><button onClick={()=>go({view:"policy",edit:row.profileId})}>注册与主题</button>{membersAllowed && <button onClick={()=>go({view:"overview",site:row.profileId})}>查看运营</button>}</td></tr>:
        <tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.contact || "—"}</td><td>{row.phone || "—"}</td><td><button onClick={()=>go({view:"sites",partner:row.id,site:""})}>{links.filter(l=>l.partner_id===row.id).length} 个站点</button></td>
        <td><button onClick={()=>go({view:"partner",edit:row.id})}>编辑与关联</button>{membersAllowed && <button onClick={()=>go({view:"overview",partner:row.id,site:""})}>查看运营</button>}</td></tr>)}</tbody></table></div>
      {!filtered.length && <div className="wlc-empty"><strong>{term?"没有匹配的记录":group==="partners"?"当前没有代理商档案":"当前范围内没有贴牌站点"}</strong><p>{term?"请调整搜索条件。":group==="partners"?"先录入合作方，再关联该代理商的品牌站点。":"新建品牌站点后，在代理商档案中关联归属。"}</p></div>}
      <Pager page={page} total={filtered.length} size={8} change={paginate}/></div>}
    </>}</section>;
}
