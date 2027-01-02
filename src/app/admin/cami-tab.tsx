"use client";

import { CamiSelfRedemption, type SelfRedemptionCard } from "@/components/admin/cami-self-redemption";
import { CamiAmountFields } from "@/components/admin/cami-amount-fields";
import { parseCamiAmount } from "@/lib/cami-amount";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { copyToClipboard } from "@/lib/utils";
import { type UserInfo, inputCls, labelCls, cardCls, btnPrimary, btnGhost, isFixtureUser, formatAdminDate } from "./admin-panel-shared";

// ============ 卡密管理 Tab ============
export default function CamiTab({ token, users, focusUserId = "", focusUserLabel = "", onClearFocus, onOpenMember, onRequestUnlock, onOpenTemplates, canManagePackages, canAdjustWallet, canViewMembers, canViewMemberCards }: { token: string | null; users: UserInfo[]; focusUserId?: string; focusUserLabel?: string; onClearFocus?: () => void; onOpenMember?: () => void; onRequestUnlock?: () => void; onOpenTemplates?: () => void; canManagePackages: boolean; canAdjustWallet: boolean; canViewMembers: boolean; canViewMemberCards: boolean }) {
  type CamiCodeRow = { id: string; card_kind?: "membership" | "recharge"; code: string; credits: number; cash_balance: number; duration_days: number; plan_name: string; is_used: boolean; used_by: string | null; used_at: string | null; batch_id: string; created_at: string; expires_at: string | null; assigned_to?: string | null; assigned_at?: string | null; delivery_notification_id?: string | null; redemption_notification_id?: string | null; allowed_categories?: string[] | null; allowed_categories_status?: 'none' | 'stable' | 'legacy-resolved' | 'legacy-unresolved'; feature_navigation_keys?: string[] | null; profile_key?: string | null; profile_version?: number | null; package_assignment_id?: string | null; can_copy?: boolean; available_for_copy?: boolean; allowed_category_names?: string[] };
  type CamiPackageOption = { key: string; version: number; name: string; membershipStatus: string; durationDays: number; credits: number; cashAmount: number; featureNavigationKeys: string[]; agentNavigationKeys: string[] };
  type CamiMemberContext = {
    member: { id: string; username?: string | null; display_name?: string | null; phone?: string | null; email?: string | null; member_status?: string | null; member_expires_at?: string | null; created_at?: string | null; last_sign_in_at?: string | null };
    packageState: {
      current?: { package_name?: string; membership_status?: string; profile_key?: string | null; profile_version?: number | null; created_at?: string; member_expires_at?: string | null } | null;
      trialDelivered: boolean;
      trialAssignment?: { package_name?: string; created_at?: string; member_expires_at?: string | null } | null;
      confirmedOfflinePayment?: { amount?: number; paid_at?: string; payment_channel?: string } | null;
      pendingCards: Array<{ id: string; plan_name?: string; assigned_at?: string }>;
      recentCards: Array<{ id: string; plan_name?: string | null; assigned_at?: string | null; used_at?: string | null; expires_at?: string | null; is_used: boolean }>;
      invitation?: { id: string; invited_at?: string; invitee_activated?: boolean; activated_at?: string | null } | null;
    };
  };
  const [codes, setCodes] = useState<CamiCodeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [listError, setListError] = useState("");
  const [cardFilter, setCardFilter] = useState<"all" | "available" | "pending" | "redeemed" | "expired">("all");
  const [manageCardsError, setManageCardsError] = useState("");
  const [loadingCards, setLoadingCards] = useState(true);
  const [focusedHistory, setFocusedHistory] = useState<CamiMemberContext | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [historyRevision, setHistoryRevision] = useState(0);
  const [assignmentNotice, setAssignmentNotice] = useState("");
  const [copyingStock, setCopyingStock] = useState(false);
  const listRequestRef = useRef<AbortController | null>(null);
  const stockOnly = canViewMemberCards && Boolean(focusUserId);
  const [showCreate, setShowCreate] = useState(false);
  const [createConfirm, setCreateConfirm] = useState(false);
  const [cardKind, setCardKind] = useState<"membership" | "recharge">("membership");
  const [cardCash, setCardCash] = useState("");
  const [cardCredits, setCardCredits] = useState("");
  const createBusy = useRef(false);
  const [createForm, setCreateForm] = useState({ count: 1, profileKey: '', profileVersion: 0, expires_days: 30, prefix: 'AH' });
  const [camiPackages, setCamiPackages] = useState<CamiPackageOption[]>([]);
  const [creating, setCreating] = useState(false);
  const [createResult, setCreateResult] = useState<{
    batch_id: string; codes: string[]; cardIds: string[]; created: number; kind: "membership" | "recharge";
    package: { name: string; credits: number; cashAmount: number };
  } | null>(null);
  const [selfCard, setSelfCard] = useState<SelfRedemptionCard | null>(null);
  const canRedeemSelf = canManagePackages && canAdjustWallet && !stockOnly && Boolean(token);
  useEffect(() => { setSelfCard(null); }, [token, canRedeemSelf]);
  const [revealedCamiIds, setRevealedCamiIds] = useState<Set<string>>(() => new Set());
  const [revealedStockCodes, setRevealedStockCodes] = useState<Record<string, string>>({});
  const [revealingStockId, setRevealingStockId] = useState("");
  const camiRevealRequest = useRef<AbortController | null>(null);
  const [assigningCard, setAssigningCard] = useState<CamiCodeRow | null>(null);
  const [assignmentUserId, setAssignmentUserId] = useState("");
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [assignmentPassword, setAssignmentPassword] = useState("");
  const [assignmentConfirmed, setAssignmentConfirmed] = useState(false);
  const [assignmentContext, setAssignmentContext] = useState<CamiMemberContext | null>(null);
  const assignmentContextRequest = useRef<AbortController | null>(null);
  const [assignmentContextLoading, setAssignmentContextLoading] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const assignableUsers = useMemo(() => canViewMembers ? users.filter((user) => user.role !== "admin" && !isFixtureUser(user)) : [], [canViewMembers, users]);
  const selectedCreatePackage = useMemo(() => camiPackages.find((item) => item.key === createForm.profileKey && item.version === createForm.profileVersion) || null, [camiPackages, createForm.profileKey, createForm.profileVersion]);
  const [camiCategoryNames, setCamiCategoryNames] = useState<Record<string, string>>({});
  const isRechargeCard = cardKind === "recharge";
  const defaultCash = isRechargeCard ? 0 : selectedCreatePackage?.cashAmount ?? 0;
  const defaultCredits = isRechargeCard ? 0 : selectedCreatePackage?.credits ?? 0;
  const issueCash = cardCash === "" ? defaultCash : parseCamiAmount(cardCash, 2);
  const issueCredits = cardCredits === "" ? defaultCredits : parseCamiAmount(cardCredits, 6);
  const canCreateCards = (isRechargeCard ? canAdjustWallet && ((issueCash ?? 0) > 0 || (issueCredits ?? 0) > 0) : Boolean(selectedCreatePackage))
    && issueCash !== null && issueCredits !== null && Number.isInteger(createForm.count)
    && createForm.count >= 1 && createForm.count <= 500 && Number.isInteger(createForm.expires_days)
    && createForm.expires_days >= 0 && createForm.expires_days <= 36500;
  const switchCardKind = (kind: "membership" | "recharge") => {
    if (kind === cardKind) return;
    setCardKind(kind);
    setCardCash("");
    setCardCredits("");
    setCreateResult(null);
    setCreateConfirm(false);
    setManageCardsError("");
  };
  const canSendCard = (card: CamiCodeRow) => canViewMemberCards && !card.is_used && !card.assigned_to
    && Boolean(card.profile_key) && Number(card.profile_version) > 0 && Array.isArray(card.feature_navigation_keys)
    && (!card.expires_at || Date.parse(card.expires_at) > Date.now());
  const maskCamiCode = (value: string) => value.replace(/[A-Za-z0-9]/gu, "•");
  const toggleCamiReveal = (id: string) => {
    setRevealedCamiIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const loadCodes = useCallback(async (targetPage = 1) => {
    if (!token) return;
    listRequestRef.current?.abort();
    const controller = new AbortController();
    listRequestRef.current = controller;
    camiRevealRequest.current?.abort();
    setRevealingStockId("");
    setRevealedStockCodes({});
    setLoadingCards(true);
    setListError("");
    try {
      const url = new URLSearchParams({ page: String(targetPage), size: "20" });
      if (stockOnly) url.set("view", "assignable");
      else if (cardFilter !== "all") url.set("status", cardFilter);
      const response = await fetch(`/api/admin/cami?${url}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "卡密读取失败");
      if (controller.signal.aborted) return;
      setCodes(data.codes || []);
      setTotal(data.total || 0);
      setPage(targetPage);
    } catch (error) {
      if (!controller.signal.aborted) setListError(error instanceof Error ? error.message : "卡密读取失败");
    } finally {
      if (!controller.signal.aborted) setLoadingCards(false);
    }
  }, [stockOnly, cardFilter, canManagePackages, token]);

  const refreshCards = () => {
    void loadCodes(page);
    setHistoryRevision((current) => current + 1);
  };

  useEffect(() => {
    setFocusedHistory(null);
    setHistoryError("");
    if (!stockOnly || !token) return;
    const controller = new AbortController();
    const readHistory = async () => {
      try {
        const response = await fetch(`/api/admin/cami?member_id=${encodeURIComponent(focusUserId)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "会员发卡记录读取失败");
        if (controller.signal.aborted) return;
        setFocusedHistory(data as CamiMemberContext);
        setHistoryError("");
      } catch (error) {
        if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : "会员发卡记录读取失败");
      }
    };
    void readHistory();
    const interval = window.setInterval(() => {
      if (!document.hidden) void readHistory();
    }, 30000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [focusUserId, historyRevision, stockOnly, token]);

  const loadCamiPackages = useCallback(async () => {
    if (!token || !canManagePackages) {
      setCamiPackages([]);
      return;
    }
    const response = await fetch('/api/admin/member-packages', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setManageCardsError(payload.error || '正式会员套餐模板读取失败');
      return;
    }
    setCamiCategoryNames(Object.fromEntries((payload.resources?.agents || []).map((option: { key: string; label: string }) => [option.key, option.label])));
    const activePackages = (Array.isArray(payload.templates) ? payload.templates : [])
      .filter((item: CamiPackageOption) => item.membershipStatus === 'active');
    setCamiPackages(activePackages);
    setCreateForm((current) => {
      if (activePackages.some((item: CamiPackageOption) => item.key === current.profileKey && item.version === current.profileVersion)) return current;
      const preferred = activePackages.find((item: CamiPackageOption) => item.key === 'formal_member') || activePackages[0];
      return preferred ? { ...current, profileKey: preferred.key, profileVersion: preferred.version } : current;
    });
  }, [canManagePackages, token]);

  const loadAssignmentContext = useCallback(async (userId: string) => {
    if (!token || !userId || !canManagePackages || !canViewMembers) {
      setAssignmentContext(null);
      return;
    }
    assignmentContextRequest.current?.abort();
    const controller = new AbortController();
    assignmentContextRequest.current = controller;
    setAssignmentContext(null);
    setAssignmentContextLoading(true);
    setAssignmentError('');
    try {
      const response = await fetch(`/api/admin/cami?member_id=${encodeURIComponent(userId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store', signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || '学员状态读取失败');
      if (!controller.signal.aborted) setAssignmentContext(payload as CamiMemberContext);
    } catch (contextError) {
      if (controller.signal.aborted) return;
      setAssignmentContext(null);
      setAssignmentError(contextError instanceof Error ? contextError.message : '学员状态读取失败');
    } finally {
      if (!controller.signal.aborted) setAssignmentContextLoading(false);
    }
  }, [canManagePackages, canViewMembers, token]);

  useEffect(() => {
    void loadCodes();
    return () => {
      listRequestRef.current?.abort();
      camiRevealRequest.current?.abort();
    };
  }, [loadCodes]);

  useEffect(() => {
    if (canManagePackages) void loadCamiPackages();
    else {
      setAssigningCard(null);
      setCreateConfirm(false);
      setCreateResult(null);
      setRevealedCamiIds(new Set());
      camiRevealRequest.current?.abort();
      setRevealedStockCodes({});
      setRevealingStockId("");
    }
  }, [canManagePackages, loadCamiPackages]);

  useEffect(() => {
    if (canViewMembers && focusUserId && assignableUsers.some((user) => user.id === focusUserId)) setAssignmentUserId(focusUserId);
  }, [assignableUsers, canViewMembers, focusUserId]);

  useEffect(() => {
    if (!canManagePackages || !canViewMembers || !assigningCard || !assignmentUserId) {
      setAssignmentContext(null);
      return;
    }
    void loadAssignmentContext(assignmentUserId);
    return () => assignmentContextRequest.current?.abort();
  }, [assigningCard, assignmentUserId, canManagePackages, canViewMembers, loadAssignmentContext]);

  const handleCreate = async () => {
    if (!canManagePackages || !createConfirm || !canCreateCards || createBusy.current) return;
    createBusy.current = true;
    setCreateConfirm(false);
    setCreating(true);
    setManageCardsError("");
    try {
      const resp = await fetch('/api/admin/cami', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...createForm,
          kind: cardKind,
          ...(isRechargeCard ? { profileKey: "", profileVersion: 0 } : {}),
          ...(canAdjustWallet && cardCash !== "" ? { cashAmount: cardCash } : {}),
          ...(canAdjustWallet && cardCredits !== "" ? { credits: cardCredits } : {}),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.success !== true) throw new Error(data.error || "生成结果未确认，请刷新库存核对。");
      setRevealedCamiIds(new Set());
      setCreateResult(data);
      void loadCodes();
    } catch (error) {
      setManageCardsError(error instanceof Error ? error.message : "生成结果未确认，请刷新库存核对。");
    } finally {
      createBusy.current = false;
      setCreating(false);
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    if (!canManagePackages) { onRequestUnlock?.(); return; }
    if (!confirm('删除本批次尚未绑定的库存卡？删除后不能恢复。')) return;
    setManageCardsError("");
    try {
      const resp = await fetch('/api/admin/cami?batch_id=' + encodeURIComponent(batchId), {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.success !== true) throw new Error(data.error || "删除结果未确认，请刷新库存核对。");
      setCreateResult(current => current?.batch_id === batchId ? null : current);
      setAssignmentNotice("已删除 " + Number(data.deleted || 0) + " 张未绑定卡密。");
      void loadCodes();
    } catch (error) {
      setManageCardsError(error instanceof Error ? error.message : "删除结果未确认，请刷新库存核对。");
    }
  };

  const handleAssignCard = async () => {
    if (!canManagePackages || !canViewMembers) return;
    if (!assigningCard || !assignmentUserId || assignmentBusy) return;
    const target = assignableUsers.find((user) => user.id === assignmentUserId);
    if (!target) { alert("请选择有效学员"); return; }
    if (assignmentContext?.member.id !== assignmentUserId || assignmentContextLoading) { setAssignmentError("请先等待学员状态核对完成"); return; }
    if (!assignmentPassword) { setAssignmentError("请输入管理员操作密码"); return; }
    if (!assignmentConfirmed) { setAssignmentError("请勾选已核对学员和套餐"); return; }
    const idempotencyKey = `cami-assignment:${assigningCard.id}:${crypto.randomUUID()}`;
    setAssignmentBusy(true);
    setAssignmentError("");
    try {
      const verifyResponse = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password: assignmentPassword, purpose: "admin_cami_assignment" }),
      });
      const verifyPayload = await verifyResponse.json().catch(() => ({}));
      const reauthToken = verifyPayload?.camiAssignmentVerification?.token;
      if (!verifyResponse.ok || typeof reauthToken !== "string" || !reauthToken) {
        throw new Error(verifyPayload.error || "管理员密码验证失败");
      }
      const response = await fetch("/api/admin/cami", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
          "x-admin-cami-assignment-reauth": reauthToken,
        },
        body: JSON.stringify({ cardId: assigningCard.id, userId: assignmentUserId, idempotencyKey }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "卡密推送失败");
      setAssignmentNotice(`“${assigningCard.plan_name || "会员套餐"}”已发给${target.name || target.displayName || target.username || "该会员"}。`);
      setShowCreate(false);
      setCreateResult(null);
      setRevealedCamiIds(new Set());
      setHistoryRevision((current) => current + 1);
      setAssigningCard(null);
      setAssignmentUserId("");
      setAssignmentPassword("");
      setAssignmentConfirmed(false);
      setAssignmentContext(null);
      await loadCodes(codes.length === 1 && stockOnly ? Math.max(1, page - 1) : page);
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : "卡密推送失败");
    } finally {
      setAssignmentBusy(false);
    }
  };

  const handleCopyCodes = (codesList: string[]) => {
    copyToClipboard(codesList.join('\n')).then((ok) => {
      alert(ok ? '已复制到剪贴板' : '复制失败，请选中文本后手动复制');
    });
  };

  // 一键复制单条卡密（带视觉反馈）
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const handleCopySingleCode = (codeStr: string, id: string) => {
    copyToClipboard(codeStr).then((ok) => {
      if (ok) {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1500);
      } else {
        alert('复制失败，请选中文本后手动复制');
      }
    });
  };

  const requestStockCode = async (id: string, copy: boolean) => {
    if (!token || !canManagePackages || !codes.some(card => card.id === id && card.available_for_copy)) return;
    if (!copy && revealedStockCodes[id]) {
      setRevealedStockCodes(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
      return;
    }
    camiRevealRequest.current?.abort();
    const controller = new AbortController();
    camiRevealRequest.current = controller;
    setRevealingStockId(id);
    setManageCardsError("");
    try {
      const params = new URLSearchParams({ card_id: id, reveal: "1" });
      const response = await fetch("/api/admin/cami?" + params, {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal,
      });
      const body = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      const card = response.ok ? body.codes?.find((item: CamiCodeRow) => item.id === id && item.can_copy) : null;
      if (!card || typeof card.code !== "string") throw new Error(body.error || "这张卡已无法显示，请刷新卡密记录。");
      if (copy) handleCopySingleCode(card.code, id);
      else setRevealedStockCodes(current => ({ ...current, [id]: card.code }));
    } catch (error) {
      if (!controller.signal.aborted) setManageCardsError(error instanceof Error ? error.message : "卡密暂时无法读取。");
    } finally {
      if (!controller.signal.aborted) setRevealingStockId("");
    }
  };

  const copyStock = async (batchId?: string) => {
    if (!canManagePackages || !token || copyingStock) return;
    setCopyingStock(true);
    try {
      const stock = new Set<string>();
      const size = 100;
      for (let stockPage = 1, totalPages = 1; stockPage <= totalPages; stockPage++) {
        const params = new URLSearchParams({ view: stockOnly ? "assignable" : "stock", page: String(stockPage), size: String(size), reveal: "1" });
        if (batchId) params.set("batch_id", batchId);
        const response = await fetch(`/api/admin/cami?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "库存卡密读取失败");
        if (stockPage === 1) totalPages = Math.ceil(Number(data.total || 0) / size);
        for (const card of (data.codes || []) as CamiCodeRow[]) if (card.can_copy) stock.add(card.code);
      }
      if (!stock.size) { alert("没有可用的未绑定库存卡"); return; }
      alert(await copyToClipboard([...stock].join("\n")) ? `已复制 ${stock.size} 张库存卡` : "复制失败，请重试");
    } catch (error) {
      alert(error instanceof Error ? error.message : "复制库存失败");
    } finally {
      setCopyingStock(false);
    }
  };

  return (
    <div className={cardCls}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-2xl font-bold text-[var(--foreground)]">卡密管理</h3>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">生成会员激活卡和钱包充值卡，查看发放与兑换记录。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={refreshCards} disabled={loadingCards} className={btnGhost}>刷新记录</button>
          {(canManagePackages || onRequestUnlock) && <button type="button" onClick={() => canManagePackages ? setShowCreate(!showCreate) : onRequestUnlock?.()} className={btnPrimary}>{showCreate && canManagePackages ? "收起生成" : "生成卡密"}</button>}
        </div>
      </div>

      {canRedeemSelf && token && selfCard && (
        <CamiSelfRedemption card={selfCard} token={token} onClose={() => setSelfCard(null)}
          onRedeemed={() => {
            setCreateResult(null);
            setRevealedCamiIds(new Set());
            refreshCards();
          }} />
      )}
      {manageCardsError && <p role="alert" className="mb-3 text-sm text-rose-700">{manageCardsError}</p>}
      {assignmentNotice && <p role="status" className="mb-4 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{assignmentNotice}</p>}
      {stockOnly && (
        <section data-testid="member-cami-history" className="mb-5 rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div>
              <h4 className="font-semibold">{focusedHistory?.member.display_name || focusedHistory?.member.username || focusUserLabel || "所选会员"}的发卡记录</h4>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">最近 20 张关联卡。下方库存可用于继续发卡。</p>
            </div>
            <div className="flex gap-3 text-sm text-[var(--primary)]">
              {onOpenMember && <button type="button" onClick={onOpenMember} className="hover:underline">返回会员档案</button>}
              <button type="button" onClick={onClearFocus} className="hover:underline">查看全站卡密</button>
            </div>
          </div>
          {historyError ? <p role="alert" className="px-4 py-3 text-sm text-rose-700">{historyError}</p> : !focusedHistory ? (
            <p className="px-4 py-3 text-sm text-[var(--muted-foreground)]">正在读取发卡记录…</p>
          ) : focusedHistory.packageState.recentCards.length ? (
            <ul className="divide-y divide-[var(--border)]">
              {focusedHistory.packageState.recentCards.map((card) => (
                <li key={card.id} className="grid grid-cols-[1fr_7rem_1fr_1fr] gap-2 px-4 py-2 text-sm">
                  <span>{card.plan_name || "会员卡"}</span>
                  <span>{card.is_used ? "已兑换" : card.expires_at && Date.parse(card.expires_at) <= Date.now() ? "已过期" : "待兑换"}</span>
                  <span className="text-xs text-[var(--muted-foreground)]">发放　{card.assigned_at ? formatAdminDate(card.assigned_at) : "未记录"}</span>
                  <span className="text-xs text-[var(--muted-foreground)]">兑换　{card.used_at ? formatAdminDate(card.used_at) : "—"}</span>
                </li>
              ))}
            </ul>
          ) : <p className="px-4 py-3 text-sm text-[var(--muted-foreground)]">这位会员还没有发卡或兑换记录。</p>}
        </section>
      )}

      {/* 创建表单 */}
      {canManagePackages && showCreate && (
        <div className="p-4 bg-[var(--border)]/20 rounded-xl mb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 rounded-xl border border-[var(--border)] p-1" aria-label="卡密类型">
              <button type="button" aria-pressed={!isRechargeCard} onClick={() => switchCardKind("membership")} className={!isRechargeCard ? btnPrimary : btnGhost}>会员激活卡</button>
              {canAdjustWallet && <button type="button" aria-pressed={isRechargeCard} onClick={() => switchCardKind("recharge")} className={isRechargeCard ? btnPrimary : btnGhost}>钱包充值卡</button>}
            </div>
            {!isRechargeCard && onOpenTemplates && <button type="button" className={btnGhost} onClick={onOpenTemplates}>配置权益卡</button>}
          </div>
          <p data-testid="cami-package-boundary" className="text-xs text-[var(--muted-foreground)]">
            {isRechargeCard ? "正式会员、超级 VIP 和管理员通用，只增加现金或积分，不改变会员等级和有效期。" : "学员首次开通会员时按卡上权益激活。管理员可自兑，保留后台权限。"}
          </p>
          <div className="grid grid-cols-3 gap-4">
            {!isRechargeCard && <div>
              <label htmlFor="cami-template" className={labelCls}>会员权益卡</label>
              <select id="cami-template" data-testid="cami-package-template-select" className={inputCls}
                value={createForm.profileKey ? createForm.profileKey + ":" + createForm.profileVersion : ""}
                onChange={event => {
                  const selected = camiPackages.find(item => item.key + ":" + item.version === event.target.value);
                  if (!selected) return;
                  setCreateForm(current => ({ ...current, profileKey: selected.key, profileVersion: selected.version }));
                  setCardCash("");
                  setCardCredits("");
                }}>
                <option value="">请选择权益模板</option>
                {camiPackages.map(item => <option key={item.key + ":" + item.version} value={item.key + ":" + item.version}>{item.name}</option>)}
              </select>
            </div>}
            <div>
              <label htmlFor="cami-count" className={labelCls}>生成数量</label>
              <input id="cami-count" className={inputCls} type="number" min={1} max={500} value={Number.isNaN(createForm.count) ? "" : createForm.count}
                onChange={event => setCreateForm(current => ({ ...current, count: event.target.valueAsNumber }))} />
            </div>
            <div>
              <label htmlFor="cami-expiry" className={labelCls}>卡密有效天数</label>
              <input id="cami-expiry" className={inputCls} type="number" min={0} max={36500} value={Number.isNaN(createForm.expires_days) ? "" : createForm.expires_days}
                onChange={event => setCreateForm(current => ({ ...current, expires_days: event.target.valueAsNumber }))} placeholder="0 表示长期有效" />
            </div>
          </div>
          {canAdjustWallet && (isRechargeCard || selectedCreatePackage) && (
            <CamiAmountFields kind={cardKind} cash={cardCash} credits={cardCredits} defaultCash={defaultCash} defaultCredits={defaultCredits} onCash={setCardCash} onCredits={setCardCredits} />
          )}
          {(issueCash === null || issueCredits === null) && <p role="status" className="text-xs text-rose-700">请检查现金金额或积分的小数位数及数值范围。</p>}
          {!isRechargeCard && selectedCreatePackage && (
            <div data-testid="cami-package-template-preview" className="grid grid-cols-3 gap-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-xs">
              <div><p className="text-[var(--muted-foreground)]">会员期限</p><p className="mt-1 font-semibold">{selectedCreatePackage.durationDays === 0 ? "长期有效" : selectedCreatePackage.durationDays + " 天"}</p></div>
              <div><p className="text-[var(--muted-foreground)]">兑换到账</p><p className="mt-1 font-semibold">{Number(issueCredits ?? 0)} 积分 · ¥{(issueCash ?? 0).toFixed(2)}</p></div>
              <div><p className="text-[var(--muted-foreground)]">访问权限</p><p className="mt-1 font-semibold">{selectedCreatePackage.featureNavigationKeys.length} 项业务 · {selectedCreatePackage.agentNavigationKeys.length} 个智能体分类</p>
                {selectedCreatePackage.agentNavigationKeys.length > 0 && <p className="mt-1 break-words text-[var(--muted-foreground)]">{selectedCreatePackage.agentNavigationKeys.map(key => camiCategoryNames[key] || "历史分类").join("、")}</p>}
              </div>
            </div>
          )}
          <button type="button" onClick={() => setCreateConfirm(true)} disabled={creating || !canCreateCards} className={btnPrimary + " disabled:opacity-50"}>
            {creating ? "生成中…" : "核对并生成"}
          </button>
          {createConfirm && canCreateCards && (
            <div className="fixed inset-0 z-[80] grid place-items-center bg-black/45 p-5">
              <div role="dialog" aria-modal="true" aria-label="核对生成卡密" className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
                <h4 className="text-lg font-semibold">核对生成卡密</h4>
                <p className="text-sm">将生成 <strong>{createForm.count}</strong> 张{isRechargeCard ? "钱包充值卡" : "「" + selectedCreatePackage?.name + "」激活卡"}。</p>
                <p className="text-sm">每张到账 <strong>¥{(issueCash ?? 0).toFixed(2)}</strong> 现金和 <strong>{Number(issueCredits ?? 0)}</strong> 积分。</p>
                <p className="text-sm text-[var(--muted-foreground)]">卡密{createForm.expires_days === 0 ? "长期有效" : createForm.expires_days + " 天后过期"}。</p>
                <div className="flex justify-end gap-2">
                  <button type="button" className={btnGhost} onClick={() => setCreateConfirm(false)}>取消</button>
                  <button type="button" className={btnPrimary} onClick={() => void handleCreate()}>确认生成</button>
                </div>
              </div>
            </div>
          )}

          {createResult && (
            <div className="mt-4 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-emerald-400 font-medium">已生成 {createResult.created} 张卡密</span>
                <button onClick={() => handleCopyCodes(createResult.codes)} className="text-xs px-3 py-1 bg-emerald-500/20 text-emerald-400 rounded-lg hover:bg-emerald-500/30">复制全部</button>
              </div>
              <div className="max-h-[200px] overflow-y-auto text-xs text-[var(--muted-foreground)] space-y-0.5">
                {createResult.codes.map((c, i) => (
                  <div key={i} className="flex items-center gap-1.5 group">
                    {canRedeemSelf && createResult.cardIds?.[i] && (
                      <button type="button" className="shrink-0 py-1 font-semibold text-blue-600 hover:underline"
                        onClick={() => setSelfCard({ id: createResult.cardIds[i], name: createResult.package.name,
                          recharge: createResult.kind === "recharge", credits: createResult.package.credits, cash: createResult.package.cashAmount })}>兑给自己</button>
                    )}
                    <span className="font-mono tracking-wider">{revealedCamiIds.has(`new-${i}`) ? c : maskCamiCode(c)}</span>
                    <button type="button" onClick={() => toggleCamiReveal(`new-${i}`)} className="shrink-0 rounded px-1 text-[10px] font-bold text-emerald-500 hover:bg-emerald-500/10">{revealedCamiIds.has(`new-${i}`) ? "隐藏" : "显示"}</button>
                    <button
                      onClick={() => handleCopySingleCode(c, `new-${i}`)}
                      className="shrink-0 p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-emerald-500/10 transition-all"
                      title="复制"
                    >
                      {copiedId === `new-${i}` ? (
                        <svg className="w-3 h-3 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                      ) : (
                        <svg className="w-3 h-3 text-emerald-400/60" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 卡密列表 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-[var(--muted-foreground)]">
          {stockOnly ? "可发送库存" : <label className="flex items-center gap-2 whitespace-nowrap">状态
            <select aria-label="卡密状态" className={inputCls} value={cardFilter} onChange={event => setCardFilter(event.target.value as typeof cardFilter)}>
              <option value="all">全部卡密</option><option value="available">可用库存</option>
              <option value="pending">待兑换</option><option value="redeemed">已兑换</option><option value="expired">已过期</option>
            </select>
          </label>}
          <span className="whitespace-nowrap">共 {total} 张</span>
        </div>
        <div className="flex items-center gap-2">
          {canManagePackages && (stockOnly || cardFilter === "all" || cardFilter === "available") && <button type="button" onClick={() => void copyStock()} disabled={copyingStock || loadingCards || total === 0} className={btnGhost}>
            复制可用库存
          </button>}
        </div>
      </div>
      {listError && <p role="alert" className="mb-3 text-sm text-rose-700">{listError}。点击「刷新记录」重试。</p>}
      <div className="rounded-xl border border-[var(--border)] overflow-hidden" aria-busy={loadingCards}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--border)]/30">
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">卡密</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">套餐</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">会员权益</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">套餐权限快照</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">发放与兑换</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">兑换截止</th>
              <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {codes.length === 0 ? (
              <tr><td colSpan={7} className="py-8 text-center text-[var(--muted-foreground)]">{loadingCards ? "正在读取卡密…" : stockOnly ? "暂无可发送库存。请先选套餐生成激活卡。" : cardFilter === "all" ? "暂无卡密" : "该状态下暂无卡密"}</td></tr>
            ) : codes.map(c => {
              const expired = Boolean(c.expires_at && Date.parse(c.expires_at) <= Date.now());
              const recipient = canViewMembers ? users.find(user => user.id === (c.is_used ? c.used_by : c.assigned_to)) : undefined;
              const recipientLabel = recipient?.name || recipient?.displayName || recipient?.username;
              const statusText = c.is_used ? "已兑换" : c.assigned_to
                ? (expired ? "已发放 · 已过期" : "已发放 · 待兑换")
                : expired ? "库存已过期" : "库存未绑定";
              const statusClass = expired && !c.is_used ? "bg-amber-500/10 text-amber-800"
                : c.is_used ? "bg-gray-500/10 text-[var(--secondary-foreground)]"
                : c.assigned_to ? "bg-blue-500/10 text-blue-700" : "bg-emerald-500/10 text-emerald-700";
              const eventTime = c.is_used ? c.used_at : c.assigned_at;
              return (
              <tr key={c.id} data-testid={`cami-row-${c.id}`} className="border-b border-[var(--border)]/50 hover:bg-[var(--border)]/10">
                <td className="py-2 px-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs tracking-wider text-[var(--foreground)]">{canManagePackages && c.available_for_copy && revealedStockCodes[c.id] ? revealedStockCodes[c.id] : maskCamiCode(c.code)}</span>
                    {canManagePackages && c.available_for_copy ? <>
                      <button type="button" onClick={() => void requestStockCode(c.id, false)} disabled={revealingStockId === c.id} className="shrink-0 rounded px-1 text-[10px] font-bold text-[var(--muted-foreground)] hover:bg-[var(--border)]/50">{revealedStockCodes[c.id] ? "隐藏" : "显示"}</button>
                      <button
                        onClick={() => void requestStockCode(c.id, true)}
                        disabled={revealingStockId === c.id}
                        className="shrink-0 p-1 rounded hover:bg-[var(--border)]/50 transition-colors"
                        title="复制库存卡密"
                      >
                        {copiedId === c.id ? (
                          <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                        ) : (
                          <svg className="w-3.5 h-3.5 text-[var(--muted-foreground)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                        )}
                      </button>
                    </> : null}
                  </div>
                </td>
                <td className="py-2 px-3 text-[var(--secondary-foreground)]"><p>{c.plan_name || '-'}</p>{c.profile_key ? <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">模板 v{c.profile_version}</p> : c.card_kind !== "recharge" && <p className="mt-1 text-[10px] text-amber-500">历史卡</p>}</td>
                <td className="py-2 px-3 text-xs">
                  {c.card_kind !== "recharge" && c.duration_days === 0 && <span className="font-medium text-[var(--foreground)]">长期会员</span>}
                  {c.card_kind !== "recharge" && c.duration_days > 0 && <span className="font-medium text-[var(--foreground)]">{c.duration_days} 天会员</span>}
                  {(c.credits > 0 || c.cash_balance > 0) && <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">{Number(c.credits || 0)} 积分 · ¥{Number(c.cash_balance || 0).toFixed(2)}</p>}
                </td>
                <td className="py-2 px-3 text-xs">
                  {c.card_kind === "recharge" ? "各等级通用 · 仅钱包到账" : c.profile_key
                    ? <details><summary className="cursor-pointer">{c.feature_navigation_keys?.length || 0} 项业务 · {c.allowed_categories?.length || 0} 个智能体分类</summary>
                      {c.allowed_category_names?.length ? <p className="mt-1 break-words text-[var(--muted-foreground)]">{c.allowed_category_names.join("、")}</p> : null}
                    </details>
                    : c.allowed_categories_status === 'legacy-unresolved'
                    ? <span className="text-amber-500">历史权限（待重新配置）</span>
                    : Array.isArray(c.allowed_categories) && c.allowed_categories.length > 0
                      ? c.allowed_category_names?.join('、') || "历史分类"
                      : <span className="text-[var(--muted-foreground)]">不追加智能体权限</span>}
                </td>
                <td className="py-2 px-3">
                  <span className={"rounded px-2 py-0.5 text-xs " + statusClass}>{statusText}</span>
                  {recipientLabel && <p className="mt-1 text-xs text-[var(--secondary-foreground)]">{recipientLabel}</p>}
                  {eventTime && <time dateTime={eventTime} className="mt-1 block whitespace-nowrap text-[11px] tabular-nums text-[var(--muted-foreground)]">{formatAdminDate(eventTime)}</time>}
                </td>
                <td className="py-2 px-3 text-xs tabular-nums text-[var(--muted-foreground)]">
                  {c.expires_at ? <time dateTime={c.expires_at} className="whitespace-nowrap">{formatAdminDate(c.expires_at)}</time> : "长期可兑换"}
                </td>
                <td className="py-2 px-3">
                  {!c.is_used && (
                    <div className="flex flex-wrap items-center gap-2">
                      {canRedeemSelf && c.available_for_copy && (c.card_kind === "recharge" || c.profile_key) && (
                        <button type="button" className="whitespace-nowrap text-xs font-semibold text-blue-600 hover:underline"
                          onClick={() => setSelfCard({ id: c.id, name: c.plan_name, recharge: c.card_kind === "recharge",
                            credits: c.credits, cash: c.cash_balance })}>兑给自己</button>
                      )}
                      {canSendCard(c) && <button onClick={() => { if (!canManagePackages) { onRequestUnlock?.(); return; } setAssigningCard(c); setAssignmentUserId(focusUserId && assignableUsers.some((user) => user.id === focusUserId) ? focusUserId : ""); setAssignmentPassword(""); setAssignmentConfirmed(false); setAssignmentError(""); setAssignmentContext(null); }} className="text-xs font-semibold text-emerald-600 hover:text-emerald-500">发送激活卡</button>}
                      {canManagePackages && c.available_for_copy && <button type="button" onClick={() => void copyStock(c.batch_id)} disabled={copyingStock} className="text-xs text-blue-500 hover:text-blue-400">复制批次</button>}
                      {canManagePackages && !c.assigned_to && <button type="button" onClick={() => void handleDeleteBatch(c.batch_id)} className="text-xs text-red-500 hover:text-red-400">删除批次库存</button>}
                    </div>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {total > 20 && (
        <div className="flex items-center justify-center gap-3 mt-4">
          <button onClick={() => loadCodes(page - 1)} disabled={page <= 1} className="text-xs px-3 py-1.5 bg-[var(--border)]/30 rounded-lg disabled:opacity-50">上一页</button>
          <span className="text-xs text-[var(--muted-foreground)]">{page} / {Math.ceil(total / 20)}</span>
          <button onClick={() => loadCodes(page + 1)} disabled={page >= Math.ceil(total / 20)} className="text-xs px-3 py-1.5 bg-[var(--border)]/30 rounded-lg disabled:opacity-50">下一页</button>
        </div>
      )}

      {canManagePackages && canViewMembers && assigningCard && (
        <div data-testid="cami-assignment-dialog" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-5" role="dialog" aria-modal="true" aria-label="发送会员激活卡">
          <div className="max-h-[calc(100vh-48px)] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-emerald-600">会员激活路径 · 兑换后生效</p>
                <h3 className="mt-1 text-xl font-black text-[var(--foreground)]">发送会员激活卡</h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">系统把激活卡绑定到学员账号并推送站内通知；学员无需复制或聊天，在个人中心一键兑换后才会开通会员。</p>
              </div>
              <button
                type="button"
                disabled={assignmentBusy}
                onClick={() => { setAssigningCard(null); setAssignmentUserId(""); setAssignmentPassword(""); setAssignmentConfirmed(false); setAssignmentContext(null); setAssignmentError(""); }}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[var(--border)] text-lg text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
                aria-label="关闭发送激活卡"
              >×</button>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-3 rounded-2xl border border-violet-500/20 bg-violet-500/7 p-3.5 text-sm">
              <div><p className="text-xs text-[var(--muted-foreground)]">激活套餐</p><p className="mt-1 font-black text-[var(--foreground)]">{assigningCard.plan_name || "会员套餐"}</p></div>
              <div><p className="text-xs text-[var(--muted-foreground)]">会员期限</p><p className="mt-1 font-black text-[var(--foreground)]">{assigningCard.duration_days === 0 ? "长期正式会员" : `${assigningCard.duration_days} 天`}</p></div>
              <div><p className="text-xs text-[var(--muted-foreground)]">兑换到账</p><p className="mt-1 font-black text-[var(--foreground)]">{Number(assigningCard.credits || 0).toLocaleString()} 积分 · ¥{Number(assigningCard.cash_balance || 0).toFixed(2)}</p></div>
              <div><p className="text-xs text-[var(--muted-foreground)]">权限快照</p><p className="mt-1 font-black text-[var(--foreground)]">{Array.isArray(assigningCard.feature_navigation_keys) ? assigningCard.feature_navigation_keys.length : 0} 项业务 · {Array.isArray(assigningCard.allowed_categories) ? assigningCard.allowed_categories.length : 0} 个智能体分类</p></div>
               <p className="col-span-4 break-all text-[11px] text-[var(--muted-foreground)]">激活凭证：<span className="font-mono font-semibold tracking-wider text-[var(--foreground)]">{maskCamiCode(assigningCard.code)}</span> · 绑定后学员只能一键激活，明文不会发送或进入其剪贴板{assigningCard.profile_key ? ` · 模板 ${assigningCard.profile_key} v${assigningCard.profile_version}` : " · 历史卡"}</p>
            </div>

            <label className="mt-4 block text-sm font-semibold text-[var(--foreground)]">选择学员
              <select
                value={assignmentUserId}
                onChange={(event) => { setAssignmentUserId(event.target.value); setAssignmentPassword(""); setAssignmentConfirmed(false); setAssignmentError(""); }}
                className={`${inputCls} mt-2`}
              >
                <option value="">请选择真实学员</option>
                {assignableUsers.map((user) => <option key={user.id} value={user.id}>{user.name || user.displayName || user.phone || user.email} · {user.memberStatus === "active" ? "已激活" : "未激活"}</option>)}
              </select>
            </label>

            {assignmentContextLoading && <div className="mt-4 rounded-xl border border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">正在核对学员状态、体验包、线下收款和待兑换卡……</div>}
            {assignmentContext && !assignmentContextLoading && (
              <div data-testid="cami-assignment-member-context" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--background)]/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-black text-[var(--foreground)]">{assignmentContext.member.display_name || assignmentContext.member.username || assignmentContext.member.phone || assignmentContext.member.email || "当前学员"}</p>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">注册于 {assignmentContext.member.created_at ? new Date(assignmentContext.member.created_at).toLocaleString() : "时间未知"}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${assignmentContext.member.member_status === "active" ? "bg-emerald-500/12 text-emerald-600" : assignmentContext.member.member_status === "trial" ? "bg-blue-500/12 text-blue-600" : "bg-amber-500/12 text-amber-600"}`}>
                    {assignmentContext.member.member_status === "active" ? "正式会员" : assignmentContext.member.member_status === "trial" ? "试用会员" : "尚未激活"}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-3 text-xs">
                  <div data-testid="cami-trial-delivery-state" className="rounded-xl border border-[var(--border)] p-3">
                    <p className="font-bold text-[var(--foreground)]">体验包</p>
                    <p className="mt-1 leading-relaxed text-[var(--muted-foreground)]">
                      {assignmentContext.member.member_status === "active"
                        ? "已正式激活，不再重复推送体验包"
                        : assignmentContext.packageState.trialDelivered
                          ? `已推送${assignmentContext.packageState.trialAssignment?.package_name ? `“${assignmentContext.packageState.trialAssignment.package_name}”` : "体验包"}${assignmentContext.packageState.trialAssignment?.member_expires_at ? `，有效至 ${new Date(assignmentContext.packageState.trialAssignment.member_expires_at).toLocaleString()}` : ""}`
                          : "尚未推送体验包"}
                    </p>
                    {assignmentContext.member.member_status !== "active" && !assignmentContext.packageState.trialDelivered && assignmentContext.packageState.invitation?.id && (
                      <button type="button" onClick={() => window.location.assign(`/admin?tab=invitations&member=${encodeURIComponent(assignmentContext.member.id)}`)} className="mt-2 font-bold text-blue-600 hover:underline">去邀请关系派发体验包</button>
                    )}
                  </div>
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="font-bold text-[var(--foreground)]">线下付款</p>
                    <p className="mt-1 leading-relaxed text-[var(--muted-foreground)]">
                      {assignmentContext.packageState.confirmedOfflinePayment
                        ? `已确认 ¥${Number(assignmentContext.packageState.confirmedOfflinePayment.amount || 0).toFixed(2)}${assignmentContext.packageState.confirmedOfflinePayment.paid_at ? ` · ${new Date(assignmentContext.packageState.confirmedOfflinePayment.paid_at).toLocaleString()}` : ""}`
                        : "未找到已确认的会员学费补录；赠送激活卡也可继续，但请在确认项中说明依据"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="font-bold text-[var(--foreground)]">当前套餐</p>
                    <p className="mt-1 leading-relaxed text-[var(--muted-foreground)]">{assignmentContext.packageState.current?.package_name || "暂无套餐记录"}{assignmentContext.packageState.current?.created_at ? ` · ${new Date(assignmentContext.packageState.current.created_at).toLocaleString()}` : ""}</p>
                  </div>
                  <div className={`rounded-xl border p-3 ${assignmentContext.packageState.pendingCards.length > 0 ? "border-rose-500/30 bg-rose-500/8" : "border-[var(--border)]"}`}>
                    <p className="font-bold text-[var(--foreground)]">待兑换激活卡</p>
                    <p className={`mt-1 leading-relaxed ${assignmentContext.packageState.pendingCards.length > 0 ? "text-rose-600" : "text-[var(--muted-foreground)]"}`}>
                      {assignmentContext.packageState.pendingCards.length > 0
                        ? `已有 ${assignmentContext.packageState.pendingCards.length} 张待兑换：${assignmentContext.packageState.pendingCards.map((card) => card.plan_name || card.id).join("、")}；请先处理原卡`
                        : "无待兑换卡，可继续发送"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-3 rounded-xl border border-blue-500/20 bg-blue-500/8 p-3 text-xs leading-relaxed text-blue-700">学员兑换激活卡后，会员状态、访问权限和赠送额度一并生效。相关邀请奖励按该条记录的发放规则处理。</div>

            <label className="mt-3 block text-sm font-semibold text-[var(--foreground)]">管理员操作密码
              <input
                data-testid="cami-assignment-admin-password"
                type="password"
                autoComplete="current-password"
                value={assignmentPassword}
                onChange={(event) => { setAssignmentPassword(event.target.value); setAssignmentError(""); }}
                className={`${inputCls} mt-2`}
                placeholder="输入当前管理员密码，5 分钟内本次操作有效"
              />
            </label>
            <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/8 p-3 text-xs leading-relaxed text-amber-800">
              <input data-testid="cami-assignment-confirmed" type="checkbox" checked={assignmentConfirmed} onChange={(event) => { setAssignmentConfirmed(event.target.checked); setAssignmentError(""); }} className="mt-0.5 h-4 w-4" />
              <span>我已核对学员、套餐、付款或赠送依据，确认此卡只发给当前学员；发送后需由学员本人兑换。</span>
            </label>
            {assignmentError && <p role="alert" className="mt-3 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600">{assignmentError}</p>}
            <div className="mt-4 flex justify-end gap-3">
              <button type="button" disabled={assignmentBusy} onClick={() => { setAssigningCard(null); setAssignmentUserId(""); setAssignmentPassword(""); setAssignmentConfirmed(false); setAssignmentContext(null); setAssignmentError(""); }} className={btnGhost}>取消</button>
              <button
                data-testid="cami-assignment-submit"
                type="button"
                disabled={assignmentBusy || assignmentContextLoading || !assignmentUserId || !assignmentContext || !assignmentPassword || !assignmentConfirmed || assignmentContext.packageState.pendingCards.length > 0}
                onClick={() => void handleAssignCard()}
                className={`${btnPrimary} disabled:cursor-not-allowed disabled:opacity-50`}
              >{assignmentBusy ? "密码复核并推送中..." : "验证密码并发送激活卡"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
