"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Decision = {
  channel: string; reference: string; amount: string | null; rights: string; wallet: string; invitation: string; note: string;
};
type Review = {
  paymentVerified: boolean;
  member: { name: string; status: string; currentPermissionRevision: number | null; hasLaterPackage: boolean };
  package: {
    id: string; name: string; version: number | null; featureCount: number; agentCount: number; permissionRevision: number;
    points: number; cash: number; pointsReceipt: string | null; cashReceipt: string | null;
  } | null;
  invitation: {
    linkState: "linked" | "unverified" | "not_applicable"; inviter: string | null; status: string | null; grantId: string | null;
    points: number | null; cash: number | null; pointsReceipt: string | null; cashReceipt: string | null;
  };
  reviews: Array<{ id: string; actor: string; createdAt: string; decision: Decision }>;
};

const endpoint = "/api/admin/reconciliation/membership-refunds";
const channelLabels: Record<string, string> = { pending: "渠道待核对", refunded: "渠道退款已确认", rejected: "渠道拒绝退款", chargeback: "渠道拒付已确认" };
const actionLabels = { keep: "保留", follow_up: "待处理", handled: "已处理并复核" };
const grantLabels: Record<string, string> = { sent: "已到账", pending: "待发放", draft: "待确认", skipped: "已跳过" };
const labels = { rights: "会员权益", wallet: "会员赠送余额", invitation: "邀请奖励" } as const;
const fieldClass = "w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-sm";
const timestamp = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" });

function amountText(points: number | null, cash: number | null) {
  return `${Number(points || 0).toLocaleString("zh-CN")} 积分 · ¥${Number(cash || 0).toFixed(2)}`;
}

function receiptText(label: string, amount: number | null, id: string | null) {
  return Number(amount) > 0 ? `${label}${id ? "流水 " + id : "凭证待核对"}` : "";
}

export function MembershipRefundReview({ orderId, token, canAdjust, stepUpReady, onRequestUnlock }: {
  orderId: string; token: string; canAdjust: boolean; stepUpReady: boolean; onRequestUnlock: () => void;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [channel, setChannel] = useState("pending");
  const submitting = useRef(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const latest = review?.reviews[0];

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(endpoint + "?order=" + encodeURIComponent(orderId), {
          headers: { Authorization: "Bearer " + token }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        });
        const data = await response.json();
        if (!response.ok || !data.review) throw new Error(data.error || "退款复核资料暂不可读。");
        if (!controller.signal.aborted) { setReview(data.review); setError(""); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "退款复核资料暂不可读。");
      }
    })();
    return () => controller.abort();
  }, [orderId, token, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review?.paymentVerified || submitting.current) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    const body = JSON.stringify({
      orderId, previousId: latest?.id ?? null, channel,
      amount: value("amount"), reference: value("reference"), note: value("note"),
      rights: value("rights"), wallet: value("wallet"), invitation: value("invitation"),
    });
    if (attempt.current?.body !== body) attempt.current = { body, key: "member-refund-review-" + crypto.randomUUID() };
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", body,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "Idempotency-Key": attempt.current.key },
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json();
      if (data.code === "REVIEW_CONFLICT") { setOpen(false); setReload(count => count + 1); }
      if (!response.ok || !data.success) throw new Error(data.error || "暂时无法确认保存结果。");
      attempt.current = null;
      setOpen(false);
      setNotice("复核结论已保存。");
      setReload(count => count + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "暂时无法确认保存结果。请按原资料重试。");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const packageData = review?.package;
  const invitation = review?.invitation;
  const paidOut = channel === "refunded" || channel === "chargeback";
  return <section className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4" aria-labelledby="membership-refund-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="membership-refund-heading" className="font-semibold">会员退款复核</h3>
      {canAdjust && review?.paymentVerified && <Button size="sm" variant="outline" onClick={() => {
        if (!stepUpReady) { onRequestUnlock(); return; }
        setChannel(latest?.decision.channel || "pending");
        setError("");
        setOpen(true);
      }}>{latest ? "追加复核" : "登记复核"}</Button>}
    </div>
    {!review && !error && <p role="status" className="text-sm">正在读取原单权益与奖励…</p>}
    {error && !open && <p role="alert" className="text-sm">{error} <button type="button" className="underline" onClick={() => setReload(count => count + 1)}>重新读取</button></p>}
    {review && !review.paymentVerified && <p className="text-sm text-[var(--muted-foreground)]">原单收款凭证待确认。</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {review && <div className="grid gap-3 text-sm md:grid-cols-3">
      <div className="space-y-1">
        <h4 className="font-medium">受邀人或购买会员</h4>
        <p>{review.member.name || "会员"} · {packageData?.name || "原单未开通权益"}{packageData?.version ? ` · 第 ${packageData.version} 版` : ""}</p>
        {packageData && <p className="text-[var(--muted-foreground)]">{packageData.featureCount} 项功能 · {packageData.agentCount} 项智能体分类</p>}
        {packageData && (review.member.hasLaterPackage || (review.member.currentPermissionRevision !== null && review.member.currentPermissionRevision !== packageData.permissionRevision))
          && <p>该会员的套餐或单独授权已更新，请复核当前访问范围。</p>}
      </div>
      <div className="space-y-1">
        <h4 className="font-medium">原单赠送额度</h4>
        <p>{packageData ? amountText(packageData.points, packageData.cash) : "暂无发放记录"}</p>
        {packageData && <p className="text-[var(--muted-foreground)]">{[receiptText("积分", packageData.points, packageData.pointsReceipt), receiptText("现金", packageData.cash, packageData.cashReceipt)].filter(Boolean).join(" · ")}</p>}
      </div>
      <div className="space-y-1">
        <h4 className="font-medium">邀请人首开积分</h4>
        {invitation?.linkState === "linked" ? <>
          <p>{invitation.inviter || "邀请人"} · {grantLabels[invitation.status || ""] || "待核对"}</p>
          <p>{amountText(invitation.points, invitation.cash)}</p>
          <p className="text-[var(--muted-foreground)]">{[receiptText("积分", invitation.points, invitation.pointsReceipt), receiptText("现金", invitation.cash, invitation.cashReceipt)].filter(Boolean).join(" · ")}</p>
        </> : <p>{invitation?.linkState === "unverified" ? "历史奖励归属待核对" : "本订单无关联首开奖励"}</p>}
      </div>
    </div>}
    {latest && <details className="border-t border-[var(--border)] pt-2 text-sm" open>
      <summary className="cursor-pointer font-medium">复核记录 · {channelLabels[latest.decision.channel]}</summary>
      <ul className="mt-2 space-y-2">
        {review?.reviews.map(item => <li className="border-b border-[var(--border)] pb-2" key={item.id}>
          <p>{timestamp.format(new Date(item.createdAt))} · {item.actor} · {channelLabels[item.decision.channel]}
            {item.decision.amount && ` · ¥${item.decision.amount}`}{item.decision.reference && ` · 凭证 ${item.decision.reference}`}</p>
          <p className="text-[var(--muted-foreground)]">{(Object.keys(labels) as Array<keyof typeof labels>).map(key => `${labels[key]} ${actionLabels[item.decision[key] as keyof typeof actionLabels]}`).join(" · ")}</p>
          <p className="whitespace-pre-wrap break-words">{item.decision.note}</p>
        </li>)}
      </ul>
    </details>}

    <Dialog open={open} onOpenChange={value => { if (!value && !saving) setOpen(false); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>登记会员退款复核</DialogTitle>
          <DialogDescription>原单 {orderId}。在这里记录渠道结果和逐项处理结论。</DialogDescription>
        </DialogHeader>
        <form className="space-y-3 text-sm" onSubmit={save}>
          <label className="grid gap-1">渠道结果<select className={fieldClass} value={channel} onChange={event => setChannel(event.target.value)} disabled={saving}>
            {Object.entries(channelLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="grid gap-1">渠道回执编号<input className={fieldClass} name="reference" defaultValue={latest?.decision.reference || ""} maxLength={120} required={channel !== "pending"} disabled={saving} /></label>
          {paidOut && <label className="grid gap-1">渠道确认金额（元）<input className={fieldClass} name="amount" defaultValue={latest?.decision.amount || ""} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required disabled={saving} /></label>}
          <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(labels) as Array<keyof typeof labels>).map(key =>
            <label className="grid gap-1" key={key}>{labels[key]}<select className={fieldClass} name={key}
              defaultValue={latest?.decision[key] ?? (key === "invitation" && invitation?.linkState === "not_applicable" ? "keep" : "follow_up")} disabled={saving}>
              {Object.entries(actionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>)}</div>
          <label className="grid gap-1">复核说明<textarea className={fieldClass} name="note" placeholder="写明依据、处理结果或待办事项" required minLength={4} maxLength={500} rows={3} disabled={saving} /></label>
          {error && <p role="alert">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={saving}>{saving ? "保存中…" : "保存复核"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
