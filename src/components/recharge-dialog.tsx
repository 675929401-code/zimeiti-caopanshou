"use client";

import { formatCreditBalance } from "@/lib/wallet-display";
/**
 * 🔒 核心底层代码 — 锁定保护
 *
 * 本文件是充值弹窗组件，积分/现金双模式 + 轮询 + 余额刷新。
 * 修改此文件需要用户明确同意，详见 AGENTS.md "🔒 锁定模块清单 #12 支付系统"。
 *
 * 锁定范围：整个文件
 * 锁定原因：充值链路涉及资金安全，积分/现金双模式必须隔离
 */

import { useState, useEffect, useRef } from "react";
import { RechargeSuccess, useRechargeAcknowledgement } from "@/components/wallet-card-receipt";
import { matchesCheckout, receiptSettled } from "@/lib/payment-receipt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { notifyPaymentCredited, paymentPollDelay, readPaymentWallet, readRecentRechargeCheckout, rememberRechargeCheckout, watchCheckoutReload, type PaymentWallet, type RechargeCheckoutType } from "@/lib/payment-wallet-client";
import { CASH_RECHARGE_STEP_YUAN, RECHARGE_MAX_YUAN, RECHARGE_MIN_YUAN, rechargeAmountError, rechargeCreditsForAmount, normalizeRechargeAmount } from "@/lib/recharge-amount";
import styles from "./recharge-card.module.css";
import { reportPaymentCreateFailed } from "@/lib/diagnostic-sentry";
import { Input } from "@/components/ui/input";
import { Coins, Wallet, CreditCard, Loader2, CheckCircle2, XCircle, ArrowLeft, RefreshCw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

interface RechargeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  credits: number;
  cashBalance: number;
  /** credits=仅积分充值, cash=仅现金充值, both=同时显示(默认) */
  mode?: "credits" | "cash" | "both";
  onCreditsUpdated?: (newCredits: number) => void;
  onCashUpdated?: (newCash: number) => void;
}

// 积分充值默认值（动态从API读取覆盖）
const DEFAULT_CREDITS_PER_YUAN = 50; // 1元=50积分 → 100元=5000积分

// 支付方式类型
interface PaymentMethodConfig {
  id: string;
  label: string;
  icon: string;
  available: boolean;
  code: string;
  provider?: string;
}

// 默认支付方式只用于占位展示。支付配置必须由服务端确认后才允许下单。
const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig[] = [
  { id: "wechat", label: "微信支付", icon: "wechat", available: false, code: "wechat", provider: "xunhupay" },
  { id: "alipay", label: "支付宝", icon: "alipay", available: false, code: "alipay", provider: "xunhupay" },
];

type PaymentMethod = "Wechat" | "Alipay" | string;

// 支付视图状态
type PaymentView = "form" | "qrcode" | "success";

type StoredPaymentCreateAttempt = {
  intent: string;
  idempotencyKey: string;
  createdAt: number;
};

const PAYMENT_CREATE_ATTEMPT_STORAGE_KEY = "payment-create-attempt.v1";
const PAYMENT_CREATE_ATTEMPT_TTL_MS = 35 * 60 * 1000;

function createPaymentIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return `recharge-${crypto.randomUUID()}`;
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  return `recharge-${Array.from(random, value => value.toString(16).padStart(2, "0")).join("")}`;
}

function getOrCreatePaymentIdempotencyKey(intent: string): string {
  const now = Date.now();
  try {
    const raw = sessionStorage.getItem(PAYMENT_CREATE_ATTEMPT_STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) as Partial<StoredPaymentCreateAttempt> : null;
    if (stored?.intent === intent
      && typeof stored.idempotencyKey === "string"
      && /^recharge-[A-Za-z0-9-]{16,120}$/u.test(stored.idempotencyKey)
      && typeof stored.createdAt === "number"
      && now - stored.createdAt >= 0
      && now - stored.createdAt < PAYMENT_CREATE_ATTEMPT_TTL_MS) {
      return stored.idempotencyKey;
    }
  } catch {
    // A privacy mode may disable sessionStorage. The in-memory click lock still
    // protects the current render, while the server remains the final guard.
  }

  const idempotencyKey = createPaymentIdempotencyKey();
  try {
    sessionStorage.setItem(PAYMENT_CREATE_ATTEMPT_STORAGE_KEY, JSON.stringify({
      intent,
      idempotencyKey,
      createdAt: now,
    } satisfies StoredPaymentCreateAttempt));
  } catch {
    // See the storage note above.
  }
  return idempotencyKey;
}

function clearPaymentIdempotencyKey(idempotencyKey: string): void {
  try {
    const raw = sessionStorage.getItem(PAYMENT_CREATE_ATTEMPT_STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) as Partial<StoredPaymentCreateAttempt> : null;
    if (stored?.idempotencyKey === idempotencyKey) {
      sessionStorage.removeItem(PAYMENT_CREATE_ATTEMPT_STORAGE_KEY);
    }
  } catch {
    // Storage cleanup is best effort; expiry prevents stale reuse.
  }
}

function shouldClosePaymentCode(order: { status?: string; settlement_status?: string; expire_at?: string | null }) {
  return order.status === "reconciliation_required" || order.settlement_status === "reconciliation_required"
    || order.status === "expired" || order.status === "failed"
    || (typeof order.expire_at === "string" && Date.parse(order.expire_at) <= Date.now());
}

function CheckoutQr({ paymentUrl, imageUrl }: { paymentUrl: string; imageUrl: string }) {
  const [imageState, setImageState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  return <div className="relative flex h-[200px] w-[200px] items-center justify-center">
    {imageState !== "ready" && (paymentUrl
      ? <QRCodeSVG value={paymentUrl} size={200} level="M" marginSize={4} title="支付二维码" />
      : imageState === "failed"
        ? <Button variant="outline" onClick={() => { setImageState("loading"); setAttempt(value => value + 1); }}>重新加载二维码</Button>
        : <span role="status" className="text-sm text-gray-600">正在加载支付二维码…</span>)}
    {imageUrl && <img key={attempt} src={imageUrl} alt="支付二维码"
      className={`absolute inset-0 h-full w-full ${imageState === "ready" ? "" : "invisible"}`}
      onLoad={() => setImageState("ready")} onError={() => setImageState("failed")} />}
  </div>;
}

export function RechargeDialog({
  open,
  onOpenChange,
  credits,
  cashBalance,
  mode = "both",
  onCreditsUpdated,
  onCashUpdated,
}: RechargeDialogProps) {
  // 决定显示哪些 tab
  const showCreditsTab = mode === "credits" || mode === "both";
  const showCashTab = mode === "cash" || mode === "both";
  const defaultTab = mode === "cash" ? "cash" : "credits";

  const [tab, setTab] = useState<"credits" | "cash">(defaultTab);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("wechat");
  const [customAmount, setCustomAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);
  const [checkingBalance, setCheckingBalance] = useState(false);
  const [creditsPerYuan, setCreditsPerYuan] = useState(DEFAULT_CREDITS_PER_YUAN);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>(DEFAULT_PAYMENT_METHODS);
  const [creditsConfigReady, setCreditsConfigReady] = useState(false);
  const [configLoading, setConfigLoading] = useState(true);
  const [paymentConfigReady, setPaymentConfigReady] = useState(false);

  // 二维码支付相关状态
  const [paymentView, setPaymentView] = useState<PaymentView>("form");
  const [qrcodeData, setQrcodeData] = useState<{
    tradeOrderId: string;
    paymentUrl: string;
    qrcodeUrl: string;
    payAmount: number;
    payType: RechargeCheckoutType;
    creditsAmount: number | null;
    methodLabel: string;
    idempotencyKey: string;
  } | null>(null);
  const [pollingStatus, setPollingStatus] = useState<"polling" | "expired" | "failed" | "unavailable" | "reconciliation" | "refund">("polling");
  const [paymentCodeClosed, setPaymentCodeClosed] = useState(false);
  const checkPaymentRef = useRef<(() => void) | null>(null);
  const checkoutEpoch = useRef(0);
  const confirmedToken = useRef("");
  const [creditedAt, setCreditedAt] = useState<string | null>(null);
  const {reset:resetReceipt, ...ack} = useRechargeAcknowledgement();
  const [settledWallet, setSettledWallet] = useState<PaymentWallet | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletRead, setWalletRead] = useState(0);
  const balanceCallbacks = useRef({ onCreditsUpdated, onCashUpdated });
  balanceCallbacks.current = { onCreditsUpdated, onCashUpdated };
  const focusReturnRef = useRef<HTMLElement | null>(null);
  const [recentCheckout, setRecentCheckout] = useState<{ type: RechargeCheckoutType; orderId: string } | null>(null);
  // React state alone cannot stop two clicks in the same render frame. Keep a
  // synchronous lock so one user action can create at most one provider order.
  const createInFlightRef = useRef(false);

  useEffect(() => {
    if (open && paymentView === "qrcode" && qrcodeData) return watchCheckoutReload(qrcodeData.tradeOrderId);
  }, [open, paymentView, qrcodeData]);

  // Read the same public exchange rate and payment configuration as checkout.
  useEffect(() => {
    if (!open) return;
    let disposed = false;
    setConfigLoading(true);
    setCreditsConfigReady(false);
    setPaymentConfigReady(false);
    setPaymentMethods(DEFAULT_PAYMENT_METHODS);
    const rulesRequest = fetch('/api/credits/rules')
      .then(res => { if (!res.ok) throw new Error('积分规则加载失败'); return res.json(); })
      .then(data => {
        if (disposed) return;
        const value = Number(data.creditsPerYuan ?? data.rules?.creditsPerYuan);
        if (!Number.isFinite(value) || value <= 0) throw new Error('积分规则无效');
        setCreditsPerYuan(value); setCreditsConfigReady(true);
      }).catch(() => { if (!disposed) setCreditsConfigReady(false); });
    const methodsRequest = fetch('/api/payment/methods')
      .then(res => { if (!res.ok) throw new Error('支付方式加载失败'); return res.json(); })
      .then(data => {
        if (disposed) return;
        if (!Array.isArray(data.methods) || !data.methods.length) throw new Error('没有可用支付方式');
        const methods = data.methods.map((m: { id: string; name: string; code: string; icon: string; provider: string; is_active: boolean; sort_order: number }) => ({
          id: m.id, label: m.name, icon: m.icon || 'wallet', available: m.is_active !== false, code: m.code, provider: m.provider || 'xunhupay',
        }));
        setPaymentMethods(methods); setPaymentConfigReady(methods.some((method: PaymentMethodConfig) => method.available));
      }).catch(() => { if (!disposed) { setPaymentMethods(DEFAULT_PAYMENT_METHODS); setPaymentConfigReady(false); } });
    void Promise.allSettled([rulesRequest, methodsRequest]).then(() => { if (!disposed) setConfigLoading(false); });
    return () => { disposed = true; };
  }, [open]);

  // 当支付方式列表变化时，确保当前选择有效
  useEffect(() => {
    const activeMethods = paymentMethods.filter(m => m.available);
    if (activeMethods.length > 0 && !activeMethods.some(m => m.id === paymentMethod)) {
      setPaymentMethod(activeMethods[0].id);
    }
  }, [paymentMethods, paymentMethod]);

  useEffect(() => {
    if (!open) {
      setCheckingBalance(false);
      setPaymentView("form");
      setQrcodeData(null);
      setResult(null);
      setPollingStatus("polling");
      setSettledWallet(null);
      confirmedToken.current = "";
    }
    return () => { checkoutEpoch.current++; };
  }, [open]);

  const activeTab = mode === "both" ? tab : mode;
  useEffect(() => {
    if (!open) return;
    const readOrder = () => {
      const token = localStorage.getItem("auth_token") || "";
      const orderId = readRecentRechargeCheckout(token, activeTab);
      setRecentCheckout(orderId ? { type: activeTab, orderId } : null);
    };
    const accountChanged = (event: StorageEvent) => {
      if (event.key === null || event.key === "auth_token" || event.key === "auth_user") readOrder();
    };
    readOrder();
    window.addEventListener("auth-state-changed", readOrder);
    window.addEventListener("storage", accountChanged);
    return () => {
      window.removeEventListener("auth-state-changed", readOrder);
      window.removeEventListener("storage", accountChanged);
    };
  }, [activeTab, open]);

  // 积分充值：金额选项（元），100元=5000积分
  const creditPresets = [100, 200, 500, 1000];
  // 现金充值：金额选项（元）
  const cashPresets = [10, 50, 100, 200, 500, 1000];

  // 计算实际支付金额（元）
  const normalizedAmount = normalizeRechargeAmount(Number(customAmount));
  const amountError = rechargeAmountError(activeTab, normalizedAmount);
  const payAmount = amountError ? 0 : normalizedAmount ?? 0;

  // 根据支付金额计算获得的积分
  const getCreditsFromYuan = (yuan: number): number => rechargeCreditsForAmount(yuan, creditsPerYuan);

  const handlePresetClick = (amount: number) => {
    setCustomAmount(String(amount));
    setResult(null);
  };

  const handleTabChange = (newTab: "credits" | "cash") => {
    if (createInFlightRef.current) return;
    setTab(newTab);
    setCustomAmount("");
    setResult(null);
  };

  useEffect(() => {
    if (!open || paymentView !== "success" || !qrcodeData || !confirmedToken.current) return;
    const token = confirmedToken.current;
    let active = true;
    const current = () => active && localStorage.getItem("auth_token") === token;
    setWalletLoading(true);

    async function refreshWallet() {
      for (let attempt = 0; attempt < 3 && current(); attempt++) {
        const wallet = await readPaymentWallet(token);
        if (!current()) return;
        if (wallet) {
          setSettledWallet(wallet);
          setWalletLoading(false);
          if (qrcodeData?.payType === "credits") balanceCallbacks.current.onCreditsUpdated?.(wallet.credits);
          else balanceCallbacks.current.onCashUpdated?.(wallet.cashBalance);
          return;
        }
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
      if (current()) setWalletLoading(false);
    }
    void refreshWallet();
    const resetOnAccountChange = () => {
      if (current()) return;
      setSettledWallet(null);
      setQrcodeData(null);
      setPaymentView("form");
    };
    window.addEventListener("auth-state-changed", resetOnAccountChange);
    window.addEventListener("storage", resetOnAccountChange);
    return () => {
      active = false;
      window.removeEventListener("auth-state-changed", resetOnAccountChange);
      window.removeEventListener("storage", resetOnAccountChange);
    };
  }, [open, paymentView, qrcodeData, walletRead]);

  useEffect(() => {
    if (!open || paymentView !== "qrcode" || !qrcodeData) return;
    const checkout = qrcodeData;
    const token = localStorage.getItem("auth_token") || "";
    if (!token) return;
    const controller = new AbortController();
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let terminal = false;
    let running = false;
    const current = () => !controller.signal.aborted && localStorage.getItem("auth_token") === token;

    async function check(manual = false) {
      if (!current() || running || (terminal && !manual)) return;
      clearTimeout(timer);
      running = true;
      if (manual) setCheckingBalance(true);
      try {
        const res = await fetch(`/api/payment/status?order=${encodeURIComponent(checkout.tradeOrderId)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (!current()) return;
        if ([401, 403, 404].includes(res.status)) {
          setPaymentCodeClosed(true);
          setPollingStatus("unavailable");
          terminal = true;
          return;
        }
        const data = await res.json();
        if (!current()) return;
        if (!res.ok) {
          throw new Error("ORDER_STATUS_UNAVAILABLE");
        }
        if (!matchesCheckout(data.order, checkout)) {
          setPaymentCodeClosed(true);
          setPollingStatus("reconciliation");
          return;
        }
        if (shouldClosePaymentCode(data.order)) setPaymentCodeClosed(true);
        const refund = data.order.refund?.status;
        if (data.order.status === "refunded" || refund === "refunded" || refund === "processing" || refund === "reconciliation_required" || refund === "released") {
          terminal = true;
          clearPaymentIdempotencyKey(checkout.idempotencyKey);
          setPaymentCodeClosed(true);
          setPollingStatus("refund");
          return;
        }
        if (data.order?.status === "paid" && data.order?.balance_credited === true && receiptSettled(data.order)) {
          terminal = true;
          clearPaymentIdempotencyKey(checkout.idempotencyKey);
          resetReceipt();
          confirmedToken.current = token;
          setCreditedAt(data.order.credited_at ?? null);
          setWalletLoading(true);
          setPaymentView("success");
          notifyPaymentCredited(token);
          return;
        }
        if (data.order.status === "failed" || data.order.status === "expired") {
          terminal = true;
          clearPaymentIdempotencyKey(checkout.idempotencyKey);
          setPollingStatus(data.order.status);
          return;
        }
        terminal = false;
        if (data.order.status === "reconciliation_required" || data.order.settlement_status === "reconciliation_required"
          || data.order.status === "paid") {
          setPaymentCodeClosed(true);
          setPollingStatus("reconciliation");
        } else {
          setPollingStatus("polling");
        }
      } catch {
        if (current()) setPollingStatus(previous => previous === "reconciliation" || terminal ? previous : "unavailable");
      } finally {
        running = false;
        if (current()) {
          if (manual) setCheckingBalance(false);
          if (!terminal) timer = setTimeout(() => { void check(); }, paymentPollDelay(startedAt));
        }
      }
    }

    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const resetOnAccountChange = () => {
      if (current()) return;
      controller.abort();
      setCheckingBalance(false);
      setQrcodeData(null);
      setPaymentView("form");
    };
    checkPaymentRef.current = () => { void check(true); };
    timer = setTimeout(() => { void check(); }, 2000);
    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("auth-state-changed", resetOnAccountChange);
    window.addEventListener("storage", resetOnAccountChange);
    return () => {
      controller.abort();
      clearTimeout(timer);
      checkPaymentRef.current = null;
      document.removeEventListener("visibilitychange", checkWhenVisible);
      window.removeEventListener("auth-state-changed", resetOnAccountChange);
      window.removeEventListener("storage", resetOnAccountChange);
    };
  }, [open, paymentView, qrcodeData, resetReceipt]);

  const handleRecharge = async () => {
    if (createInFlightRef.current) return;

    const selectedMethod = paymentMethods.find(m => m.id === paymentMethod && m.available);
    if (payAmount <= 0 || !paymentConfigReady || !selectedMethod || (activeTab === "credits" && !creditsConfigReady)) {
      setResult({ success: false, message: "充值配置尚未就绪，请稍后重试或联系管理员" });
      return;
    }

    const epoch = checkoutEpoch.current;
    const token = localStorage.getItem("auth_token");
    if (!token) { setResult({ success: false, message: "请先登录后充值" }); return; }
    createInFlightRef.current = true;
    setLoading(true);
    setResult(null);

    try {
      // 从当前选中的支付方式获取 code 和 provider
      const payCode = selectedMethod.code;
      const provider = selectedMethod.provider;
      const methodLabel = selectedMethod.label;

      const authUser = localStorage.getItem("auth_user");
      let userId = "unknown";
      try {
        userId = String(authUser ? JSON.parse(authUser).id || "unknown" : "unknown");
      } catch {
        userId = "unknown";
      }
      const paymentIntent = [
        userId,
        activeTab,
        payAmount.toFixed(2),
        selectedMethod.id,
        payCode,
        provider || "",
      ].join("|");
      const idempotencyKey = getOrCreatePaymentIdempotencyKey(paymentIntent);
      const res = await fetch("/api/payment/create", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          type: activeTab,
          amount: payAmount,
          paymentMethodId: selectedMethod.id,
          paymentMethod: payCode,
          provider,
        }),
      });

      const data = await res.json();

      if (localStorage.getItem("auth_token") !== token) return;
      if (res.ok && typeof data.tradeOrderId === "string" && data.tradeOrderId && (data.paymentUrl || data.qrcodeUrl)) {
        if (data.type !== activeTab || Number(data.amount) !== payAmount ||
          (activeTab === "credits" ? !Number.isSafeInteger(data.creditsAmount) || data.creditsAmount <= 0 : data.creditsAmount != null)) {
          if (epoch === checkoutEpoch.current) {
            setResult({ success: false, message: "订单与所选充值账户或金额不一致。请在个人中心的充值记录核对本单。" });
          }
          return;
        }
        if (rememberRechargeCheckout(token, activeTab, data.tradeOrderId)) {
          setRecentCheckout({ type: activeTab, orderId: data.tradeOrderId });
        }
        if (epoch !== checkoutEpoch.current) return;
        // 切换到二维码支付视图
        setPaymentCodeClosed(false);
        setQrcodeData({
          tradeOrderId: data.tradeOrderId,
          paymentUrl: data.paymentUrl || "",
          qrcodeUrl: data.qrcodeUrl || "",
          payAmount: Number(data.amount),
          payType: activeTab,
          creditsAmount: activeTab === "credits" && Number(data.creditsAmount) > 0 ? Number(data.creditsAmount) : null,
          methodLabel,
          idempotencyKey,
        });
        setPaymentView("qrcode");
        setPollingStatus("polling");
      } else {
        if (epoch !== checkoutEpoch.current) return;
        if (data.code === "PAYMENT_CREATE_IDEMPOTENCY_CONFLICT") {
          clearPaymentIdempotencyKey(idempotencyKey);
        }
        setResult({
          success: false,
          message: data.error || "创建订单失败",
        });
        reportPaymentCreateFailed(activeTab || "credits", data.error || "创建订单失败");
      }
    } catch {
      if (checkoutEpoch.current !== epoch || localStorage.getItem("auth_token") !== token) return;
      setResult({ success: false, message: "网络错误，请重试" });
      reportPaymentCreateFailed(activeTab || "credits", "网络错误，创建订单异常");
    } finally {
      createInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleBackToForm = () => {
    checkoutEpoch.current++;
    setCheckingBalance(false);
    setPaymentView("form");
    setQrcodeData(null);
    setPollingStatus("polling");
  };

  const selectedMethodObj = paymentMethods.find(m => m.id === paymentMethod);
  const canCreatePayment = paymentConfigReady
    && Boolean(selectedMethodObj?.available)
    && (activeTab === "cash" || creditsConfigReady);

  const finishReceipt = (destination?:string) => {
    if (paymentView !== "success" || !qrcodeData) {onOpenChange(false);return;}
    void ack.finish(confirmedToken.current, {kind:"online", ref:qrcodeData.tradeOrderId}, () => {
      onOpenChange(false);
      if (destination) window.location.assign(destination);
    });
  };

  return (
    <Dialog open={open} onOpenChange={next=>{if(next)onOpenChange(true);else finishReceipt();}}>
      <DialogContent
        data-platform-popup={paymentView === "success" ? "account-reader" : undefined}
        showCloseButton={paymentView !== "success"}
        className={paymentView === "success" ? "push-notification-surface push-notification-reader"
          : `sm:max-w-[460px] p-0 gap-0 overflow-y-auto ${styles.cashier}`}
        onOpenAutoFocus={(event) => {
          const active = document.activeElement;
          focusReturnRef.current = active instanceof HTMLElement && active !== document.body
            && !(event.target instanceof HTMLElement && event.target.contains(active)) ? active : null;
        }}
        onCloseAutoFocus={(event) => {
          const target = focusReturnRef.current;
          focusReturnRef.current = null;
          if (target?.isConnected && !target.closest("[inert]")) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          }
        }}
      >
        {/* ========== 表单视图 ========== */}
        {paymentView === "form" && (
          <>
            {/* Header */}
            <DialogHeader className="px-6 pt-6 pb-0">
              <DialogTitle className="flex items-center gap-2 text-lg">
                <CreditCard className="w-5 h-5 text-[var(--primary)]" />
                {mode === "both" ? "充值中心" : activeTab === "cash" ? "现金充值" : "积分充值"}
              </DialogTitle>
              <DialogDescription className="sr-only">选择充值金额和支付方式，也可以查询最近创建的订单。</DialogDescription>
            </DialogHeader>

            {recentCheckout?.type === activeTab && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-4 text-sm">
                <span className="text-[var(--muted-foreground)]">已创建最近一笔充值订单</span>
                <a className="font-medium text-[var(--primary)] underline underline-offset-4"
                  href={`/payment/result?order=${encodeURIComponent(recentCheckout.orderId)}`}>
                  查看原订单
                </a>
              </div>
            )}

            {/* Tab 切换 - 积分/现金 */}
            {showCreditsTab && showCashTab && (
              <div className="px-6 pt-3">
                <div className="flex rounded-lg border border-[var(--border)] overflow-hidden">
                  <button
                    className={`flex-1 py-2 text-sm font-medium transition-colors flex items-center justify-center gap-1.5 ${
                      activeTab === "credits"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]"
                    }`}
                    onClick={() => handleTabChange("credits")}
                  >
                    <Coins className="w-3.5 h-3.5" />
                    积分充值
                  </button>
                  <button
                    className={`flex-1 py-2 text-sm font-medium transition-colors flex items-center justify-center gap-1.5 ${
                      activeTab === "cash"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]"
                    }`}
                    onClick={() => handleTabChange("cash")}
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    现金充值
                  </button>
                </div>
              </div>
            )}

            {/* 余额展示 — 统一卡片 */}
            <div className="px-6 pt-3">
              <div className={styles.balance}>
                <div className="flex items-center gap-4">
                  {showCreditsTab && (
                    <div className={`flex-1 ${showCashTab ? "border-r border-[var(--border)] pr-4" : ""}`}>
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <Coins className="w-3.5 h-3.5 text-[var(--primary)]" />
                        <span className="text-xs text-[var(--text-secondary)]">积分余额</span>
                      </div>
                      <span className="text-xl font-bold text-[var(--primary)]">{formatCreditBalance(credits)}</span>
                    </div>
                  )}
                  {showCashTab && (
                    <div className={`flex-1 ${showCreditsTab ? "pl-4" : ""}`}>
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <Wallet className="w-3.5 h-3.5 text-[var(--primary)]" />
                        <span className="text-xs text-[var(--text-secondary)]">现金余额</span>
                      </div>
                      <span className="text-xl font-bold text-[var(--primary)]">¥{cashBalance.toFixed(2)}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 充值说明 */}
            <div className="px-6 pt-2">
              <p className="text-xs text-[var(--text-secondary)]">
                {activeTab === "credits"
                  ? `积分充值 ${RECHARGE_MIN_YUAN.credits} 元起。当前 100元 = ${getCreditsFromYuan(100).toLocaleString()}积分。`
                  : `现金充值 ${RECHARGE_MIN_YUAN.cash} 元起，金额须为 ${CASH_RECHARGE_STEP_YUAN} 元的倍数。`}
              </p>
            </div>

            {/* 快捷金额 */}
            <div className="px-6 pt-3">
              <div className={styles.amounts} data-wallet={activeTab} role="group" aria-label="快捷金额">
                {(activeTab === "credits" ? creditPresets : cashPresets).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={payAmount === preset}
                    aria-label={activeTab === "credits" ? `¥${preset} → ${getCreditsFromYuan(preset).toLocaleString()}积分` : `¥${preset}`}
                    className={styles.denomination}
                    onClick={() => handlePresetClick(preset)}
                  >
                    <strong>¥{preset}</strong>
                    {activeTab === "credits" && <small>{getCreditsFromYuan(preset).toLocaleString()} 积分</small>}
                    {payAmount === preset && <CheckCircle2 aria-hidden="true" className={styles.selectedMark} />}
                  </button>
                ))}
              </div>
            </div>

            {/* 自定义金额 */}
            <div className="px-6 pt-3">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                  ¥
                </span>
                <Input
                  type="number"
                  aria-label="自定义充值金额"
                  aria-invalid={Boolean(customAmount && amountError)}
                  aria-describedby={customAmount && amountError ? "recharge-amount-error" : undefined}
                  placeholder="输入金额（元）"
                  inputMode={activeTab === "cash" ? "numeric" : "decimal"}
                  step={activeTab === "cash" ? CASH_RECHARGE_STEP_YUAN : 0.01}
                  max={RECHARGE_MAX_YUAN}
                  value={customAmount}
                  onChange={(e) => { setCustomAmount(e.target.value); setResult(null); }}
                  className="pl-8 pr-12 h-10"
                  min={RECHARGE_MIN_YUAN[activeTab]}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                  元
                </span>
              </div>
              {customAmount && payAmount > 0 && (
                <p className="text-xs mt-1.5 text-[var(--text-secondary)]">
                  {activeTab === "credits"
                    ? <>需支付：<span className="font-semibold text-[var(--primary)]">¥{payAmount.toFixed(2)}</span>，获得 <span className="font-semibold text-[var(--primary)]">{getCreditsFromYuan(payAmount).toLocaleString()}</span> 积分</>
                    : <>需支付：<span className="font-semibold text-[var(--primary)]">¥{payAmount.toFixed(2)}</span></>}
                </p>
              )}
              {customAmount && payAmount <= 0 && (
                <p role="status" id="recharge-amount-error" className={styles.amountError}>
                  {amountError}
                </p>
              )}
            </div>

            {/* 支付方式选择 */}
            <div className="px-6 pt-3">
              <p className="text-xs text-[var(--text-secondary)] mb-2">支付方式</p>
              <div className="flex gap-2">
                {paymentMethods.map((method) => (
                  <button
                    key={method.id}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg border text-sm font-medium transition-all ${
                      paymentMethod === method.id
                        ? "border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]"
                        : method.available
                        ? "border-[var(--border)] hover:border-[var(--primary)]/50 text-[var(--foreground)]"
                        : "border-[var(--border)] text-[var(--text-secondary)] opacity-50 cursor-not-allowed"
                    }`}
                    onClick={() => method.available && setPaymentMethod(method.id)}
                    disabled={!method.available}
                  >
                    {/* 微信图标 */}
                    {method.icon === "wechat" && (
                      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
                        <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05a6.158 6.158 0 0 1-.235-1.676c0-3.793 3.527-6.87 7.879-6.87.243 0 .482.012.718.031C17.084 4.635 13.227 2.188 8.691 2.188zm-2.87 4.401a.994.994 0 1 1 0 1.988.994.994 0 0 1 0-1.988zm5.742 0a.994.994 0 1 1 0 1.988.994.994 0 0 1 0-1.988zM16.88 9.188c-3.868 0-7.005 2.666-7.005 5.953 0 3.286 3.137 5.952 7.005 5.952.78 0 1.54-.113 2.27-.316a.717.717 0 0 1 .586.078l1.478.869a.264.264 0 0 0 .137.044c.131 0 .24-.108.24-.24 0-.059-.023-.117-.039-.174l-.305-1.147a.488.488 0 0 1 .175-.546C23.016 18.553 24 16.932 24 15.14c0-3.287-3.137-5.953-7.12-5.953zm-2.79 3.338a.823.823 0 1 1 0 1.646.823.823 0 0 1 0-1.646zm5.58 0a.823.823 0 1 1 0 1.646.823.823 0 0 1 0-1.646z"/>
                      </svg>
                    )}
                    {/* 支付宝图标 */}
                    {method.icon === "alipay" && (
                      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
                        <path d="M21.422 15.358c-1.585-.697-3.455-1.428-3.455-1.428s1.265-2.398 1.576-4.236H13.88V8.013h6.27V6.87h-6.27V3.5h-2.19s-.062.015-.062.073V6.87H5.46v1.143h6.168v1.681H7.16v1.084h9.223c-.244 1.187-.913 2.754-.913 2.754s-3.166-1.143-5.232-1.143c-3.166 0-4.89 1.681-4.89 3.362 0 2.108 1.944 3.627 5.03 3.627 2.559 0 4.677-1.252 6.229-3.088 2.3 1.143 6.412 2.754 6.412 2.754V24H2.4A2.4 2.4 0 0 1 0 21.6V2.4A2.4 2.4 0 0 1 2.4 0h19.2A2.4 2.4 0 0 1 24 2.4v19.2a2.4 2.4 0 0 1-.634 1.602c-.008.008-1.944-2.376-1.944-2.376v-5.468zM8.972 17.943c-2.743 0-3.965-1.18-3.965-2.643 0-1.464 1.467-2.602 3.728-2.602 1.952 0 3.905.72 3.905.72-1.22 2.522-2.258 4.525-3.668 4.525z"/>
                      </svg>
                    )}
                    {/* QQ钱包图标 */}
                    {method.icon === "qqpay" && (
                      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current text-sky-400">
                        <circle cx="12" cy="12" r="10"/><text x="12" y="16" textAnchor="middle" fontSize="10" fill="white" fontWeight="bold">Q</text>
                      </svg>
                    )}
                    {method.label}
                    {!method.available && (
                      <span className="text-[10px] opacity-60 ml-0.5">暂未开通</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* 结果提示 */}
            {result && (
              <div className={`mx-6 p-3 rounded-lg flex items-start gap-2 ${
                result.success
                  ? "bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400"
                  : "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400"
              }`}>
                {result.success ? (
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                )}
                <div className="flex-1">
                  <span className="text-sm">{result.message}</span>
                </div>
              </div>
            )}

            {/* 充值按钮 */}
            <div className="px-6 pb-6 pt-3">
              <Button
                className="w-full h-11 text-base font-semibold"
                onClick={handleRecharge}
                disabled={loading || payAmount <= 0 || !canCreatePayment}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    正在创建订单...
                  </>
                ) : configLoading ? (
                  "正在读取充值配置…"
                ) : !canCreatePayment ? (
                  "充值配置暂不可用"
                ) : payAmount > 0 ? (
                  <>
                    <CreditCard className="w-4 h-4 mr-2" />
                    立即充值 ¥{payAmount.toFixed(2)}
                  </>
                ) : (
                  `选择充值金额`
                )}
              </Button>
            </div>
          </>
        )}

        {/* ========== 二维码支付视图 ========== */}
        {paymentView === "qrcode" && qrcodeData && (
          <>
            {/* Header with back button */}
            <DialogHeader className="px-6 pt-6 pb-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="返回充值表单"
                  onClick={handleBackToForm}
                  className="p-1 rounded-md hover:bg-[var(--border)] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <DialogTitle className="text-lg">{qrcodeData.methodLabel}</DialogTitle>
              </div>
              <DialogDescription className="sr-only">按所选支付方式完成付款，再核对本单是否到账。</DialogDescription>
            </DialogHeader>

            <div className="px-6 pt-4 pb-6">
              {/* 支付金额 */}
              <div className="text-center mb-4">
                <p className="text-sm text-[var(--text-secondary)]">
                  {qrcodeData.payType === "credits" ? "积分充值" : "现金充值"}
                </p>
                <p className="text-3xl font-bold text-[var(--foreground)] mt-1">
                  ¥{qrcodeData.payAmount.toFixed(2)}
                </p>
                <p className="text-sm">{qrcodeData.payType === "cash"
                  ? `到账 ¥${qrcodeData.payAmount.toFixed(2)} 现金余额`
                  : `到账 ${qrcodeData.creditsAmount?.toLocaleString("zh-CN")} 积分`}</p>
              </div>

              {!paymentCodeClosed && (
                <section aria-label="扫码支付" className="mb-4 flex flex-col items-center gap-3">
                  <div className="rounded-lg border border-[var(--border)] bg-white p-2">
                    <CheckoutQr key={qrcodeData.tradeOrderId} paymentUrl={qrcodeData.paymentUrl} imageUrl={qrcodeData.qrcodeUrl} />
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">打开{qrcodeData.methodLabel}扫码，付款后自动核对到账。</p>
                </section>
              )}

              <div role="status" className="mb-4 flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2.5 text-center text-sm">
                {pollingStatus === "polling" || pollingStatus === "reconciliation"
                  ? <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-[var(--primary)]" /> : null}
                {pollingStatus === "polling" && (paymentCodeClosed ? "正在核对本单，请勿重复支付" : "等待支付确认 · 自动查询中")}
                {pollingStatus === "expired" && "二维码已过期。已付款请先核对原单。"}
                {pollingStatus === "failed" && "订单支付未完成。已付款请先核对原单。"}
                {pollingStatus === "unavailable" && "暂时无法确认到账，已付款请勿重复支付。"}
                {pollingStatus === "reconciliation" && "正在核对本单到账，请勿重复支付。"}
                {pollingStatus === "refund" && "本单有退款记录，请查看订单详情。"}
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={() => checkPaymentRef.current?.()} disabled={checkingBalance}>
                  {checkingBalance ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  {checkingBalance ? "查询中…" : "刷新支付结果"}
                </Button>
                <Button variant="ghost" asChild>
                  <a href={`/payment/result?order=${encodeURIComponent(qrcodeData.tradeOrderId)}`}>查看原订单</a>
                </Button>
              </div>
              <details className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-secondary)]">
                <summary className="cursor-pointer">支付遇到问题</summary>
                <p className="mt-2">联系管理员时请提供订单号。微信 <span className="font-medium">Yuange1991xx</span></p>
                <p className="mt-1 break-all">订单号 {qrcodeData.tradeOrderId}</p>
              </details>
            </div>
          </>
        )}

        {/* ========== 支付成功视图 ========== */}
        {paymentView === "success" && qrcodeData && (
          <RechargeSuccess
            title={qrcodeData.payType === "credits" ? "积分充值已到账" : "现金充值已到账"}
            content={qrcodeData.payType === "credits"
              ? `本次充值 ¥${qrcodeData.payAmount.toFixed(2)}，已到账 ${qrcodeData.creditsAmount?.toLocaleString("zh-CN")} 积分。`
              : `本次充值 ¥${qrcodeData.payAmount.toFixed(2)}，已到账现金钱包。`}
            creditedAt={creditedAt}
            ack={ack}
            onRead={() => finishReceipt()}
            onLater={() => onOpenChange(false)}
            onDetails={() => finishReceipt("/payment/result?order=" + encodeURIComponent(qrcodeData.tradeOrderId))}
          >
            <p aria-live="polite">
              {qrcodeData.payType === "credits" ? "当前可用积分" : "当前现金余额"} {walletLoading ? "读取中…" : settledWallet
                ? qrcodeData.payType === "credits" ? formatCreditBalance(settledWallet.credits) : `¥${settledWallet.cashBalance.toFixed(2)}`
                : "暂时无法读取"}
              {!walletLoading && !settledWallet &&
                <button type="button" className="ml-2 underline" onClick={() => setWalletRead(value => value + 1)}>重新读取余额</button>}
            </p>
          </RechargeSuccess>
        )}
      </DialogContent>
    </Dialog>
  );
}
