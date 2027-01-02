"use client";

import { formatCreditBalance } from "@/lib/wallet-display";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { receiptSettled, validReceiptAmount } from "@/lib/payment-receipt";
import { notifyPaymentCredited, paymentPollDelay, readPaymentWallet, type PaymentWallet } from "@/lib/payment-wallet-client";
import { useApp } from "@/contexts/app-context";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

type RefundSummary = {
  status: "none" | "processing" | "reconciliation_required" | "refunded" | "released" | "unavailable";
  paid_amount: number | null;
  wallet_amount: number | null;
};

type PaymentResultStatus = "loading" | "login" | "unavailable" | "success" | "failed" | "pending"
  | "invalid" | "expired" | "reconciliation" | "refund_processing"
  | "refund_reconciliation" | "refunded" | "refund_released" | "retrying";

const REFUND_LABELS = {
  refund_processing: { title: "退款处理中", description: "钱包中的对应金额或积分已冻结，正在等待渠道处理。" },
  refund_reconciliation: { title: "退款核对中", description: "退款结果尚未核实，原单对应的钱包金额或积分保持冻结。" },
  refunded: { title: "已退款", description: "本次充值已退款。可在收支记录中查看对应的钱包变动。" },
  refund_released: { title: "退款未完成", description: "渠道已明确拒绝退款，先前冻结的金额或积分已退回钱包。" },
} as const;

const PAYMENT_STATUS_COPY: Partial<Record<PaymentResultStatus, { title: string; body: string; auto?: boolean }>> = {
  loading: { title: "正在核对订单", body: "正在读取本单支付与到账状态。", auto: true },
  pending: { title: "等待支付确认", body: "页面会自动查询。若已付款，请勿重复支付。", auto: true },
  retrying: { title: "暂时无法确认到账", body: "系统会继续核对原订单。已付款请勿重复支付。", auto: true },
  reconciliation: { title: "到账核对中", body: "到账凭证正在核对，请勿重复支付。", auto: true },
  expired: { title: "二维码已过期", body: "若已付款，请保留订单号并核对原单。" },
  failed: { title: "订单支付未完成", body: "若已付款，请保留订单号并核对原单。" },
};

function PaymentResultContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<PaymentResultStatus>("loading");
  const [refund, setRefund] = useState<RefundSummary | null>(null);
  const [manualChecking, setManualChecking] = useState(false);
  const manualCheckRef = useRef<(() => void) | null>(null);
  const [wallet, setWallet] = useState<PaymentWallet | null>(null);
  const [walletPending, setWalletPending] = useState(false);
  const [orderInfo, setOrderInfo] = useState<{ amount: number; type: string; tradeOrderId: string; membership?: { name: string; points: number; cashAmount: number } } | null>(null);

  const tradeOrderId = searchParams.get("order") || searchParams.get("order_id");
  const { state: { auth }, checkAuth } = useApp();
  const actorToken = auth.token || "";
  const actorId = auth.user?.id;
  useEffect(() => {
    setOrderInfo(null);
    setRefund(null);
    setWallet(null);
    setWalletPending(false);
    setManualChecking(false);
    if (!tradeOrderId) { setStatus("invalid"); return; }
    if (!actorToken || !actorId) { setStatus("login"); return; }
    setStatus("loading");
    let active = true;
    let checkInFlight = false;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const current = () => active && localStorage.getItem("auth_token") === actorToken;
    const refreshWallet = async () => {
      setWalletPending(true);
      const balance = await readPaymentWallet(actorToken);
      if (current()) {
        setWallet(balance);
        setWalletPending(false);
      }
    };
    const check = async (manual = false) => {
      if (!current() || checkInFlight) return;
      clearTimeout(timer);
      checkInFlight = true;
      if (manual) setManualChecking(true);
      try {
        const response = await fetch(`/api/payment/status?order=${encodeURIComponent(tradeOrderId)}`, {
          headers: { Authorization: `Bearer ${actorToken}` }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!current()) return;
        if (response.status >= 500) throw new Error("Status unavailable");
        const { order } = await response.json();
        if (!current()) return;
        if (response.status === 401) { setStatus("login"); return; }
        if (!response.ok || order?.trade_order_id !== tradeOrderId) { setStatus("unavailable"); return; }
        if (!validReceiptAmount(order)) { setOrderInfo(null); setStatus("unavailable"); return; }
        setOrderInfo({ amount: Number(order.amount), type: order.type, tradeOrderId, membership: order.membership });
        const currentRefund = (order.refund ?? null) as RefundSummary | null;
        setRefund(currentRefund);
        if (order.status === "refunded" || currentRefund?.status === "refunded") {
          setStatus("refunded");
          await refreshWallet();
          return;
        }
        if (currentRefund?.status === "released") {
          setStatus("refund_released");
          await refreshWallet();
          return;
        }
        if (currentRefund?.status === "processing" || currentRefund?.status === "reconciliation_required") {
          setStatus(currentRefund.status === "processing" ? "refund_processing" : "refund_reconciliation");
        } else if (order?.status === "paid" && order?.balance_credited === true && receiptSettled(order)) {
          setStatus("success");
          notifyPaymentCredited(actorToken, order.type === "membership");
          if (order.type === "membership") void checkAuth();
          await refreshWallet();
          return;
        } else if (order.status === "paid" || order.status === "reconciliation_required" || order.settlement_status === "reconciliation_required") {
          setStatus("reconciliation");
        } else if (order.status === "expired") { setStatus("expired"); return; }
        else if (order.status === "pending") setStatus("pending");
        else { setStatus("failed"); return; }
      } catch {
        if (!current()) return;
        setStatus(previous => previous === "reconciliation"
          || previous === "refund_processing" || previous === "refund_reconciliation"
          || previous === "success" || previous === "refunded" || previous === "refund_released" ? previous : "retrying");
      } finally {
        checkInFlight = false;
        if (current() && manual) setManualChecking(false);
      }
      if (current()) timer = setTimeout(() => { void check(); }, paymentPollDelay(startedAt));
    };
    manualCheckRef.current = () => { void check(true); };
    void check();
    return () => {
      active = false;
      manualCheckRef.current = null;
      controller.abort();
      clearTimeout(timer);
    };
  }, [tradeOrderId, actorToken, actorId, checkAuth]);

  const handleManualCheck = () => manualCheckRef.current?.();
  const statusCopy = PAYMENT_STATUS_COPY[status];
  const canCheck = status !== "loading";
  const refundDisplay = status === "refund_processing" || status === "refund_reconciliation"
    || status === "refunded" || status === "refund_released" ? REFUND_LABELS[status] : null;
  const refundInProgress = status === "refund_processing" || status === "refund_reconciliation";
  const balanceLabel = wallet
    ? orderInfo?.type === "credits" ? `当前可用积分 ${formatCreditBalance(wallet.credits)}` : `当前现金余额 ¥${wallet.cashBalance.toFixed(2)}`
    : null;

  return (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center p-4">
      <Card className="bg-[var(--card)] border-[var(--border)] w-full max-w-md">
        <CardContent className="p-8 text-center">
          {statusCopy && (
            <>
              {statusCopy.auto && <Loader2 aria-hidden="true" className="mx-auto mb-4 size-8 animate-spin text-[var(--primary)]" />}
              <h1 className="mb-2 text-xl font-semibold">{statusCopy.title}</h1>
              <p role="status" className="mb-3 text-sm text-[var(--muted-foreground)]">{statusCopy.body}</p>
              {orderInfo && <p className="mb-4 break-all text-xs text-[var(--muted-foreground)]">订单号 {orderInfo.tradeOrderId}</p>}
              {canCheck && <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={handleManualCheck} disabled={manualChecking}>{manualChecking ? "查询中…" : "刷新支付结果"}</Button>
                <Button variant="outline" onClick={() => router.push("/profile?tab=records")}>查看收支记录</Button>
              </div>}
            </>
          )}
          {status === "login" && tradeOrderId && (
            <>
              <h2 className="text-xl font-semibold mb-2">登录后查看到账结果</h2>
              <p className="text-sm mb-4">请使用创建这笔订单的账号登录，登录后会返回此订单。</p>
              <Button onClick={() => router.push("/login?redirect=" + encodeURIComponent("/payment/result?order=" + encodeURIComponent(tradeOrderId)))}>
                登录并查看订单
              </Button>
            </>
          )}
          {status === "unavailable" && (
            <>
              <h2 className="text-xl font-semibold mb-2">当前账号无法查看这笔订单</h2>
              <p className="text-sm mb-4">请在下单账号的充值记录中核对。</p>
              <Button onClick={() => router.push("/profile?tab=records")}>查看收支记录</Button>
            </>
          )}
          {status === "success" && (
            <>
              <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-[var(--foreground)] mb-2">{orderInfo?.type === "membership" ? "会员已开通" : "充值成功"}</h2>
              {orderInfo && (
                <p className="text-[var(--muted-foreground)] text-sm mb-1">
                  {orderInfo.type === "membership" ? orderInfo.membership?.name || "会员套餐" : orderInfo.type === "credits" ? "积分充值" : "现金充值"} ¥{orderInfo.amount}
                </p>
              )}
              {orderInfo?.membership && <p className="mb-2 text-sm">已到账 {orderInfo.membership.points.toLocaleString("zh-CN")} 积分、¥{orderInfo.membership.cashAmount.toFixed(2)} 钱包余额。</p>}
              <p className="text-sm mb-2 text-[var(--foreground)]" aria-live="polite">{walletPending ? "正在刷新钱包余额…" : wallet
                ? balanceLabel : "订单已到账，钱包余额暂未读取。"}</p>
              {refund?.status === "unavailable" && <p role="status" className="text-sm mb-2">暂时无法核对退款记录。</p>}
              {!walletPending && !wallet && <Button variant="outline" onClick={handleManualCheck} disabled={manualChecking}>重新读取余额</Button>}
              <p className="text-[var(--muted-foreground)] text-xs mb-6">订单号：{orderInfo?.tradeOrderId}</p>
              <div className="flex gap-3 justify-center">
                <Button
                  onClick={() => router.push(orderInfo?.type === "membership" ? "/profile" : "/recharge")}
                >
                  查看钱包
                </Button>
                <Button
                  variant="outline"
                  onClick={() => router.push("/profile?tab=records")}
                  className="border-[var(--border)] text-[var(--foreground)]"
                >
                  查看收支记录
                </Button>
              </div>
            </>
          )}
          {refundDisplay && (
            <>
              {refundInProgress
                ? <Loader2 aria-hidden="true" className="w-12 h-12 text-amber-500 mx-auto mb-4 animate-spin" />
                : status === "refunded"
                  ? <CheckCircle aria-hidden="true" className="w-12 h-12 text-green-500 mx-auto mb-4" />
                  : <XCircle aria-hidden="true" className="w-12 h-12 text-amber-500 mx-auto mb-4" />}
              <h2 className="text-xl font-semibold text-[var(--foreground)] mb-2">{refundDisplay.title}</h2>
              <p role="status" className="text-sm text-[var(--muted-foreground)] mb-3">{refundDisplay.description}</p>
              {refund?.paid_amount != null && (
                <p className="text-sm mb-1">原支付金额 ¥{refund.paid_amount.toFixed(2)}</p>
              )}
              {refund?.wallet_amount != null && (
                <p className="text-sm mb-1">
                  {refundInProgress ? "已冻结" : status === "refund_released" ? "已恢复" : "钱包已冲回"}{" "}
                  {orderInfo?.type === "credits" ? `${refund.wallet_amount.toLocaleString("zh-CN")} 积分` : `¥${refund.wallet_amount.toFixed(2)}`}
                </p>
              )}
              {!refundInProgress && (
                <p className="text-sm mb-2" aria-live="polite">
                  {walletPending ? "正在读取钱包余额…" : balanceLabel || "暂时无法读取钱包余额。"}
                </p>
              )}
              <p className="text-xs text-[var(--muted-foreground)] mb-5">订单号：{orderInfo?.tradeOrderId}</p>
              <div className="flex flex-wrap gap-3 justify-center">
                <Button onClick={handleManualCheck} disabled={walletPending || manualChecking}>刷新退款结果</Button>
                <Button variant="outline" onClick={() => router.push("/profile?tab=records")}>查看收支记录</Button>
              </div>
            </>
          )}
          {status === "invalid" && (
            <>
              <XCircle className="w-16 h-16 text-amber-500 mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-[var(--foreground)] mb-2">缺少订单号</h2>
              <p className="text-[var(--muted-foreground)] text-sm mb-6">当前链接无法查询支付结果，请从订单页重新进入。</p>
              <Button
                variant="outline"
                onClick={() => router.push("/")}
                className="border-[var(--border)] text-[var(--foreground)]"
              >
                返回首页
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
      </div>
    }>
      <PaymentResultContent />
    </Suspense>
  );
}
