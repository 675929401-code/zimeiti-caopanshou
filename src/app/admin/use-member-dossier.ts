"use client";

import { useEffect, useState } from "react";

type Revenue = { count: number; totalSelling: number };
type Billing = {
  summary: {
    totalCreditsConsumed: number; totalCashConsumed: number;
    creditBalance: number | null; cashBalance: number | null;
    totalCreditsRecharged: number; totalCreditsBenefits: number;
    totalCashRecharged: number; totalCashBenefits: number;
  };
  revenueSummary: Record<string, Revenue>;
  revenueRecords: Array<{ id: string; modelId: string; recordType: string; costPrice: number; sellingPrice: number; createdAt: string }>;
  paymentOrders: Array<{ id: string; type: string; status: string; amount: number; creditsAmount?: number; createdAt: string;
    tradeOrderId?: string; paymentProvider?: string; paidAt?: string }>;
  videoTasks: Array<{ id: string; modelId: string; status: string; createdAt: string; durationSeconds?: number;
    aspectRatio?: string; priceCharged: number }>;
  dailyStats: Array<{ date: string; creditsConsumed: number; creditsRecharged: number; cashConsumed: number;
    cashRecharged: number; videoCount: number }>;
};
type Login = {
  logs: Array<{ id: string; created_at: string; ip_address: string; user_agent: string; status: string; fail_reason?: string }>;
  summary: { total: number; success: number; failed: number; today: number };
};
type Lifecycle = {
  events: Array<{ id: string; kind: string; title: string; detail: string; occurredAt: string; status: string }>;
  summary: { memberStatus: string; invitationCount: number; receivedRewardCount: number; cardCount: number; offlinePaymentCount: number };
};

function readBilling(body: { success?: boolean; data?: Billing }) {
  const data = body?.success && body.data;
  if (!data || !data.summary || !Number.isFinite(data.summary.totalCreditsConsumed) ||
      !Number.isFinite(data.summary.totalCashConsumed) || !data.revenueSummary ||
      ![data.revenueRecords, data.paymentOrders, data.videoTasks, data.dailyStats].every(Array.isArray)) return null;
  return data;
}
function readLogin(body: Login) {
  return Array.isArray(body?.logs) && body.summary &&
    [body.summary.total, body.summary.success, body.summary.failed, body.summary.today].every(Number.isSafeInteger) ? body : null;
}
function readLifecycle(body: Lifecycle) {
  return Array.isArray(body?.events) && typeof body.summary?.memberStatus === "string" ? body : null;
}
function readConversations(body: { total: number }) {
  return Number.isSafeInteger(body?.total) && body.total >= 0 ? body.total : null;
}

// One request per section. A retry replaces only that read. Never reuse another
// member's data while waiting for an effect or a slow response body to finish.
function useSection<T, U>(token: string, path: string | null, decode: (body: U) => T | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; attempt: number; token: string; value: T | null }>();
  useEffect(() => {
    if (!path || !token) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    async function load(url: string) {
      let value: T | null = null;
      try {
        const response = await fetch(url, { cache: "no-store", headers: { Authorization: "Bearer " + token }, signal });
        if (response.ok) value = decode(await response.json());
      } catch {
        // A failed read stays unavailable. Only a successful read can report zero.
      }
      if (!controller.signal.aborted) setResult({ path: url, attempt, token, value: signal.aborted ? null : value });
    }
    void load(path);
    return () => controller.abort();
  }, [path, token, attempt, decode]);
  const current = result?.path === path && result.token === token && result.attempt === attempt ? result : undefined;
  return {
    data: current?.value ?? null,
    loading: !!path && !current,
    failed: current?.value === null,
    retry: () => setAttempt(n => n + 1),
  };
}

export type DossierAccess = {
  token: string;
  canViewBilling: boolean;
  canViewMemberSecurity: boolean;
  canViewMemberContent: boolean;
};

export function useMemberDossier(id: string, { token, canViewBilling, canViewMemberSecurity, canViewMemberContent }: DossierAccess) {
  const user = encodeURIComponent(id);
  const billing = useSection(token, canViewBilling ? "/api/admin/user-transactions?userId=" + user : null, readBilling);
  const lifecycle = useSection(token, canViewBilling ? "/api/admin/users/lifecycle?userId=" + user : null, readLifecycle);
  const login = useSection(token, canViewMemberSecurity ? "/api/admin/login-logs?userId=" + user + "&pageSize=50" : null, readLogin);
  const chats = useSection(token, canViewMemberContent ? "/api/admin/user-chats?user_id=" + user + "&pageSize=1" : null, readConversations);
  return { billing, lifecycle, login, chats };
}
