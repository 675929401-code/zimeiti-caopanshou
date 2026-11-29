"use client";
import {useEffect,useState} from "react";
import {shanghaiToday,validDashboardRange} from "@/lib/operating-dashboard";
export async function read<T>(url:string,token:string,signal?:AbortSignal):Promise<T>{
  const r=await fetch(url,{headers:token ? {Authorization:"Bearer "+token} : {},cache:"no-store",signal});
  const b=await r.json(); if (!r.ok) throw Error(b.error || "读取失败");return b;
}
export function Pager({page,total,size,change}:{page:number;total:number;size:number;change:(n:number)=>void}){
  const max=Math.max(1,Math.ceil(total/size));
  return <footer className="wlc-pager"><span>共 {total} 条</span><button disabled={page<=1} onClick={()=>change(page-1)}>上一页</button><span>{page} / {max}</span><button disabled={page>=max} onClick={()=>change(page+1)}>下一页</button></footer>;
}

type Member={id:string;name:string;phone:string;status:string;createdAt:string;site:string;hostname:string};
export function Members({scope,token,portal=false}:{scope:string;token:string;portal?:boolean}){
  const [search,setSearch]=useState("");const [start,from]=useState("");const [end,to]=useState("");
  const [params,apply]=useState("");const [page,paginate]=useState(1);const [attempt,retry]=useState(0);
  const [result,setResult]=useState<{key:string;rows:Member[];total:number;error?:string}>();
  const [invalid,warn]=useState("");const key=[scope,params,page,attempt,token].join("|");
  useEffect(()=>{const c=new AbortController();
    read<{rows:Member[];total:number}>((portal?"/api/partner":"/api/admin/white-label/operations")+"?mode=members&"+scope+"&"+params+"&page="+page,token,c.signal)
      .then(v=>{if(!c.signal.aborted)setResult({...v,key});}).catch(e=>{if(!c.signal.aborted)setResult({rows:[],total:0,key,error:e.message});});
    return ()=>c.abort();},[key,scope,params,page,token,portal]);
  const current=result?.key===key?result:null;
  return <div className="wlc-card"><h2>注册会员</h2><form className="wlc-filters" onSubmit={e=>{e.preventDefault();
    if ((start||end) && !validDashboardRange(start,end)){warn("请填写完整有效的起止日期，范围最多 366 天。");return;}
    apply(new URLSearchParams({q:search.trim(),start,end}).toString());paginate(1);warn("");retry(n=>n+1);}}>
    <input aria-label="搜索注册会员" placeholder="姓名、账号或手机号" maxLength={100} value={search} onChange={e=>setSearch(e.target.value)}/>
    <label>注册日期 <input aria-label="注册开始日期" type="date" max={shanghaiToday()} value={start} onChange={e=>from(e.target.value)}/></label>
    <span>至</span><input aria-label="注册结束日期" type="date" max={shanghaiToday()} value={end} onChange={e=>to(e.target.value)}/>
    <button className="wl-action">查询</button><button className="wl-action" type="button" onClick={()=>{setSearch("");from("");to("");apply("");paginate(1);warn("");}}>重置</button></form>
    {invalid && <p role="alert">{invalid}</p>}
    {!current?<p role="status">正在读取会员…</p>:current.error?<p role="alert">{current.error} <button onClick={()=>retry(n=>n+1)}>重试</button></p>:<>
    <div className="wlc-table"><table><thead><tr>{["学员","联系电话","会员身份","注册来源域名","注册时间"].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{current.rows.map(m=><tr key={m.id}><td>{m.name}</td><td>{m.phone || "—"}</td><td>{{active:"正式",inactive:"未激活",expired:"已过期",trial:"试用"}[m.status] || m.status}</td><td>{m.hostname}</td><td>{new Date(m.createdAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})}</td></tr>)}</tbody></table></div>
    {!current.rows.length && <p className="wlc-empty">此范围内没有注册会员。会员从已发布的品牌站进入平台并完成注册后，会出现在这里。</p>}
    <Pager page={page} total={current.total} size={10} change={paginate}/></>}</div>;
}
