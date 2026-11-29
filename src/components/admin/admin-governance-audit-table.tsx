"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type AuditRow = {
  id: string;
  actor_id: string | null;
  actor_level: string | null;
  target_user_id: string | null;
  permission_key: string | null;
  action: string;
  result: string;
  reason_code: string;
  resource: string | null;
  request_path: string | null;
  request_ip: string | null;
  created_at: string;
  grantChange?: { added: string[]; removed: string[]; reason: string };
};
type AuditPage = { rows: AuditRow[]; page: number; pageSize: number; total: number; snapshotAt: string };
type Filters = { action: string; actorId: string; targetId: string; result: string };

const endpoint = "/api/admin/access-control";
const emptyFilters: Filters = { action: "", actorId: "", targetId: "", result: "" };
const resultLabels: Record<string, string> = { success: "成功", allowed: "放行", denied: "拒绝", failure: "失败" };
const inputStyle = "h-9 rounded-lg border border-[#d0d5dd] bg-white px-3 text-sm";
const buttonStyle = "h-9 rounded-lg border border-[#d0d5dd] px-3 text-xs font-bold text-[#344054] disabled:opacity-40";

function auditPath(filters: Filters, page: number, snapshotAt = "", exportCsv = false) {
  const query = new URLSearchParams({ view: "audit", page: String(page), ...filters });
  if (snapshotAt) query.set("snapshotAt", snapshotAt);
  if (exportCsv) query.set("format", "csv");
  return endpoint + "?" + query;
}

export function AdminGovernanceAuditTable({ token, administratorNames, actionLabels, permissionLabels, initialFocus }: {
  token: string;
  administratorNames: ReadonlyMap<string, string>;
  actionLabels: Readonly<Record<string, string>>;
  permissionLabels: ReadonlyMap<string, string>;
  initialFocus: { targetId?: string; result?: string };
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [applied, setApplied] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const read = useCallback(async (target: Filters, index: number, snapshotAt = "", signal?: AbortSignal) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(auditPath(target, index, snapshotAt), { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "审计记录暂时不可读取");
      if (signal?.aborted) return;
      setPage(body);
      setApplied(target);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "审计记录暂时不可读取");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    const initial = { ...emptyFilters, ...initialFocus };
    setFilters(initial);
    void read(initial, 1, "", controller.signal);
    return () => controller.abort();
  }, [read, initialFocus]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) void read(filters, 1);
  }

  async function download() {
    if (!page || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(auditPath(applied, page.page, page.snapshotAt, true), { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "当前页审计导出失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "admin-audit-page-" + page.page + ".csv";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "当前页审计导出失败");
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="admin-governance-audit-heading" className="overflow-hidden rounded-2xl border border-[#d0d5dd] bg-white">
    <div className="border-b border-[#eaecf0] px-5 py-4">
      <h2 id="admin-governance-audit-heading" className="font-black">管理员操作审计</h2>
      <p className="mt-1 text-xs text-[#667085]">查看权限变更、二次验证和访问结果。</p>
      <a className="mt-2 inline-block text-sm text-[var(--primary)]" href="/admin?tab=security">返回安全总览 ↗</a>
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold">操作类型
          <select className={inputStyle} value={filters.action} onChange={event => setFilters({ ...filters, action: event.target.value })}>
            <option value="">全部操作</option>
            {Object.entries(actionLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-bold">目标账号
          <select className={inputStyle} value={filters.targetId} onChange={event => setFilters({ ...filters, targetId: event.target.value })}>
            <option value="">全部账号</option>
            {Array.from(administratorNames, ([id,name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-bold">操作者编号
          <input className={inputStyle} value={filters.actorId} onChange={event => setFilters({ ...filters, actorId: event.target.value })} maxLength={120} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-bold">操作结果
          <select className={inputStyle} value={filters.result} onChange={event => setFilters({ ...filters, result: event.target.value })}>
            <option value="">全部</option>{Object.entries(resultLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy} className={buttonStyle}>查询审计</button>
        <button type="button" disabled={busy || !page?.rows.length} onClick={() => void download()} className={buttonStyle}>导出当前页 CSV</button>
      </form>
      {error && <p role="alert" className="mt-2 text-xs font-bold text-rose-700">{error}</p>}
    </div>
    <div className="max-h-[430px] overflow-auto" aria-busy={busy}>
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-[#f9fafb] text-[#667085]">
          <tr>{["时间", "操作者", "目标账号", "动作", "结果", "权限及原因", "来源", "IP"].map(label => <th key={label} className="px-4 py-3" scope="col">{label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[#eaecf0]">
          {page?.rows.map(row => <tr key={row.id} className="hover:bg-[#f9fafb]">
            <td className="whitespace-nowrap px-4 py-3">{new Date(row.created_at).toLocaleString("zh-CN")}</td>
            <td className="px-4 py-3 font-bold">{administratorNames.get(row.actor_id || "") || row.actor_id || "系统"}</td>
            <td className="px-4 py-3">{row.target_user_id ? administratorNames.get(row.target_user_id) || "历史账号" : "—"}</td>
            <td className="px-4 py-3">{Object.hasOwn(actionLabels, row.action) ? actionLabels[row.action] : row.action}</td>
            <td className="px-4 py-3">{resultLabels[row.result] || row.result}</td>
            <td className="px-4 py-3 text-[#667085]">
              <span>{[row.permission_key ? permissionLabels.get(row.permission_key) || row.permission_key : "", row.reason_code].filter(Boolean).join(" · ") || "—"}</span>
              {row.grantChange && <div className="mt-1 space-y-1">
                {row.grantChange.added.length > 0 && <p>开放 {row.grantChange.added.map(key => permissionLabels.get(key) || key).join("、")}</p>}
                {row.grantChange.removed.length > 0 && <p>撤销 {row.grantChange.removed.map(key => permissionLabels.get(key) || key).join("、")}</p>}
                {row.grantChange.reason && <p>{row.grantChange.reason}</p>}
              </div>}
            </td>
            <td className="px-4 py-3 text-[#667085]" title={row.request_path || undefined}>{row.resource || "—"}</td>
            <td className="px-4 py-3 font-mono text-[#667085]">{row.request_ip || "—"}</td>
          </tr>)}
          {!busy && !page?.rows.length && <tr><td colSpan={8} className="px-4 py-4 text-[#667085]">没有匹配的审计记录</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#eaecf0] px-5 py-3 text-xs" aria-label="管理员审计分页">
      <span aria-live="polite" className="mr-2 text-[#667085]">{busy ? "正在读取…" : page ? "第 " + page.page + " 页，共 " + page.total + " 条" : "—"}</span>
      <button type="button" className={buttonStyle} disabled={busy || !page || page.page === 1}
        onClick={() => page && void read(applied, page.page - 1, page.snapshotAt)}>上一页</button>
      <button type="button" className={buttonStyle} disabled={busy || !page || page.page * page.pageSize >= page.total}
        onClick={() => page && void read(applied, page.page + 1, page.snapshotAt)}>下一页</button>
    </div>
  </section>;
}
