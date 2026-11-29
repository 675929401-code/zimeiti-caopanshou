"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export type WalletReview = {
  title: string;
  name: string;
  account?: string;
  change: string;
  note: string;
  notify: boolean;
  onConfirm: () => void;
};

export function WalletReviewDialog({ review, busy, onClose }: {
  review: WalletReview;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent showCloseButton={false} onPointerDownOutside={event => event.preventDefault()}>
        <DialogTitle>{review.title}</DialogTitle>
        <DialogDescription>核对会员与金额后提交。提交结果会记入资金流水。</DialogDescription>
        <dl className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/25 p-4 text-sm">
          <div><dt className="text-[var(--muted-foreground)]">收款账户</dt><dd className="mt-1 break-words font-semibold">{review.name}{review.account && review.account !== review.name ? <> · {review.account}</> : null}</dd></div>
          <div><dt className="text-[var(--muted-foreground)]">本次变动</dt><dd className="mt-1 font-semibold">{review.change}</dd></div>
          <div><dt className="text-[var(--muted-foreground)]">会员通知</dt><dd className="mt-1">{review.notify ? "发送站内通知" : "本次关闭"}</dd></div>
        </dl>
        <p className="text-sm text-[var(--muted-foreground)]">{review.note}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>返回修改</Button>
          <Button type="button" onClick={review.onConfirm} disabled={busy}>{busy ? "正在核对…" : "确认提交"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
