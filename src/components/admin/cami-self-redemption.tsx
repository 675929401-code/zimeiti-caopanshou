"use client";

import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { WalletCardReceipt } from "@/components/wallet-card-receipt";
import { notifyPaymentCredited } from "@/lib/payment-wallet-client";

export type SelfRedemptionCard = {
  id: string;
  name: string;
  recharge: boolean;
  credits: number;
  cash: number;
};

export function CamiSelfRedemption({ card, token, onClose, onRedeemed }: {
  card: SelfRedemptionCard;
  token: string;
  onClose: () => void;
  onRedeemed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [credited,setCredited] = useState<{cash:number;credits:number;creditedAt:string | null} | null>(null);
  const pending = useRef(false);

  async function redeem() {
    if (pending.current || receipt) return;
    if (localStorage.getItem("auth_token") !== token) {
      setError("登录账号已变化，请刷新后重新选择卡密。");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cami", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "Idempotency-Key": "cami-admin:" + card.id },
        body: JSON.stringify({ selfCardId: card.id }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await response.json();
      if (localStorage.getItem("auth_token") !== token) return;
      if (!response.ok || data.success !== true) {
        setError(data.error || "兑换结果未确认，请先核对卡密记录。");
        return;
      }
      setReceipt(data.alreadyRedeemed ? "这张卡已兑换，本次没有重复入账。" : data.message);
      if (data.kind === "recharge" && !data.alreadyRedeemed) {
        setCredited({cash:Number(data.cash_balance||0),credits:Number(data.credits||0),creditedAt:data.credited_at ?? null});
      }
      notifyPaymentCredited(token, data.kind === "membership");
      onRedeemed();
    } catch {
      setError("兑换结果暂时无法确认，请核对这张卡的记录，勿改用其他卡重试。");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (credited) return <WalletCardReceipt token={token} requestId={"cami-admin:"+card.id}
    cash={credited.cash} credits={credited.credits} creditedAt={credited.creditedAt} onClose={onClose}/>;

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose(); }}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>{receipt ? "兑换记录" : "兑换到我的账号"}</DialogTitle>
        <DialogDescription>
          {card.recharge ? "只增加当前管理员的钱包余额，会员等级和有效期不变。" : "激活当前管理员的会员权益，保留已有管理员权限和长期资格。"}
        </DialogDescription>
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-4 text-sm tabular-nums">
          <p className="font-semibold">{card.name}</p>
          <p>现金 ¥{Number(card.cash).toFixed(2)}　积分 {Number(card.credits)}</p>
        </div>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {receipt ? <p role="status" className="text-sm font-semibold">{receipt}</p>
          : <p className="text-sm text-[var(--muted-foreground)]">确认后将使用这张卡，不能再发给其他人。</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{receipt ? "完成" : "取消"}</Button>
          {!receipt && <Button type="button" disabled={busy} onClick={() => void redeem()}>{busy ? "兑换中…" : "确认兑换"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
