"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Wallet = "all" | "credits" | "cash";
type Movement = "recharge" | "consumption" | "benefit" | "refund" | "adjustment";
type WalletRow = {
  id: string;
  category: Exclude<Wallet, "all">;
  signedAmount: number;
  flow: Movement;
  description: string;
  createdAt: string | null;
  balanceAfter: number | null;
};
type Continuation = { before: string; creditOffset: number; cashOffset: number };

const movementLabel: Record<Movement, string> = {
  recharge: "充值",
  consumption: "消耗",
  benefit: "权益入账",
  refund: "退款",
  adjustment: "调整",
};

export function MemberWalletHistory({ token, userId, wallet, filter }: {
  token: string;
  userId: string;
  wallet: Wallet;
  filter: "all" | "recharge" | "consume";
}) {
  const [rows, setRows] = useState<WalletRow[]>([]);
  const [next, setNext] = useState<Continuation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const scope = useRef<AbortController | null>(null);
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(async (controller: AbortController, continuation: Continuation | null) => {
    if (pending.current === controller) return;
    pending.current = controller;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ userId, view: "wallet", type: wallet });
      if (continuation) {
        query.set("before", continuation.before);
        query.set("creditOffset", String(continuation.creditOffset));
        query.set("cashOffset", String(continuation.cashOffset));
      }
      const response = await fetch(`/api/admin/user-transactions?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "资金流水读取失败");
      if (controller.signal.aborted) return;

      const received: WalletRow[] = result.data.transactions;
      setRows((current) => {
        if (!continuation) return received;
        const seen = new Set(current.map((row) => row.category + ":" + row.id));
        return [...current, ...received.filter((row) => !seen.has(row.category + ":" + row.id))];
      });
      setNext(result.data.next);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "资金流水读取失败");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [token, userId, wallet]);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    void load(controller, null);
    return () => controller.abort();
  }, [load]);

  const visible = rows.filter((row) =>
    filter === "all" || row.flow === (filter === "recharge" ? "recharge" : "consumption"));

  return (
    <div className="space-y-2" aria-busy={loading} data-testid="member-wallet-history">
      {visible.map((row) => {
        const credits = row.category === "credits";
        const assetLabel = credits ? "积分" : "现金";
        const positive = row.signedAmount >= 0;
        const amountColor = positive ? "text-emerald-600" : "text-red-500";
        return (
          <div key={row.category + ":" + row.id} className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3">
            <div className="min-w-0">
              <div className="mb-0.5 flex items-center gap-2 text-[10px] font-medium text-[var(--muted-foreground)]">
                <span>{assetLabel}</span><span>{movementLabel[row.flow]}</span>
              </div>
              <p className="truncate text-sm text-[var(--foreground)]">{row.description}</p>
              <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">
                {row.createdAt ? new Date(row.createdAt).toLocaleString("zh-CN", {
                  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
                }) : "时间未记录"}
                {row.balanceAfter != null && <span className="ml-2">余额 {credits ? row.balanceAfter.toLocaleString() : `¥${row.balanceAfter.toFixed(2)}`}</span>}
              </p>
            </div>
            <div className={`shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums ${amountColor}`}>
              {positive ? "+" : "-"}{Math.abs(row.signedAmount).toLocaleString()}{credits ? " 积分" : " 元"}
            </div>
          </div>
        );
      })}
      {!loading && !error && visible.length === 0 && (
        <p className="py-6 text-center text-sm text-[var(--muted-foreground)]">
          {next ? "已加载的记录中没有符合条件的记录。" : "暂无符合条件的记录。"}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-[var(--destructive)]">{error}</p>}
      <div className="flex items-center justify-between gap-3 pt-2 text-xs text-[var(--muted-foreground)]">
        <span aria-live="polite">{loading ? "正在读取资金流水…" : rows.length > 0 ? `已加载 ${rows.length} 笔` : ""}</span>
        {(next || error) && (
          <button type="button" disabled={loading} onClick={() => {
            if (scope.current) void load(scope.current, next);
          }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50">
            {error ? "重新读取" : "加载更早记录"}
          </button>
        )}
      </div>
    </div>
  );
}
