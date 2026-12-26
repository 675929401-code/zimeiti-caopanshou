"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { type UserInfo, inputCls, labelCls, cardCls, btnPrimary, btnGhost, isFixtureUser, formatAdminDate, downloadAdminReconciliation } from "./admin-panel-shared";

type OfflinePaymentReceipt = {
  id: string;
  user_id: string;
  payment_channel: "wechat" | "alipay" | "bank_transfer" | "cash" | "other";
  business_type: string;
  amount: number;
  currency: string;
  paid_at: string;
  merchant_reference?: string | null;
  payer_reference_masked?: string | null;
  note?: string | null;
  status: "confirmed" | "voided";
  activation_event_id?: string | null;
  created_at: string;
  voided_at?: string | null;
  void_reason?: string | null;
  user?: { id: string; username?: string; display_name?: string; phone?: string; email?: string; member_status?: string } | null;
};

function localDateTimeInputValue() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 16);
}

export default function OfflinePaymentsTab({
  token,
  users,
  focusUserId = "",
  focusUserLabel = "",
  onClearFocus,
  onMemberChanged,
  onOpenMember,
  showToast,
  hasWalletAdjustPermission,
  canAdjustWallet,
  hasBillingExportPermission,
  canExportBilling,
  onRequestUnlock,
}: {
  token: string | null;
  users: UserInfo[];
  focusUserId?: string;
  focusUserLabel?: string;
  onClearFocus?: () => void;
  onOpenMember?: (userId: string) => void;
  onMemberChanged: () => unknown | Promise<unknown>;
  showToast: (type: "success" | "error", text: string) => void;
  hasWalletAdjustPermission: boolean;
  canAdjustWallet: boolean;
  hasBillingExportPermission: boolean;
  canExportBilling: boolean;
  onRequestUnlock: () => void;
}) {
  const eligibleUsers = useMemo(() => users.filter((user) => user.role !== "admin" && !isFixtureUser(user)), [users]);
  const [receipts, setReceipts] = useState<OfflinePaymentReceipt[]>([]);
  const [summary, setSummary] = useState({ confirmedCount: 0, confirmedAmount: 0, voidedCount: 0, wechatAmount: 0, truncated: false });
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [receiptReadError, setReceiptReadError] = useState("");
  const receiptReadRevision = useRef(0);
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [search, setSearch] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const submissionKeyRef = useRef("");
  const showToastRef = useRef(showToast);
  const [form, setForm] = useState({
    userId: focusUserId,
    paymentChannel: "wechat",
    amount: "3980",
    paidAt: localDateTimeInputValue(),
    merchantReference: "",
    payerReferenceMasked: "",
    note: "",
  });

  useEffect(() => {
    if (focusUserId) setForm((current) => ({ ...current, userId: focusUserId }));
  }, [focusUserId]);
  useEffect(() => { showToastRef.current = showToast; }, [showToast]);

  const setFormField = (key: keyof typeof form, value: string) => {
    submissionKeyRef.current = "";
    setConfirmed(false);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const loadReceipts = useCallback(async () => {
    if (!token) return;
    const read = ++receiptReadRevision.current;
    setLoadingReceipts(true);
    setReceiptReadError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "30" });
      if (focusUserId) params.set("userId", focusUserId);
      if (statusFilter) params.set("status", statusFilter);
      if (channelFilter) params.set("channel", channelFilter);
      if (search.trim()) params.set("search", search.trim());
      const response = await fetch(`/api/admin/offline-payments?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (read !== receiptReadRevision.current) return;
      if (!response.ok) throw new Error(payload.error || "线下收款凭证加载失败");
      setReceipts(payload.receipts || []);
      setSummary({
        confirmedCount: Number(payload.summary?.confirmedCount || 0),
        confirmedAmount: Number(payload.summary?.confirmedAmount || 0),
        voidedCount: Number(payload.summary?.voidedCount || 0),
        wechatAmount: Number(payload.summary?.wechatAmount || 0),
        truncated: Boolean(payload.summary?.truncated),
      });
      setTotalCount(Number(payload.totalCount || 0));
    } catch (error) {
      if (read === receiptReadRevision.current) {
        setReceiptReadError(error instanceof Error ? error.message : "线下收款凭证加载失败");
        setReceipts([]);
        setTotalCount(0);
      }
    } finally {
      if (read === receiptReadRevision.current) setLoadingReceipts(false);
    }
  }, [channelFilter, focusUserId, page, search, statusFilter, token]);

  useEffect(() => {
    void loadReceipts();
    return () => { receiptReadRevision.current += 1; };
  }, [loadReceipts]);

  const submitReceipt = async () => {
    if (!hasWalletAdjustPermission) return;
    if (!canAdjustWallet) {
      onRequestUnlock();
      return;
    }
    const amount = Number(form.amount);
    if (!form.userId || !Number.isFinite(amount) || amount <= 0 || !form.paidAt) {
      showToast("error", "请选择学员并填写有效金额和付款时间");
      return;
    }
    if (form.paymentChannel !== "cash" && form.merchantReference.trim().length < 4) {
      showToast("error", "非现金收款必须填写至少 4 位可核对交易流水号");
      return;
    }
    if (!confirmed) {
      showToast("error", "请先确认已经核对到账事实与学员归属");
      return;
    }
    const target = eligibleUsers.find((user) => user.id === form.userId);
    if (!target || target.memberStatus === "active") {
      showToast("error", "该学员不可执行首次学费补录与激活");
      return;
    }
    setSubmitting(true);
    try {
      const idempotencyKey = submissionKeyRef.current || `offline-payment:${form.userId}:${crypto.randomUUID()}`;
      submissionKeyRef.current = idempotencyKey;
      const response = await fetch("/api/admin/offline-payments", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          ...form,
          amount,
          paidAt: new Date(form.paidAt).toISOString(),
          businessType: "membership_tuition",
          idempotencyKey,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "线下收款补录失败");
      submissionKeyRef.current = "";
      setConfirmed(false);
      setForm((current) => ({ ...current, merchantReference: "", payerReferenceMasked: "", note: "", paidAt: localDateTimeInputValue() }));
      showToast("success", "线下收款凭证已入账，会员已激活。邀请奖励可在邀请关系查看。");
      await Promise.resolve(onMemberChanged());
      await loadReceipts();
    } catch (error) {
      showToast("error", `${error instanceof Error ? error.message : "线下收款补录失败"}。如网络中断，请直接重试当前表单，系统会复用同一操作编号。`);
    } finally {
      setSubmitting(false);
    }
  };

  const voidReceipt = async (receipt: OfflinePaymentReceipt) => {
    if (!hasWalletAdjustPermission) return;
    if (!canAdjustWallet) {
      onRequestUnlock();
      return;
    }
    const reason = window.prompt("请输入作废原因（至少 4 个字）。作废只冲销凭证，不会自动停用会员，需另行复核会员状态。", "");
    if (reason === null) return;
    if (reason.trim().length < 4) {
      showToast("error", "作废原因至少填写 4 个字");
      return;
    }
    if (!window.confirm(`确认作废收款凭证 ${receipt.merchant_reference || receipt.id}？原凭证会永久保留。`)) return;
    try {
      const idempotencyKey = `offline-payment-void:${receipt.id}:${crypto.randomUUID()}`;
      const response = await fetch("/api/admin/offline-payments", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ receiptId: receipt.id, voidReason: reason.trim(), idempotencyKey }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "凭证作废失败");
      showToast("success", "凭证已作废并保留审计记录；请到学员档案单独复核是否停用会员");
      await loadReceipts();
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "凭证作废失败");
    }
  };

  const exportAll = async () => {
    if (!hasBillingExportPermission) return;
    if (!canExportBilling) {
      onRequestUnlock();
      return;
    }
    setExporting(true);
    try {
      const params = new URLSearchParams({ format: "csv" });
      if (focusUserId) params.set("userId", focusUserId);
      await downloadAdminReconciliation(`/api/admin/reconciliation/recharges?${params}`, token, "会员资金完整对账.csv");
      showToast("success", focusUserId ? "已下载该学员的完整资金对账" : "已下载公司完整会员资金对账");
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "对账下载失败");
    } finally {
      setExporting(false);
    }
  };

  const selectedUser = eligibleUsers.find((user) => user.id === form.userId);
  const channelLabels: Record<string, string> = { wechat: "微信转账", alipay: "支付宝转账", bank_transfer: "银行转账", cash: "现金", other: "其他" };
  const totalPages = Math.max(1, Math.ceil(totalCount / 30));

  return (
    <div className="space-y-5" data-testid="offline-payments-workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-[var(--foreground)]">线下收款与会员激活</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">先核验微信/支付宝/银行到账，再由同一事务生成收款凭证并激活会员；邀请礼包不会自动发放。</p>
        </div>
        {hasBillingExportPermission && (
          <button type="button" onClick={() => void exportAll()} disabled={exporting} className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] hover:border-[var(--primary)]/40 disabled:opacity-50">
            {exporting ? "正在汇总..." : focusUserId ? "下载该学员完整对账" : "下载公司完整资金对账"}
          </button>
        )}
      </div>

      {focusUserId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3">
          <p className="text-sm text-[var(--foreground)]">当前从学员档案进入：<strong>{focusUserLabel || focusUserId}</strong>，凭证列表已限定到该学员。</p>
          <button type="button" onClick={() => { setFormField("userId", ""); onClearFocus?.(); }} className="text-xs font-semibold text-emerald-600 hover:underline">查看全部学员</button>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        {hasWalletAdjustPermission && (
        <section className={`${cardCls} space-y-5`}>
          <div>
            <h3 className="text-base font-bold text-[var(--foreground)]">补录已到账学费</h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">适用于学员线下支付 3980 元学费。系统只保存交易流水号和付款方脱敏尾号，不保存微信昵称、完整账号或聊天截图。</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className={labelCls}>学员 *</label>
              <select value={form.userId} onChange={(event) => setFormField("userId", event.target.value)} className={inputCls} data-testid="offline-payment-user">
                <option value="">请选择注册学员</option>
                {eligibleUsers.map((user) => <option key={user.id} value={user.id} disabled={user.memberStatus === "active"}>{user.name || user.displayName || user.username || user.phone || user.email}{user.memberStatus === "active" ? "（已是正式会员）" : ""}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>收款渠道 *</label>
              <select value={form.paymentChannel} onChange={(event) => setFormField("paymentChannel", event.target.value)} className={inputCls}>
                {Object.entries(channelLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>实收金额（元）*</label>
              <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setFormField("amount", event.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>付款时间 *</label>
              <input type="datetime-local" value={form.paidAt} onChange={(event) => setFormField("paidAt", event.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>{form.paymentChannel === "cash" ? "收据/凭证号（可选）" : "交易流水号 *"}</label>
              <input value={form.merchantReference} onChange={(event) => setFormField("merchantReference", event.target.value)} className={inputCls} placeholder={form.paymentChannel === "wechat" ? "微信支付账单详情中的交易单号" : "可唯一核对的渠道流水号"} />
            </div>
            <div>
              <label className={labelCls}>付款方脱敏标识（可选）</label>
              <input value={form.payerReferenceMasked} onChange={(event) => setFormField("payerReferenceMasked", event.target.value)} className={inputCls} placeholder="例如 ****2468，只填尾号" />
            </div>
            <div>
              <label className={labelCls}>内部备注（可选）</label>
              <input value={form.note} onChange={(event) => setFormField("note", event.target.value)} className={inputCls} placeholder="例如：财务已在微信账单核对" />
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/8 px-4 py-3 text-sm leading-relaxed text-[var(--foreground)]">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4" />
            <span>我已核对真实到账、付款金额、付款时间和学员归属。提交后将生成不可删除的财务凭证并激活会员，但不会自动赠送积分、现金或邀请礼包。</span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--muted-foreground)]">当前对象：{selectedUser ? (selectedUser.name || selectedUser.displayName || selectedUser.username) : "尚未选择"}</p>
            <button type="button" onClick={() => void submitReceipt()} disabled={submitting || !confirmed} className={`${btnPrimary} disabled:cursor-not-allowed disabled:opacity-40`} data-testid="offline-payment-submit">{submitting ? "正在入账..." : "确认入账并激活会员"}</button>
          </div>
        </section>
        )}

        <aside className={`${cardCls} h-fit space-y-4`}>
          <div>
            <h3 className="text-base font-bold text-[var(--foreground)]">数据安全边界</h3>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">财务凭证仅管理员可读；普通会员与匿名访问均被数据库权限拒绝。</p>
          </div>
          <div className="space-y-3 text-sm text-[var(--secondary-foreground)]">
            <p><strong className="text-[var(--foreground)]">最小化采集：</strong>只录流水号和脱敏尾号，不录完整微信号、身份证或支付截图。</p>
            <p><strong className="text-[var(--foreground)]">防重复入账：</strong>渠道 + 流水号永久唯一，重复提交复用同一操作编号。</p>
            <p><strong className="text-[var(--foreground)]">不可篡改：</strong>原凭证不能删除或覆盖；错误记录只能填写原因后作废。</p>
            <p><strong className="text-[var(--foreground)]">职责分离：</strong>收款只完成会员激活，邀请礼包必须另行人工确认与推送。</p>
          </div>
        </aside>
      </div>

      {!loadingReceipts && !receiptReadError && <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className={`${cardCls} p-4`}><p className="text-xs text-[var(--muted-foreground)]">已确认线下收款</p><p className="mt-1 text-2xl font-black text-emerald-600">¥{summary.confirmedAmount.toFixed(2)}</p><p className="mt-1 text-xs text-[var(--muted-foreground)]">{summary.confirmedCount} 笔</p></div>
        <div className={`${cardCls} p-4`}><p className="text-xs text-[var(--muted-foreground)]">其中微信转账</p><p className="mt-1 text-2xl font-black text-green-600">¥{summary.wechatAmount.toFixed(2)}</p></div>
        <div className={`${cardCls} p-4`}><p className="text-xs text-[var(--muted-foreground)]">已作废凭证</p><p className={`mt-1 text-2xl font-black ${summary.voidedCount ? "text-amber-600" : "text-[var(--foreground)]"}`}>{summary.voidedCount}</p></div>
        <div className={`${cardCls} p-4`}><p className="text-xs text-[var(--muted-foreground)]">当前筛选记录</p><p className="mt-1 text-2xl font-black text-[var(--foreground)]">{totalCount}</p>{summary.truncated && <p className="mt-1 text-xs text-amber-600">汇总超过 10 万条，请使用对账导出</p>}</div>
      </div>}

      <section className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="text-base font-bold text-[var(--foreground)]">线下收款凭证</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">凭证状态与会员状态分开管理；作废凭证后系统不会擅自停用会员。</p></div>
          <div className="flex flex-wrap gap-2">
            <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm" placeholder="搜索流水号/备注" />
            <select value={channelFilter} onChange={(event) => { setChannelFilter(event.target.value); setPage(1); }} className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"><option value="">全部渠道</option>{Object.entries(channelLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"><option value="">全部状态</option><option value="confirmed">已确认</option><option value="voided">已作废</option></select>
            <button type="button" onClick={() => void loadReceipts()} className={btnGhost}>{loadingReceipts ? "加载中..." : "刷新"}</button>
          </div>
        </div>
        {receiptReadError ? <p role="alert" className="text-sm">{receiptReadError} <button type="button" className="underline" onClick={() => void loadReceipts()}>重新读取</button></p>
          : loadingReceipts ? <p role="status" className="py-3 text-sm">正在读取收款凭证…</p> : <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]"><th className="px-3 py-3">付款时间</th><th className="px-3 py-3">学员</th><th className="px-3 py-3">渠道 / 流水号</th><th className="px-3 py-3 text-right">实收</th><th className="px-3 py-3">凭证状态</th><th className="px-3 py-3">会员激活</th><th className="px-3 py-3 text-right">操作</th></tr></thead>
            <tbody>
              {receipts.map((receipt) => (
                <tr key={receipt.id} className="border-b border-[var(--border)]/70 align-top last:border-0">
                  <td className="px-3 py-3 whitespace-nowrap">{formatAdminDate(receipt.paid_at)}</td>
                  <td className="px-3 py-3"><p className="font-semibold text-[var(--foreground)]">{receipt.user?.display_name || receipt.user?.username || "未知学员"}</p><p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{receipt.user?.phone || receipt.user?.email || receipt.user_id}</p>{onOpenMember && <button type="button" className="mt-1 text-xs text-[var(--primary)] underline" onClick={() => onOpenMember(receipt.user_id)}>查看会员档案</button>}</td>
                  <td className="px-3 py-3"><p>{channelLabels[receipt.payment_channel] || receipt.payment_channel}</p><p className="mt-0.5 max-w-[260px] break-all font-mono text-xs text-[var(--muted-foreground)]">{receipt.merchant_reference || "无流水号"}</p>{receipt.payer_reference_masked && <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">付款方 {receipt.payer_reference_masked}</p>}</td>
                  <td className="px-3 py-3 text-right font-bold text-[var(--foreground)]">¥{Number(receipt.amount || 0).toFixed(2)}</td>
                  <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${receipt.status === "confirmed" ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600"}`}>{receipt.status === "confirmed" ? "已确认" : "已作废"}</span>{receipt.void_reason && <p className="mt-1 max-w-[220px] text-xs text-amber-600">{receipt.void_reason}</p>}</td>
                  <td className="px-3 py-3">{receipt.activation_event_id ? <span className="text-emerald-600">已生成激活事件</span> : <span className="text-amber-600">待人工核对</span>}</td>
                  <td className="px-3 py-3 text-right">{receipt.status === "confirmed" && hasWalletAdjustPermission ? <button type="button" onClick={() => void voidReceipt(receipt)} className="text-xs font-semibold text-red-500 hover:underline">作废凭证</button> : <span className="text-xs text-[var(--muted-foreground)]">原记录保留</span>}</td>
                </tr>
              ))}
              {!loadingReceipts && receipts.length === 0 && <tr><td colSpan={7} className="px-4 py-12 text-center text-sm text-[var(--muted-foreground)]">暂无符合条件的线下收款凭证</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4 text-sm"><span className="text-[var(--muted-foreground)]">第 {page} / {totalPages} 页，共 {totalCount} 条</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className={`${btnGhost} disabled:opacity-40`}>上一页</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className={`${btnGhost} disabled:opacity-40`}>下一页</button></div></div>
        </>}
      </section>
    </div>
  );
}
