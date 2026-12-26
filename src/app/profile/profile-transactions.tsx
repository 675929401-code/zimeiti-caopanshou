import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TransactionBillingExplanation } from "@/components/transaction-billing-explanation";
import { normalizeDisplayText } from "@/lib/display-normalization";
import { classifyWalletEntry, type WalletEntryKind } from "@/lib/member-wallet-history";
import type { PublicTransactionBillingExplanation } from "@/lib/public-billing-explanation";
import styles from "./profile-layout.module.css";

interface TransactionBase {
  id: string;
  type: string;
  amount: number;
  createdAt: string;
}

export type ProfileTransaction = TransactionBase & (
  | { category: "credits" | "cash"; description: string; balanceAfter: number | null;
      entryKind?: WalletEntryKind; metadata?: Record<string, unknown> | null; billingExplanation?: PublicTransactionBillingExplanation }
  | { category: "payment"; status: string; tradeOrderId: string | null; paidAt: string | null;
      membershipName?: string | null; needsReview?: boolean;
      settlementStatus?: "credited" | "reconciliation_required" | "unavailable" }
  | { category: "video"; status: string; modelName: string | null; modelId: string | null; aspectRatio: string | null;
      durationSeconds: number | null; prompt: string | null; errorMessage: string | null }
);

const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const points = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 });
const paymentStatuses: Partial<Record<string, string>> = {
  paid: "已支付", pending: "待支付", expired: "已过期", refunded: "已退款", failed: "支付失败",
  canceled: "已取消", cancelled: "已取消", processing: "处理中",
};
const videoStatuses: Partial<Record<string, string>> = {
  completed: "已完成", failed: "失败", processing: "处理中", pending: "等待中", queued: "排队中",
  canceled: "已取消", cancelled: "已取消",
};

function amountLabel(amount: number, isPoints: boolean) {
  if (!Number.isFinite(amount)) return "—";
  return isPoints ? points.format(amount) + " 积分" : money.format(amount);
}

function present(transaction: ProfileTransaction) {
  if (transaction.category === "payment") {
    const membership = transaction.type === "membership";
    const title = membership ? normalizeDisplayText(transaction.membershipName, "会员套餐")
      : transaction.type === "credits" ? "积分充值" : transaction.type === "cash" ? "现金充值" : "在线支付";
    return { title, category: membership ? "会员订单" : "支付订单", amount: amountLabel(transaction.amount, false),
      balance: "—", status: !membership && transaction.status === "paid"
        ? transaction.settlementStatus === "credited" ? "已到账"
          : transaction.settlementStatus === "unavailable" ? "到账待查询" : "到账待核对"
        : transaction.needsReview ? "待核对" : (paymentStatuses[transaction.status] ?? "—") };
  }
  if (transaction.category === "video") {
    return { title: "视频生成 · " + normalizeDisplayText(transaction.modelName || transaction.modelId, "未知模型"),
      category: "视频任务", amount: "—", balance: "—", status: videoStatuses[transaction.status] ?? "—" };
  }
  const entry = transaction.entryKind ?? classifyWalletEntry(transaction.type);
  const signed = entry === "spend" ? -Math.abs(transaction.amount)
    : entry === "refund" || entry === "topup" ? Math.abs(transaction.amount) : transaction.amount;
  const isPoints = transaction.category === "credits";
  const title = normalizeDisplayText(transaction.description, { spend: "消费", refund: "退款", topup: "充值", gift: "赠送到账", adjustment: "余额调整" }[entry]);
  const formatted = amountLabel(signed, isPoints);
  const asset = isPoints ? "积分" : "现金";
  return { title, category: entry === "gift" ? `${asset}赠送` : `${asset}流水`, amount: signed > 0 ? "+" + formatted : formatted,
    balance: transaction.balanceAfter == null ? "—" : amountLabel(transaction.balanceAfter, isPoints), status: "—" };
}

interface TransactionsProps {
  rows: ProfileTransaction[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  formatTime: (value: string) => string;
}

export function ProfileTransactions({ rows, selectedId, onSelect, formatTime }: TransactionsProps) {
  const detailSource = useRef<HTMLButtonElement | null>(null);
  const selected = rows.find(row => row.category + "-" + row.id === selectedId);
  const details = selected ? present(selected) : null;

  return <>
    <div className={styles.tableFrame}>
      <table className={styles.records} aria-label="充值与消费明细">
        <thead><tr>
          <th scope="col">交易时间</th><th scope="col">项目</th><th scope="col">类型</th>
          <th scope="col" className={styles.number}>金额 / 积分</th>
          <th scope="col" className={styles.number}>交易后余额</th>
          <th scope="col">状态</th><th scope="col">操作</th>
        </tr></thead>
        <tbody>{rows.map(transaction => {
          const id = transaction.category + "-" + transaction.id;
          const row = present(transaction);
          return <tr key={id}>
            <td className={styles.quiet}><time dateTime={transaction.createdAt}>{formatTime(transaction.createdAt)}</time></td>
            <td><span className={styles.rowTitle} title={row.title}>{row.title}</span></td>
            <td className={styles.quiet}>{row.category}</td>
            <td className={styles.number}>{row.amount}</td>
            <td className={styles.number}>{row.balance}</td>
            <td className={styles.quiet}>{row.status}</td>
            <td><Button variant="link" size="sm" className="h-8 px-0"
              aria-label={"详情 · " + row.title} aria-haspopup="dialog"
              onClick={event => { detailSource.current = event.currentTarget; onSelect(id); }}>详情</Button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <Sheet open={Boolean(selected && details)} onOpenChange={open => { if (!open) onSelect(null); }}>
      <SheetContent className="w-full gap-0 bg-[var(--card)] sm:max-w-md"
        onCloseAutoFocus={event => {
          if (detailSource.current?.isConnected) { event.preventDefault(); detailSource.current.focus(); }
        }}>
        {selected && details && <>
          <SheetHeader className="border-b border-[var(--border)] px-6 py-5 pr-11">
            <SheetTitle className="text-base">交易详情</SheetTitle>
            <SheetDescription className="break-words">{details.title}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
            <dl className={styles.detailList}>
              <Detail label="交易时间">{formatTime(selected.createdAt)}</Detail>
              <Detail label="类型">{details.category}</Detail>
              {details.amount !== "—" && <Detail label="金额 / 积分">{details.amount}</Detail>}
              {details.balance !== "—" && <Detail label="交易后余额">{details.balance}</Detail>}
              {details.status !== "—" && <Detail label="状态">{details.status}</Detail>}
              {selected.category === "video" && <>
                {selected.aspectRatio && <Detail label="画面比例">{selected.aspectRatio}</Detail>}
                {selected.durationSeconds != null && <Detail label="时长">{selected.durationSeconds} 秒</Detail>}
                {selected.prompt && <Detail label="提示词">{selected.prompt}{selected.prompt.length >= 100 ? "…" : ""}</Detail>}
                {selected.errorMessage && <Detail label="失败原因">{selected.errorMessage}</Detail>}
              </>}
              {selected.category === "payment" && <>
                {selected.tradeOrderId && <Detail label="订单号">{selected.tradeOrderId}</Detail>}
                {selected.paidAt && <Detail label="支付时间">{formatTime(selected.paidAt)}</Detail>}
              </>}
            </dl>
            {(selected.category === "credits" || selected.category === "cash") &&
              <TransactionBillingExplanation explanation={selected.billingExplanation} metadata={selected.metadata} />}
            {selected.category === "payment" && selected.type !== "membership" && selected.status === "paid"
              && selected.settlementStatus !== "credited" && <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">
                {selected.settlementStatus === "unavailable" ? "暂时无法读取到账凭证。" : "订单已标记支付，到账凭证还不完整。"}
                请勿重复付款。可查看支付状态，或向客服提供订单号核对。
              </p>}
            {selected.category === "payment" && selected.tradeOrderId && <Button asChild size="sm" variant="outline">
              <a href={"/payment/result?order=" + encodeURIComponent(selected.tradeOrderId)}>查看支付状态</a>
            </Button>}
          </div>
        </>}
      </SheetContent>
    </Sheet>
  </>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
