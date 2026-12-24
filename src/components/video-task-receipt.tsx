"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { VideoMemberReceipt } from "@/lib/video-member-receipt";

const yuan = (fen: number) => "¥" + (fen / 100).toFixed(2);

export function VideoTaskReceipt({ taskId, token }: { taskId: string; token: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState<VideoMemberReceipt>();
  const [error, setError] = useState("");

  useEffect(() => {
    // A closed render must not cancel the request started by the opening click.
    if (!open) return;
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    return () => { pending.current?.abort(); };
  }, [open]);

  async function read() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    setRecord(undefined);
    try {
      const response = await fetch("/api/video/receipt?" + new URLSearchParams({ taskId }), {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok) throw new Error(String(response.status));
      const body: VideoMemberReceipt = await response.json();
      if (body.taskId !== taskId || !["matched","pending","unconfirmed","no_charge"].includes(body.state) ||
          (body.state === "matched" && (!body.transactionId || !Number.isSafeInteger(body.chargeFen) || !(Number(body.chargeFen) > 0)))) {
        throw new Error("receipt_mismatch");
      }
      if (!controller.signal.aborted) setRecord(body);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const code = reason instanceof Error ? reason.message : "";
      setError(code === "404" ? "当前账号没有这条视频记录" : ["401","403"].includes(code)
        ? "请重新登录并确认视频创作权限" : "暂时无法核对费用，请稍后重试");
    }
  }
  if (!taskId || !token) return null;
  const busy = !error && !record;
  return <>
    <button type="button" className="rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--primary)] hover:underline" onClick={() => { setOpen(true); void read(); }}>核对费用</button>
    {open && createPortal(
      <dialog ref={dialog} aria-label="视频费用核对" onClose={() => { pending.current?.abort(); setOpen(false); }}
        className="m-auto w-[min(410px,92vw)] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 text-sm text-[var(--foreground)] shadow-xl backdrop:bg-black/40">
        <header className="flex items-center justify-between gap-3">
          <strong className="text-base">视频费用核对</strong>
          <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1" onClick={() => dialog.current?.close()}>关闭</button>
        </header>
        <p className="mt-4 text-xs text-[var(--text-secondary)]">本站任务号</p>
        <p className="mt-1 select-all break-all font-mono text-xs">{taskId}</p>
        <div className="my-4 rounded-lg bg-[var(--background)] p-3 leading-6" aria-live="polite">
          {busy && "正在核对原单…"}
          {error && <p role="alert">{error}</p>}
          {record?.state === "pending" && "费用确认中。请稍后刷新原单，无需再次生成。"}
          {record?.state === "unconfirmed" && "记录不完整或金额不一致，暂时无法确认。请保留本站任务号，在个人账单中核对或联系客服。"}
          {record?.state === "no_charge" && "原任务未扣款"}
          {record?.state === "matched" && <>
            <strong className="text-base">原单扣款 {yuan(record.chargeFen!)}</strong>
            <p>任务、钱包和现金流水一致</p>
            {record.paidAt && <p>扣款时间 {new Date(record.paidAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p>}
            {Number.isSafeInteger(record.balanceAfter) && <p>扣后余额 {yuan(record.balanceAfter!)}</p>}
            <p className="select-all break-all">流水号 {record.transactionId}</p>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">这里核对原始扣款，后续退款请查看个人账单。</p>
          </>}
        </div>
        <button type="button" disabled={busy} className="rounded-lg border border-[var(--border)] px-3 py-2" onClick={() => void read()}>重新核对</button>
      </dialog>, document.body)}
  </>;
}
