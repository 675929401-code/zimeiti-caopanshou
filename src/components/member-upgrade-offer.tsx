"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CircleCheck, ScanLine } from "lucide-react";
import { BrandContactButton } from "@/components/brand-contact-panel";
import { useApp } from "@/contexts/app-context";
import { MemberWechatCheckout } from "@/components/member-wechat-checkout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { APP_DIALOG_CLAIMED_EVENT, APP_DIALOG_RELEASED_EVENT, claimAppDialog, currentAppDialogOwner, releaseAppDialog } from "@/lib/client-dialog-queue";
import type { CurrentMembership } from "@/lib/member-package-delivery";

type Offer = {
  id: string; version: number; revision: number; name: string; description: string;
  priceCents: number | null; days: number; points: number; walletCash: number; headline: string; blurb: string;
  canPurchase: boolean; pendingOrderId: string | null; surface: "profile" | "trial_exhausted";
  paymentMethod: "wechat" | null;
  blockedByPendingOrder?: boolean;
  checkoutState: "available" | "staff" | "opened" | "covered" | "unavailable";
};

const yuan = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", minimumFractionDigits: 0 });
const membershipDate = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const membershipLabel: Record<CurrentMembership["status"], string> = {
  registered: "未开通套餐",
  trial: "体验套餐",
  formal: "正式会员",
  vip: "超级 VIP",
  expired: "套餐已到期",
};

async function loadOffer(token: string, trigger: boolean, signal: AbortSignal) {
  const response = await fetch("/api/member-upgrade" + (trigger ? "?trigger=trial_exhausted" : ""), {
    headers: { Authorization: "Bearer " + token }, cache: "no-store", signal,
  });
  if (!response.ok) throw Error("会员套餐暂时无法读取");
  const result = await response.json() as { offer: Offer | null; offers?: Offer[]; membership?: CurrentMembership | null };
  return { offers: result.offers ?? (result.offer ? [result.offer] : []), membership: result.membership ?? null };
}

function OfferTerms({ offer }: { offer: Offer }) {
  return <div className="space-y-2">
    {offer.priceCents !== null && <p className="text-2xl font-semibold tabular-nums">{yuan.format(offer.priceCents / 100)}</p>}
    {offer.description && <p className="text-sm text-[var(--text-secondary)]">{offer.description}</p>}
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <li>{offer.days ? offer.days + " 天会员" : "长期有效"}</li>
      {offer.points > 0 && <li>含 {offer.points.toLocaleString("zh-CN")} 积分</li>}
      {offer.walletCash > 0 && <li>含 {yuan.format(offer.walletCash)} 钱包余额</li>}
    </ul>
  </div>;
}

export function ProfileMembershipOffer({ token, canActivate }: { token: string; canActivate: boolean }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [membership, setMembership] = useState<CurrentMembership | null>(null);
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const refreshOffer = useCallback(() => setReload(count => count + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void loadOffer(token, false, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setOffers(result.offers);
        setMembership(result.membership);
        setFailed(false);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [token, reload]);
  const offer = offers.find(candidate => candidate.id === selectedOfferId) ??
    offers.find(candidate => candidate.pendingOrderId) ??
    offers.find(candidate => candidate.id === membership?.profileKey) ?? offers[0];
  if (!offer && !membership && !failed) return null;
  const expiresAt = membership?.expiresAt ? Date.parse(membership.expiresAt) : NaN;
  const expiry = Number.isFinite(expiresAt) ? membershipDate.format(expiresAt) : null;
  const paidMembership = membership?.status === "formal" || membership?.status === "vip";
  const showCheckout = offer && (purchaseOpen || offer.pendingOrderId || (offer.checkoutState !== "opened" && offer.checkoutState !== "covered"));
  return <Card id="membership-upgrade" className="scroll-mt-4 gap-0 border-[var(--border)] bg-[var(--card)] py-4">
    <CardContent className="px-5 sm:px-6">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--primary)_11%,transparent)] text-[var(--primary)]">
            <BadgeCheck className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold">{offer?.headline || "会员与升级"}</h2>
            {offer?.blurb && offer.blurb !== offer.description && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{offer.blurb}</p>}
          </div>
        </div>
        {offer && offers.length > 1 && <div role="group" aria-label="会员套餐" className="flex flex-wrap gap-1 rounded-lg bg-[var(--background)] p-0.5">
          {offers.map(candidate => <Button key={candidate.id} type="button" size="sm"
            variant={candidate.id === offer.id ? "secondary" : "ghost"} aria-pressed={candidate.id === offer.id}
            disabled={purchaseOpen} onClick={() => setSelectedOfferId(candidate.id)}>
            {candidate.name}
          </Button>)}
        </div>}
      </header>
      {membership && <dl aria-label="当前会员状态" data-testid="profile-current-membership" data-status={membership.status}
        className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <dt className="text-xs text-[var(--text-secondary)]">当前套餐</dt>
          <dd className="font-semibold">{membershipLabel[membership.status]}</dd>
          {membership.status === "trial" && <dd className="text-xs text-[var(--primary)]">体验中</dd>}
        </div>
        {membership.packageName && membership.packageName !== membershipLabel[membership.status] &&
          <div className="flex items-baseline gap-2">
            <dt className="sr-only">套餐名称</dt><dd className="text-xs text-[var(--text-secondary)]">{membership.packageName}</dd>
          </div>}
        {(expiry || paidMembership) && <div className="flex items-baseline gap-2 md:ml-auto">
          <dt className="text-xs text-[var(--text-secondary)]">{expiry ? "到期时间" : "有效期"}</dt>
          <dd className="tabular-nums">{expiry ? <time dateTime={membership.expiresAt ?? undefined}>{expiry}</time> : "长期有效"}</dd>
        </div>}
      </dl>}
      {offer ? <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h3 className="text-xl leading-tight font-semibold">{offer.name}</h3>
                {offer.checkoutState === "opened" && <span data-testid="profile-membership-opened"
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CircleCheck className="size-3.5" aria-hidden="true" />已开通
                </span>}
                {offer.checkoutState === "covered" && <span className="text-xs text-[var(--text-secondary)]">当前会员权益已生效</span>}
              </div>
              {!purchaseOpen && offer.checkoutState !== "opened" && offer.priceCents !== null && <p className="text-2xl leading-tight font-semibold tracking-tight tabular-nums">
                {yuan.format(offer.priceCents / 100)}
              </p>}
            </div>
            {!purchaseOpen && offer.description && <p className="mt-1.5 max-w-[52ch] text-sm leading-relaxed text-[var(--text-secondary)]">{offer.description}</p>}
            {!purchaseOpen && <dl className="mt-3 flex flex-wrap items-start gap-x-8 gap-y-2 border-t border-[var(--border)] pt-2.5 text-sm">
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">有效期</dt>
                <dd className="mt-0.5 font-medium">{offer.days ? `${offer.days} 天` : "长期有效"}</dd>
              </div>
              {offer.points > 0 && <div>
                <dt className="text-xs text-[var(--text-secondary)]">赠送积分</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{offer.points.toLocaleString("zh-CN")} 积分</dd>
              </div>}
              {offer.walletCash > 0 && <div>
                <dt className="text-xs text-[var(--text-secondary)]">赠送钱包余额</dt>
                <dd className="mt-0.5 font-medium tabular-nums">{yuan.format(offer.walletCash)}</dd>
              </div>}
            </dl>}
          </div>
          {showCheckout && <section className="mt-3" aria-labelledby="membership-payment-method">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-2.5">
                <ScanLine className="size-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                <div>
                  <h3 id="membership-payment-method" className="text-sm font-semibold">{offer.paymentMethod === "wechat" ? "微信扫码支付" : "线上支付"}</h3>
                  {offer.checkoutState !== "staff" && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {offer.pendingOrderId ? "查看原订单的付款进度"
                      : offer.canPurchase ? "付款确认后自动开通"
                      : offer.blockedByPendingOrder ? "请先处理当前会员订单"
                      : "线上支付暂不可用"}
                  </p>}
                </div>
              </div>
              {(offer.canPurchase || offer.pendingOrderId) && <Button className="h-10 px-5" aria-expanded={purchaseOpen}
                aria-controls={purchaseOpen ? "member-wechat-payment" : undefined} disabled={purchaseOpen} onClick={() => setPurchaseOpen(true)}>
                {offer.pendingOrderId ? "查看会员订单" : yuan.format(Number(offer.priceCents) / 100) + " 订阅"}
              </Button>}
            </div>
            {purchaseOpen && <MemberWechatCheckout key={offer.id} offer={offer} token={token} inline onActivated={refreshOffer}
              onClose={() => { setPurchaseOpen(false); refreshOffer(); }} />}
          </section>}
        </div>
        <aside className="flex flex-col items-center gap-2 border-t border-[var(--border)] pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6" aria-label="会员客服">
          <BrandContactButton inline />
          {canActivate && <Button variant="link" size="sm" asChild><Link href="/profile?tab=cami">使用会员激活码</Link></Button>}
        </aside>
      </div> : failed && <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-sm">会员套餐暂时无法读取。</p>
        <Button variant="outline" onClick={() => setReload(count => count + 1)}>重新读取</Button>
        <BrandContactButton />
      </div>}
    </CardContent>
  </Card>;
}

export function TrialUpgradePrompt() {
  const { state } = useApp();
  const { user, token } = state.auth;
  if (!token || !user || user.role === "admin") return null;
  const eligible = user.memberStatus === "trial" && state.credits.remaining <= 0;
  return <EligibleTrialPrompt key={user.id} token={token} userId={user.id} eligible={eligible} />;
}

function EligibleTrialPrompt({ token, userId, eligible }: { token: string; userId: string; eligible: boolean }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [owned, setOwned] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    if (!eligible) return;
    void loadOffer(token, true, controller.signal).then(result => {
      if (!controller.signal.aborted) setOffer(result.offers[0] ?? null);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [token, eligible]);
  const storageKey = offer ? `member-upgrade:trial-exhausted:${userId}:${offer.revision}:${offer.version}` : "";
  useEffect(() => {
    if (!offer || dismissed || !eligible) return;
    try { if (localStorage.getItem(storageKey)) return; } catch { /* Browser storage is optional. */ }
    let active = true;
    const acquire = () => { if (active) setOwned(claimAppDialog("member-upgrade")); };
    const onClaim = () => { if (currentAppDialogOwner() !== "member-upgrade") setOwned(false); };
    const onRelease = () => { if (currentAppDialogOwner() === null) acquire(); };
    window.addEventListener(APP_DIALOG_CLAIMED_EVENT, onClaim);
    window.addEventListener(APP_DIALOG_RELEASED_EVENT, onRelease);
    acquire();
    return () => {
      active = false;
      window.removeEventListener(APP_DIALOG_CLAIMED_EVENT, onClaim);
      window.removeEventListener(APP_DIALOG_RELEASED_EVENT, onRelease);
      releaseAppDialog("member-upgrade");
    };
  }, [offer, dismissed, storageKey, eligible]);
  const close = () => {
    try { localStorage.setItem(storageKey, "1"); } catch { /* In-memory dismissal still applies. */ }
    setDismissed(true);
  };
  if (offer && purchaseOpen) return <MemberWechatCheckout offer={offer} token={token} onClose={() => { setPurchaseOpen(false); close(); }} />;
  return offer && owned && eligible && !dismissed ? <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{offer.headline}</DialogTitle>
        <DialogDescription>{offer.blurb || offer.name}</DialogDescription>
      </DialogHeader>
      <div>
        <h3 className="mb-2 text-lg font-semibold">{offer.name}</h3>
        <OfferTerms offer={offer} />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close}>暂不升级</Button>
        {offer.canPurchase || offer.pendingOrderId
          ? <Button onClick={() => setPurchaseOpen(true)}>{offer.pendingOrderId ? "查看会员订单" : "微信扫码开通"}</Button>
          : <Button asChild><Link href="/profile?tab=cami" onClick={close}>使用会员激活码</Link></Button>}
      </div>
    </DialogContent>
  </Dialog> : null;
}
