"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, LockKeyhole, RefreshCw, X } from "lucide-react";

type Limits = { vendor: number; channel: number; model: number };
type Channel = Limits & {
  name: string; host: string; verified: number | null; revision: number; running: number; waiting: number;
};
type Snapshot = { items: Channel[]; global: number; member: number };
const fields = [["vendor", "渠道总量"], ["channel", "单线路"], ["model", "单模型"]] as const;
const action = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50";
const endpoint = "/api/admin/workspace-models/concurrency";

export function ProviderConcurrencyDialog({ token, unlocked, canEdit, onUnlock }: {
  token: string; unlocked: boolean; canEdit: boolean; onUnlock?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<Channel | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!unlocked) setDraft(null);
  }, [unlocked]);
  useEffect(() => {
    setData(null); setDraft(null); setNotice(""); setError("");
  }, [token]);

  const current = data?.items.find(item => item.host === draft?.host);
  const changed = !!(draft && current && fields.some(([key]) => draft[key] !== current[key]));
  const maximum = Math.min(data?.global ?? 0, draft?.verified ?? Infinity);
  const valid = !!draft && fields.every(([key]) => Number.isSafeInteger(draft[key]) && draft[key] > 0)
    && draft.vendor <= maximum && draft.model <= draft.channel && draft.channel <= draft.vendor;

  async function load(save?: Channel) {
    if (inFlight.current || (save && (!valid || !changed || !unlocked))) return;
    inFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(endpoint, {
        method: save ? "POST" : "GET", cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: save ? JSON.stringify({ host: save.host, vendor: save.vendor, channel: save.channel, model: save.model, revision: save.revision }) : undefined,
        signal: AbortSignal.timeout(10000),
      });
      const next = await res.json();
      if (!res.ok || !Array.isArray(next.items)) throw new Error(next.error || "当前无法读取并发配置。");
      if (save && !next.items.some((row: Channel) => row.host === save.host && row.revision === save.revision + 1
        && fields.every(([key]) => row[key] === save[key]))) throw new Error("未确认保存结果，请重新读取。");
      setData(next); setDraft(null);
      if (save) setNotice(save.name + " 已保存。新请求和等待中的任务使用新限制，已开始的任务继续运行。");
    } catch (reason) {
      setError(reason instanceof Error && reason.name === "Error" ? reason.message : "连接中断，请重新读取并核对保存结果。");
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }
  const discard = () => !busy && (!changed || window.confirm("放弃未保存的并发设置？"));
  const close = () => {
    if (discard()) { setDraft(null); dialog.current?.close(); }
  };

  return <>
    <button type="button" className={action} onClick={() => { dialog.current?.showModal(); void load(); }}>
      <Activity size={16} aria-hidden="true" />渠道并发
    </button>
    <dialog ref={dialog} aria-labelledby="provider-limit-title" onCancel={event => { event.preventDefault(); close(); }}
      className="fixed inset-0 m-auto max-h-[88dvh] w-[min(920px,94vw)] max-w-none overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-left text-slate-900 shadow-xl backdrop:bg-slate-950/30">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <h2 id="provider-limit-title" className="text-lg font-bold">中转渠道并发</h2>
        <button type="button" aria-label="关闭渠道并发" className={action} onClick={close} disabled={busy}><X size={16} /></button>
      </div>
      <div className="space-y-4 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto text-slate-600">{data ? "全站最多 " + data.global + " 条，同一会员最多 " + data.member + " 条。各工作台共用这些名额。" : "读取当前调度配置"}</div>
          <button type="button" disabled={busy} className={action} onClick={() => { if (discard()) void load(); }}>
            <RefreshCw size={14} aria-hidden="true" />{busy ? "处理中…" : "重新读取"}
          </button>
          {canEdit && !unlocked && <button type="button" className={action} disabled={busy}
            onClick={() => { dialog.current?.close(); onUnlock?.(); }}><LockKeyhole size={14} />解锁编辑</button>}
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900">{notice}</p>}
        {data && <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[700px] text-center text-sm tabular-nums">
            <thead className="bg-slate-50 text-slate-600"><tr>
              <th className="p-3 text-left">中转站</th><th>已核实上限</th>
              {fields.map(([key, label]) => <th key={key}>{label}</th>)}
              <th>运行中</th><th>排队中</th>{unlocked && <th>操作</th>}
            </tr></thead>
            <tbody>{data.items.map(row => <tr key={row.host} className={"border-t border-slate-100 " + (draft?.host === row.host ? "bg-blue-50" : "")}>
              <th scope="row" className="p-3 text-left font-semibold">{row.name}<span className="block text-xs font-normal text-slate-500">{row.host}</span></th>
              <td>{row.verified ?? <span className="text-slate-500">未核实</span>}</td>
              {fields.map(([key]) => <td key={key}>{row[key]}</td>)}
              <td>{row.running}</td><td>{row.waiting}</td>
              {unlocked && <td><button type="button" aria-label={"编辑" + row.name + "并发"} disabled={busy}
                className="px-2 py-2 font-semibold text-blue-700 hover:underline"
                onClick={() => { if (discard()) { setDraft(row); setError(""); setNotice(""); } }}>编辑</button></td>}
            </tr>)}</tbody>
          </table>
        </div>}
        {unlocked && draft && <form className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4" onSubmit={e => { e.preventDefault(); void load(draft); }}>
          <h3 className="font-semibold">{draft.name} · 平台并发上限</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{fields.map(([key, label]) =>
            <label key={key} className="space-y-1 text-slate-700"><span>{label}</span>
              <input type="number" min={1} max={maximum} step={1} disabled={busy} required
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3" value={draft[key] || ""}
                onChange={event => setDraft({ ...draft, [key]: event.target.valueAsNumber || 0 })} />
            </label>)}</div>
          <p className={valid ? "text-slate-600" : "text-red-700"}>单模型 ≤ 单线路 ≤ 渠道总量 ≤ {maximum}。修改会立即影响这个渠道的所有工作台。</p>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} className={action} onClick={() => { setDraft(null); setError(""); }}>取消</button>
            <button type="submit" disabled={!valid || busy || !changed} className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">保存并发设置</button>
          </div>
        </form>}
        <div className="space-y-1 text-xs leading-5 text-slate-600">
          <p>已核实上限来自账号额度。未核实的渠道使用平台保护值，调高前请先确认套餐。智创的两条线路共用渠道总量。</p>
          <p>ToAPIs 按默认组另限提交每秒 5 次、查询每秒 50 次。10 秒突发分别为 50 次和 500 次。运行数与排队数按读取时统计。</p>
        </div>
      </div>
    </dialog>
  </>;
}
