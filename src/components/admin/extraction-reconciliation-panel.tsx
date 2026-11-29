"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Clock3,
  FileWarning,
  Loader2,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AdminSensitiveUnlockControl,
  useAdminStepUpReady,
} from "@/components/admin/admin-sensitive-unlock-control";
import { buildHomeLoginPath } from "@/lib/admin-entry";
import type { AdminAccessClientState } from "@/lib/admin-governance";
import { ExtractionBillDetail } from "@/components/admin/extraction-bill-detail";
import { billTime as formatDate, memberLabel, taskLabel, type ExtractionMember } from "@/lib/extraction-bill";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { safeLocalStorageGet } from "@/lib/utils";

type JsonObject = Record<string, unknown>;
type TargetState = "failed_unknown" | "failed" | "succeeded";
type ExplicitBoolean = "unknown" | "true" | "false";

interface ReconciliationRecord {
  record_id: string;
  user_id: string;
  member?: ExtractionMember | null;
  client_request_id: string;
  request_kind: string;
  payload_fingerprint: string;
  state: string;
  http_status: number | null;
  provider_task_id: string | null;
  provider_evidence: JsonObject | null;
  billing_evidence: JsonObject | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface ReconciliationForm {
  targetState: TargetState;
  httpStatus: string;
  responseJson: string;
  reason: string;
  providerTaskId: string;
  providerEvidenceSource: string;
  providerStatus: string;
  terminalState: string;
  providerCallStarted: ExplicitBoolean;
  providerNotes: string;
  billingEvidenceSource: string;
  walletState: string;
  charged: ExplicitBoolean;
  refunded: ExplicitBoolean;
  creditsCharged: string;
  creditsRefunded: string;
  errorCode: string;
  errorMessage: string;
  confirmation: string;
}

const TARGET_OPTIONS: Array<{ value: TargetState; label: string; description: string }> = [
  { value: "failed_unknown", label: "仍然未知", description: "只补充证据，不产生可交付结果，也不自动重试。" },
  { value: "failed", label: "确认失败", description: "已取得明确失败证据，不应交付内容。" },
  { value: "succeeded", label: "确认成功", description: "已取得完整可回放响应和成功证据。" },
];

const EVIDENCE_SOURCES = [
  ["provider_api_readback", "供应商接口回读"],
  ["provider_console", "供应商控制台"],
  ["provider_support", "供应商人工支持"],
  ["finance_ledger", "财务账本"],
  ["internal_audit", "平台内部审计"],
] as const;

function explicitBoolean(value: ExplicitBoolean): boolean | undefined {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function initialForm(record: ReconciliationRecord): ReconciliationForm {
  return {
    targetState: "failed_unknown",
    httpStatus: record.http_status == null ? "" : String(record.http_status),
    responseJson: "",
    reason: "",
    providerTaskId: record.provider_task_id || "",
    providerEvidenceSource: "",
    providerStatus: "",
    terminalState: "",
    providerCallStarted: "unknown",
    providerNotes: "",
    billingEvidenceSource: "",
    walletState: "",
    charged: "unknown",
    refunded: "unknown",
    creditsCharged: "",
    creditsRefunded: "",
    errorCode: record.error_code || "",
    errorMessage: record.error_message || "",
    confirmation: "",
  };
}

function jsonObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function buildEvidence(source: string, values: JsonObject): JsonObject {
  return Object.fromEntries([
    ["evidence_source", source.trim()],
    ...Object.entries(values),
  ].filter(([, value]) => value !== "" && value !== undefined));
}

function validateForm(record: ReconciliationRecord, form: ReconciliationForm): string | null {
  if (form.reason.trim().length < 8) return "请填写至少 8 个字的对账依据。";
  if (!form.providerEvidenceSource) return "请选择供应商证据来源。";
  if (!form.billingEvidenceSource) return "请选择财务证据来源。";
  if (!form.providerStatus.trim() && !form.terminalState.trim() && !form.providerNotes.trim()) {
    return "请填写供应商状态、终态或证据说明。";
  }
  if (!form.walletState.trim()) return "请填写钱包账本状态。";
  if (form.charged === "unknown" || form.refunded === "unknown") {
    return "扣费与退款必须明确选择“是”或“否”。";
  }

  if (form.targetState !== "failed_unknown") {
    const status = Number(form.httpStatus);
    if (!Number.isInteger(status) || status < 100 || status > 599) return "确认终态必须填写有效 HTTP 状态码。";
    let response: JsonObject | null = null;
    try {
      response = jsonObject(JSON.parse(form.responseJson));
    } catch {
      return "可回放响应不是有效 JSON。";
    }
    if (!response) return "可回放响应必须是 JSON 对象。";
    if (form.targetState === "succeeded" && (status < 200 || status > 299)) {
      return "确认成功必须使用 2xx 状态码。";
    }
    if (form.targetState === "failed" && status >= 200 && status <= 299) {
      if (response.success !== false || response.upstream_completed !== true || response.charged !== false) {
        return "2xx 业务失败必须明确包含 success=false、upstream_completed=true、charged=false。";
      }
    }
  } else if (form.responseJson.trim()) {
    return "仍然未知时不得附带可交付响应。";
  }

  const expected = `确认 ${record.record_id.slice(-8)}`;
  if (form.confirmation.trim() !== expected) return `请输入“${expected}”完成最终确认。`;
  return null;
}

function StateBadge({ state }: { state: string }) {
  const running = state === "running";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${running ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
      {running ? <Clock3 className="h-3.5 w-3.5" /> : <FileWarning className="h-3.5 w-3.5" />}
      {running ? "超时运行中" : "结果未知"}
    </span>
  );
}

function SelectBoolean({ value, onChange }: { value: ExplicitBoolean; onChange: (value: ExplicitBoolean) => void }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value as ExplicitBoolean)} className="h-11 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm text-[#344054] outline-none focus:border-[#079455]">
      <option value="unknown">请选择</option>
      <option value="false">否</option>
      <option value="true">是</option>
    </select>
  );
}

export function ExtractionReconciliationPanel() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [access, setAccess] = useState<AdminAccessClientState | null>(null);
  const [authState, setAuthState] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [records, setRecords] = useState<ReconciliationRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [memberLookupFailed, setMemberLookupFailed] = useState(false);
  const [billRevision, setBillRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [forceUnlock, setForceUnlock] = useState(false);
  const selected = records.find((record) => record.record_id === selectedId) || null;
  const [form, setForm] = useState<ReconciliationForm | null>(null);

  const permissions = useMemo(() => new Set(access?.access.permissionKeys || []), [access]);
  const canView = permissions.has("billing.view");
  const canExport = permissions.has("billing.export");
  const canCommit = permissions.has("wallet.adjust");
  const unlocked = useAdminStepUpReady(access?.stepUp.status, access?.stepUp.expiresAt);

  const loadAccess = useCallback(async (currentToken: string) => {
    const response = await fetch("/api/admin/access-control/self", {
      headers: { Authorization: `Bearer ${currentToken}` },
      cache: "no-store",
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "后台权限状态读取失败");
    const next = payload as AdminAccessClientState;
    setAccess(next);
    return next;
  }, []);

  const loadRecords = useCallback(async (currentToken: string) => {
    if (!currentToken) return;
    setLoading(true);
    setListError("");
    setMessage(null);
    try {
      const response = await fetch("/api/extract/reconciliation?limit=100", {
        headers: { Authorization: `Bearer ${currentToken}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "未知终态记录读取失败");
      if (!Array.isArray(payload.records)) throw new Error("任务列表格式异常，请重新读取");
      const nextRecords = payload.records as ReconciliationRecord[];
      setMemberLookupFailed(Boolean(payload.member_lookup_failed));
      setBillRevision(value => value + 1);
      setEditing(false);
      setRecords(nextRecords);
      setSelectedId((current) => nextRecords.some((record) => record.record_id === current)
        ? current
        : nextRecords[0]?.record_id || "");
    } catch (error) {
      setRecords([]);
      setSelectedId("");
      setListError(error instanceof Error ? error.message : "任务列表读取失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      const currentToken = safeLocalStorageGet(STORAGE_KEYS.AUTH_TOKEN) || "";
      if (!currentToken) {
        router.replace(buildHomeLoginPath("/admin/extraction-reconciliation"));
        return;
      }
      setToken(currentToken);
      try {
        const identityResponse = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${currentToken}` },
          cache: "no-store",
        });
        const identityPayload = await identityResponse.json().catch(() => ({}));
        const user = identityPayload.user || identityPayload;
        if (!identityResponse.ok || user?.role !== "admin") {
          router.replace(buildHomeLoginPath("/admin/extraction-reconciliation"));
          return;
        }
        const nextAccess = await loadAccess(currentToken);
        if (!active) return;
        if (!nextAccess.access.permissionKeys.includes("billing.view")) {
          setAuthState("denied");
          return;
        }
        setAuthState("ready");
      } catch (error) {
        if (!active) return;
        setAuthState("error");
        setMessage({ type: "error", text: error instanceof Error ? error.message : "后台身份校验失败" });
      }
    };
    void initialize();
    return () => { active = false; };
  }, [loadAccess, router]);

  useEffect(() => {
    if (authState === "ready" && canView && unlocked) void loadRecords(token);
    else { setRecords([]); setSelectedId(""); setEditing(false); }
  }, [authState, canView, unlocked, loadRecords, token]);

  useEffect(() => {
    setForm(selected ? initialForm(selected) : null);
  }, [selected]);

  const submit = async () => {
    if (!selected || !form || submitting) return;
    if (!canCommit) {
      setMessage({ type: "error", text: "当前管理员没有“钱包调账”权限，只能查看。" });
      return;
    }
    if (!unlocked) {
      setForceUnlock(true);
      setMessage({ type: "info", text: "提交对账属于高风险写操作，请先完成二次验证。" });
      return;
    }
    const validationError = validateForm(selected, form);
    if (validationError) {
      setMessage({ type: "error", text: validationError });
      return;
    }

    let response: JsonObject | null = null;
    if (form.targetState !== "failed_unknown") response = JSON.parse(form.responseJson) as JsonObject;
    const providerEvidence = buildEvidence(form.providerEvidenceSource, {
      provider_status: form.providerStatus.trim(),
      terminal_state: form.terminalState.trim(),
      provider_call_started: explicitBoolean(form.providerCallStarted),
      provider_task_id: form.providerTaskId.trim(),
      notes: form.providerNotes.trim(),
      reconciled_at: new Date().toISOString(),
    });
    const billingEvidence = buildEvidence(form.billingEvidenceSource, {
      wallet_state: form.walletState.trim(),
      charged: explicitBoolean(form.charged),
      refunded: explicitBoolean(form.refunded),
      credits_charged: optionalNumber(form.creditsCharged),
      credits_refunded: optionalNumber(form.creditsRefunded),
      reconciled_at: new Date().toISOString(),
    });

    setSubmitting(true);
    setMessage(null);
    try {
      const result = await fetch("/api/extract/reconciliation", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          record_id: selected.record_id,
          expected_updated_at: selected.updated_at,
          target_state: form.targetState,
          http_status: form.httpStatus.trim() ? Number(form.httpStatus) : null,
          response,
          provider_task_id: form.providerTaskId.trim() || null,
          provider_evidence: providerEvidence,
          billing_evidence: billingEvidence,
          error_code: form.errorCode.trim() || null,
          error_message: form.errorMessage.trim() || null,
          reason: form.reason.trim(),
        }),
      });
      const payload = await result.json().catch(() => ({}));
      if (!result.ok) throw new Error(payload.error || "对账提交失败");
      setEditing(false);
      await loadRecords(token);
      setMessage({ type: "success", text: "核对结果已保存，操作记录已写入审计。" });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "对账提交失败" });
    } finally {
      setSubmitting(false);
    }
  };

  const mayDiscard = () => !editing || !form || !selected || JSON.stringify(form) === JSON.stringify(initialForm(selected))
    || window.confirm("当前核对意见尚未保存。放弃修改？");
  const accountName = (row: ReconciliationRecord) => !row.member && memberLookupFailed ? "会员资料暂不可读" : memberLabel(row.member);

  if (authState === "error") {
    return <main className="p-8"><h1 className="text-lg font-bold">未能读取后台权限</h1><p role="alert" className="my-3">{message?.text}</p><button className="rounded-lg border px-3 py-2" onClick={() => window.location.reload()}>重新读取</button></main>;
  }
  if (authState === "loading") {
    return <div className="admin-light-shell grid min-h-screen place-items-center bg-[#f5f7fa] text-[#475467]" data-admin-theme="soft-white" data-theme="soft-white" data-mode="light"><span className="inline-flex items-center gap-2 text-sm font-bold"><Loader2 className="h-4 w-4 animate-spin" />正在核验后台身份与权限…</span></div>;
  }

  if (authState === "denied" || (authState === "ready" && !canView)) {
    return <div className="admin-light-shell grid min-h-screen place-items-center bg-[#f5f7fa] p-8" data-admin-theme="soft-white" data-theme="soft-white" data-mode="light"><div className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm"><AlertTriangle className="mx-auto h-10 w-10 text-amber-600" /><h1 className="mt-4 text-xl font-black text-[#172033]">无权查看提取对账</h1><p className="mt-2 text-sm leading-6 text-[#667085]">该页面包含供应商终态和账本证据，需要“查看资金与账单”权限。</p><Link href="/admin" className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[#079455] px-4 text-sm font-bold text-white"><ArrowLeft className="h-4 w-4" />返回管理后台</Link></div></div>;
  }

  return (
    <div className="admin-light-shell min-h-screen bg-[#f5f7fa] text-[#172033]" data-admin-theme="soft-white" data-theme="soft-white" data-mode="light">
      <header className="border-b border-[#e4e7ec] bg-white px-6 py-4">
        <div className="mx-auto flex w-full max-w-[1760px] items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/admin" aria-label="返回管理后台" className="grid h-10 w-10 place-items-center rounded-xl border border-[#d0d5dd] text-[#475467] hover:bg-[#f9fafb]"><ArrowLeft className="h-4 w-4" /></Link>
            <div><p className="text-xs font-bold text-[#067647]">资金与对账</p><h1 className="text-xl font-black">提取任务人工对账</h1></div>
          </div>
          <div className="flex items-center gap-2">
            {token && access && canView && <AdminSensitiveUnlockControl token={token} state={access} onChanged={async () => { await loadAccess(token); }} forceOpen={forceUnlock} onForceOpenHandled={() => setForceUnlock(false)} />}
            <button type="button" onClick={() => { if (mayDiscard()) void loadRecords(token); }} disabled={!unlocked || loading || submitting} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#d0d5dd] bg-white px-4 text-sm font-bold text-[#344054] disabled:opacity-50"><RefreshCcw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />刷新</button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1760px] space-y-4 px-6 py-5">
        {message && <p role="status" className="rounded-lg border bg-white px-4 py-3 text-sm">{message.text}</p>}
        {!unlocked ? <section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">验证后查看账单</h2><p className="mt-1 text-sm text-[#667085]">点击页首「解锁敏感操作」后，这里会显示待核对任务和资金流水。</p></section> :
        <section aria-label="待核对任务" className="overflow-hidden rounded-xl border bg-white">
          <div className="flex items-baseline justify-between gap-4 border-b px-4 py-3">
            <h2 className="text-base font-bold">待核对任务{!loading && !listError && <span className="ml-2 text-sm font-normal text-[#667085]">{records.length} 条{records.length === 100 ? " · 最早更新的 100 条" : ""}</span>}</h2>
            <span className="text-xs text-[#667085]">按更新时间从早到晚</span>
          </div>
          {loading ? <p role="status" className="p-5 text-sm">正在读取任务…</p> : listError ? <div role="alert" className="flex items-center gap-4 p-5 text-sm">{listError}<button className="rounded-lg border px-3 py-2" onClick={() => void loadRecords(token)}>重试</button></div>
            : records.length === 0 ? <p className="p-5 text-sm text-[#475467]">没有待核对的提取任务。</p> :
            <div className="max-h-72 overflow-auto"><table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-[#f6f8f7] text-xs text-[#52635c]"><tr>{["会员 / 账号", "提取类型", "提交时间", "任务状态", "最后更新", ""].map((label, i) => <th key={i} className="whitespace-nowrap px-4 py-2 font-medium">{label}</th>)}</tr></thead>
              <tbody>{records.map(row => <tr key={row.record_id} className={selectedId === row.record_id ? "border-t bg-[#eef6f2]" : "border-t"}>
                <td className="max-w-64 px-4 py-2"><div className="truncate font-semibold">{accountName(row)}</div><div className="truncate text-xs text-[#667085]">{row.member?.username || "会员编号尾号 " + row.user_id.slice(-8)}</div></td>
                <td className="px-4">{taskLabel(row.request_kind)}</td><td className="whitespace-nowrap px-4 tabular-nums">{formatDate(row.created_at)}</td>
                <td className="px-4"><StateBadge state={row.state}/></td><td className="whitespace-nowrap px-4 tabular-nums">{formatDate(row.updated_at)}</td>
                <td className="whitespace-nowrap px-4 text-right"><button type="button" aria-pressed={row.record_id === selectedId} disabled={submitting}
                  className="rounded-md px-2 py-1 font-semibold text-[#14634e] hover:underline"
                  onClick={() => { if (row.record_id !== selectedId && mayDiscard()) { setEditing(false); setSelectedId(row.record_id); setMessage(null); } }}>{row.record_id === selectedId ? "正在查看" : "查看明细"}</button></td>
              </tr>)}</tbody></table></div>}
        </section>}

        {unlocked && !loading && !listError && selected && form && (
          <section className="space-y-4 rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><h2 className="text-lg font-bold">{accountName(selected)} <span className="font-normal text-[#667085]">/ {taskLabel(selected.request_kind)}</span></h2>
                <p className="mt-1 text-sm text-[#667085]">{selected.error_message || (selected.state === "running" ? "任务长时间未更新，请核对执行结果。" : "任务结果待确认。")}</p></div>
              {canCommit && <button className="rounded-lg border px-3 py-2 text-sm font-semibold" disabled={submitting} aria-expanded={editing} onClick={() => {
                if (editing && !mayDiscard()) return;
                setForm(initialForm(selected)); setEditing(!editing);
              }}>{editing ? "收起人工核对" : "填写核对结果"}</button>}
            </div>
            <ExtractionBillDetail key={selected.record_id + ":" + billRevision} token={token} recordId={selected.record_id} canExport={canExport} unlocked={unlocked} onUnlock={() => setForceUnlock(true)} />
            <details className="rounded-lg border px-4 py-2.5 text-sm"><summary className="cursor-pointer font-semibold">任务编号与已存证据</summary>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-xs">{[
                ["会员编号", selected.user_id], ["请求编号", selected.client_request_id], ["对账记录号", selected.record_id], ["供应商任务号", selected.provider_task_id],
                ["服务响应码", selected.http_status], ["错误代码", selected.error_code], ["已存供应商状态", selected.provider_evidence?.provider_status || selected.provider_evidence?.terminal_state],
                ["已存财务说明", selected.billing_evidence?.notes || selected.billing_evidence?.wallet_state],
                ["证据记载扣费", selected.billing_evidence?.charged], ["证据记载退款", selected.billing_evidence?.refunded],
              ].map(([label,value]) => <div key={String(label)}><dt className="text-[#667085]">{String(label)}</dt><dd className="mt-0.5 break-all">{typeof value === "boolean" ? value ? "是" : "否" : typeof value === "string" || typeof value === "number" ? value : "未记录"}</dd></div>)}</dl>
            </details>
            {editing && canCommit && <div className="space-y-4 border-t pt-4"><p className="text-sm text-[#667085]">核对供应商结果和会员账本后提交。此操作仅登记核对结论。</p>
                <fieldset className="space-y-3"><legend className="text-sm font-black">1. 选择处置结果</legend><div className="grid grid-cols-3 gap-3">{TARGET_OPTIONS.map((option) => <button key={option.value} type="button" onClick={() => setForm((current) => current ? { ...current, targetState: option.value, responseJson: option.value === "failed_unknown" ? "" : current.responseJson } : current)} className={`rounded-xl border p-4 text-left ${form.targetState === option.value ? "border-[#079455] bg-[#ecfdf3]" : "border-[#d0d5dd] bg-white"}`}><strong className="text-sm">{option.label}</strong><span className="mt-1 block text-xs leading-5 text-[#667085]">{option.description}</span></button>)}</div></fieldset>

                <section className="grid grid-cols-2 gap-4">
                  <div className="space-y-4 rounded-2xl border border-[#d0d5dd] p-5"><div><h3 className="font-black">2. 供应商证据</h3><p className="mt-1 text-xs text-[#667085]">记录从哪里得到、上游处于什么状态。</p></div>
                    <label className="block text-xs font-bold text-[#344054]">证据来源<select value={form.providerEvidenceSource} onChange={(event) => setForm({ ...form, providerEvidenceSource: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm font-normal"><option value="">请选择</option>{EVIDENCE_SOURCES.slice(0, 3).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                    <div className="grid grid-cols-2 gap-3"><label className="text-xs font-bold text-[#344054]">供应商状态<input value={form.providerStatus} onChange={(event) => setForm({ ...form, providerStatus: event.target.value })} placeholder="例如：已完成、失败或仍在处理" className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label><label className="text-xs font-bold text-[#344054]">确认终态<input value={form.terminalState} onChange={(event) => setForm({ ...form, terminalState: event.target.value })} placeholder="例如：成功或失败" className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label></div>
                    <label className="block text-xs font-bold text-[#344054]">上游任务 ID<input value={form.providerTaskId} onChange={(event) => setForm({ ...form, providerTaskId: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 font-mono text-xs font-normal" /></label>
                    <label className="block text-xs font-bold text-[#344054]">是否已发起供应商调用<SelectBoolean value={form.providerCallStarted} onChange={(value) => setForm({ ...form, providerCallStarted: value })} /></label>
                    <label className="block text-xs font-bold text-[#344054]">证据说明<textarea value={form.providerNotes} onChange={(event) => setForm({ ...form, providerNotes: event.target.value })} rows={3} placeholder="填写控制台截图、工单或接口回读的关键结论，不粘贴密钥和签名链接。" className="mt-2 w-full rounded-xl border border-[#d0d5dd] p-3 text-sm font-normal leading-6" /></label>
                  </div>

                  <div className="space-y-4 rounded-2xl border border-[#d0d5dd] p-5"><div><h3 className="font-black">3. 财务证据</h3><p className="mt-1 text-xs text-[#667085]">必须明确钱包是否扣款、是否退款。</p></div>
                    <label className="block text-xs font-bold text-[#344054]">证据来源<select value={form.billingEvidenceSource} onChange={(event) => setForm({ ...form, billingEvidenceSource: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm font-normal"><option value="">请选择</option>{EVIDENCE_SOURCES.slice(3).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                    <label className="block text-xs font-bold text-[#344054]">钱包账本状态<input value={form.walletState} onChange={(event) => setForm({ ...form, walletState: event.target.value })} placeholder="例如：已入账、已退款或未找到流水" className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label>
                    <div className="grid grid-cols-2 gap-3"><label className="block text-xs font-bold text-[#344054]">是否扣费<SelectBoolean value={form.charged} onChange={(value) => setForm({ ...form, charged: value })} /></label><label className="block text-xs font-bold text-[#344054]">是否退款<SelectBoolean value={form.refunded} onChange={(value) => setForm({ ...form, refunded: value })} /></label></div>
                    <details><summary className="cursor-pointer text-xs font-semibold">另记积分凭证（如有）</summary><div className="grid grid-cols-2 gap-3"><label className="text-xs font-bold text-[#344054]">实际扣除积分<input type="number" min="0" step="0.01" value={form.creditsCharged} onChange={(event) => setForm({ ...form, creditsCharged: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label><label className="text-xs font-bold text-[#344054]">实际退回积分<input type="number" min="0" step="0.01" value={form.creditsRefunded} onChange={(event) => setForm({ ...form, creditsRefunded: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label></div></details>
                  </div>
                </section>

                <section className="space-y-4 rounded-2xl border border-[#d0d5dd] p-5"><div><h3 className="font-black">4. 终态与审计说明</h3><p className="mt-1 text-xs text-[#667085]">确认成功或失败必须附带可回放 JSON；继续未知时禁止附带响应。</p></div>
                  <div className="grid grid-cols-3 gap-3"><label className="text-xs font-bold text-[#344054]">HTTP 状态<input type="number" min="100" max="599" disabled={form.targetState === "failed_unknown"} value={form.httpStatus} onChange={(event) => setForm({ ...form, httpStatus: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal disabled:bg-[#f2f4f7]" /></label><label className="text-xs font-bold text-[#344054]">错误代码<input value={form.errorCode} onChange={(event) => setForm({ ...form, errorCode: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label><label className="text-xs font-bold text-[#344054]">错误摘要<input value={form.errorMessage} onChange={(event) => setForm({ ...form, errorMessage: event.target.value })} className="mt-2 h-11 w-full rounded-xl border border-[#d0d5dd] px-3 text-sm font-normal" /></label></div>
                  <label className="block text-xs font-bold text-[#344054]">可回放响应 JSON<textarea value={form.responseJson} disabled={form.targetState === "failed_unknown"} onChange={(event) => setForm({ ...form, responseJson: event.target.value })} rows={5} placeholder={form.targetState === "failed_unknown" ? "未知终态禁止填写" : "粘贴已核验的完整响应 JSON，不要填写猜测内容。"} className="mt-2 w-full rounded-xl border border-[#d0d5dd] p-3 font-mono text-xs font-normal leading-5 disabled:bg-[#f2f4f7]" /></label>
                  <label className="block text-xs font-bold text-[#344054]">对账理由<textarea value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} rows={3} maxLength={500} placeholder="至少 8 个字，说明为什么这些证据足以支持该终态。" className="mt-2 w-full rounded-xl border border-[#d0d5dd] p-3 text-sm font-normal leading-6" /></label>
                </section>

                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5"><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" /><div className="min-w-0 flex-1"><h3 className="font-black text-amber-900">5. 最终确认</h3><p className="mt-1 text-sm leading-6 text-amber-800">该操作不会联系供应商，但会改变任务终态并写入永久审计。请输入 <strong>确认 {selected.record_id.slice(-8)}</strong>。</p><div className="mt-4 flex items-center gap-3"><input value={form.confirmation} onChange={(event) => setForm({ ...form, confirmation: event.target.value })} className="h-11 min-w-0 flex-1 rounded-xl border border-amber-300 bg-white px-3 font-mono text-sm outline-none focus:border-amber-600" /><button type="button" onClick={() => void submit()} disabled={submitting || !canCommit} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#b54708] px-5 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-40">{submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}{submitting ? "正在保存…" : canCommit ? "提交并写入审计" : "仅可查看"}</button></div>{!canCommit && <p className="mt-2 text-xs font-bold text-amber-900">当前账号缺少“钱包调账”权限，因此不能提交。</p>}</div></div></section>
            </div>}
          </section>
        )}

      </main>
    </div>
  );
}
