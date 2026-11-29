"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ChevronRight, FlaskConical, LockKeyhole, Plus, RefreshCw, Search } from "lucide-react";
import { parseGuardImport, GUARD_TEXT_BYTES, type GuardMatchMode, type GuardReviewState, type GuardRuleMode, type PromptGuardRule } from "@/lib/prompt-guard-policy";

const panel = "rounded-lg border border-[var(--border)] bg-[var(--card)]";
const input = "rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm focus:outline-2 focus:outline-[var(--primary)]";
const button = input + " inline-flex min-h-10 items-center justify-center gap-2 font-medium hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-50";
const primary = button + " !border-[var(--primary)] text-[var(--primary)]";
const muted = "text-sm text-[var(--muted-foreground)]";
const reviewLabel = { pending: "待复核", confirmed: "确认风险", false_positive: "已标误判" };
const decisionLabel = { observe: "仅观察", block: "已拦截", pass: "通过", legacy: "原有策略" };
const sourceLabel: Record<string,string> = { llm: "对话", coze: "Coze", coding: "编程" };
const time = (value: string) => value ? new Date(value).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" }) : "—";

type Log = {
  id: string; user_id: string; user_display_name: string; user_academy: string; agent_name: string; agent_source: string;
  message_preview: string; reason: string; matched_patterns: string[]; blocked_at: string;
  risk_level: string; decision: GuardRuleMode; review_status: GuardReviewState;
};
type Investigation = {
  member: { id: string; name: string; username: string } | null;
  conversationRef: string | null; traceRef: string; agentRef: string; partial: boolean;
  ruleIds: string[]; reviewStatus: GuardReviewState; reviewNote: string; reviewedAt: string;
  operations: { operation: string; phase: string; outcome: string; occurredAt: string; sameRequest: boolean }[];
};
type LogPage = { logs: Log[]; total: number; summary: { observed: number; blocked: number; pending: number; falsePositive: number } };
type RulePage = { rules: PromptGuardRule[]; total: number };
type Preview = { decision: "block" | "observe" | "pass"; reason: string; matchedPatterns: string[] };
type Draft = { id?: string; updated_at?: string; keyword: string; match_mode: GuardMatchMode; decision_mode: GuardRuleMode | "legacy"; is_enabled: boolean; description: string };
const newDraft: Draft = { keyword: "", match_mode: "contains", decision_mode: "observe", is_enabled: true, description: "" };

type Props = { token: string; canManage: boolean; canViewMember: boolean; unlocked: boolean; onRequestUnlock: () => void };

function Badge({ decision, children }: { decision?: string; children: React.ReactNode }) {
  return <span className={("inline-flex w-fit whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ") + (decision === "block" ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : "bg-[var(--muted)] text-[var(--foreground)]")}>{children}</span>;
}

function Pagination({ page, size, total, onChange }: { page: number; size: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-5 py-3">
    <span className={muted}>共 {total} 条 · 第 {page} / {pages} 页</span>
    <div className="flex gap-2">
      <button type="button" className={button} disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</button>
      <button type="button" className={button} disabled={page >= pages} onClick={() => onChange(page + 1)}>下一页</button>
    </div>
  </div>;
}

export function GuardLogsAdminTab({ token, canManage, canViewMember, unlocked, onRequestUnlock }: Props) {
  const [view, setView] = useState<"events" | "rules">("events");
  const [logs, setLogs] = useState<LogPage>();
  const [rules, setRules] = useState<RulePage>();
  const [eventPage, setEventPage] = useState(1);
  const [rulePage, setRulePage] = useState(1);
  const [source, setSource] = useState("");
  const [risk, setRisk] = useState("");
  const [decision, setDecision] = useState("");
  const [reviewFilter, setReviewFilter] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState("");
  const [investigation, setInvestigation] = useState<{ id: string; data: Investigation }>();
  const detail = investigation?.id === activeId ? investigation.data : undefined;
  const unlockedRef = useRef(unlocked);
  const requestUnlockRef = useRef(onRequestUnlock);
  useEffect(() => { requestUnlockRef.current = onRequestUnlock; }, [onRequestUnlock]);
  const [reason, setReason] = useState("");
  const [verdict, setVerdict] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [importText, setImportText] = useState<string>();
  const [testText, setTestText] = useState("");
  const [showTest, setShowTest] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [receipt, setReceipt] = useState("");
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((r) => r + 1);
  const request = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await fetch(path, { ...init, cache: "no-store", headers: {
      Authorization: "Bearer " + token, ...(init.body ? { "Content-Type": "application/json" } : {}),
    } });
    const data = await response.json();
    if (response.status === 428) {
      if (init.body) requestUnlockRef.current();
      throw new Error("请先验证管理员密码，再提交本次操作。");
    }
    if (!response.ok) throw new Error(data.error || "操作暂不可用，请重试。");
    return data;
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const params = view === "events"
      ? new URLSearchParams({ page: String(eventPage), source, riskLevel: risk, decision, review: reviewFilter })
      : new URLSearchParams({ page: String(rulePage), keyword: search });
    setReadError("");
    const report = (error: unknown) => {
      if (!signal.aborted) setReadError(error instanceof Error ? error.message : "读取失败");
    };
    if (view === "events") {
      request<LogPage>("/api/admin/guard-logs?" + params, { signal }).then((data) => {
        if (!signal.aborted) setLogs(data);
      }).catch(report);
    } else {
      request<RulePage>("/api/admin/guard-rules?" + params, { signal }).then((data) => {
        if (!signal.aborted) setRules(data);
      }).catch(report);
    }
    return () => controller.abort();
  }, [token, view, eventPage, source, risk, decision, reviewFilter, rulePage, search, revision, request]);

  useEffect(() => {
    unlockedRef.current = unlocked;
    if (!unlocked) { setInvestigation(undefined); setVerdict(""); }
  }, [unlocked]);

  function changeSection(next: typeof view) {
    setView(next);
    setReceipt("");
    setActionError("");
  }

  async function mutate(operation: () => Promise<void>) {
    if (!canManage || busy) return;
    if (!unlocked) { onRequestUnlock(); return; }
    setActionError("");
    setReceipt("");
    setBusy(true);
    try { await operation(); }
    catch (error) { setActionError(error instanceof Error ? error.message : "操作失败"); }
    finally { setBusy(false); }
  }

  function openRecord(id: string) {
    setActiveId(id === activeId ? "" : id);
    setInvestigation(undefined);
    setReason("");
    setVerdict("");
    setActionError("");
  }

  function submitRule() {
    if (!draft) return;
    if (unlocked && draft.decision_mode === "block" && draft.is_enabled
      && !window.confirm("保存后，这条规则匹配时会中止会员请求。确认启用拦截？")) return;
    void mutate(async () => {
      await request("/api/admin/guard-rules", { method: draft.id ? "PUT" : "POST", body: JSON.stringify({
        id: draft.id, expectedUpdatedAt: draft.updated_at, keyword: draft.keyword, match_mode: draft.match_mode,
        decision_mode: draft.decision_mode === "legacy" ? undefined : draft.decision_mode,
        is_enabled: draft.is_enabled, description: draft.description,
      }) });
      setDraft(undefined);
      setRulePage(1);
      setSearch("");
      setSearchDraft("");
      setReceipt("规则已保存");
      refresh();
    });
  }

  let batch: ReturnType<typeof parseGuardImport> | undefined;
  let batchError: string | undefined;
  if (importText?.trim()) {
    try { batch = parseGuardImport(importText); }
    catch (error) { batchError = error instanceof Error ? error.message : "文本无法读取"; }
  }
  const active = logs?.logs.find((log) => log.id === activeId);

  return <section className="mx-auto max-w-[1640px] space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-semibold">提示词防护</h1>
        <p className={muted + " mt-2"}>查看命中原因、复核误判，并管理自定义敏感词。</p>
      </div>
      <button type="button" className={button} onClick={refresh}><RefreshCw size={16} /> 刷新</button>
    </header>
    <div className="flex gap-2" aria-label="提示词防护页面">
      <button type="button" className={view === "events" ? primary : button} aria-pressed={view === "events"} onClick={() => changeSection("events")}>命中记录</button>
      <button type="button" className={view === "rules" ? primary : button} aria-pressed={view === "rules"} onClick={() => changeSection("rules")}>规则词库</button>
    </div>
    {(readError || actionError) && <p role="alert" className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-3 text-sm text-rose-700 dark:text-rose-300">{actionError || readError}</p>}
    {receipt && <p role="status" className="rounded-lg bg-[var(--muted)] p-3 text-sm font-medium">{receipt}</p>}

    {view === "events" ? <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["待复核", "pending"], ["仅观察", "observed"], ["已拦截", "blocked"], ["已标误判", "falsePositive"]] as const).map(([label, key]) => <div key={key} className={panel + " px-5 py-4"}>
          <div className={muted}>{label}</div><strong className="mt-1 block text-2xl tabular-nums">{logs?.summary[key] ?? "—"}</strong>
        </div>)}
      </div>
      <div className={panel}>
        <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-4">
          <select aria-label="处置方式" className={input} value={decision} onChange={(e) => { setDecision(e.target.value); setEventPage(1); }}>
            <option value="">全部处置</option><option value="observe">仅观察</option><option value="block">已拦截</option>
          </select>
          <select aria-label="复核状态" className={input} value={reviewFilter} onChange={(e) => { setReviewFilter(e.target.value); setEventPage(1); }}>
            <option value="">全部复核状态</option>{Object.entries(reviewLabel).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="来源" className={input} value={source} onChange={(e) => { setSource(e.target.value); setEventPage(1); }}>
            <option value="">全部来源</option>{Object.entries(sourceLabel).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="风险等级" className={input} value={risk} onChange={(e) => { setRisk(e.target.value); setEventPage(1); }}>
            <option value="">全部等级</option><option value="high">高风险</option><option value="medium">中风险</option>
          </select>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {logs?.logs.map((log) => <div key={log.id}>
            <button type="button" disabled={busy} aria-expanded={activeId === log.id} onClick={() => openRecord(log.id)} className="grid min-h-[68px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left hover:bg-[var(--muted)] sm:grid-cols-[minmax(120px,0.8fr)_minmax(0,1.7fr)_auto_16px]">
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{log.user_display_name}</div><span className="text-xs text-[var(--muted-foreground)]">{log.user_id}</span></div>
              <div className="col-start-1 row-start-2 min-w-0 sm:col-start-auto sm:row-start-auto"><div className="truncate text-sm">{log.agent_name}</div><div className="truncate text-xs text-[var(--muted-foreground)]">{log.reason}</div></div>
              <div className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-2 sm:col-start-auto sm:row-start-auto"><Badge decision={log.decision}>{decisionLabel[log.decision]}</Badge><Badge>{reviewLabel[log.review_status]}</Badge></div>
              <ChevronRight size={16} className={"hidden sm:block " + (activeId === log.id ? "rotate-90" : "")} />
            </button>
            {active === log && <div className="space-y-4 bg-[var(--muted)] px-5 py-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className={muted}>记录时间</dt><dd>{time(log.blocked_at)}</dd>
                  <dt className={muted}>来源 / 等级</dt><dd>{sourceLabel[log.agent_source] || log.agent_source} · {log.risk_level === "high" ? "高" : "中"}</dd>
                  <dt className={muted}>会员分类</dt><dd>{log.user_academy}</dd>
                  <dt className={muted}>命中规则</dt><dd>{log.matched_patterns.join("、") || "无可用词条"}</dd>
                </dl>
                <div><h3 className="text-sm font-semibold">输入摘要</h3><p className={muted + " mt-2 break-words"}>{log.message_preview}</p></div>
              </div>
              {canManage && <div className="border-t border-[var(--border)] pt-4">
                {unlocked && detail ? <>
                  <div className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
                    <div>会员 {detail.member ? <><strong>{detail.member.name}</strong> · {detail.member.username}</> : "未关联"}</div>
                    <div className="break-all">请求编号 {detail.traceRef || "历史记录未采集"}</div>
                    <div className="break-all">智能体编号 {detail.agentRef || "历史记录未采集"}</div>
                    <div className="break-all">会话编号 {detail.conversationRef || "无已核对归属的会话"}</div>
                  </div>
                  {detail.ruleIds.length > 0 && log.matched_patterns[0] && <button type="button" className={button + " mt-3"} onClick={() => {
                    const keyword = log.matched_patterns[0];
                    setSearch(keyword); setSearchDraft(keyword); setRulePage(1); changeSection("rules");
                  }}>打开命中词条</button>}
                  {detail.member && <div className="mt-3 flex flex-wrap gap-4 text-sm font-medium text-[var(--primary)]">
                    {canViewMember && <a href={"/admin?tab=users&member=" + encodeURIComponent(detail.member.id)}>查看会员档案 ↗</a>}
                    <a href={"/admin?tab=login-logs&member=" + encodeURIComponent(detail.member.id)}>查看该会员登录日志 ↗</a>
                  </div>}
                  <h3 className="mt-4 text-sm font-semibold">会员近期操作</h3>
                  <p className={muted + " mt-1"}>包含本次防护判定和命中前后 30 分钟内可关联的对话记录。</p>
                  {detail.partial && <p className={muted + " mt-2"}>部分关联信息暂不可用，可稍后重新调查。</p>}
                  <ul className="mt-2 space-y-1 text-sm">
                    {detail.operations.map((entry, index) => <li key={entry.occurredAt + index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className={muted}>{time(entry.occurredAt)}</span><span>{entry.operation} · {entry.phase} · {entry.outcome}</span>{entry.sameRequest && <Badge>同一请求</Badge>}
                    </li>)}
                  </ul>
                  {!detail.operations.length && <p className={muted + " mt-2"}>当前没有可关联的操作摘要。</p>}
                  {detail.reviewStatus === "pending" ? <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => {
                    e.preventDefault();
                    void mutate(async () => {
                      const result = await request<{ review: { reviewStatus: GuardReviewState; reviewedAt: string; reviewNote: string } }>("/api/admin/guard-logs", {
                        method: "PATCH", body: JSON.stringify({ id: log.id, status: verdict, reason }),
                      });
                      if (unlockedRef.current) setInvestigation({ id: log.id, data: { ...detail, reviewStatus: result.review.reviewStatus, reviewedAt: result.review.reviewedAt, reviewNote: result.review.reviewNote } });
                      setReceipt("复核已保存"); refresh();
                    });
                  }}>
                    <label className="grid gap-1 text-sm">复核结论<select required className={input} value={verdict} onChange={(e) => setVerdict(e.target.value)}><option value="">请选择</option><option value="false_positive">标记误判</option><option value="confirmed">确认风险</option></select></label>
                    <label className="grid min-w-56 flex-1 gap-1 text-sm">复核说明<input required minLength={4} maxLength={240} className={input} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                    <button className={primary} disabled={busy}>保存复核</button>
                  </form> : <p className={muted + " mt-4"}>{reviewLabel[detail.reviewStatus]} · {time(detail.reviewedAt)} · {detail.reviewNote}</p>}
                </> : unlocked ? <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  void mutate(async () => {
                    const data = await request<{ investigation: Investigation }>("/api/admin/guard-logs", { method: "POST", body: JSON.stringify({ id: log.id, reason }) });
                    if (unlockedRef.current) setInvestigation({ id: log.id, data: data.investigation });
                  });
                }}>
                  <label className="grid min-w-56 flex-1 gap-1 text-sm">调查原因<input required minLength={4} maxLength={240} value={reason} className={input} onChange={(e) => setReason(e.target.value)} placeholder="例如，核对会员正常使用时的拦截" /></label>
                  <button className={primary} disabled={busy}>读取关联操作</button>
                </form> : <button type="button" className={button} onClick={onRequestUnlock}><LockKeyhole size={15} /> 解锁调查</button>}
              </div>}
            </div>}
          </div>)}
          {!logs && !readError && <p className={muted + " p-5"}>正在读取命中记录…</p>}
          {logs && !logs.logs.length && <p className={muted + " p-5"}>没有符合条件的命中记录。</p>}
        </div>
        {logs && <Pagination page={eventPage} size={20} total={logs.total} onChange={setEventPage} />}
      </div>
    </> : <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
      <section className={panel}>
        <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-4">
          <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(searchDraft.trim()); setRulePage(1); }}>
            <input aria-label="搜索词条" className={input + " min-w-32 flex-1"} value={searchDraft} onChange={(e) => setSearchDraft(e.target.value)} placeholder="搜索词条" maxLength={80} />
            <button type="submit" className={button} aria-label="查询词条"><Search size={16} /></button>
          </form>
          {canManage && <>
            <button type="button" className={primary} onClick={() => { setDraft(newDraft); setImportText(undefined); setActionError(""); }}><Plus size={16} /> 手动添加</button>
            <button type="button" className={button} onClick={() => { setImportText(""); setDraft(undefined); setActionError(""); }}><ArrowDownToLine size={16} /> 导入 TXT</button>
          </>}
        </div>
        <div className="divide-y divide-[var(--border)]">
          {rules?.rules.map((rule) => <div key={rule.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <div className="min-w-0 flex-1"><strong className="block break-words text-sm">{rule.keyword}</strong>{rule.description && <p className={muted + " mt-1 break-words"}>{rule.description}</p>}</div>
            <Badge>{rule.decision_mode === "block" ? "拦截" : decisionLabel[rule.decision_mode]}</Badge>
            <span className={muted}>{rule.match_mode === "exact" ? "整条匹配" : "包含匹配"} · {rule.is_enabled ? "启用" : "停用"}</span>
            {canManage && <button type="button" className={button} onClick={() => {
              setDraft({ ...rule, description: rule.description || "" }); setImportText(undefined); setActionError("");
            }}>编辑<span className="sr-only"> {rule.keyword}</span></button>}
          </div>)}
          {!rules && !readError && <p className={muted + " p-5"}>正在读取词库…</p>}
          {rules && !rules.rules.length && <p className={muted + " p-5"}>没有符合条件的词条。</p>}
        </div>
        {rules && <Pagination page={rulePage} size={25} total={rules.total} onChange={setRulePage} />}
      </section>
      <div className="space-y-4">
        {canManage && draft && <form className={panel + " space-y-3 p-5"} onSubmit={(e) => { e.preventDefault(); submitRule(); }}>
          <h2 className="font-semibold">{draft.id ? "编辑词条" : "添加词条"}</h2>
          <label className="grid gap-1 text-sm">词条<input required aria-label="词条" maxLength={80} className={input} value={draft.keyword} onChange={(e) => setDraft({ ...draft, keyword: e.target.value })} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">匹配方式<select className={input} value={draft.match_mode} onChange={(e) => setDraft({ ...draft, match_mode: e.target.value as GuardMatchMode })}><option value="contains">包含匹配</option><option value="exact">整条匹配</option></select></label>
            <label className="grid gap-1 text-sm">匹配后<select className={input} value={draft.decision_mode} onChange={(e) => setDraft({ ...draft, decision_mode: e.target.value as Draft["decision_mode"] })}>{draft.decision_mode === "legacy" && <option value="legacy">原有策略</option>}<option value="observe">仅观察</option><option value="block">拦截请求</option></select></label>
          </div>
          <label className="grid gap-1 text-sm">管理备注<input className={input} maxLength={160} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.is_enabled} onChange={(e) => setDraft({ ...draft, is_enabled: e.target.checked })} />启用规则</label>
          <div className="flex gap-2"><button className={primary} disabled={busy}>{unlocked ? "保存规则" : "解锁后保存"}</button><button type="button" className={button} onClick={() => setDraft(undefined)} disabled={busy}>取消</button></div>
        </form>}
        {canManage && importText !== undefined && <form className={panel + " space-y-3 p-5"} onSubmit={(e) => {
          e.preventDefault();
          void mutate(async () => {
            const data = await request<{ summary: { added: number; skipped: number } }>("/api/admin/guard-rules", { method: "POST", body: JSON.stringify({ operation: "import", text: importText }) });
            setReceipt("导入完成。新增 " + data.summary.added + " 条，跳过重复 " + data.summary.skipped + " 条。");
            setImportText(undefined); setRulePage(1); setSearch(""); setSearchDraft(""); refresh();
          });
        }}>
          <h2 className="font-semibold">导入词库</h2>
          <p className={muted}>UTF-8 文本，每行一个词条。每批最多 300 条，新增词条仅观察。</p>
          <input aria-label="选择 TXT 文件" type="file" accept=".txt,text/plain" className="block max-w-full text-sm" onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            setActionError("");
            try {
              if (!file.name.toLowerCase().endsWith(".txt") || file.size > GUARD_TEXT_BYTES) throw new Error();
              setImportText(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
            } catch { setActionError("请选择 64 KB 以内的 UTF-8 .txt 文件。"); }
          }} />
          <textarea aria-label="待导入词条" placeholder="也可直接粘贴词条" rows={5} className={input + " block w-full"} value={importText} onChange={(e) => setImportText(e.target.value)} />
          {batch && <p className={muted}>有效 {batch.keywords.length} 条 · 文本内重复 {batch.duplicates} 条{batch.invalidLines.length ? " · 请检查第 " + batch.invalidLines.slice(0, 10).join("、") + " 行" : ""}</p>}
          {batchError && <p role="alert" className={muted}>{batchError}</p>}
          <div className="flex gap-2"><button className={primary} disabled={busy || !batch?.keywords.length || Boolean(batch.invalidLines.length)}>{unlocked ? "确认导入" : "解锁后导入"}</button><button type="button" className={button} onClick={() => setImportText(undefined)} disabled={busy}>取消</button></div>
        </form>}
        {canManage && <section className={panel + " p-5"}>
          <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold" onClick={() => setShowTest((open) => !open)} aria-expanded={showTest}><FlaskConical size={17} /> 试跑规则 <ChevronRight size={15} className={"ml-auto " + (showTest ? "rotate-90" : "")} /></button>
          {showTest && <div className="mt-3 space-y-3">
            <label className="grid gap-1 text-sm">待测内容<textarea rows={4} maxLength={4000} className={input} value={testText} onChange={(e) => { setTestText(e.target.value); setPreview(undefined); }} /></label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={busy || !testText.trim()} onClick={() => void mutate(async () => {
                const data = await request<{ preview: Preview }>("/api/admin/guard-rules", { method: "POST", body: JSON.stringify({ operation: "preview", text: testText }) });
                setPreview(data.preview);
              })}>试跑已保存规则</button>
              {draft && draft.decision_mode !== "legacy" && <button type="button" className={button} disabled={busy || !testText.trim()} onClick={() => void mutate(async () => {
                const data = await request<{ preview: Preview }>("/api/admin/guard-rules", { method: "POST", body: JSON.stringify({ operation: "preview", text: testText, rule: draft }) });
                setPreview(data.preview);
              })}>试跑当前草稿</button>}
            </div>
            {preview && <p role="status" className={muted}><Badge decision={preview.decision}>{decisionLabel[preview.decision]}</Badge> {preview.reason} {preview.matchedPatterns.join("、")}</p>}
          </div>}
        </section>}
      </div>
    </div>}
  </section>;
}
