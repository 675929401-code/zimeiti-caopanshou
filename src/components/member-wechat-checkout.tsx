"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useApp } from "@/contexts/app-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { notifyPaymentCredited } from "@/lib/payment-wallet-client";

export type MemberCheckoutOffer = {
  id: string; version: number; revision: number; surface: "profile" | "trial_exhausted";
  purchaseKind?: "purchase" | "upgrade"; listPriceCents?: number | null; upgradeCreditCents?: number | null;
  grantPoints?: number | null; grantWalletCash?: number | null; days?: number;
  name: string; priceCents: number | null; pendingOrderId: string | null;
};
type PaymentMethod = { id: string; code: string; provider: string };
type CheckoutStatus = {
  trade_order_id: string; status: string; amount: number;
  membership?: { name: string; points: number; cashAmount: number; activated: boolean } | null;
  checkout?: { paymentUrl?: string; qrcodeUrl?: string } | null;
};

const money = (amount: number) => amount.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function checkoutStorageKey(scope: string, offer: MemberCheckoutOffer) {
  return ["membership-checkout.v1", scope, offer.id, offer.version, offer.revision, offer.surface].join(":");
}
function intentKey(storageKey: string) {
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) return { storageKey, key: saved };
    const key = "member-" + crypto.randomUUID();
    sessionStorage.setItem(storageKey, key);
    return { storageKey, key };
  } catch {
    return { storageKey, key: "member-" + crypto.randomUUID() };
  }
}

export function MemberWechatCheckout({ offer, token, onClose, onActivated, inline = false }: {
  offer: MemberCheckoutOffer; token: string; onClose: () => void; onActivated?: () => void; inline?: boolean;
}) {
  const { state, checkAuth } = useApp();
  const owner = state.auth.user?.id || "";
  const storageKey = checkoutStorageKey(owner, offer);
  const [orderId, setOrderId] = useState(offer.pendingOrderId || "");
  const [order, setOrder] = useState<CheckoutStatus | null>(null);
  const [failedQrImage, setFailedQrImage] = useState("");
  const [initialQr, setInitialQr] = useState<{ paymentUrl: string; qrcodeUrl: string } | null>(null);
  const inlinePanel = useRef<HTMLElement>(null);
  const intent = useRef<{ storageKey: string; key: string } | null>(null);
  const automaticStart = useRef(false);
  const creating = useRef(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [completed, setCompleted] = useState(false);


  useEffect(() => {
    if (inline) inlinePanel.current?.focus();
  }, [inline]);

  useEffect(() => {
    if (!orderId || !token || completed) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const check = async () => {
      try {
        const response = await fetch("/api/payment/status?order=" + encodeURIComponent(orderId), {
          headers: { Authorization: "Bearer " + token }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok) throw Error("会员订单暂时无法核对，请保留原订单。");
        const result = (await response.json()).order as CheckoutStatus;
        if (controller.signal.aborted || localStorage.getItem("auth_token") !== token || result.trade_order_id !== orderId) return;
        setOrder(result);
        setFeedback("");
        if (result.membership?.activated) {
          try { sessionStorage.removeItem(storageKey); } catch { /* Optional browser storage. */ }
          setCompleted(true);
          notifyPaymentCredited(token, true);
          void checkAuth();
          onActivated?.();
          return;
        }
        if (result.status === "expired" || result.status === "cancelled") {
          try { sessionStorage.removeItem(storageKey); } catch { /* Optional browser storage. */ }
          return;
        }
      } catch (error) {
        if (!controller.signal.aborted) setFeedback(error instanceof Error ? error.message : "会员订单暂时无法核对");
      }
      if (!controller.signal.aborted) timer = window.setTimeout(check, 5000);
    };
    void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [orderId, token, storageKey, completed, refresh, checkAuth, onActivated]);

  const create = useCallback(async () => {
    if (creating.current || !owner || localStorage.getItem("auth_token") !== token) return;
    creating.current = true;
    setBusy(true);
    setFeedback("");
    const request = intent.current ||= intentKey(storageKey);
    const headers = { Authorization: "Bearer " + token };
    try {
      const methodResponse = await fetch("/api/payment/methods", { cache: "no-store", headers, signal: AbortSignal.timeout(10_000) });
      const methods = methodResponse.ok ? (await methodResponse.json()).methods as PaymentMethod[] : [];
      const method = methods?.find(item => ["wechat", "wxpay", "wechat_epay"].includes(item.code) && ["xunhupay", "epay"].includes(item.provider));
      if (!method) throw Error("微信支付暂不可用，请稍后查看。");
      const response = await fetch("/api/payment/create", {
        method: "POST", headers: { ...headers, "Content-Type": "application/json", "Idempotency-Key": request.key },
        body: JSON.stringify({ type: "membership", profileKey: offer.id, profileVersion: offer.version,
          revision: offer.revision, surface: offer.surface, expectedPriceCents: offer.priceCents ?? undefined, paymentMethodId: method.id, paymentMethod: method.code, provider: method.provider }),
        signal: AbortSignal.timeout(25_000),
      });
      const result = await response.json();
      if (localStorage.getItem("auth_token") !== token) return;
      if (!response.ok) throw Error(result.error || "暂时无法生成微信支付订单。");
      if (result.tradeOrderId) setOrderId(result.tradeOrderId);
      if (result.success) setInitialQr({ paymentUrl: result.paymentUrl || "", qrcodeUrl: result.qrcodeUrl || "" });
      else setFeedback(result.error || "原订单正在核对。");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "暂时无法生成微信支付订单。");
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }, [owner, token, storageKey, offer.id, offer.version, offer.revision, offer.surface, offer.priceCents]);

  useEffect(() => {
    if (!orderId && owner && !automaticStart.current) {
      automaticStart.current = true;
      void create();
    }
  }, [orderId, owner, create]);

  const activated = order?.membership?.activated === true;
  const review = order?.status === "reconciliation_required";
  const expired = order?.status === "expired" || order?.status === "cancelled";
  const qr = review || expired || activated ? null : order?.checkout || initialQr;
  const qrImage = qr?.qrcodeUrl && qr.qrcodeUrl !== failedQrImage ? qr.qrcodeUrl : null;
  const amount = order?.amount ?? (offer.priceCents ?? 0) / 100;
  const upgrade = offer.purchaseKind === "upgrade";
  const title = activated ? "会员已开通" : review ? "会员开通待核对" : upgrade ? "微信扫码升级" : "微信扫码开通";
  const planName = order?.membership?.name || offer.name;
  const qrContent = qrImage ? (
        // The provider owns the QR image. Its payment URL remains available if the image fails.
        // eslint-disable-next-line @next/next/no-img-element
        <img className={`mx-auto rounded-lg border border-[var(--border)] bg-white object-contain p-2 ${inline ? "size-40" : "size-48"}`}
          src={qrImage} alt="微信支付二维码" referrerPolicy="no-referrer" onError={() => setFailedQrImage(qrImage)} />
      )
        : qr?.paymentUrl ? <div className="mx-auto w-fit rounded-xl border border-[var(--border)] bg-white p-1"><QRCodeSVG value={qr.paymentUrl} size={inline ? 152 : 184} marginSize={4} title="微信支付二维码" /></div> : null;
  const paymentContent = <>
      <p className={`text-2xl leading-tight font-semibold tabular-nums ${inline ? "" : "text-center"}`}>{!activated && !expired && !review ? "应付 " : ""}¥{money(amount)}</p>
      {!activated && !expired && !review && <div className="space-y-1 text-center text-sm tabular-nums">
        {upgrade && offer.listPriceCents != null && offer.upgradeCreditCents != null &&
          <p>原价 ¥{money(offer.listPriceCents / 100)}，抵扣 ¥{money(offer.upgradeCreditCents / 100)}</p>}
        {offer.grantPoints != null && offer.grantWalletCash != null &&
          <p>本次到账 {offer.grantPoints.toLocaleString("zh-CN")} 积分、¥{money(offer.grantWalletCash)} 钱包余额</p>}
        {offer.days != null && <p>{offer.days ? `有效期 ${offer.days} 天` : "长期有效"}</p>}
      </div>}
      {!inline && qrContent}
      {activated && order?.membership && <p role="status" className="text-sm">套餐权益已生效。已到账 {order.membership.points.toLocaleString("zh-CN")} 积分、¥{money(order.membership.cashAmount)} 钱包余额。</p>}
      {(qrImage || qr?.paymentUrl) && <p className={`text-sm ${inline ? "" : "text-center"}`}>请用微信扫一扫。付款确认后自动开通，赠送权益同步到账。</p>}
      {qr && !qrImage && !qr.paymentUrl && <p role="status" className="text-center text-sm">付款码暂时无法显示，请在原订单核对付款状态。</p>}
      {review && <p role="status" className="text-sm">请保留原订单，系统正在核对会员开通。已付款请勿重复支付。</p>}
      {expired && <p role="status" className="text-sm">订单已结束。若已付款，请在原订单核对支付结果。</p>}
      {busy && <p role="status" className="text-sm">正在生成付款码…</p>}
      {feedback && <p role="status" className="text-sm text-[var(--text-secondary)]">{feedback}</p>}
      {orderId && <Link href={"/payment/result?order=" + encodeURIComponent(orderId)} className={`w-fit text-sm underline underline-offset-4 ${inline ? "" : "mx-auto"}`}>查看订单详情</Link>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{activated ? "完成" : inline ? "收起付款" : "关闭"}</Button>
        {!orderId && !busy && feedback && <Button onClick={() => void create()}>重试生成二维码</Button>}
        {orderId && !activated && !expired && <Button onClick={() => setRefresh(key => key + 1)}>刷新付款状态</Button>}
      </div>
  </>;

  if (inline) return <section id="member-wechat-payment" ref={inlinePanel} tabIndex={-1}
    aria-label="会员微信付款" className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3 outline-none">
    {qrContent && <div className="shrink-0">{qrContent}</div>}
    <div className="grid min-w-60 flex-1 gap-2">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 aria-live="polite" className="text-base font-semibold">{title}</h4>
        <p className="text-xs text-[var(--text-secondary)]">{planName}</p>
      </header>
      {paymentContent}
    </div>
  </section>;

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-sm px-6 py-6">
      <DialogHeader className="items-center gap-2 text-center sm:text-center">
        <DialogTitle style={{ fontFamily: "inherit" }}>{title}</DialogTitle>
        <DialogDescription>{planName}</DialogDescription>
      </DialogHeader>
      {paymentContent}
    </DialogContent>
  </Dialog>;
}
