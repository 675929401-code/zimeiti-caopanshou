"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { channelHint, type OrderChannelHint } from "@/lib/payment-channel-inquiry";
import { MembershipRefundReview } from "@/components/admin/membership-refund-review";

type Order = {
  id: string;
  trade_order_id: string;
  memberName?: string | null;
  memberAccount?: string | null;
  type: "cash" | "credits" | "membership";
  membership?: { name: string; points: number; cashAmount: number } | null;
  membership_assignment_id?: string | null;
  amount: number;
  credits_amount: number | null;
  payment_provider: string | null;
  status: string;
  settlementIssues?: string[];
  settlementStatus?: "credited" | "reconciliation_required" | "unavailable" | null;
};

type RefundReview = {
  attempt_id: string;
  trade_order_id: string;
  order_type: "cash" | "credits";
  paid_amount: number;
  wallet_amount: number;
};

type OrderInquiry = {
  orderId: string;
  order: Order;
  legacy: "matched" | "missing" | "unavailable" | "conflict";
  channel: OrderChannelHint | null;
  channelChecked?: boolean;
  refund?: { state: string; updated_at?: string; completed_at?: string | null; released_at?: string | null } | null;
  writePerformed: false;
};

type RefundDecision = "confirm_completed" | "confirm_rejected" | "keep_frozen";
type OperatorAction = { kind: "refund"; order: Order } | { kind: "review"; attempt: RefundReview };
type Receipt = { success?: boolean; pending?: boolean; code?: string; error?: string;
  resolution?: "completed" | "released" | "frozen" | "replayed";
  attempt?: { state?: string };
  actionReceipt?: { actionId?: string };
  alreadyRefunded?: boolean;
  attemptId?: string;
};
type PaymentReconciliationWorkspaceProps = {
  token: string;
  actorId: string;
  canAdjust: boolean;
  stepUpReady: boolean;
  onRequestUnlock: () => void;
  initialOrder?: string;
};

const PAGE_SIZE = 20;
const ORDER_API = "/api/admin/payment-orders";
const INQUIRY_API = "/api/admin/payment-reconcile";
const REVIEW_API = "/api/admin/reconciliation/refunds";
const REFUND_API = "/api/payment/refund";
const fieldClass = "min-h-9 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-sm text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]";
const ORDER_STATES: Record<string, string> = {
  pending: "待支付", paid: "已支付", failed: "支付失败", expired: "已过期", refunded: "已退款",
};
const LEGACY_STATES: Record<OrderInquiry["legacy"], string> = {
  matched: "找到与原订单及金额一致的流水", missing: "未找到可归属的旧流水",
  unavailable: "旧流水暂不可读", conflict: "流水数量或金额有出入",
};
const SOURCE_LABELS: Record<string, string> = {
  provider_dashboard: "渠道商户后台", provider_support: "渠道客服回执",
  provider_signed_receipt: "渠道签名回执", bank_statement: "银行对账单",
};

function yuan(value: number): string {
  return Number.isFinite(value) ? `¥${value.toFixed(2)}` : "—";
}

function walletValue(wallet: string, value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return wallet === "credits" ? `${value.toLocaleString("zh-CN")} 积分` : yuan(value);
}

const evidenceLabels: Record<string, string> = {
  PROVIDER_CONFIRMATION_INCOMPLETE: "渠道确认不全",
  PAYMENT_AMOUNT_SNAPSHOT_INVALID: "应到账金额异常",
  COMPLETED_WALLET_OPERATION_MISSING: "钱包入账未匹配",
  MATCHING_WALLET_LEDGER_MISSING: "账本流水未匹配",
};

function orderSettlement(order: Order): string {
  if (order.type === "membership" && order.settlementStatus === "reconciliation_required") return "会员开通待核对";
  if (order.type === "membership" && order.status === "paid") return order.membership_assignment_id ? "会员已开通" : "会员开通待核对";
  if (order.status !== "paid") return ORDER_STATES[order.status] || "状态待核对";
  if (order.settlementStatus === "credited") return "钱包已到账";
  if (order.settlementStatus === "unavailable") return "到账凭证暂不可读";
  return "已支付，到账待核对";
}

function canRequestRefund(order: Order): boolean {
  const walletAmount = order.type === "credits" ? order.credits_amount : order.amount;
  return order.type !== "membership" && order.status === "paid" && order.settlementStatus === "credited" && order.payment_provider === "xunhupay"
    && Number.isFinite(order.amount) && order.amount > 0
    && walletAmount != null && Number.isFinite(walletAmount) && walletAmount > 0;
}

const REFUND_LABELS: Record<string, string> = {
  reserved: "退款资金已预留",
  provider_started: "渠道退款处理中",
  reconciliation_required: "退款待人工核对",
  completed: "已退款",
  released: "退款未完成，冻结已释放",
  unavailable: "退款记录暂不可读",
};

function resultMessage(receipt: Receipt, action: OperatorAction): string | null {
  if (action.kind === "refund") {
    if (!receipt.attemptId) return null;
    if (receipt.pending) return "退款已进入核对队列，请查看待核对退款。";
    if (receipt.success) return receipt.alreadyRefunded
      ? "已取回原退款结果。"
      : "退款完成，原订单已更新。";
    return null;
  }
  if (!receipt.success || !receipt.actionReceipt?.actionId) return null;
  if (receipt.resolution === "replayed") return "已取回原核对回执，账务结果以原记录为准。";
  if (receipt.attempt?.state === "completed") return "已确认渠道退款完成，原订单已更新。";
  if (receipt.attempt?.state === "released") return "已确认退款失败，冻结余额已恢复。";
  return receipt.resolution === "frozen" && receipt.attempt?.state === "reconciliation_required"
    ? "核对说明已保存，原金额继续冻结。" : null;
}

export function PaymentReconciliationWorkspace({
  token, actorId, canAdjust, stepUpReady, onRequestUnlock, initialOrder = "",
}: PaymentReconciliationWorkspaceProps) {
  const [view, setView] = useState<"orders" | "refunds">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [attempts, setAttempts] = useState<RefundReview[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reviewAvailable, setReviewAvailable] = useState(true);

  const [orderNumber, setOrderNumber] = useState(initialOrder);
  const [inquiry, setInquiry] = useState<OrderInquiry | null>(null);
  const [inquiryMessage, setInquiryMessage] = useState("");
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const inquiryRequest = useRef<AbortController | null>(null);

  const [action, setAction] = useState<OperatorAction | null>(null);
  const [decision, setDecision] = useState<RefundDecision>("keep_frozen");
  const [actionMessage, setActionMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const receiptDraft = useRef<{ endpoint: string; key: string; slot: string; payload: Record<string, unknown> } | null>(null);
  const actionHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError("");
      const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (view === "orders" && statusFilter) query.set("status", statusFilter);
      const endpoint = view === "orders" ? ORDER_API : REVIEW_API;
      try {
        const response = await fetch(`${endpoint}?${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          cache: "no-store",
        });
        if (!response.ok) throw new Error(view === "orders" ? "支付订单读取失败。" : "退款核对队列读取失败。");
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (view === "orders") {
          if (!Array.isArray(data.orders)) throw new Error("支付订单回执不完整。");
          setOrders(data.orders);
        } else {
          if (!Array.isArray(data.attempts)) throw new Error("退款核对队列回执不完整。");
          setAttempts(data.attempts);
          setReviewAvailable(data.manualResolutionReady === true);
        }
        setTotal(Number(data.total) || 0);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "读取失败。");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [view, token, page, statusFilter, loadVersion]);

  useEffect(() => () => {
    inquiryRequest.current?.abort();
    activeRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (action) actionHeading.current?.focus();
  }, [action]);

  function switchView(next: "orders" | "refunds") {
    if (activeRequest.current) return;
    setView(next);
    setPage(1);
  }

  function resetLookup(nextNumber: string) {
    inquiryRequest.current?.abort();
    inquiryRequest.current = null;
    setInquiryBusy(false);
    setInquiry(null);
    setInquiryMessage("");
    setOrderNumber(nextNumber);
  }

  const inquire = useCallback(async (orderId: string, queryChannel = false) => {
    const id = orderId.trim();
    if (!id) return;
    inquiryRequest.current?.abort();
    const controller = new AbortController();
    inquiryRequest.current = controller;
    setOrderNumber(id);
    setInquiryBusy(true);
    setInquiry(previous => queryChannel && previous?.orderId === id ? { ...previous, channel: null, channelChecked: false } : null);
    setInquiryMessage("");
    try {
      const params = new URLSearchParams({ order: id });
      if (!queryChannel) params.set("evidence", "local");
      const response = await fetch(`${INQUIRY_API}?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18_000)]),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 404) { setInquiryMessage("未找到这个订单号。"); return; }
      if (!response.ok || data.orderId !== id || data.order?.trade_order_id !== id || data.writePerformed !== false) {
        throw new Error("订单核对回执暂不可读。");
      }
      setInquiry(data);
    } catch {
      if (!controller.signal.aborted) setInquiryMessage("订单核对暂不可用，请按原订单号重试。");
    } finally {
      if (inquiryRequest.current === controller) {
        inquiryRequest.current = null;
        if (!controller.signal.aborted) setInquiryBusy(false);
      }
    }
  }, [token]);

  useEffect(() => {
    if (initialOrder) void inquire(initialOrder);
  }, [initialOrder, inquire]);

  function openAction(next: OperatorAction) {
    if (!canAdjust || activeRequest.current) return;
    setAction(next);
    setDecision("keep_frozen");
    setActionMessage("");
    setNotice("");
    setOutcomeUnknown(false);
    setConfirmed(false);
    receiptDraft.current = null;
  }

  async function sendAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !canAdjust || activeRequest.current) return;
    if (!stepUpReady) { onRequestUnlock(); return; }
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    activeRequest.current = controller;
    setSaving(true);
    setActionMessage("");
    try {
      let spec = receiptDraft.current;
      if (!spec) {
        const note = String(form.get("note") || "").trim();
        const frozen = decision === "keep_frozen";
        const complete = decision === "confirm_completed";
        const payload = action.kind === "refund"
          ? { tradeOrderId: action.order.trade_order_id, reason: note }
          : {
            attemptId: action.attempt.attempt_id, action: decision, note,
            evidence: {
              source: frozen ? "no_conclusive_evidence" : String(form.get("source")),
              reference: frozen ? null : String(form.get("evidenceReference") || "").trim(),
              observedAt: new Date(String(form.get("observedAt"))).toISOString(),
              providerStatus: frozen ? "UNKNOWN" : complete ? "CD" : "UD",
              providerTradeOrderId: frozen ? null : String(form.get("evidenceOrder") || "").trim(),
              providerRefundId: action.kind === "review" && complete ? String(form.get("refundReceipt") || "").trim() : null,
              providerRefundAmount: action.kind === "review" && complete ? String(form.get("refundAmount") || "").trim() : null,
            },
          };
        const endpoint = action.kind === "refund" ? REFUND_API : REVIEW_API;
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
        const payloadKey = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
        const slot = `admin-payment-recovery:${actorId}:${payloadKey}`;
        let key = crypto.randomUUID();
        try {
          key = sessionStorage.getItem(slot) || key;
          sessionStorage.setItem(slot, key);
        } catch { /* This form still keeps the key while open. */ }
        spec = { endpoint, key, slot, payload };
        receiptDraft.current = spec;
      }
      const response = await fetch(spec.endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": spec.key },
        body: JSON.stringify(spec.payload),
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
      });
      const receipt: Receipt = await response.json();
      if (controller.signal.aborted) return;
      const message = response.ok ? resultMessage(receipt, action) : null;
      if (message) {
        setNotice(message);
        setAction(null);
        if (receipt.pending) {
          setView("refunds");
          setPage(1);
          setInquiry(null);
        } else if (action.kind === "refund") {
          setOrderNumber(action.order.trade_order_id);
          void inquire(action.order.trade_order_id);
        }
        setLoadVersion(value => value + 1);
        return;
      }
      if (response.status === 428) {
        receiptDraft.current = null;
        setOutcomeUnknown(false);
        setActionMessage("请先验证管理员密码，再继续原操作。");
        onRequestUnlock();
        return;
      }
      if (response.status >= 500 || response.status === 408 || response.ok || receipt.code === "PAYMENT_REFUND_IN_PROGRESS") {
        setOutcomeUnknown(true);
        setActionMessage("原操作的终态尚未确认。可按原操作编号重新查询。");
        return;
      }
      receiptDraft.current = null;
      setOutcomeUnknown(false);
      if (action.kind === "refund" && (receipt.code === "PAYMENT_REFUND_PREVIOUSLY_RELEASED"
        || receipt.code === "PAYMENT_REFUND_PROVIDER_REJECTED")) {
        try {
          if (sessionStorage.getItem(spec.slot) === spec.key) sessionStorage.removeItem(spec.slot);
        } catch { /* This form has already discarded the released operation key. */ }
        setConfirmed(false);
        setActionMessage("渠道已明确拒绝此前的退款，冻结余额已释放。如需再次发起，请重新核对并确认。");
      } else {
        setActionMessage(receipt.error || "资金操作未通过校验，请查看原单。");
      }
      setLoadVersion(value => value + 1);
    } catch {
      if (!controller.signal.aborted) {
        setOutcomeUnknown(Boolean(receiptDraft.current));
        setActionMessage(receiptDraft.current
          ? "此次通信未收到完整回执。请按原操作编号重新查询。"
          : "请检查填写的回执日期与时间。");
      }
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const busy = loading || inquiryBusy;
  const exactLookup = Boolean(inquiry || inquiryBusy || inquiryMessage);
  const listedOrder = inquiry && orders.find(order => order.trade_order_id === inquiry.orderId);
  const orderRows = inquiry ? [{ ...listedOrder, ...inquiry.order }] : exactLookup ? [] : orders;
  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selectedOrderId = action?.kind === "refund" ? action.order.trade_order_id : action?.attempt.trade_order_id;
  const selectedPaid = action?.kind === "refund" ? action.order.amount : action?.attempt.paid_amount;
  const selectedWallet = action?.kind === "refund" ? action.order.type : action?.attempt.order_type;
  const selectedWalletAmount = action?.kind === "refund"
    ? action.order.type === "credits" ? action.order.credits_amount : action.order.amount
    : action?.attempt.wallet_amount;

  return (
    <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5" aria-labelledby="payment-workspace-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="payment-workspace-heading" className="text-lg font-semibold">支付与退款</h2>
        <div className="flex gap-2" aria-label="订单工作区">
          <Button variant={view === "orders" ? "default" : "outline"} size="sm" aria-pressed={view === "orders"}
            onClick={() => switchView("orders")}>支付订单</Button>
          <Button variant={view === "refunds" ? "default" : "outline"} size="sm" aria-pressed={view === "refunds"}
            onClick={() => switchView("refunds")}>待核对退款</Button>
        </div>
      </div>
      {notice && <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm" role="status">{notice}</p>}
      {view === "orders" && <>
        <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void inquire(orderNumber); }}>
          <label className="grid gap-1 text-sm">商户订单号
            <input className={fieldClass} value={orderNumber} onChange={event => resetLookup(event.target.value)} maxLength={128} disabled={Boolean(action)} required />
          </label>
          <Button type="submit" variant="outline" disabled={inquiryBusy || Boolean(action)}>查询原单</Button>
          {exactLookup && <Button type="button" variant="ghost" disabled={Boolean(action)} onClick={() => resetLookup("")}>返回订单列表</Button>}
          {!exactLookup && <label className="ml-auto grid gap-1 text-sm">订单状态
            <select className={fieldClass} value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">全部状态</option>
              {Object.entries(ORDER_STATES).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>}
        </form>
        {inquiryMessage && <p role="alert" className="text-sm">{inquiryMessage}</p>}
        {inquiry && <><div className="rounded-md border border-[var(--border)] px-3 py-2 text-sm" role="status">
          <p className="break-all font-semibold">原单 {inquiry.orderId} · {orderSettlement(inquiry.order)}</p>
          {inquiry.order.type !== "membership" && <p className="mt-1">历史流水 · {LEGACY_STATES[inquiry.legacy]}。</p>}
          <p className="mt-1">退款记录 · {inquiry.refund ? REFUND_LABELS[inquiry.refund.state] || "退款状态待核对" : inquiry.order.status === "refunded" ? "订单记载已退款" : "暂无退款记录"}。</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span>{inquiryBusy ? "正在查询渠道…" : channelHint(inquiry)}</span>
            {inquiry.order.payment_provider === "xunhupay" && <Button type="button" size="sm" variant="outline"
              disabled={inquiryBusy || Boolean(action)} onClick={() => void inquire(inquiry.orderId, true)}>查询渠道状态</Button>}
          </div>
          {inquiry.order.status !== "refunded" && inquiry.order.settlementStatus !== "credited" && <p className="mt-1">
            {inquiry.legacy === "matched" || inquiry.legacy === "conflict"
              ? "已有相关流水，请核对余额变动和原始回执，避免重复入账。"
              : "请核对渠道原始回执和到账记录。查单不会改变余额或订单状态。"}
          </p>}
        </div>
        {inquiry.order.type === "membership" && <MembershipRefundReview key={inquiry.orderId}
          orderId={inquiry.orderId} token={token} canAdjust={canAdjust} stepUpReady={stepUpReady} onRequestUnlock={onRequestUnlock} />}
        </>}
      </>}
      {busy ? <p role="status" className="py-3 text-sm">读取中…</p>
        : error && !(view === "orders" && exactLookup) ? <div className="flex items-center gap-3" role="alert">
          <span className="text-sm">{error}</span>
          <Button variant="outline" size="sm" onClick={() => setLoadVersion(value => value + 1)}>重新读取</Button>
        </div>
        : view === "orders" ? (
          orderRows.length ? <div className="overflow-x-auto rounded-md border border-[var(--border)]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">支付订单与入账状态</caption>
              <thead className="bg-[var(--muted)]/30">
                <tr>{["会员", "商户订单号", "渠道", "支付金额", "钱包金额", "入账状态", "操作"].map(label => <th className="px-3 py-2 font-medium" scope="col" key={label}>{label}</th>)}</tr>
              </thead>
              <tbody>{orderRows.map(order => <tr className="border-t border-[var(--border)]" key={order.id}>
                <td className="px-3 py-2"><strong className="font-semibold">{order.memberName || order.memberAccount || "未取得会员资料"}</strong>
                  {order.memberName && order.memberAccount && order.memberName !== order.memberAccount && <small className="block text-[var(--muted-foreground)]">{order.memberAccount}</small>}</td>
                <td className="break-all px-3 py-2">{inquiry ? order.trade_order_id : <button type="button"
                  className="break-all text-left text-[var(--primary)] underline"
                  onClick={() => { setOrderNumber(order.trade_order_id); void inquire(order.trade_order_id); }}
                  disabled={Boolean(action)}>{order.trade_order_id}</button>}</td>
                <td className="px-3 py-2">{order.payment_provider === "xunhupay" ? "迅虎" : order.payment_provider === "epay" ? "易支付" : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{yuan(order.amount)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{order.type === "membership" ? order.membership?.name || "会员套餐" : walletValue(order.type, order.type === "credits" ? order.credits_amount : order.amount)}</td>
                <td className="px-3 py-2">
                  <span className={order.settlementStatus === "reconciliation_required" ? "font-semibold text-amber-800" : ""}>{orderSettlement(order)}</span>
                  {order.settlementStatus === "reconciliation_required" && Array.isArray(order.settlementIssues) &&
                    <small className="mt-1 block leading-5 text-[var(--muted-foreground)]">
                      {order.settlementIssues.map(code => evidenceLabels[code]).filter(Boolean).join(" · ")}
                    </small>}
                </td>
                <td className="px-3 py-2">
                  {canAdjust && canRequestRefund(order) ? <Button size="sm" variant="outline" disabled={Boolean(action) || (inquiry != null && inquiry.refund?.state === "unavailable")}
                    onClick={() => openAction({ kind: "refund", order })}>发起全额退款</Button> : "—"}
                </td>
              </tr>)}</tbody>
            </table>
          </div> : exactLookup ? null : <p className="py-3 text-sm">当前筛选没有支付订单。</p>
        ) : (
          <>
            {!reviewAvailable && <p className="text-sm" role="status">退款证据可查看，人工处理暂不可用。</p>}
            {attempts.length ? <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
              {attempts.map(attempt => <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3" key={attempt.attempt_id}>
                <div className="min-w-0">
                  <p className="break-all text-sm font-medium">{attempt.trade_order_id}</p>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    原支付 {yuan(attempt.paid_amount)}，冻结 {walletValue(attempt.order_type, attempt.wallet_amount)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={Boolean(action)} onClick={() => {
                    switchView("orders");
                    setOrderNumber(attempt.trade_order_id);
                    void inquire(attempt.trade_order_id);
                  }}>查看原支付单</Button>
                  {canAdjust && reviewAvailable && <Button size="sm" variant="outline" disabled={Boolean(action)}
                    onClick={() => openAction({ kind: "review", attempt })}>处理退款核对</Button>}
                </div>
              </div>)}
            </div> : <p className="py-3 text-sm">目前没有待核对退款。</p>}
          </>
        )}
      {!busy && !error && !(view === "orders" && exactLookup) && maxPage > 1 && <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
        <span className="self-center px-1 text-sm">{page} / {maxPage}</span>
        <Button variant="outline" size="sm" disabled={page >= maxPage} onClick={() => setPage(page + 1)}>下一页</Button>
      </div>}
      {canAdjust && action && <form className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--muted)]/25 p-4" onSubmit={sendAction}>
        <h3 tabIndex={-1} ref={actionHeading} className="font-semibold">
          {action.kind === "refund" ? "确认全额退款" : "填写退款核对结果"}
        </h3>
        <p className="break-all text-sm">{selectedOrderId}</p>
        <p className="text-sm">
          原支付 {yuan(selectedPaid ?? NaN)}，钱包金额 {walletValue(selectedWallet || "", selectedWalletAmount ?? null)}
        </p>
        {action.kind === "refund" && <p className="text-sm text-[var(--muted-foreground)]">
          提交后系统会先冻结对应的钱包金额，再向渠道发起原路退款。
        </p>}
        <fieldset className="space-y-3" disabled={saving || outcomeUnknown}>
          {action.kind === "review" && <>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="grid gap-1 text-sm">核对结果
                <select className={fieldClass} value={decision} onChange={event => setDecision(event.target.value as RefundDecision)}>
                  <option value="keep_frozen">证据不足，保留冻结</option>
                  <option value="confirm_completed">渠道退款已完成</option>
                  <option value="confirm_rejected">渠道明确拒绝退款</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">证据时间（设备时区）
                <input className={fieldClass} type="datetime-local" name="observedAt" required />
              </label>
              {decision !== "keep_frozen" && <>
                <label className="grid gap-1 text-sm">证据来源
                  <select className={fieldClass} name="source" required>
                    <option value="">请选择</option>
                    {Object.entries(SOURCE_LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">证据编号<input className={fieldClass} name="evidenceReference" maxLength={240} required /></label>
                <label className="grid gap-1 text-sm">回执中的原商户订单号<input className={fieldClass} name="evidenceOrder" maxLength={240} required /></label>
                {decision === "confirm_completed" && <>
                  <label className="grid gap-1 text-sm">渠道退款单号<input className={fieldClass} name="refundReceipt" maxLength={240} required /></label>
                  <label className="grid gap-1 text-sm">回执中的退款金额（元）<input className={fieldClass} inputMode="decimal" name="refundAmount" pattern="[0-9]+([.][0-9]{1,2})?" required /></label>
                </>}
              </>}
            </div>
          </>}
          <label className="grid gap-1 text-sm">{action.kind === "refund" ? "退款原因" : "核对说明"}
            <textarea className={fieldClass} name="note" minLength={action.kind === "refund" ? 2 : 8} maxLength={action.kind === "refund" ? 200 : 500} rows={2} required />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="confirmed" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required />我已核对原订单和金额
          </label>
        </fieldset>
        {actionMessage && <p role="alert" className="text-sm">{actionMessage}</p>}
        <div className="flex flex-wrap gap-2">
          {!stepUpReady ? <Button type="button" variant="outline" onClick={onRequestUnlock}>验证管理员密码</Button>
            : <Button type="submit" disabled={saving}>{saving ? "正在办理…" : outcomeUnknown ? "查询原操作" : action.kind === "refund" ? "确认发起全额退款" : "保存核对结果"}</Button>}
          <Button type="button" variant="ghost" disabled={saving} onClick={() => setAction(null)}>返回列表</Button>
        </div>
      </form>}
    </section>
  );
}
