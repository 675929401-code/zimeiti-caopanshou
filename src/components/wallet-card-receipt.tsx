"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bell } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { focusPushNotificationTitle, PushNotificationHeader, RechargeMessage } from "@/components/push-notification-card";
import { acknowledgeRecharge, announceNoticeRead, type RechargeReference } from "@/lib/recharge-notice-client";

export function useRechargeAcknowledgement() {
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const pending=useRef(false);
  const epoch=useRef(0);
  useEffect(()=>()=>{epoch.current++;},[]);

  const reset=useCallback(()=>{
    epoch.current++;
    pending.current=false;
    setSaving(false);
    setFailed(false);
  },[]);

  async function finish(token:string, reference:RechargeReference, onDone:()=>void) {
    if (pending.current || !token || localStorage.getItem("auth_token") !== token) return;
    const current=++epoch.current;
    pending.current=true;
    setSaving(true);
    setFailed(false);
    let saved=false;
    try {
      await acknowledgeRecharge(token,reference);
      saved=true;
    } catch { /* A lost read receipt never replays a recharge. */ }
    if (current!==epoch.current) return;
    pending.current=false;
    setSaving(false);
    if (localStorage.getItem("auth_token") !== token) return;
    if (!saved) {setFailed(true);return;}
    announceNoticeRead();
    onDone();
  }
  return {finish,reset,saving,failed,label:saving?"保存中…":failed?"重试保存已读":"已阅读"};
}

export function RechargeSuccess({ title, content, creditedAt, ack, onRead, onLater, onDetails, children }: {
  title: string;
  content: string;
  creditedAt?: string | null;
  ack: Pick<ReturnType<typeof useRechargeAcknowledgement>, "saving" | "failed" | "label">;
  onRead: () => void;
  onLater: () => void;
  onDetails?: () => void;
  children?: ReactNode;
}) {
  return <>
    <PushNotificationHeader label="账号消息" unreadCount={0} icon={Bell} closeLabel="已阅读并关闭" onClose={onRead} />
    <div className="notice-reader-body min-h-0 overflow-y-auto overscroll-contain">
      <article className="notice-article">
        <RechargeMessage title={title} content={content} creditedAt={creditedAt} />
        {children}
      </article>
      {ack.failed && <div role="alert" className="mt-3 text-sm text-[var(--notice-danger)]">
        充值已到账，已读状态未保存。重试只会更新这条通知。
        <button type="button" className="ml-2 underline" onClick={onLater}>稍后处理</button>
      </div>}
    </div>
    <footer className="notice-reader-footer">
      {onDetails && <button type="button" className="notice-button notice-button-quiet" disabled={ack.saving} onClick={onDetails}>查看到账详情</button>}
      <button type="button" className="notice-button notice-button-primary" disabled={ack.saving} onClick={onRead}>{ack.label}</button>
    </footer>
  </>;
}

export function WalletCardReceipt({token, requestId, cash, credits, creditedAt, onClose}: {
  token: string; requestId: string; cash: number; credits: number; creditedAt?: string | null; onClose: () => void;
}) {
  const ack = useRechargeAcknowledgement();
  const finish = () => void ack.finish(token, {kind: "cami", ref: requestId}, onClose);
  const amounts = [
    cash > 0 && `¥${cash.toFixed(2)} 现金`,
    credits > 0 && `${credits.toLocaleString("zh-CN", { useGrouping: false, maximumFractionDigits: 6 })} 积分`,
  ].filter(Boolean);
  return <Dialog open onOpenChange={open => { if (!open) finish(); }}>
    <DialogContent data-testid="wallet-card-receipt" data-platform-popup="account-reader" data-tone="normal"
      showCloseButton={false} onOpenAutoFocus={focusPushNotificationTitle} className="push-notification-surface push-notification-reader">
      <RechargeSuccess title="卡密充值已到账" creditedAt={creditedAt} ack={ack} onRead={finish} onLater={onClose}
        content={amounts.length ? `本次到账 ${amounts.join("、")}。` : "请在收支记录中核对本次到账。"} />
    </DialogContent>
  </Dialog>;
}
