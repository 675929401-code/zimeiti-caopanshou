"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { BadgeCheck, CircleCheck, Crown } from "lucide-react";
import { BrandContactButton } from "@/components/brand-contact-panel";
import { useApp } from "@/contexts/app-context";
import { MemberWechatCheckout, type MemberCheckoutOffer } from "@/components/member-wechat-checkout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { APP_DIALOG_CLAIMED_EVENT, APP_DIALOG_RELEASED_EVENT, claimAppDialog, currentAppDialogOwner, releaseAppDialog } from "@/lib/client-dialog-queue";
import type { CurrentMembership } from "@/lib/member-package-delivery";
import styles from "./member-upgrade-offer.module.css";

type Offer = MemberCheckoutOffer & {
  description: string; days: number; points: number; walletCash: number; headline: string; blurb: string;
  canPurchase: boolean; features?: string[];
  blockedByPendingOrder?: boolean;
  unavailableReason?: string | null;
  checkoutState: "available" | "staff" | "opened" | "covered" | "unavailable";
};
type PendingMembershipOrder = MemberCheckoutOffer & { pendingOrderId: string; needsReview: boolean };

const yuan = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", minimumFractionDigits: 0 });
const membershipDate = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const membershipLabel: Record<CurrentMembership["status"], string> = {
  staff: "管理员",
  unverified: "会员身份待核对",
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
  const result = await response.json() as {
    offer: Offer | null; offers?: Offer[]; membership?: CurrentMembership | null; pendingOrder?: PendingMembershipOrder | null;
  };
  return {
    offers: result.offers ?? (result.offer ? [result.offer] : []),
    membership: result.membership ?? null,
    pendingOrder: result.pendingOrder ?? null,
  };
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

const checkoutMessages: Record<string, string> = {
  price_unavailable: "两档售价暂不支持升级，请联系客服。",
  term_unavailable: "升级会缩短当前有效期，请联系客服核对。",
  source_unknown: "原套餐身份待核对，请联系客服。",
  checkout_disabled: "此套餐暂未开放在线支付。",
  payment_unavailable: "微信支付暂不可用，请稍后再试。",
  callback_unavailable: "付款通知尚未接通，暂不能扫码支付。",
  quote_unavailable: "暂时无法确认价格，请刷新后再试。",
};

function MembershipPlanCard({ offer, purchaseBlocked, onChoose }: {
  offer: Offer;
  purchaseBlocked: boolean;
  onChoose: (event: MouseEvent<HTMLButtonElement>, offer: Offer) => void;
}) {
  const Icon = offer.id === "super_vip" ? Crown : BadgeCheck;
  const upgrade = offer.purchaseKind === "upgrade" && !!offer.upgradeCreditCents && offer.priceCents !== offer.listPriceCents;
  const current = offer.checkoutState === "opened";
  const status = current ? "当前套餐" : offer.checkoutState === "covered" ? "已包含"
    : offer.checkoutState === "staff" ? "管理员无需购买" : null;
  const canPay = !purchaseBlocked && !status && offer.canPurchase;
  return <article className={styles.plan} data-plan={offer.id} data-testid="profile-membership-plan" aria-labelledby={`member-plan-${offer.id}`}>
    <div className={styles.planHeading}>
      <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
      <h3 id={`member-plan-${offer.id}`}>{offer.name}</h3>
    </div>
    <div className={styles.planPrice}>
      {offer.priceCents !== null && <strong>{yuan.format(offer.priceCents / 100)}</strong>}
      <span>{upgrade ? "升级实付 · " : ""}{offer.days ? `有效期 ${offer.days} 天` : "长期有效"}</span>
    </div>
    <div className={styles.detail}>
      {upgrade && <p className={styles.difference}>原价 {yuan.format((offer.listPriceCents ?? 0) / 100)}，抵扣 {yuan.format((offer.upgradeCreditCents ?? 0) / 100)}</p>}
      {offer.description && <p>{offer.description}</p>}
    </div>
    <dl className={styles.planBenefits}>
      <div><dt>{upgrade ? "本次补发积分" : "赠送积分"}</dt><dd>{(offer.grantPoints ?? offer.points).toLocaleString("zh-CN")} 积分</dd></div>
      <div><dt>{upgrade ? "本次补发钱包余额" : "赠送钱包余额"}</dt><dd>{yuan.format(offer.grantWalletCash ?? offer.walletCash)}</dd></div>
    </dl>
    <div className={styles.planActions}>
      {canPay && <Button type="button" className={styles.purchase} onClick={event => onChoose(event, offer)}>
        {upgrade ? `升级 · 实付 ${yuan.format((offer.priceCents ?? 0) / 100)}` : `购买${offer.name}`}
      </Button>}
      {status && <span className={styles.opened} data-testid={current ? "profile-membership-opened" : undefined}>
        {current && <CircleCheck size={15} aria-hidden="true" />}{status}
      </span>}
      {!status && !canPay && <p className={styles.planStatus}>{purchaseBlocked
        ? "请先查看原订单" : checkoutMessages[offer.unavailableReason || ""] || "暂时无法购买，请联系客服。"}</p>}
    </div>
    <section className={styles.featureList} aria-label="可用功能">
      <h4>可用功能</h4>
      {offer.features?.length ? <ul>{offer.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
        : <p>暂无已配置的功能</p>}
    </section>
  </article>;
}

export function ProfileMembershipOffer({ token, canActivate }: { token: string; canActivate: boolean }) {
  const [result, setResult] = useState<(Awaited<ReturnType<typeof loadOffer>> & { token: string }) | null>(null);
  const [failedToken, setFailedToken] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [checkout, setCheckout] = useState<{ token: string; offer: MemberCheckoutOffer } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const refreshOffer = useCallback(() => setReload(count => count + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void loadOffer(token, false, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setResult({ ...data, token });
      setFailedToken(null);
    }).catch(() => { if (!controller.signal.aborted) setFailedToken(token); });
    return () => controller.abort();
  }, [token, reload]);
  const data = result?.token === token ? result : null;
  const failed = failedToken === token;
  const offers = data?.offers ?? [];
  const membership = data?.membership;
  const pendingOrder = data?.pendingOrder;
  const activeCheckout = checkout?.token === token ? checkout.offer : null;
  const heading = offers[0]?.headline || "会员与升级";
  const blurb = offers[0]?.blurb;
  const expiry = membership?.expiresAt ? Date.parse(membership.expiresAt) : NaN;
  const paidMembership = membership?.status === "formal" || membership?.status === "vip";
  const choose = (event: MouseEvent<HTMLButtonElement>, offer: MemberCheckoutOffer) => {
    opener.current = event.currentTarget;
    setCheckout({ token, offer });
  };
  const closeCheckout = () => {
    setCheckout(null);
    refreshOffer();
    requestAnimationFrame(() => opener.current?.focus());
  };
  if (data && !failed && !offers.length && !membership && !pendingOrder) return null;

  return <Card id="membership-upgrade" className="scroll-mt-4 gap-0 border-[var(--border)] bg-[var(--card)] py-4">
    <CardContent className="px-5 sm:px-6">
      <header className={styles.header}>
        <div className={styles.title}>
          <span className={styles.sectionIcon}><BadgeCheck size={19} aria-hidden="true" /></span>
          <div>
            <h2>{heading}</h2>
            {blurb && <p>{blurb}</p>}
          </div>
        </div>
        {membership && <dl className={styles.membership} aria-label="当前会员状态" data-testid="profile-current-membership" data-status={membership.status}>
          <div><dt>当前套餐</dt><dd>{membership.status === "unverified" ? membershipLabel.unverified : membership.packageName || membershipLabel[membership.status]}
            {membership.status === "trial" && <span className={styles.trial}>体验中</span>}
          </dd></div>
          {Number.isFinite(expiry)
            ? <div><dt>到期时间</dt><dd><time dateTime={membership.expiresAt ?? undefined}>{membershipDate.format(expiry)}</time></dd></div>
            : paidMembership && <div><dt className="sr-only">有效期</dt><dd>长期有效</dd></div>}
        </dl>}
      </header>
      {pendingOrder && <div className={styles.pending} data-testid="profile-membership-pending">
        <div>
          <strong>{pendingOrder.needsReview ? "会员订单待核对" : "有一笔会员订单待付款"}</strong>
          <p>{pendingOrder.name}{pendingOrder.priceCents !== null && ` · ${yuan.format(pendingOrder.priceCents / 100)}`}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={event => choose(event, pendingOrder)}>查看原订单</Button>
      </div>}
      {failed ? <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-sm">会员套餐暂时无法读取。</p>
        <Button type="button" variant="outline" onClick={refreshOffer}>重新读取</Button>
      </div> : data && offers.length > 0 ? <div className={styles.plans} data-single={offers.length === 1}>
        {offers.map(offer => <MembershipPlanCard key={offer.id} offer={offer}
          purchaseBlocked={Boolean(pendingOrder || offer.blockedByPendingOrder)} onChoose={choose} />)}
      </div> : !data && <p className="text-sm text-[var(--text-secondary)]" role="status">正在读取会员套餐…</p>}
      <footer className={styles.footer}>
        {offers.some(offer => offer.canPurchase) && !failed && <p>微信扫码支付，付款确认后自动开通。</p>}
        <div className={styles.help}>
          {canActivate && <Button variant="link" size="sm" asChild><Link href="/profile?tab=cami#profile-redeem-code">使用会员激活码</Link></Button>}
          <BrandContactButton>联系客服</BrandContactButton>
        </div>
      </footer>
      {activeCheckout && <MemberWechatCheckout key={activeCheckout.pendingOrderId || activeCheckout.id}
        offer={activeCheckout} token={token} onActivated={refreshOffer} onClose={closeCheckout} />}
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="link" asChild><Link href="/profile?tab=membership" onClick={close}>查看全部套餐</Link></Button>
        <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={close}>暂不升级</Button>
        {offer.canPurchase || offer.pendingOrderId
          ? <Button onClick={() => setPurchaseOpen(true)}>{offer.pendingOrderId ? "查看会员订单" : "微信扫码开通"}</Button>
          : <Button asChild><Link href="/profile?tab=cami#profile-redeem-code" onClick={close}>使用会员激活码</Link></Button>}
        </div>
      </div>
    </DialogContent>
  </Dialog> : null;
}
