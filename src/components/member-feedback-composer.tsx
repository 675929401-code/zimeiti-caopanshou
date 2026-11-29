"use client";

import "./member-feedback.css";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { feedbackPageName, feedbackPath, feedbackReference } from "@/lib/member-feedback";

export function feedbackOrigin(reference?: string | null) {
  const url = new URL(window.location.href);
  return { path: feedbackPath(url.pathname) || "/", reference: feedbackReference(reference)
    || ["taskId","requestId","projectId"].map(key => feedbackReference(url.searchParams.get(key))).find(Boolean) || null };
}
export type FeedbackOrigin = ReturnType<typeof feedbackOrigin>;

export async function sendFeedback(endpoint: string, token: string, body: Record<string, unknown>) {
  const response = await fetch(endpoint, { method:"POST", cache:"no-store",
    headers:{ Authorization:"Bearer " + token, "Content-Type":"application/json" }, body:JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "暂时无法提交，请重试");
  return String(data.id);
}

export function FeedbackComposer({ token, origin, close, onCreated }: { token: string; origin: FeedbackOrigin;
  close: () => void; onCreated?: (id: string) => void }) {
  const router = useRouter();
  const [text,setText] = useState("");
  const [ticket] = useState(() => crypto.randomUUID());
  const [event] = useState(() => crypto.randomUUID());
  const [sent,setSent] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit() {
    if (busy || !text.trim()) return;
    setBusy(true); setError("");
    try {
      await sendFeedback("/api/member-feedback",token,{ ticket,event,action:"create",message:text.trim(),...origin });
      setSent(true); onCreated?.(ticket);
    } catch (e) { setError(e instanceof Error ? e.message : "提交失败，请重试"); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{sent ? "反馈已提交" : "反馈问题"}</DialogTitle>
        <DialogDescription>{sent ? "管理员回复后，你会收到站内信。" : "描述遇到的问题，页面和提交时间会自动附上。"}</DialogDescription></DialogHeader>
      {sent ? <div className="flex justify-end gap-3">
        <button className="fb-secondary" onClick={() => { close(); router.push("/profile?tab=feedback&ticket="+ticket); }}>查看这条反馈</button>
        <button className="fb-primary" onClick={close}>返回工作</button>
      </div> : <form onSubmit={e => { e.preventDefault(); void submit(); }} className="grid gap-3">
        <p className="text-sm text-[var(--muted-foreground)]">所在页面 · {feedbackPageName(origin.path)}{origin.reference && <span className="block break-all">关联编号 · {origin.reference}</span>}</p>
        <label className="grid gap-2 text-sm font-medium">问题描述<textarea autoFocus required maxLength={2000}
          className="fb-text" rows={5} placeholder="刚才做了什么？遇到了什么问题？" value={text} disabled={busy} onChange={e=>setText(e.target.value)}/></label>
        {error && <p role="alert">{error}</p>}
        <div className="flex justify-end gap-3"><button type="button" className="fb-secondary" disabled={busy} onClick={close}>取消</button>
          <button className="fb-primary" disabled={busy || !text.trim()}>{busy ? "提交中…" : "提交反馈"}</button></div>
      </form>}
    </DialogContent>
  </Dialog>;
}

export function FeedbackEntry({ token, reference }: { token: string; reference?: string }) {
  const [origin,setOrigin] = useState<FeedbackOrigin | null>(null);
  return <><button type="button" className="fb-secondary" onClick={()=>setOrigin(feedbackOrigin(reference))}>反馈问题</button>
    {origin && <FeedbackComposer key={token} token={token} origin={origin} close={()=>setOrigin(null)}/>}</>;
}
