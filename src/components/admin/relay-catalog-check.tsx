"use client";

import { useState } from "react";
import { Globe, Download } from "lucide-react";
import { SHEET_HEADERS, type SheetCell } from "@/lib/model-exchange-sheet";
import type { IntakeNote } from "@/lib/model-intake-sheet";
import { SECURE_SKILL_MODELS_URL, SECURE_SKILL_ORIGIN, type CatalogCheck } from "@/lib/relay-catalog";

const labels = {
  candidate: "可采集",
  appeared: "较上次新出现",
  missing: "较上次未列出",
  group_review: "当前凭据未列出",
};
const button = "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--accent)] disabled:opacity-50";

export function RelayCatalogCheck({ token, onDownload }: {
  token: string;
  onDownload: (name: string, rows: SheetCell[][], notes?: IntakeNote[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<CatalogCheck>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"all" | "collect" | "review">("all");

  async function check() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/models?mode=relay-catalog", {
        method: "POST", headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      const next = await response.json();
      if (!response.ok || !Array.isArray(next.changes)) throw Error(next.error || "检查未完成");
      setReport(next);
      setSelected(new Set());
    } catch (error) { setError(error instanceof Error ? error.message : "检查未完成"); }
    finally { setBusy(false); }
  }

  const canCollect = (kind: string) => kind === "candidate" || kind === "appeared";
  const entryKey = (item: CatalogCheck["changes"][number]) => item.kind + "|" + item.scope + "|" + item.model;
  const changes = report?.changes.filter(change =>
    (mode === "all" || (mode === "collect") === canCollect(change.kind))
    && (change.model + " " + change.scope).toLowerCase().includes(query.trim().toLowerCase()),
  ) ?? [];

  function download() {
    if (!report) return;
    const entries = report.changes.filter(item => selected.has(entryKey(item)) && canCollect(item.kind));
    const rows = entries.map(item => SHEET_HEADERS.map(label => ({
      "操作": "待补资料", "中转站或服务商": "Secure Skill",
      "站点网址": SECURE_SKILL_ORIGIN, "渠道字母": "A",
      "模型名称": item.model, "上游模型标识": item.model,
    } as Record<string, SheetCell>)[label] ?? ""));
    onDownload("A站-待采集模型.xlsx", rows, entries.map(item => ({
      "资料来源": SECURE_SKILL_MODELS_URL,
      "采集备注": labels[item.kind] + " · " + item.scope + " · " + report.checkedAt,
    })));
  }

  return (
    <details className="rounded-lg border border-[var(--border)] px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">中转站 A · 目录变化</summary>
      <div className="mt-2 space-y-2 text-sm">
        <p className="text-[var(--muted-foreground)]">批量读取已绑定凭据的可见模型。未列出的条目保留为复核项。分组和报价可用已核实的表格核对。</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" onClick={() => void check()} disabled={busy}><Globe size={15} />{busy ? "正在读取目录…" : "免费检查 A 站"}</button>
          {report && <button className={button} type="button" onClick={download} disabled={!selected.size}><Download size={15} />导出所选采集项{selected.size ? " · " + selected.size : ""}</button>}
        </div>
        {error && <p role="alert">{error}</p>}
        {report && <>
          <p role="status">{report.checked} 组凭据读到目录 · {report.observed} 个可见标识 · {report.failed} 组未读到 · {report.skipped} 项跳过
            {report.baselineSaved ? " · 已保存本次基线" : " · 本次基线未保存"}</p>
          {!!report.failures.length && <details className="text-[var(--muted-foreground)]">
            <summary className="cursor-pointer">查看目录读取失败的原因（{report.failures.length}）</summary>
            <ul className="mt-1 max-h-28 space-y-1 overflow-auto">{report.failures.map(item =>
              <li key={item.scope}>{item.scope} · {item.reason}</li>)}</ul>
          </details>}
          {!!report.changes.length && <div className="flex flex-wrap gap-2">
            <input aria-label="搜索目录变化" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索上游模型或分组" className="min-w-52 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1" />
            <select aria-label="目录变化类型" value={mode} onChange={event => setMode(event.target.value as typeof mode)} className={button}>
              <option value="all">全部变化和复核项</option><option value="collect">可采集与新出现</option><option value="review">未列出和待复核</option>
            </select>
          </div>}
          {changes.length ? <ul className="max-h-40 divide-y divide-[var(--border)] overflow-auto">
            {changes.map(item => <li key={entryKey(item)} className="flex items-start gap-2 py-1.5">
              {canCollect(item.kind) && <input type="checkbox" aria-label={"采集 " + item.model + " " + item.scope}
                checked={selected.has(entryKey(item))} onChange={event => {
                  const checked = event.currentTarget.checked;
                  const key = entryKey(item);
                  setSelected(previous => {
                    const next = new Set(previous);
                    if (checked) next.add(key); else next.delete(key);
                    return next;
                  });
                }} />}
              <span className="min-w-28 text-[var(--muted-foreground)]">{labels[item.kind]}</span>
              <span className="min-w-0 break-all">{item.model} <small>· {item.scope}</small></span>
            </li>)}
          </ul> : <p className="text-[var(--muted-foreground)]">当前筛选下没有待处理的目录项。</p>}
        </>}
      </div>
    </details>
  );
}
