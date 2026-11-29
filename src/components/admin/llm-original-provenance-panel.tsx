"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

type Dispatch = {
  cardId: string | null;
  cardName: string | null;
  cardRevision: number | null;
  promptRevision: number | null;
  modelPublicId: string | null;
  modelName: string | null;
  recordedAt: string | null;
};

type Trace = {
  attemptNo: number;
  state: string;
  dispatch: Dispatch | null;
};

const ATTEMPT_STATES: Record<string, string> = {
  running: "执行中",
  succeeded: "已完成",
  failed: "明确失败",
  failed_unknown: "结果待确认",
  reconciliation_required: "待核对",
};

function LlmOriginalVersionLookup({ token }: { token: string }) {
  const [recordId, setRecordId] = useState("");
  const [trace, setTrace] = useState<Trace | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), [token]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = recordId.trim().toLowerCase();
    if (pending.current) return;
    setTrace(null);
    if (!/^[0-9a-f]{64}$/u.test(id)) {
      setMessage("请填写聊天回执中完整的 64 位原单编号。");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setMessage("");
    setLoading(true);
    try {
      const response = await fetch("/api/admin/llm-reconciliation?recordId=" + encodeURIComponent(id), {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setMessage(result.error || "原单版本暂时无法核对，请稍后重查。");
        return;
      }
      setTrace(result as Trace);
    } catch {
      if (!controller.signal.aborted) setMessage("原单版本暂时无法核对，请稍后重查。");
    } finally {
      pending.current = null;
      setLoading(false);
    }
  }

  return (
    <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={search}>
        <label className="grid flex-1 gap-1 text-sm text-[var(--foreground)]">
          聊天原单编号
          <input
            value={recordId}
            onChange={(event) => {
              setRecordId(event.target.value);
              setTrace(null);
              setMessage("");
            }}
            disabled={loading}
            maxLength={64}
            className="min-h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
          />
        </label>
        <Button type="submit" disabled={loading}>{loading ? "正在查询…" : "查询版本"}</Button>
      </form>
      {message && <p role="alert" className="text-sm text-[var(--destructive)]">{message}</p>}
      {trace && (
        <div aria-live="polite" className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-sm text-[var(--foreground)]">
          <p>第 {trace.attemptNo} 次执行 · {ATTEMPT_STATES[trace.state] ?? "状态待核对"}</p>
          {trace.dispatch ? (
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2">
              <dt>智能体卡片</dt>
              <dd className="break-words">
                {trace.dispatch.cardName || trace.dispatch.cardId || "无卡片绑定"}
                {trace.dispatch.cardName && trace.dispatch.cardId && (
                  <code className="ml-2 break-all text-xs text-[var(--muted-foreground)]">{trace.dispatch.cardId}</code>
                )}
              </dd>
              <dt>卡片配置版本</dt><dd>{trace.dispatch.cardRevision ?? "未知"}</dd>
              <dt>回复模型</dt>
              <dd className="break-words">
                {trace.dispatch.modelName || trace.dispatch.modelPublicId || "未知"}
                {trace.dispatch.modelName && trace.dispatch.modelPublicId && (
                  <code className="ml-2 break-all text-xs text-[var(--muted-foreground)]">{trace.dispatch.modelPublicId}</code>
                )}
              </dd>
              <dt>提示词版本</dt><dd>{trace.dispatch.promptRevision ?? "未知"}</dd>
              <dt>版本记录时间</dt>
              <dd>{trace.dispatch.recordedAt ? new Date(trace.dispatch.recordedAt).toLocaleString("zh-CN") : "未知"}</dd>
            </dl>
          ) : <p>原单没有已记录的派发版本，智能体、模型及提示词版本均待核对。</p>}
        </div>
      )}
    </>
  );
}

export function LlmOriginalProvenancePanel({
  token, stepUpReady, onUnlock,
}: {
  token: string;
  stepUpReady: boolean;
  onUnlock: () => void;
}) {
  return (
    <section aria-labelledby="llm-original-provenance-title" className="mt-6 space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
      <h2 id="llm-original-provenance-title" className="text-lg font-semibold text-[var(--foreground)]">聊天原单版本</h2>
      {stepUpReady ? <LlmOriginalVersionLookup token={token} /> : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-[var(--muted-foreground)]">验证管理员密码后可查询原单使用的智能体、模型和提示词版本。</p>
          <Button type="button" variant="outline" onClick={onUnlock}>验证管理员密码</Button>
        </div>
      )}
    </section>
  );
}
