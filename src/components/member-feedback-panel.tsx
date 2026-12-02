"use client";

import { useEffect, useState } from "react";
import { FeedbackComposer, feedbackOrigin, sendFeedback, type FeedbackOrigin } from "./member-feedback-composer";
import { feedbackPageName, feedbackStatuses, type FeedbackEvent, type FeedbackRecord, type FeedbackStatus, type FeedbackTicket } from "@/lib/member-feedback";

type Detail = { ticket: FeedbackTicket; events: FeedbackEvent[] };
const time = (value: string) => new Date(value).toLocaleString("zh-CN",{ hour12:false });
function FeedbackRecordSummary({ token, ticketId }: { token: string; ticketId: string }) {
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<FeedbackRecord | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view: "record", id: ticketId, page: String(page) });
    setResult(null);
    setError("");
    async function read() {
      try {
        const response = await fetch("/api/admin/member-feedback?" + query, {
          headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "暂时无法读取关联原单");
        if (!controller.signal.aborted) setResult(data);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "暂时无法读取关联原单");
      }
    }
    void read();
    return () => controller.abort();
  }, [token, ticketId, page, retry]);

  return <section className="fb-record" aria-label="关联原单">
    {error ? <div><p role="alert">{error}</p><button type="button" className="fb-secondary" onClick={() => setRetry(n => n + 1)}>重新读取</button></div>
      : !result ? <p role="status">正在核对关联原单…</p>
      : result.status === "unavailable" ? <p>{result.reason}</p>
      : result.status === "task" ? <>
        <header><strong>{result.title}</strong><span>创建于 {time(result.createdAt)}</span></header>
        <p className="fb-record-id">原单 {result.id}</p>
        <p>{result.outcome}{result.billing && " · " + result.billing}</p>
      </>
      : <>
        <header><strong>{result.title}</strong><span>已保存版本 {result.revision} · {time(result.updatedAt)}</span></header>
        <p className="fb-record-id">项目编号 {result.projectId}</p>
        {result.tasks.length ? <ul>
          {result.tasks.map((task, index) => <li key={index}>
            <strong>{task.shot} · {task.kind}</strong><span>{task.outcome}{task.billing && " · " + task.billing}</span>
            {task.id && <small>原单 {task.id}</small>}
          </li>)}
        </ul> : <p>已找到已保存项目，当前没有关联的生图或视频原单。</p>}
        {result.pageCount > 1 && <div className="fb-record-pages">
          <button type="button" className="fb-secondary" disabled={result.page === 0} onClick={() => setPage(result.page - 1)}>上一页</button>
          <span>{result.page + 1} / {result.pageCount}</span>
          <button type="button" className="fb-secondary" disabled={result.page + 1 === result.pageCount} onClick={() => setPage(result.page + 1)}>下一页</button>
        </div>}
      </>}
  </section>;
}

export function MemberFeedbackPanel({ token, admin = false, canReply = false, onUnlock, initialTicket, canViewRecord = false }: {
  token:string; admin?:boolean; canReply?:boolean; onUnlock?:()=>void; initialTicket?:string|null; canViewRecord?:boolean;
}) {
  const endpoint = admin ? "/api/admin/member-feedback" : "/api/member-feedback";
  const [filter,setFilter] = useState(admin ? "open" : "");
  const [page,setPage] = useState(0);
  const [selected,setSelected] = useState(initialTicket || "");
  const [eventIndex, setEventIndex] = useState<number | null>(null);
  const [tick,setTick] = useState(0);
  const [list,setList] = useState<{tickets:FeedbackTicket[];hasMore:boolean}|null>(null);
  const [detail,setDetail] = useState<Detail|null>(null);
  const [loadError,setLoadError] = useState("");
  const [origin,setOrigin] = useState<FeedbackOrigin|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [recordOpen, setRecordOpen] = useState(false);
  const [more,setMore] = useState(false);
  const [error,setError] = useState("");
  const [requestKey,setRequestKey] = useState("");
  useEffect(()=>{ setSelected(initialTicket || ""); setEventIndex(null); },[initialTicket]);
  useEffect(()=>{
    const controller = new AbortController();
    setLoadError(""); setList(null); setDetail(null);
    const query = selected ? "?id="+encodeURIComponent(selected) : "?status="+filter+"&page="+page+(admin ? "" : "&limit=5");
    fetch(endpoint+query,{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:controller.signal})
      .then(async r=>{const data=await r.json(); if(!r.ok) throw new Error(data.error || "读取失败"); return data;})
      .then(data=>{ if(!controller.signal.aborted){ if(selected) setDetail(data); else setList(data); } })
      .catch(e=>{ if(!controller.signal.aborted) setLoadError(e.message || "读取失败"); });
    return ()=>controller.abort();
  },[token,endpoint,selected,filter,page,tick,admin]);

  function choose(id:string) {
    setRecordOpen(false); setEventIndex(null); setDetail(null); setList(null); setMessage(""); setError(""); setMore(false); setRequestKey(""); setSelected(id);
    if (!admin && window.location.pathname === "/profile") {
      const url = new URL(window.location.href); url.searchParams.set("tab","feedback");
      if(id) url.searchParams.set("ticket",id); else url.searchParams.delete("ticket");
      window.history.replaceState(window.history.state,"",url);
    }
  }
  async function act(action:"reply"|"reopen"|"resolve") {
    if(!detail || busy) return;
    const event=requestKey || crypto.randomUUID(); setRequestKey(event); setBusy(true); setError("");
    try {
      await sendFeedback(endpoint,token,{ ticket:detail.ticket.id,event,revision:detail.ticket.revision,action,message });
      setMore(false); setMessage(""); setEventIndex(null); setRequestKey(""); setTick(n=>n+1);
    } catch(e){setError(e instanceof Error ? e.message : "操作失败，请重试");}
    finally{setBusy(false);}
  }
  const currentEvent = detail ? Math.min(eventIndex ?? detail.events.length - 1, detail.events.length - 1) : -1;
  const visibleEvents = detail && !admin ? detail.events.slice(currentEvent, currentEvent + 1) : detail?.events || [];
  return <section className="fb-panel" data-density={admin ? undefined : "compact"} aria-label={admin ? "会员反馈" : "我的反馈"}>
    <header className="fb-head"><h2>{admin ? "会员反馈" : "我的反馈"}</h2>
      <div>{selected ? <button disabled={busy} className="fb-secondary" onClick={()=>choose("")}>返回列表</button>
        : !admin && <button className="fb-primary" onClick={()=>setOrigin(feedbackOrigin())}>反馈问题</button>}
        <button className="fb-secondary" disabled={busy} onClick={()=>{setError("");setRequestKey("");setTick(n=>n+1);}}>刷新</button></div>
    </header>
    {!selected && <div className="fb-filters" aria-label="反馈状态">{[["","全部"],...Object.entries(feedbackStatuses)].map(([key,label])=>
      <button key={key} aria-pressed={filter===key} onClick={()=>{setPage(0);setFilter(key);}}>{label}</button>)}</div>}
    {loadError ? <p role="alert">{loadError}</p> : selected ? detail ? <>
      <div className="fb-meta"><strong>{feedbackStatuses[detail.ticket.status]}</strong>
        {detail.ticket.member_name && <span>{detail.ticket.member_name}</span>}<span>{feedbackPageName(detail.ticket.page_path)}</span>
        {detail.ticket.reference_id && <span>关联编号 · {detail.ticket.reference_id}</span>}</div>
      {admin && <div className="fb-record-actions">
        {canViewRecord && <button type="button" className="fb-secondary" aria-expanded={recordOpen} onClick={() => setRecordOpen(open => !open)}>{recordOpen ? "收起关联原单" : "查看关联原单"}</button>}
        {detail.ticket.member_id && <a className="fb-secondary" href={"/admin?tab=users&member=" + encodeURIComponent(detail.ticket.member_id)} target="_blank" rel="noopener noreferrer">打开会员档案</a>}
      </div>}
      {admin && canViewRecord && recordOpen && <FeedbackRecordSummary key={detail.ticket.id} token={token} ticketId={detail.ticket.id} />}
      <ol className="fb-thread">{visibleEvents.map(event=><li key={event.id}><header><b>{({create:"会员反馈",reply:"管理员回复",reopen:"会员补充",resolve:"会员确认已解决"})[event.action]}</b>
        <time dateTime={event.created_at}>{time(event.created_at)}</time></header>{event.body && <p>{event.body}</p>}</li>)}</ol>
      {!admin && detail.events.length > 1 && <nav aria-label="反馈历史" className="mb-3 flex items-center gap-3 text-xs">
        <button className="fb-secondary" disabled={currentEvent <= 0} onClick={() => setEventIndex(currentEvent - 1)}>上一条</button>
        <span>{currentEvent + 1} / {detail.events.length}</span>
        <button className="fb-secondary" disabled={currentEvent >= detail.events.length - 1} onClick={() => setEventIndex(currentEvent + 1)}>下一条</button>
      </nav>}
      {((admin && detail.ticket.status==="open" && canReply) || (!admin && more && detail.ticket.status==="answered")) &&
        <form className="grid gap-3" onSubmit={e=>{e.preventDefault();void act(admin ? "reply":"reopen");}}>
          <label className="grid gap-2">{admin ? "回复会员" : "补充说明"}<textarea className="fb-text" required rows={3} maxLength={2000} value={message} disabled={busy}
            onChange={e=>{setMessage(e.target.value);setRequestKey("");}}/></label>
          <div><button className="fb-primary" disabled={busy || !message.trim()}>{admin ? "回复并发站内信" : "发送补充"}</button></div></form>}
      {admin && detail.ticket.status==="open" && !canReply && (onUnlock ? <button className="fb-secondary" onClick={onUnlock}>解锁后回复会员</button> : <p>当前账号仅可查看反馈。</p>)}
      {!admin && !more && detail.ticket.status==="answered" && <div className="flex gap-2">
        <button className="fb-primary" disabled={busy} onClick={()=>void act("resolve")}>已解决</button>
        <button className="fb-secondary" disabled={busy} onClick={()=>{setMore(true);setRequestKey("");}}>还有问题</button></div>}
      {error && <p role="alert">{error}</p>}
    </> : <p role="status">正在读取反馈…</p> : list ? <>
      {list.tickets.length ? <ul className="fb-list">{list.tickets.map(t=><li key={t.id}><button onClick={()=>choose(t.id)}>
        <b>{t.summary}</b><span>{[t.member_name,feedbackPageName(t.page_path),feedbackStatuses[t.status],time(t.updated_at)].filter(Boolean).join(" · ")}</span></button></li>)}</ul> :
          <p className="fb-empty">{filter ? "暂无"+feedbackStatuses[filter as FeedbackStatus]+"的反馈" : "暂无反馈记录"}</p>}
      {(page>0 || list.hasMore) && <div className="flex gap-3"><button className="fb-secondary" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        <button className="fb-secondary" disabled={!list.hasMore} onClick={()=>setPage(page+1)}>下一页</button></div>}
    </> : <p role="status">正在读取反馈…</p>}
    {origin && <FeedbackComposer token={token} origin={origin} close={()=>setOrigin(null)} onCreated={()=>{setFilter("");setPage(0);setTick(n=>n+1);}}/>}
  </section>;
}
