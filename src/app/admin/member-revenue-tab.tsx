"use client";

import { RechargeTimelineEntries } from "@/components/admin/recharge-timeline-panel";
import type { RechargeReconciliationModel } from "@/lib/server/admin-recharge-read-model";
import { useState, useEffect, useCallback, useRef } from "react";
import { FileText, Wallet } from "lucide-react";
import { cardCls, formatAdminDate, downloadAdminReconciliation } from "./admin-panel-shared";

// ── 收益统计组件（充值记录 / 消费明细，嵌入学员管理子Tab） ──
export default function RevenueTab({ token, showToast, allCategories, initialSubTab, hideHeader, hideSubTabs, hasBillingExportPermission, canExportBilling, onRequestUnlock }: { token: string | null; showToast: (type: "success" | "error", text: string) => void; allCategories: { id: string; name: string; icon?: string; visibility?: string }[]; initialSubTab?: "recharge" | "consumption"; hideHeader?: boolean; hideSubTabs?: boolean; hasBillingExportPermission: boolean; canExportBilling: boolean; onRequestUnlock: () => void }) {
  // 子Tab：充值记录 / 消费明细
  const [subTab, setSubTab] = useState<"recharge" | "consumption">(initialSubTab || "recharge");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  // ── 充值记录 ──
  type LedgerRow = {
    id: string; userName: string; phone: string; email: string;
    amount: number; description: string; category: "credits" | "cash"; displayAt: string;
  };
  const [rechargePage, setRechargePage] = useState(1);
  const [rechargeType, setRechargeType] = useState("");
  const ledgerRequest = useRef<AbortController | null>(null);
  const ledgerSnapshot = useRef<{ filter: string; token: string; at: string } | null>(null);
  const [rechargeLedger, setRechargeLedger] = useState<{
    filter: string; token: string; page: number; snapshotAt: string;
    rows: LedgerRow[]; totalCount: number; loading: boolean; error: string;
  } | null>(null);
  const reconciliationRequest = useRef<AbortController | null>(null);
  const [rechargeEvidence, setRechargeEvidence] = useState<{
    filter: string;
    token: string;
    data: Pick<RechargeReconciliationModel, "summary" | "timeline" | "dataQuality"> | null;
    error: string;
    loading: boolean;
  } | null>(null);
  const rechargeFilter = JSON.stringify([startDate, endDate, rechargeType]);
  const currentRechargeEvidence = rechargeEvidence?.filter === rechargeFilter && rechargeEvidence.token === token ? rechargeEvidence : null;
  const rechargeSummary = currentRechargeEvidence?.data?.summary;
  const currentLedger = rechargeLedger?.filter === rechargeFilter && rechargeLedger.token === token ? rechargeLedger : null;
  const rechargeRecords = currentLedger?.page === rechargePage ? currentLedger.rows : [];
  const rechargeTotalCount = currentLedger?.totalCount ?? 0;
  const rechargeListLoading = currentLedger?.page !== rechargePage || currentLedger.loading;
  const [rechargeExporting, setRechargeExporting] = useState<"ledger" | "full" | null>(null);

  const rechargeParams = useCallback(() => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (rechargeType) params.set("category", rechargeType);
    return params;
  }, [endDate, rechargeType, startDate]);

  // ── 消费明细 ──
  type ConsumptionRecord = {
    id: string; userName: string; modelId: string; costPrice: number; sellingPrice: number; profit: number;
    recordType: string; createdAt: string; creditsCharged: number; cashCharged: number;
  };
  const [consumptionPage, setConsumptionPage] = useState(1);
  const [consumptionType, setConsumptionType] = useState("");
  const consumptionRequest = useRef<AbortController | null>(null);
  const [consumptionResult, setConsumptionResult] = useState<{
    filter: string; token: string; page: number; rows: ConsumptionRecord[]; totalCount: number; loading: boolean; error: string;
  } | null>(null);
  const consumptionFilter = JSON.stringify([startDate, endDate, consumptionType]);
  const currentConsumption = consumptionResult?.filter === consumptionFilter && consumptionResult.token === token ? consumptionResult : null;
  const consumptionRecords = currentConsumption?.page === consumptionPage ? currentConsumption.rows : [];
  const consumptionTotalCount = currentConsumption?.totalCount ?? 0;
  const consumptionLoading = currentConsumption?.page !== consumptionPage || currentConsumption.loading;

  const recordTypeLabels: Record<string, string> = {
    chat: "智能体对话", video: "视频生成", image: "封面制作",
    deep_thinking: "深度思考", extract: "文案提取",
  };

  // ── 充值记录加载 ──
  const fetchRechargeRecords = useCallback(async () => {
    if (!token) return;
    ledgerRequest.current?.abort();
    const controller = new AbortController();
    ledgerRequest.current = controller;
    const snapshot = ledgerSnapshot.current;
    const asOf = snapshot?.filter === rechargeFilter && snapshot.token === token ? snapshot.at : "";
    const params = rechargeParams();
    params.set("view", "ledger");
    params.set("page", String(rechargePage));
    params.set("pageSize", "20");
    if (asOf) params.set("snapshotAt", asOf);
    setRechargeLedger((current) => ({
      filter: rechargeFilter, token, page: rechargePage, snapshotAt: "",
      totalCount: current?.filter === rechargeFilter && current.token === token ? current.totalCount : 0,
      rows: [], loading: true, error: "",
    }));
    try {
      const response = await fetch(`/api/admin/reconciliation/recharges?${params}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "充值流水暂不可用");
      if (!Array.isArray(data?.rows) || !Number.isSafeInteger(data.totalCount) || data.totalCount < 0
        || data.rows.length > 20 || data.page !== rechargePage || data.pageSize !== 20
        || typeof data.snapshotAt !== "string" || (asOf && data.snapshotAt !== asOf)) throw new Error("充值流水回执不完整");
      ledgerSnapshot.current = { filter: rechargeFilter, token, at: data.snapshotAt };
      const lastPage = Math.max(1, Math.ceil(data.totalCount / 20));
      if (rechargePage > lastPage) {
        setRechargePage(lastPage);
        return;
      }
      setRechargeLedger({
        filter: rechargeFilter, token, page: rechargePage, snapshotAt: data.snapshotAt,
        totalCount: data.totalCount, rows: data.rows, loading: false, error: "",
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setRechargeLedger({
        filter: rechargeFilter, token, page: rechargePage, snapshotAt: "",
        totalCount: 0, rows: [], loading: false,
        error: error instanceof Error ? error.message : "充值流水暂不可用",
      });
    } finally {
      if (ledgerRequest.current === controller) ledgerRequest.current = null;
    }
  }, [rechargeFilter, rechargePage, rechargeParams, token]);

  const fetchRechargeEvidence = useCallback(async () => {
    if (!token) return;
    reconciliationRequest.current?.abort();
    const controller = new AbortController();
    reconciliationRequest.current = controller;
    const previous = (current: typeof rechargeEvidence) => current?.filter === rechargeFilter && current.token === token ? current.data : null;
    setRechargeEvidence((current) => ({ filter: rechargeFilter, token, data: previous(current), error: "", loading: true }));
    const params = rechargeParams();
    params.set("summaryOnly", "1");
    params.set("timelineKind", "online_payment");
    params.set("timelineLimit", "30");
    try {
      const response = await fetch(`/api/admin/reconciliation/recharges?${params}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !data?.summary || !data?.dataQuality || !Array.isArray(data?.timeline?.events)) throw new Error("充值核对服务暂不可用");
      setRechargeEvidence({ filter: rechargeFilter, token, data, error: "", loading: false });
    } catch {
      if (controller.signal.aborted) return;
      setRechargeEvidence({ filter: rechargeFilter, token, data: null, error: "充值核对读取失败，请在当前筛选下重新查询。", loading: false });
    } finally {
      if (reconciliationRequest.current === controller) reconciliationRequest.current = null;
    }
  }, [rechargeFilter, rechargeParams, token]);

  const displayNumber = (value: number | null | undefined) => value == null ? "暂不可用" : value.toLocaleString("zh-CN");
  const displayCash = (value: number | null | undefined) => value == null ? "暂不可用" : `¥${value.toFixed(2)}`;

  // ── 消费明细加载 ──
  const fetchConsumptionRecords = useCallback(async () => {
    if (!token) return;
    consumptionRequest.current?.abort();
    const controller = new AbortController();
    consumptionRequest.current = controller;
    const params = new URLSearchParams({ period: "detail", page: String(consumptionPage), page_size: "20" });
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    if (consumptionType) params.set("record_type", consumptionType);
    setConsumptionResult((current) => ({
      filter: consumptionFilter, token, page: consumptionPage, rows: [],
      totalCount: current?.filter === consumptionFilter && current.token === token ? current.totalCount : 0,
      loading: true, error: "",
    }));
    try {
      const response = await fetch(`/api/admin/revenue?${params}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "消费明细暂不可用");
      if (!Array.isArray(data?.records) || !Number.isSafeInteger(data.totalCount) || data.totalCount < 0 || data.records.length > 20) {
        throw new Error("消费明细回执不完整");
      }
      const lastPage = Math.max(1, Math.ceil(data.totalCount / 20));
      if (consumptionPage > lastPage) {
        setConsumptionPage(lastPage);
        return;
      }
      setConsumptionResult({
        filter: consumptionFilter, token, page: consumptionPage, rows: data.records, totalCount: data.totalCount, loading: false, error: "",
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setConsumptionResult({
        filter: consumptionFilter, token, page: consumptionPage, rows: [], totalCount: 0, loading: false,
        error: error instanceof Error ? error.message : "消费明细暂不可用",
      });
    } finally {
      if (consumptionRequest.current === controller) consumptionRequest.current = null;
    }
  }, [consumptionFilter, consumptionPage, consumptionType, endDate, startDate, token]);

  useEffect(() => {
    if (subTab === "recharge") void fetchRechargeRecords();
    return () => ledgerRequest.current?.abort();
  }, [fetchRechargeRecords, subTab]);
  useEffect(() => {
    if (subTab === "recharge") void fetchRechargeEvidence();
    return () => reconciliationRequest.current?.abort();
  }, [fetchRechargeEvidence, subTab]);

  useEffect(() => {
    if (subTab === "consumption") void fetchConsumptionRecords();
    return () => consumptionRequest.current?.abort();
  }, [fetchConsumptionRecords, subTab]);

  const refreshRecharge = () => {
    ledgerRequest.current?.abort();
    ledgerSnapshot.current = null;
    if (rechargePage === 1) void fetchRechargeRecords();
    else setRechargePage(1);
    void fetchRechargeEvidence();
  };

  const exportRechargeReconciliation = async (view: "ledger" | "full") => {
    if (!hasBillingExportPermission || rechargeExporting) return;
    if (!canExportBilling) {
      onRequestUnlock();
      return;
    }
    if (view === "ledger" && !currentLedger?.snapshotAt) return;
    setRechargeExporting(view);
    try {
      const params = rechargeParams();
      params.set("format", "csv");
      if (view === "ledger" && currentLedger) {
        params.set("view", "ledger");
        params.set("snapshotAt", currentLedger.snapshotAt);
      }
      await downloadAdminReconciliation(`/api/admin/reconciliation/recharges?${params}`, token,
        view === "ledger" ? "会员充值流水.csv" : "会员充值对账.csv");
      showToast("success", view === "ledger" ? "已下载当前筛选下的充值流水" : "已下载完整充值对账表");
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "对账文件下载失败");
    } finally {
      setRechargeExporting(null);
    }
  };

  return (
    <div className="space-y-5">
      {!hideHeader && (
        <div>
          <h3 className="text-lg font-bold">经营数据中心</h3>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">收益统计 · 学员消费 · 流水明细（管理员使用不计入统计）</p>
        </div>
      )}

      {/* 子Tab切换 */}
      {!hideSubTabs && (
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--muted)]/30 w-fit">
          {[
            { key: "recharge", label: "充值记录", icon: Wallet },
            { key: "consumption", label: "消费明细", icon: FileText },
          ].map(tab => (
            <button key={tab.key} onClick={() => setSubTab(tab.key as typeof subTab)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition ${
                subTab === tab.key ? "bg-[var(--primary)] text-white shadow-sm" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}>
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* ── 充值记录 ── */}
      {subTab === "recharge" && (
        <>
          {/* 汇总卡片 */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-6">
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">统一钱包积分入账</div>
              <div className="text-2xl font-bold text-blue-600">{displayNumber(rechargeSummary?.totalCreditsCredited)}{rechargeSummary?.totalCreditsCredited != null && <span className="text-sm font-normal"> 积分</span>}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">统一钱包现金入账</div>
              <div className="text-2xl font-bold text-green-600">{displayCash(rechargeSummary?.totalCashCredited)}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">统一钱包入账笔数</div>
              <div className="text-2xl font-bold text-[var(--foreground)]">{displayNumber(rechargeSummary?.creditedOperationCount)}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">到账凭证待核对</div>
              <div className={`text-2xl font-bold ${(rechargeSummary?.paidOrderWalletEvidenceMissingCount ?? 0) > 0 ? "text-amber-600" : "text-[var(--foreground)]"}`}>{displayNumber(rechargeSummary?.paidOrderWalletEvidenceMissingCount)}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">线下会员学费</div>
              <div className="text-2xl font-bold text-emerald-600">{displayCash(rechargeSummary?.offlineConfirmedAmount)}</div>
              <div className="mt-1 text-[10px] text-[var(--muted-foreground)]">{rechargeSummary?.offlineConfirmedCount != null ? `${displayNumber(rechargeSummary.offlineConfirmedCount)} 笔确认` : "凭证来源暂不可用"}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">作废线下凭证</div>
              <div className={`text-2xl font-bold ${(rechargeSummary?.offlineVoidedCount ?? 0) > 0 ? "text-amber-600" : "text-[var(--foreground)]"}`}>{displayNumber(rechargeSummary?.offlineVoidedCount)}</div>
            </div>
          </div>

          {/* 筛选栏 */}
          <div className="flex items-center gap-4 flex-wrap">
            <select aria-label="充值类型" value={rechargeType} onChange={e => { setRechargeType(e.target.value); setRechargePage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm">
              <option value="">全部类型</option>
              <option value="credits">积分充值</option>
              <option value="cash">现金充值</option>
            </select>
            <input type="date" aria-label="起始日期" value={startDate} onChange={e => { setStartDate(e.target.value); setRechargePage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm" />
            <input type="date" aria-label="结束日期" value={endDate} onChange={e => { setEndDate(e.target.value); setRechargePage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm" />
            <button onClick={refreshRecharge} disabled={rechargeListLoading || currentRechargeEvidence?.loading}
              className="px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 transition disabled:opacity-50">
              {rechargeListLoading || currentRechargeEvidence?.loading ? "加载中..." : "查询"}
            </button>
            {hasBillingExportPermission && (
              <>
                <button type="button" onClick={() => void exportRechargeReconciliation("ledger")} disabled={Boolean(rechargeExporting) || !currentLedger?.snapshotAt}
                  className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] text-sm font-semibold disabled:opacity-50">
                  {rechargeExporting === "ledger" ? "正在导出流水..." : "下载充值流水 CSV"}
                </button>
                <button type="button" onClick={() => void exportRechargeReconciliation("full")} disabled={Boolean(rechargeExporting)}
                  className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] text-sm font-semibold disabled:opacity-50">
                  {rechargeExporting === "full" ? "正在汇总..." : "下载完整对账表 CSV"}
                </button>
              </>
            )}
          </div>

          <div className={`${cardCls} p-4`}>
            {currentRechargeEvidence?.error && <p role="alert" className="mb-3 text-sm text-amber-700">{currentRechargeEvidence.error}</p>}
            {currentRechargeEvidence?.data && currentRechargeEvidence.data.dataQuality.status !== "complete" && (
              <p role="status" className="mb-3 text-sm text-amber-700">部分凭证来源暂不可用，对应记录仍待核对。</p>
            )}
            <RechargeTimelineEntries
              title="在线充值对账时间线"
              timeline={currentRechargeEvidence?.data?.timeline ?? null}
              loading={!currentRechargeEvidence || currentRechargeEvidence.loading}
              error={currentRechargeEvidence?.error}
            />
          </div>

          <section className={`${cardCls} overflow-x-auto p-0`} aria-label="充值流水">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <h3 className="text-sm font-semibold">充值流水</h3>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">按北京时间查看流水。流水导出含当前筛选的全部页，完整对账表还包含订单及其他账务凭证。</p>
            </div>
            {currentLedger?.error && <div className="px-4 py-3 text-sm text-amber-700" role="alert">
              {currentLedger.error} <button type="button" onClick={() => void fetchRechargeRecords()} className="ml-2 underline">重新读取流水</button>
            </div>}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--muted)]/30">
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">时间</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">学员</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">联系方式</th>
                  <th className="text-center px-4 py-3 font-medium text-[var(--muted-foreground)]">类型</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--muted-foreground)]">金额</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">说明</th>
                </tr>
              </thead>
              <tbody>
                {rechargeRecords.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-8 text-[var(--muted-foreground)]">{rechargeListLoading ? "正在读取流水…" : currentLedger?.error ? "当前流水未能读取" : "当前筛选没有充值流水"}</td></tr>
                ) : rechargeRecords.map(r => (
                  <tr key={r.id} className="border-b border-[var(--border)] hover:bg-[var(--muted)]/20 transition">
                    <td className="px-4 py-3 text-[var(--muted-foreground)] text-xs whitespace-nowrap">
                      {r.displayAt || "-"}
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--primary)] hover:underline">{r.userName || "未知"}</td>
                    <td className="px-4 py-3 text-[var(--muted-foreground)] text-xs">{r.phone || r.email || "-"}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        r.category === "credits" ? "bg-blue-100 text-blue-700" : "bg-green-100 text-green-700"
                      }`}>
                        {r.category === "credits" ? "积分" : "现金"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-green-600">
                      {r.category === "credits" ? `+${r.amount}` : `+¥${r.amount.toFixed(2)}`}
                    </td>
                    <td className="px-4 py-3 text-[var(--muted-foreground)] text-xs max-w-[200px] truncate" title={r.description}>{r.description || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* 分页 */}
          {Math.ceil(rechargeTotalCount / 20) > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button onClick={() => setRechargePage(p => Math.max(1, p - 1))} disabled={rechargeListLoading || rechargePage <= 1}
                className="px-3 py-1.5 rounded border text-sm hover:bg-[var(--muted)]/20 disabled:opacity-40">上一页</button>
              <span className="text-sm text-[var(--muted-foreground)]">{rechargePage} / {Math.ceil(rechargeTotalCount / 20)}（共{rechargeTotalCount}条）</span>
              <button onClick={() => setRechargePage(p => Math.min(Math.ceil(rechargeTotalCount / 20), p + 1))} disabled={rechargeListLoading || rechargePage >= Math.ceil(rechargeTotalCount / 20)}
                className="px-3 py-1.5 rounded border text-sm hover:bg-[var(--muted)]/20 disabled:opacity-40">下一页</button>
            </div>
          )}
        </>
      )}

      {/* ── 消费明细 ── */}
      {subTab === "consumption" && (
        <>
          {/* 筛选栏 */}
          <div className="flex items-center gap-4 flex-wrap">
            <select aria-label="消费类型" value={consumptionType} onChange={e => { setConsumptionType(e.target.value); setConsumptionPage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm">
              <option value="">全部类型</option>
              <option value="chat">智能体对话</option>
              <option value="video">视频生成</option>
              <option value="image">封面制作</option>
              <option value="deep_thinking">深度思考</option>
              <option value="extract">文案提取</option>
            </select>
            <input type="date" aria-label="起始日期" value={startDate} onChange={e => { setStartDate(e.target.value); setConsumptionPage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm" />
            <input type="date" aria-label="结束日期" value={endDate} onChange={e => { setEndDate(e.target.value); setConsumptionPage(1); }}
              className="px-3 py-2 rounded-lg border bg-[var(--background)] text-[var(--foreground)] text-sm" />
            <button onClick={fetchConsumptionRecords} disabled={consumptionLoading}
              className="px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 transition disabled:opacity-50">
              {consumptionLoading ? "加载中..." : "查询"}
            </button>
          </div>

          {/* 消费汇总 */}
          <div className="grid grid-cols-3 gap-4">
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">本页积分消耗</div>
              <div className="text-2xl font-bold text-amber-600">{!consumptionLoading && !currentConsumption?.error ? consumptionRecords.reduce((s, r) => s + r.creditsCharged, 0).toFixed(2) : "暂不可用"} <span className="text-sm font-normal">积分</span></div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">本页现金消耗</div>
              <div className="text-2xl font-bold text-red-500">{!consumptionLoading && !currentConsumption?.error ? `¥${consumptionRecords.reduce((s, r) => s + r.cashCharged, 0).toFixed(2)}` : "暂不可用"}</div>
            </div>
            <div className={`${cardCls} p-4 text-center`}>
              <div className="text-xs text-[var(--muted-foreground)] mb-1">筛选范围消费笔数</div>
              <div className="text-2xl font-bold text-[var(--foreground)]">{currentConsumption?.loading || currentConsumption?.error || !currentConsumption ? "暂不可用" : consumptionTotalCount}</div>
            </div>
          </div>

          {currentConsumption?.error && <div className="text-sm text-amber-700" role="alert">
            {currentConsumption.error} <button type="button" onClick={fetchConsumptionRecords} className="ml-2 underline">重新读取消费明细</button>
          </div>}
          {/* 消费明细表格 */}
          <div className={`${cardCls} overflow-hidden p-0`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--muted)]/30">
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">时间</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">学员</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">类型</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--muted-foreground)]">模型/任务</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--muted-foreground)]">扣费</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--muted-foreground)]">售价</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--muted-foreground)]">成本</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--muted-foreground)]">利润</th>
                </tr>
              </thead>
              <tbody>
                {consumptionRecords.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-8 text-[var(--muted-foreground)]">{consumptionLoading ? "正在读取消费明细…" : currentConsumption?.error ? "当前消费明细未能读取" : "当前筛选没有消费明细"}</td></tr>
                ) : consumptionRecords.map(r => (
                  <tr key={r.id} className="border-b border-[var(--border)] hover:bg-[var(--muted)]/20 transition">
                    <td className="px-4 py-3 text-[var(--muted-foreground)] text-xs whitespace-nowrap">
                      {formatAdminDate(r.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs font-medium">{r.userName}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        r.recordType === "video" ? "bg-purple-100 text-purple-700" :
                        r.recordType === "chat" ? "bg-blue-100 text-blue-700" :
                        r.recordType === "image" ? "bg-pink-100 text-pink-700" :
                        r.recordType === "deep_thinking" ? "bg-amber-100 text-amber-700" :
                        r.recordType === "extract" ? "bg-teal-100 text-teal-700" :
                        "bg-gray-100 text-gray-700"
                      }`}>
                        {recordTypeLabels[r.recordType] || r.recordType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--foreground)] text-xs max-w-[200px] truncate" title={r.modelId}>{r.modelId}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {r.creditsCharged > 0 ? (
                        <span className="text-amber-600">-{r.creditsCharged.toFixed(2)}<span className="text-[10px] ml-0.5 opacity-70">积分</span></span>
                      ) : r.cashCharged > 0 ? (
                        <span className="text-red-500">-¥{r.cashCharged.toFixed(2)}<span className="text-[10px] ml-0.5 opacity-70">现金</span></span>
                      ) : (
                        <span className="text-[var(--muted-foreground)]">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-green-600 font-mono">¥{r.sellingPrice.toFixed(4)}</td>
                    <td className="px-4 py-3 text-right text-orange-500 font-mono">¥{r.costPrice.toFixed(4)}</td>
                    <td className="px-4 py-3 text-right text-blue-600 font-mono font-medium">¥{r.profit.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 分页 */}
          {Math.ceil(consumptionTotalCount / 20) > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button onClick={() => setConsumptionPage(p => Math.max(1, p - 1))} disabled={consumptionLoading || consumptionPage <= 1}
                className="px-3 py-1.5 rounded border text-sm hover:bg-[var(--muted)]/20 disabled:opacity-40">上一页</button>
              <span className="text-sm text-[var(--muted-foreground)]">{consumptionPage} / {Math.ceil(consumptionTotalCount / 20)}（共{consumptionTotalCount}条）</span>
              <button onClick={() => setConsumptionPage(p => Math.min(Math.ceil(consumptionTotalCount / 20), p + 1))} disabled={consumptionLoading || consumptionPage >= Math.ceil(consumptionTotalCount / 20)}
                className="px-3 py-1.5 rounded border text-sm hover:bg-[var(--muted)]/20 disabled:opacity-40">下一页</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
