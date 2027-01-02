"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, LockKeyhole, Search, ArrowLeft, ChevronRight, Copy, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { offsetDashboardDate, shanghaiToday, validDashboardRange } from "@/lib/operating-dashboard";
import { reviewIdPattern, reviewPageSize, sections, type ReviewReport, type ReviewRow, type ReviewSection } from "@/lib/operating-review";
import css from "./review.module.css";

type Props={token:string; financeAllowed:boolean; unlocked:boolean; onUnlock:()=>void;
  standalone?:boolean; initialSection?:Exclude<ReviewSection,"faults">;
  range?:{start:string;end:string};source?:string; revision?:number};
type View={section:ReviewSection|"lookup";filter:string;group:string;q:string;page:number;side:string;operation:string;version:string;signature:string};
const initial=(section:View["section"]):View=>({section,filter:"",group:"",q:"",page:0,side:"",operation:"",version:"",signature:""});
const beijing=(v:string)=>new Date(Date.parse(v)+28800000).toISOString().slice(0,19).replace("T"," ");
const incidentPath="/api/admin/incident-review";
const fields: Record<string,string>={side:"来源端",operation:"业务操作",version:"运行版本",signature:"错误指纹"};
const copy=(v:string)=>void navigator.clipboard.writeText(v).then(()=>toast.success("已复制编号")).catch(()=>toast.error("请手动复制编号"));

export function OperatingReview({token,financeAllowed,unlocked,onUnlock,standalone=false,initialSection,range,source="all",revision=0}:Props){
  const today=shanghaiToday();
  const [period,setPeriod]=useState(()=>({start:offsetDashboardDate(today,-6),end:today}));
  const [draft,setDraft]=useState(period);
  const entry = initialSection ?? "faults";
  const [technical,setTechnical]=useState(false);
  const [view,setView]=useState(()=>initial(entry));
  const [trail,setTrail]=useState<View[]>([]);
  const [query,setQuery]=useState("");
  const [update,refresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState<ReviewRow|null>(null);
  const [result,setResult]=useState<{key:string;data?:ReviewReport;error?:string}>();
  const [hint,setHint]=useState("");
  const focus=useRef<HTMLHeadingElement>(null);
  const finance=financeAllowed&&unlocked;
  const {section}=view;
  const diagnostics=standalone && section==="faults";
  const lookup=section==="lookup";
  const locked=section==="orders"||section==="cards";
  const needsUnlock=locked&&!finance;
  const body=JSON.stringify({...view,...(range||period),finance,source});
  const url=standalone?incidentPath:"/api/admin/operating-review";
  const key=[body,revision,update,token,unlocked].join("|");
  const data=result?.key===key?result.data:undefined;
  const error=result?.key===key?result.error:undefined;
  useEffect(()=>{
    if(needsUnlock)return;
    const controller=new AbortController();
    fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      cache:"no-store",body,signal:controller.signal})
      .then(async response=>{const payload=await response.json();if(!response.ok)throw Error(payload.error||"读取失败");return payload as ReviewReport;})
      .then(payload=>{if(!controller.signal.aborted)setResult({key,data:payload});})
      .catch((err)=>{if(!controller.signal.aborted)setResult({key,error:err instanceof Error && err.message.includes("权限")?"当前权限或解锁状态不足。":"暂时未能读取，请重试。"});});
    return ()=>controller.abort();
  },[key,body,url,token,needsUnlock]);
  function move(next:View,remember=false) {
    if(remember)setTrail(old=>[...old,view]);
    else setTrail([]);
    if(next.section!=="lookup"&&view.section==="lookup")setQuery("");
    setView(next);setHint("");setConfirm(null);
    focus.current?.focus({preventScroll:true});
  }
  function back(){
    const previous=trail.at(-1);
    if(lookup)setQuery(previous?.q||"");
    setView(previous||initial(entry));setTrail(t=>t.slice(0,-1));setConfirm(null);setHint("");
    focus.current?.focus({preventScroll:true});
  }
  function search(q:string){
    if(!reviewIdPattern.test(q)){ setHint("请输入完整故障号、追踪号、任务号、脱敏订单号或反馈回执。请勿输入卡密。");return; }
    setQuery(q);move({...initial("lookup"),q},true);
  }
  async function action(row?:ReviewRow){
    if(!unlocked){onUnlock();return;}
    setBusy(true);
    try {
      const response=await fetch(incidentPath+(row?"":"/export"),{method:row?"PATCH":"POST",
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},cache:"no-store",
        body:row?JSON.stringify({signature:row.signature,seen:row.seen}):body});
      if(!response.ok){const message=await response.json().catch(()=>null);toast.error(message?.error||"操作未确认，请刷新核对。");return;}
      if(row){toast.success("已记录修复版本，再次出现将标记为复发。");setConfirm(null);refresh(u=>u+1);}
      else{
        const download=URL.createObjectURL(await response.blob());
        const link=document.createElement("a");link.href=download;link.download="脱敏故障记录.json";link.click();
        setTimeout(()=>URL.revokeObjectURL(download),1000);
      }
    }catch{toast.error("操作结果待确认，请先刷新查询。");}finally{setBusy(false);}
  }
  const title=lookup?"原单与故障记录":standalone?"故障排查":sections[section];
  return <section className={css.root} data-standalone={standalone||undefined} aria-label={title}>
    <div className={css.heading}>
      <h2 tabIndex={-1} ref={focus}><ClipboardCheck size={18}/>{title}</h2>
      {data&&<small>截至 {beijing(data.at)} · 北京时间</small>}
      <div className={css.buttons}>
        {trail.length>0&&<button onClick={back}><ArrowLeft size={14}/>返回上一级</button>}
        {standalone&&<button onClick={()=>refresh(n=>n+1)}><RotateCw size={14}/>刷新</button>}
        {standalone&&financeAllowed&&!unlocked&&<button onClick={onUnlock}><LockKeyhole size={14}/>解锁财务</button>}
        {technical&&data?.flags?.download&&section==="faults"&&!view.filter&&!view.group&&<button disabled={busy} onClick={()=>void action()}>{unlocked?"导出脱敏记录":"解锁导出"}</button>}
      </div>
    </div>
    {standalone&&<form className={css.tools} onSubmit={e=>{e.preventDefault();if(!validDashboardRange(draft.start,draft.end)){setHint("请选择截至今天的有效日期。");return;}setPeriod(draft);move(initial("faults"));}}>
      <label>起始日<input type="date" value={draft.start} max={today} required onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
      <label>截止日<input type="date" value={draft.end} max={today} required onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
      <button>应用日期</button>
      {[1,7,30,90].map(n=><button key={n} type="button" onClick={()=>{const d={start:offsetDashboardDate(today,1-n),end:today};setPeriod(d);setDraft(d);move(initial("faults"));}}>{n===1?"今天":"近 "+n+" 天"}</button>)}
    </form>}
    {standalone&&<div className={css.navigation}>
      <form className={css.lookup} onSubmit={e=>{e.preventDefault();search(query.trim());}}>
        <input type="search" aria-label="故障或原单编号" autoComplete="off" maxLength={160} placeholder="故障号、任务号、脱敏订单号或回执" value={query} onChange={e=>{setQuery(e.target.value);setHint("");}}/>
        <button type="submit"><Search size={14}/>查编号</button>
      </form>
    </div>}
    {hint&&<p role="alert">{hint}</p>}
    {(!diagnostics||technical)&&(!financeAllowed?<p className={css.muted}>当前账号无财务查看权限。</p>:!finance&&<p className={css.muted}>财务已锁定，到账、退款、扣费及权益明细暂不显示。</p>)}
    {needsUnlock?<p>请先解锁财务，再核对原单和权益。</p>:error?<p role="alert">{error} <button onClick={()=>refresh(v=>v+1)}>重新读取</button></p>:!data?<p role="status">正在核对记录…</p>:<>
      {finance&&!data.flags?.finance&&<p role="alert">财务验证已失效，请重新解锁。</p>}
      {diagnostics&&<>
        <h3 className={css.noticeTitle}>这段时间出现过的问题</h3>
        {data.notices?.length ? <div className={css.notices}>
          {data.notices.map(item=><article key={item.title}>
            <strong>{item.title}</strong>
            <p>{item.advice}</p>
            <small>最近一次 {beijing(item.last).slice(5,16)}</small>
          </article>)}
        </div> : <p className={css.muted}>所选日期内暂无待核实的问题。</p>}
        <button className={css.technical} aria-expanded={technical} onClick={()=>{
          if(technical)move(initial("faults"));
          setTechnical(!technical);
        }}><ChevronRight size={14}/>{technical?"收起技术明细":"展开技术明细"}</button>
      </>}
      {(!diagnostics||technical)&&<>
      {data.options&&<div className={css.tools}>{Object.entries(data.options).map(([name,values])=>{
        const k=name as "side"|"version"|"operation"|"signature";
        return <label key={k}>{fields[k]}<select aria-label={fields[k]} value={view[k]} onChange={e=>move({...view,[k]:e.target.value,page:0,group:""})}>
          <option value="">全部</option>{values.map(v=><option key={v} value={v}>{k==="signature"?v.slice(0,16)+"…":v}</option>)}
        </select></label>;
      })}<button onClick={()=>move(initial("faults"))}>重置筛选</button></div>}
      {!!data.metrics.length&&<div className={css.metrics} data-count={data.metrics.length}>{data.metrics.map(m=>
        <button key={m.section+m.id} data-warn={m.attention||undefined} aria-pressed={view.filter===m.id} onClick={()=>{
          move({...view,filter:view.filter===m.id?"":m.id,group:"",page:0});
        }}><span>{m.label}<ChevronRight size={13}/></span><strong>{m.value}</strong>{m.detail&&<small>{m.detail}</small>}</button>)}</div>}
        <p className={css.muted}>{data.hint}</p>
        {data.note&&<p className={css.note}>{data.note}</p>}
        {(view.filter||view.group)&&<div className={css.buttons}><span>{view.group&&section==="faults"?"已选错误指纹 · "+view.group.slice(0,16)+"…":view.group||data.metrics.find(m=>m.id===view.filter)?.label}</span>
          <button onClick={()=>move({...view,group:"",filter:"",page:0})}>显示全部</button></div>}
        <div className={css.tableWrap}>
          <table><thead><tr>{data.headers.map(h=><th scope="col" key={h}>{h}</th>)}{!lookup&&<th scope="col">操作</th>}</tr></thead>
          <tbody>{data.rows.map(row=><tr key={row.id}>
            {row.cells.map((cell,i)=><td key={i}>{i===0&&row.group?<button className={css.link} onClick={()=>move({...view,group:row.group!,page:0},true)}>{cell}</button>:cell}</td>)}
            {!lookup&&<td><div className={css.buttons}>
              {row.group&&<button onClick={()=>move({...view,group:row.group!,page:0},true)}>明细</button>}
              {row.lookup&&<button onClick={()=>search(row.lookup!)}>查原单</button>}
              {row.signature&&<button aria-label="复制错误指纹" title="复制错误指纹" onClick={()=>copy(row.signature!)}><Copy size={13}/></button>}
              {row.lookup&&<button aria-label="复制编号" onClick={()=>copy(row.lookup!)}><Copy size={13}/></button>}
              {row.seen&&data.flags?.resolve&&<button onClick={()=>unlocked?setConfirm(row):onUnlock()}>{unlocked?"标记修复":"解锁处理"}</button>}
              {!row.lookup&&!row.group&&<button onClick={()=>copy(row.id)}>复制编号</button>}
            </div>
            {confirm?.id===row.id&&unlocked&&<div className={css.note}>确认该错误指纹在当前运行版本已修复？所有版本的同指纹旧记录将标记为已处理。
              <div className={css.buttons}><button onClick={()=>setConfirm(null)}>取消</button><button disabled={busy} onClick={()=>void action(row)}>确认标记</button></div></div>}
            {row.events&&<details><summary>查看凭证</summary>{row.events.map((e,i)=><p key={i}>{beijing(e.at)} · {e.text}</p>)}<p>{row.note}</p></details>}
            </td>}
          </tr>)}</tbody></table>
          {data.total===0&&<p className={css.empty}>当前范围暂无符合条件的记录</p>}
        </div>
        <div className={css.footer}>共 {data.total} 条{data.total>reviewPageSize&&<>
          <button disabled={!data.page} onClick={()=>setView({...view,page:data.page-1})}>上一页</button>
          {data.page+1} / {Math.ceil(data.total/reviewPageSize)}
          <button disabled={(data.page+1)*reviewPageSize>=data.total} onClick={()=>setView({...view,page:data.page+1})}>下一页</button></>}</div>
      </>}
    </>}
  </section>;
}
