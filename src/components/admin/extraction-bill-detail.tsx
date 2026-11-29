"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCcw } from "lucide-react";
import { billMoney, billTime, entryStatus, operationLabel, type ExtractionBill } from "@/lib/extraction-bill";

const button = "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50";

export function ExtractionBillDetail({ recordId, token, canExport, unlocked, onUnlock }: {
  recordId: string; token: string; canExport: boolean; unlocked: boolean; onUnlock: () => void;
}) {
  const [bill, setBill] = useState<ExtractionBill | null>(null);
  const [error, setError] = useState("");
  const [downloadMessage, setDownloadMessage] = useState("");
  const [loadingExport, setLoadingExport] = useState(false);
  const [revision, setRevision] = useState(0);
  const url = "/api/extract/reconciliation?record_id=" + encodeURIComponent(recordId);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      setError(""); setBill(null);
      try {
        const response = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || data.bill?.recordId !== recordId || !Array.isArray(data.bill.entries)) throw new Error(data.error || "当前任务的账单未能读取");
        if (!controller.signal.aborted) setBill(data.bill);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "钱包账单暂时无法读取");
      }
    }
    void read();
    return () => controller.abort();
  }, [recordId, revision, token, url]);

  const download = useCallback(async () => {
    if (!unlocked) {
      setDownloadMessage("完成验证后，点击「下载本单账单」保存 CSV。"); onUnlock(); return;
    }
    setLoadingExport(true); setDownloadMessage("");
    try {
      const response = await fetch(url + "&format=csv", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "账单未能下载，请重试");
      if (!response.headers.get("content-type")?.startsWith("text/csv")) throw new Error("账单文件格式不正确，请重试");
      const blob = await response.blob();
      if (!blob.size) throw new Error("账单文件为空，请重试");
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl; a.download = "提取任务账单-" + recordId + ".csv";
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setDownloadMessage("本单账单已生成，可在浏览器下载记录中查看。");
    } catch (err) { setDownloadMessage(err instanceof Error ? err.message : "下载失败，请重试"); }
    finally { setLoadingExport(false); }
  }, [onUnlock, recordId, token, unlocked, url]);

  return <section className="overflow-hidden rounded-xl border bg-white" aria-label="平台现金流水">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
      <div><h3 className="text-sm font-bold">平台现金流水</h3>
        {bill && <p className="mt-1 text-xs text-[#667085]">{bill.subject}</p>}</div>
      {canExport ? <button type="button" className={button} disabled={!bill || loadingExport} onClick={() => void download()}><Download size={15} />{loadingExport ? "正在生成…" : "下载本单账单"}</button> : <span className="text-xs text-[#667085]">下载需要「导出账单」权限</span>}
    </div>
    {downloadMessage && <p role="status" className="px-4 pt-2 text-xs">{downloadMessage}</p>}
    {error ? <div role="alert" className="flex items-center gap-4 p-4 text-sm">{error}<button onClick={() => setRevision(v => v + 1)} className={button}><RefreshCcw size={14}/>重新读取流水</button></div>
      : !bill ? <p role="status" className="p-4 text-sm">正在读取本单流水…</p>
      : bill.entries.length === 0 ? <p className="p-4 text-sm">未找到与本任务对应的现金流水。扣款或退款情况仍需核对。</p>
      : <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
        <thead className="bg-[#f7f9f8] text-xs text-[#52635c]"><tr>{["发生时间", "流水号", "业务", "状态", "金额", "入账后余额", "备注"].map(label => <th className="whitespace-nowrap px-4 py-2 font-medium" key={label}>{label}</th>)}</tr></thead>
        <tbody>{bill.entries.map(entry => <tr key={entry.id} className="border-t">
          <td className="whitespace-nowrap px-4 py-2.5">{billTime(entry.completed_at || entry.created_at)}</td><td className="px-4">{entry.id}</td>
          <td className="whitespace-nowrap px-4">{operationLabel(entry)}</td><td className="whitespace-nowrap px-4">{entryStatus(entry)}</td>
          <td className="whitespace-nowrap px-4 font-semibold">{billMoney(entry.amount)}</td><td className="whitespace-nowrap px-4">{billMoney(entry.balance_after)}</td><td className="min-w-32 break-words px-4">{entry.description || "—"}</td>
        </tr>)}</tbody></table></div>}
  </section>;
}
