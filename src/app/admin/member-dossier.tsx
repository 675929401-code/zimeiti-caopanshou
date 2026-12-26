"use client";

import { useState } from "react";
import { MemberWalletHistory } from "@/components/admin/member-wallet-history";
import { type UserInfo, btnGhost, formatAdminDate, isFixtureUser } from "./admin-panel-shared";
import type { AdminTab } from "./admin-panel-layout";
import { type DossierAccess, useMemberDossier } from "./use-member-dossier";

type Props = DossierAccess & {
  viewingUserTransactions: UserInfo;
  closeMemberDossier: () => void;
  hasMemberPermissionsManagePermission: boolean;
  hasBillingExportPermission: boolean;
  hasWalletAdjustPermission: boolean;
  hasPackagesManagePermission: boolean;
  visibleAdminTabSet: ReadonlySet<AdminTab>;
  memberExportingId: string;
  exportMemberReconciliation: (user: UserInfo) => void;
  openUserAccessEditor: (user: UserInfo) => void;
  openMemberModule: (tab: "invitations" | "cami" | "login-logs" | "offline-payments", id: string) => void;
  openPaymentAudit: (order?: string) => void;
  openChats: (member: UserInfo) => void;
};

export default function MemberDossier(props: Props) {
  const {
    viewingUserTransactions, closeMemberDossier, canViewBilling, canViewMemberContent, canViewMemberSecurity,
    hasMemberPermissionsManagePermission, hasBillingExportPermission, hasWalletAdjustPermission, hasPackagesManagePermission,
    visibleAdminTabSet, memberExportingId, exportMemberReconciliation, openUserAccessEditor, openMemberModule,
    openPaymentAudit, openChats, token,
  } = props;
  const { billing, login, chats, lifecycle } = useMemberDossier(viewingUserTransactions.id, props);
  const transactionData = billing.data;
  const memberLifecycle = lifecycle.data;
  const loginLogs = login.data?.logs ?? [];
  const [transactionTab, setTransactionTab] = useState<"lifecycle" | "all" | "credits" | "cash" | "consumption" | "video" | "daily" | "login">(
    canViewBilling ? "lifecycle" : canViewMemberSecurity ? "login" : "all",
  );
  const [transactionFilter, setTransactionFilter] = useState<"all" | "recharge" | "consume">("all");
  const sources = [
    { label: "资金档案", ...billing },
    { label: "登录记录", ...login },
    { label: "会话统计", ...chats },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={closeMemberDossier}>
      <div role="dialog" aria-modal="true" aria-labelledby="member-dossier-title" className="bg-[var(--card)] rounded-2xl border border-[var(--border)] w-full max-w-4xl max-h-[85dvh] overflow-y-auto shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] shrink-0">
          <div>
            <h3 id="member-dossier-title" className="text-lg font-semibold text-[var(--foreground)]">学员 360° 运营档案</h3>
            <p className="text-sm text-[var(--muted-foreground)]">
              {viewingUserTransactions.name || viewingUserTransactions.displayName || viewingUserTransactions.username}
              {viewingUserTransactions.phone && <span className="ml-2">({viewingUserTransactions.phone})</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasMemberPermissionsManagePermission && <button type="button" onClick={() => {
              const member = viewingUserTransactions;
              closeMemberDossier();
              void openUserAccessEditor(member);
            }} className={btnGhost}>编辑访问权限</button>}
            {hasBillingExportPermission && <button type="button" disabled={memberExportingId === viewingUserTransactions.id} onClick={() => void exportMemberReconciliation(viewingUserTransactions)} className="rounded-lg border border-blue-500/25 bg-blue-500/8 px-3 py-2 text-xs font-semibold text-blue-600 disabled:opacity-50">{memberExportingId === viewingUserTransactions.id ? "导出中..." : "下载全部充值记录"}</button>}
            {hasWalletAdjustPermission && visibleAdminTabSet.has("offline-payments") && viewingUserTransactions.role !== "admin" && !isFixtureUser(viewingUserTransactions) && viewingUserTransactions.memberStatus !== "active" && <button type="button" onClick={() => { const user = viewingUserTransactions; closeMemberDossier(); openMemberModule("offline-payments", user.id); }} className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-600">补录收款并激活</button>}
            {visibleAdminTabSet.has("invitations") && viewingUserTransactions.role !== "admin" && <button type="button" onClick={() => { const user = viewingUserTransactions; closeMemberDossier(); openMemberModule("invitations", user.id); }} className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-600">邀请奖励</button>}
            {hasPackagesManagePermission && visibleAdminTabSet.has("cami") && viewingUserTransactions.role !== "admin" && !isFixtureUser(viewingUserTransactions) && <button type="button" onClick={() => { const user = viewingUserTransactions; closeMemberDossier(); openMemberModule("cami", user.id); }} className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-600">发卡与兑换记录</button>}
            {visibleAdminTabSet.has("login-logs") && <button type="button" onClick={() => { const user = viewingUserTransactions; closeMemberDossier(); openMemberModule("login-logs", user.id); }} className="rounded-lg bg-slate-500/10 px-3 py-2 text-xs font-semibold text-slate-600">完整登录审计</button>}
            <button onClick={closeMemberDossier} aria-label="关闭运营档案" className="ml-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </div>
        {sources.map(({ label, loading, failed, retry }) => failed ? (
          <div key={label} role="alert" className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-1 text-sm">
            <span>{label}暂时无法读取</span>
            <button type="button" className={btnGhost} onClick={retry}>重试读取{label}</button>
          </div>
        ) : loading ? <span className="sr-only" role="status" key={label}>正在读取{label}</span> : null)}
        <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-6 py-4 md:grid-cols-4">
          {canViewMemberSecurity && <>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">今日成功登录</p>
            <p className="mt-1 text-xl font-black text-emerald-600">{login.data?.summary.today ?? "—"}<span className="ml-1 text-xs font-medium">次</span></p>
            <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">最近：{formatAdminDate(viewingUserTransactions.last_sign_in_at || viewingUserTransactions.lastActive)}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">累计登录审计</p>
            <p className="mt-1 text-sm font-bold text-[var(--foreground)]">成功 {login.data?.summary.success ?? "—"} · <span className="text-red-500">失败 {login.data?.summary.failed ?? "—"}</span></p>
            <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">合计 {login.data?.summary.total ?? "—"} 次尝试</p>
          </div>
          </>}
          {canViewMemberContent && <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">聊天档案</p>
            <p className="mt-1 text-xl font-black text-violet-600">{chats.data ?? "—"}<span className="ml-1 text-xs font-medium">个会话</span></p>
            <button type="button" onClick={() => { closeMemberDossier(); openChats(viewingUserTransactions); }} className="mt-1 text-[10px] font-semibold text-violet-600 hover:underline">查询聊天记录</button>
          </div>}
          {canViewBilling && transactionData && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">累计实际消耗</p>
            <p className="mt-1 text-sm font-bold text-[var(--foreground)]">{Number(transactionData.summary.totalCreditsConsumed || 0).toLocaleString()} 积分</p>
            <p className="mt-1 text-xs font-bold text-red-500">¥{Number(transactionData.summary.totalCashConsumed || 0).toFixed(2)} 现金</p>
          </div>
          )}
        </div>
        {/* 概览统计卡片 */}
        {canViewBilling && transactionData && (
        <div className="grid grid-cols-3 md:grid-cols-6 gap-3 px-6 py-4 border-b border-[var(--border)] shrink-0">
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] uppercase tracking-wider mb-1">积分余额</p>
            <p data-testid="member-dossier-credits" className="text-lg font-bold text-[var(--primary)]">{transactionData.summary.creditBalance?.toLocaleString() ?? '—'}</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">充 {transactionData.summary.totalCreditsRecharged?.toLocaleString()} · 赠 {transactionData.summary.totalCreditsBenefits?.toLocaleString()} · 耗 {transactionData.summary.totalCreditsConsumed?.toLocaleString()}</p>
          </div>
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] uppercase tracking-wider mb-1">现金余额</p>
            <p className="text-lg font-bold text-emerald-600">{transactionData.summary.cashBalance == null ? "—" : `¥${Number(transactionData.summary.cashBalance).toFixed(2)}`}</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">充 ¥{transactionData.summary.totalCashRecharged?.toFixed(2)} · 赠 ¥{transactionData.summary.totalCashBenefits?.toFixed(2)} · 耗 ¥{transactionData.summary.totalCashConsumed?.toFixed(2)}</p>
          </div>
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] mb-1">💬 对话</p>
            <p className="text-lg font-bold text-[var(--primary)]">{transactionData.revenueSummary?.chat?.count ?? 0}次</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">¥{(transactionData.revenueSummary?.chat?.totalSelling ?? 0).toFixed(2)}</p>
          </div>
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] mb-1">🎬 视频</p>
            <p className="text-lg font-bold text-violet-600">{transactionData.revenueSummary?.video?.count ?? 0}次</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">¥{(transactionData.revenueSummary?.video?.totalSelling ?? 0).toFixed(2)}</p>
          </div>
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] mb-1">🎨 封面</p>
            <p className="text-lg font-bold text-pink-600">{transactionData.revenueSummary?.image?.count ?? 0}次</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">¥{(transactionData.revenueSummary?.image?.totalSelling ?? 0).toFixed(2)}</p>
          </div>
          <div className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
            <p className="text-[10px] text-[var(--muted-foreground)] mb-1">📋 提取</p>
            <p className="text-lg font-bold text-amber-600">{(transactionData.revenueSummary?.extract?.count ?? 0) + (transactionData.revenueSummary?.deep_thinking?.count ?? 0)}次</p>
            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">¥{((transactionData.revenueSummary?.extract?.totalSelling ?? 0) + (transactionData.revenueSummary?.deep_thinking?.totalSelling ?? 0)).toFixed(2)}</p>
          </div>
        </div>
        )}

        {/* Tab切换 */}
        <div className="flex items-center gap-1 px-6 pt-3 pb-2 border-b border-[var(--border)] shrink-0 flex-wrap">
          {[
            { key: "lifecycle" as const, label: "权益与到账记录" },
            { key: "all" as const, label: "全部记录" },
            { key: "credits" as const, label: "积分记录" },
            { key: "cash" as const, label: "现金记录" },
            { key: "consumption" as const, label: "消费明细" },
            { key: "video" as const, label: "视频明细" },
            { key: "daily" as const, label: "每日统计" },
            { key: "login" as const, label: "登录记录" },
          ].filter((tab) => tab.key === "login" ? canViewMemberSecurity : canViewBilling).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setTransactionTab(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                transactionTab === tab.key
                  ? "bg-[var(--primary)] text-[var(--background)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--border)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
          {/* 充值/消耗筛选 */}
          {canViewBilling && (transactionTab === "all" || transactionTab === "credits" || transactionTab === "cash") && (
            <div className="ml-auto flex items-center gap-1">
              {[
                { key: "all" as const, label: "全部" },
                { key: "recharge" as const, label: "充值" },
                { key: "consume" as const, label: "消耗" },
              ].map((f) => (
                <button
                  key={f.key}
                  onClick={() => setTransactionFilter(f.key)}
                  className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                    transactionFilter === f.key
                      ? "bg-[var(--foreground)] text-[var(--background)]"
                      : "text-[var(--muted-foreground)] hover:bg-[var(--border)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 列表区域 */}
        <div className="min-h-40 flex-1 overflow-y-auto px-6 py-3">
          {!canViewBilling && !canViewMemberSecurity && !canViewMemberContent && (
            <div data-testid="member-dossier-minimal-view" className="py-10 text-center text-sm text-[var(--muted-foreground)]">当前岗位可通过档案上方的已授权入口处理会员业务。</div>
          )}
          {canViewBilling && transactionTab === "lifecycle" && lifecycle.loading && (
            <p role="status" className="py-6 text-center text-sm">正在读取会员权益记录…</p>
          )}
          {canViewBilling && transactionTab === "lifecycle" && lifecycle.failed && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 px-4 py-3 text-sm">
              <p>会员生命周期暂时无法读取</p>
              <button type="button" className={btnGhost} onClick={lifecycle.retry}>
                重试读取生命周期
              </button>
            </div>
          )}
          {canViewBilling && transactionTab === "lifecycle" && memberLifecycle && (
            <div className="space-y-3" data-testid="member-benefit-timeline">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[var(--muted-foreground)]">从会员操作和后台发放记录自动汇总</p>
                <button type="button" className={btnGhost} onClick={lifecycle.retry}>刷新权益记录</button>
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"><p className="text-[10px] text-[var(--muted-foreground)]">当前会员状态</p><p className="mt-1 text-sm font-bold text-[var(--foreground)]">{memberLifecycle?.summary?.memberStatus === "active" ? "正式会员" : memberLifecycle?.summary?.memberStatus === "trial" ? "试用会员" : memberLifecycle?.summary?.memberStatus === "expired" ? "会员过期" : "未激活"}</p></div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"><p className="text-[10px] text-[var(--muted-foreground)]">成功邀请人数</p><p className="mt-1 text-sm font-bold text-[var(--foreground)]">{memberLifecycle?.summary?.invitationCount ?? 0}</p></div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"><p className="text-[10px] text-[var(--muted-foreground)]">已收邀请礼包</p><p className="mt-1 text-sm font-bold text-[var(--foreground)]">{memberLifecycle?.summary?.receivedRewardCount ?? 0}</p></div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"><p className="text-[10px] text-[var(--muted-foreground)]">关联会员卡</p><p className="mt-1 text-sm font-bold text-[var(--foreground)]">{memberLifecycle?.summary?.cardCount ?? 0}</p></div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"><p className="text-[10px] text-[var(--muted-foreground)]">确认线下收款</p><p className="mt-1 text-sm font-bold text-[var(--foreground)]">{memberLifecycle?.summary?.offlinePaymentCount ?? 0}</p></div>
              </div>
              {(memberLifecycle?.events || []).map((event, index) => (
                <div key={event.id} className="flex gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3">
                  <div className="flex flex-col items-center"><span className={`mt-1 h-2.5 w-2.5 rounded-full ${event.status === "sent" || event.status === "completed" || event.status === "active" || event.status === "activated" || event.status === "redeemed" ? "bg-emerald-500" : event.status === "waiting" || event.status === "draft" || event.status === "registered" ? "bg-amber-500" : "bg-slate-400"}`} />{index < (memberLifecycle?.events.length || 0) - 1 && <span className="mt-1 h-full min-h-6 w-px bg-[var(--border)]" />}</div>
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-[var(--foreground)]">{event.title}</p><time className="text-[10px] text-[var(--muted-foreground)]">{formatAdminDate(event.occurredAt)}</time></div><p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">{event.detail}</p></div>
                </div>
              ))}
              {(!memberLifecycle?.events || memberLifecycle.events.length === 0) && <div className="py-8 text-center text-sm text-[var(--muted-foreground)]">暂无生命周期事件</div>}
            </div>
          )}
          {/* 全部/积分/现金记录 Tab */}
          {canViewBilling && token && (transactionTab === "all" || transactionTab === "credits" || transactionTab === "cash") && (
            <MemberWalletHistory
              key={viewingUserTransactions.id + ":" + transactionTab}
              token={token}
              userId={viewingUserTransactions.id}
              wallet={transactionTab}
              filter={transactionFilter}
            />
          )}

          {/* 消费明细 Tab — 所有费用类型汇总 */}
          {canViewBilling && transactionTab === "consumption" && transactionData && (
            <div className="space-y-3">
              {/* 消费类型汇总卡片 */}
              {transactionData.revenueSummary && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                  {[
                    { key: "chat", label: "智能体对话", icon: "💬", color: "text-[var(--primary)]" },
                    { key: "video", label: "视频生成", icon: "🎬", color: "text-violet-600" },
                    { key: "image", label: "封面生成", icon: "🎨", color: "text-pink-600" },
                    { key: "extract", label: "文案/视频提取", icon: "📋", color: "text-amber-600" },
                    { key: "deep_thinking", label: "深度思考", icon: "🧠", color: "text-indigo-600" },
                  ].map((cat) => {
                    const s = transactionData.revenueSummary[cat.key] || { count: 0, totalSelling: 0, totalCost: 0 };
                    if (s.count === 0) return null;
                    return (
                      <div key={cat.key} className="rounded-xl bg-[var(--background)] border border-[var(--border)] p-3">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-sm">{cat.icon}</span>
                          <span className="text-[10px] text-[var(--muted-foreground)]">{cat.label}</span>
                        </div>
                        <p className={`text-lg font-bold ${cat.color}`}>{s.count}次</p>
                        <p className="text-[10px] text-[var(--muted-foreground)] mt-0.5">
                          消费 ¥{s.totalSelling.toFixed(2)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 消费明细列表 */}
              {transactionData.revenueRecords?.length === 200 && (
                <p className="text-xs text-[var(--muted-foreground)]">下方显示最近 200 笔消费记录，上方汇总包含全部消费。</p>
              )}
              {transactionData.revenueRecords && transactionData.revenueRecords.length > 0 ? (
                <div className="space-y-2">
                  {transactionData.revenueRecords.map((r) => {
                    const typeMap: Record<string, { label: string; badge: string; icon: string }> = {
                      chat: { label: "智能体对话", badge: "bg-[var(--primary)]/10 text-[var(--primary)]", icon: "💬" },
                      video: { label: "视频生成", badge: "bg-violet-500/10 text-violet-600", icon: "🎬" },
                      image: { label: "封面生成", badge: "bg-pink-500/10 text-pink-600", icon: "🎨" },
                      extract: { label: "文案/视频提取", badge: "bg-amber-500/10 text-amber-600", icon: "📋" },
                      deep_thinking: { label: "深度思考", badge: "bg-indigo-500/10 text-indigo-600", icon: "🧠" },
                    };
                    const t = typeMap[r.recordType] || { label: r.recordType || "未知", badge: "bg-gray-500/10 text-gray-600", icon: "📌" };

                    return (
                      <div key={r.id} className="flex items-center justify-between px-4 py-3 rounded-xl bg-[var(--background)] border border-[var(--border)] hover:border-[var(--foreground)]/20 transition-colors">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-sm">{t.icon}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${t.badge}`}>{t.label}</span>
                          </div>
                          <p className="text-sm text-[var(--foreground)] truncate">{r.modelId || t.label}</p>
                          <p className="text-[10px] text-[var(--muted-foreground)] mt-0.5">
                            {new Date(r.createdAt).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                            <span className="ml-2">成本 ¥{r.costPrice.toFixed(2)}</span>
                          </p>
                        </div>
                        <div className="text-base font-bold text-red-500 whitespace-nowrap ml-4">
                          ¥{r.sellingPrice.toFixed(2)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无消费记录</div>
              )}
            </div>
          )}

          {/* 视频明细 Tab */}
          {canViewBilling && transactionTab === "video" && transactionData && (
            <div className="space-y-2">
              {transactionData.videoTasks?.map((v) => (
                <div key={v.id} className="flex items-center justify-between px-4 py-3 rounded-xl bg-[var(--background)] border border-[var(--border)] hover:border-[var(--foreground)]/20 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-violet-500/10 text-violet-600">视频</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${v.status === "completed" ? "bg-emerald-500/10 text-emerald-600" : "bg-yellow-500/10 text-yellow-600"}`}>
                        {v.status === "completed" ? "完成" : v.status}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--foreground)]">{v.modelId}</p>
                    <p className="text-[10px] text-[var(--muted-foreground)] mt-0.5">
                      {new Date(v.createdAt).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      {v.aspectRatio && <span className="ml-2">{v.aspectRatio}</span>}
                      {v.durationSeconds && <span className="ml-2">{v.durationSeconds}秒</span>}
                    </p>
                  </div>
                  <div className="text-base font-bold text-red-500 whitespace-nowrap ml-4">
                    ¥{Number(v.priceCharged).toFixed(2)}
                  </div>
                </div>
              ))}
              {(!transactionData.videoTasks || transactionData.videoTasks.length === 0) && (
                <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无视频记录</div>
              )}
            </div>
          )}

          {/* 每日统计 Tab */}
          {canViewBilling && transactionTab === "daily" && transactionData && (
            <div>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className="text-left py-2 text-xs font-medium text-[var(--muted-foreground)]">日期</th>
                    <th className="text-right py-2 text-xs font-medium text-[var(--muted-foreground)]">积分充值</th>
                    <th className="text-right py-2 text-xs font-medium text-[var(--muted-foreground)]">积分消耗</th>
                    <th className="text-right py-2 text-xs font-medium text-[var(--muted-foreground)]">现金充值</th>
                    <th className="text-right py-2 text-xs font-medium text-[var(--muted-foreground)]">现金消耗</th>
                    <th className="text-right py-2 text-xs font-medium text-[var(--muted-foreground)]">视频数</th>
                  </tr>
                </thead>
                <tbody>
                  {transactionData.dailyStats?.map((d) => (
                    <tr key={d.date} className="border-b border-[var(--border)] hover:bg-[var(--muted)]/30">
                      <td className="py-2 text-xs">{d.date}</td>
                      <td className="py-2 text-xs text-right text-emerald-600">+{d.creditsRecharged?.toLocaleString() ?? 0}</td>
                      <td className="py-2 text-xs text-right text-red-500">-{d.creditsConsumed?.toLocaleString() ?? 0}</td>
                      <td className="py-2 text-xs text-right text-emerald-600">+¥{d.cashRecharged?.toFixed(2) ?? "0.00"}</td>
                      <td className="py-2 text-xs text-right text-red-500">-¥{d.cashConsumed?.toFixed(2) ?? "0.00"}</td>
                      <td className="py-2 text-xs text-right">{d.videoCount ?? 0}</td>
                    </tr>
                  ))}
                  {(!transactionData.dailyStats || transactionData.dailyStats.length === 0) && (
                    <tr><td colSpan={6} className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无数据</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 在线支付记录（底部折叠区） */}
          {canViewBilling && transactionTab === "all" && transactionData && transactionData.paymentOrders && transactionData.paymentOrders.length > 0 && (
            <div className="mt-6">
              <h4 className="text-sm font-semibold text-[var(--foreground)] mb-2">在线支付订单</h4>
              <div className="space-y-2">
                {transactionData.paymentOrders.map((o) => {
                  const statusMap: Record<string, { label: string; cls: string }> = {
                    paid: { label: "订单记录已支付", cls: "bg-amber-500/10 text-amber-700" },
                    pending: { label: "待支付", cls: "bg-yellow-500/10 text-yellow-600" },
                    expired: { label: "已过期", cls: "bg-[var(--border)] text-[var(--muted-foreground)]" },
                    failed: { label: "支付失败", cls: "bg-red-500/10 text-red-700" },
                    refunded: { label: "已退款", cls: "bg-[var(--muted)] text-[var(--foreground)]" },
                  };
                  const st = statusMap[o.status] || { label: "状态待核对", cls: "text-[var(--muted-foreground)]" };
                  return (
                    <div key={o.id} className="flex items-center justify-between px-4 py-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${st.cls}`}>{st.label}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-600">{o.type === "credits" ? "积分" : "现金"}</span>
                          {o.paymentProvider && <span className="text-[10px] text-[var(--muted-foreground)]">{o.paymentProvider}</span>}
                          {visibleAdminTabSet.has("billing-audit") && o.tradeOrderId && <button type="button"
                            onClick={() => { closeMemberDossier(); openPaymentAudit(o.tradeOrderId); }}
                            className="text-xs text-[var(--primary)] underline">核对支付原单</button>}
                        </div>
                        <p className="text-sm text-[var(--foreground)]">¥{Number(o.amount).toFixed(2)}{o.creditsAmount ? ` = ${o.creditsAmount}积分` : ""}</p>
                        <p className="text-[10px] text-[var(--muted-foreground)] mt-0.5">
                          {new Date(o.createdAt).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                          {o.paidAt && <span className="ml-2">订单记录时间 {new Date(o.paidAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
                        </p>
                      </div>
                      <div className="text-base font-bold text-amber-600 whitespace-nowrap ml-4">¥{Number(o.amount).toFixed(2)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 登录记录 Tab */}
          {canViewMemberSecurity && transactionTab === "login" && (
            <div className="space-y-2 max-h-[400px] overflow-y-auto">
              <div className="flex items-center justify-end">
                <button type="button" className={btnGhost} disabled={login.loading} onClick={login.retry}>
                  {login.loading ? "正在读取登录记录…" : "刷新登录记录"}
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className="text-left py-2 px-2 text-[var(--muted-foreground)] font-medium text-xs">时间</th>
                    <th className="text-left py-2 px-2 text-[var(--muted-foreground)] font-medium text-xs">IP地址</th>
                    <th className="text-left py-2 px-2 text-[var(--muted-foreground)] font-medium text-xs">设备</th>
                    <th className="text-left py-2 px-2 text-[var(--muted-foreground)] font-medium text-xs">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {loginLogs.map((log) => (
                    <tr key={log.id} className="border-b border-[var(--border)]/50 hover:bg-[var(--muted)]/30">
                      <td className="py-2 px-2 text-xs">{new Date(log.created_at).toLocaleString("zh-CN")}</td>
                      <td className="py-2 px-2 text-xs font-mono">{log.ip_address || "-"}</td>
                      <td className="py-2 px-2 text-xs max-w-[200px] truncate" title={log.user_agent || ""}>{log.user_agent?.substring(0, 60) || "-"}</td>
                      <td className="py-2 px-2">
                        {log.status === "success" ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-600">成功</span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-500/10 text-red-600" title={log.fail_reason || ""}>失败</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {login.data && loginLogs.length === 0 && (
                    <tr><td colSpan={4} className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无登录记录</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
