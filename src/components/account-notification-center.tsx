"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, Check, WalletCards } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { ACCOUNT_NOTICE_READ, ACCOUNT_NOTICE_CHANNEL, isRechargeNotice, rechargeTimeLabel } from "@/lib/recharge-notice-client";
import { dismissReminder, dismissedReminders } from "@/lib/dismissed-reminders";
import { useDeferToolNotifications } from "@/hooks/use-defer-tool-notifications";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { feedbackNoticeHref } from "@/lib/member-feedback";
import { invalidatePaymentWallet, onlineRechargeNoticeHref } from "@/lib/payment-wallet-client";
import { focusPushNotificationTitle, PushNotificationHeader, PushNotificationReminder, RechargeMessage } from "@/components/push-notification-card";
import { useApp } from "@/contexts/app-context";
import {
  APP_DIALOG_CLAIMED_EVENT,
  APP_DIALOG_RELEASED_EVENT,
  APP_TOAST_CLAIMED_EVENT,
  APP_TOAST_PRIORITY,
  APP_TOAST_RELEASED_EVENT,
  claimAppDialog,
  claimAppToast,
  currentAppDialogOwner,
  currentAppToastOwner,
  releaseAppDialog,
  releaseAppToast,
} from "@/lib/client-dialog-queue";

const POLL_INTERVAL_MS = 15_000;
const CHANNEL_NAME = ACCOUNT_NOTICE_CHANNEL;
const DELIVERY_SESSION_KEY = "account_notification_delivery_session_v1";
const RECENT_PAGE_SIZE = 50;
const BACKLOG_PAGE_SIZE = 100;
const MAX_BACKLOG_PAGES = 100;
const MAX_BACKLOG_SYNC_ROUNDS = 3;

type AccountNotification = {
  id: string;
  type: string;
  title: string;
  content: string;
  has_cami_code: boolean;
  cami_status?: "redeemed" | "expired" | "unavailable" | null;
  is_read: boolean;
  created_at: string;
  credited_at?: string | null;
  read_at: string | null;
  metadata?: Record<string, unknown>;
};

type AccountNotificationPage = {
  notifications: AccountNotification[];
  unreadCount: number;
  hasMore: boolean;
  nextCursor: string | null;
};

function sortNotifications(left: AccountNotification, right: AccountNotification) {
  const timeDifference = Date.parse(right.created_at) - Date.parse(left.created_at);
  return timeDifference || right.id.localeCompare(left.id);
}

function mergeNotifications(...groups: AccountNotification[][]) {
  const byId = new Map<string, AccountNotification>();
  for (const group of groups) {
    for (const notification of group) byId.set(notification.id, notification);
  }
  return [...byId.values()].sort(sortNotifications);
}

function fingerprintToken(token: string) {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function readDeliverySession(sessionIdentity: string) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(DELIVERY_SESSION_KEY) || "null") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { initialized: false, knownIds: new Set<string>() };
    const state = parsed as { sessionIdentity?: unknown; knownIds?: unknown };
    if (state.sessionIdentity !== sessionIdentity || !Array.isArray(state.knownIds)) {
      return { initialized: false, knownIds: new Set<string>() };
    }
    return {
      initialized: true,
      knownIds: new Set(state.knownIds.filter((value): value is string => typeof value === "string")),
    };
  } catch {
    return { initialized: false, knownIds: new Set<string>() };
  }
}

function writeDeliverySession(sessionIdentity: string, knownIds: Set<string>) {
  try {
    sessionStorage.setItem(DELIVERY_SESSION_KEY, JSON.stringify({
      sessionIdentity,
      knownIds: [...knownIds].slice(0, 500),
    }));
  } catch {
    // The server read state remains authoritative when session storage is unavailable.
  }
}

function formatBeijing(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

async function responseMessage(response: Response, fallback: string) {
  try {
    const payload = await response.json() as { error?: unknown };
    return typeof payload.error === "string" && payload.error ? payload.error : fallback;
  } catch {
    return fallback;
  }
}

export function AccountNotificationCenter() {
  const pathname = usePathname();
  const hideCornerReminder = useDeferToolNotifications(pathname) || pathname === "/profile";
  const router = useRouter();
  const { state } = useApp();
  const userId = state.auth.user?.id ? String(state.auth.user.id) : "";
  const token = state.auth.token || "";
  const authenticated = Boolean(state.auth.isAuthenticated && userId && token);
  const sessionIdentity = authenticated ? `${userId}:${fingerprintToken(token)}` : "";

  const [items, setItems] = useState<AccountNotification[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toastId, setToastId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const readPending = useRef<string | null>(null);
  const [cornerError, setCornerError] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(false);
  const [, refreshDialogQueueState] = useState(0);
  const [, refreshToastQueueState] = useState(0);

  const itemsRef = useRef<AccountNotification[]>([]);
  const dialogOpenRef = useRef(false);
  const initializedRef = useRef(false);
  const knownIdsRef = useRef(new Set<string>());
  const toastIdRef = useRef<string | null>(null);
  const dismissedRemindersRef = useRef(new Set<string>());
  const previousSessionIdentityRef = useRef("");
  const requestRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { dialogOpenRef.current = dialogOpen; }, [dialogOpen]);
  useEffect(() => { toastIdRef.current = toastId; }, [toastId]);

  const queueToast = useCallback((notificationId: string | null) => {
    toastIdRef.current = notificationId;
    setToastId(notificationId);
    if (notificationId) claimAppToast("account", APP_TOAST_PRIORITY.account);
    else releaseAppToast("account");
  }, []);

  const openDialog = useCallback((notificationId?: string | null) => {
    setError("");
    if (notificationId) setSelectedId(notificationId);
    if (!claimAppDialog("account")) return false;
    dialogOpenRef.current = true;
    setDialogOpen(true);
    queueToast(null);
    return true;
  }, [queueToast]);

  const closeDialog = useCallback(() => {
    const unread = itemsRef.current.find((item) => !item.is_read && !dismissedRemindersRef.current.has(item.id)) || null;
    dialogOpenRef.current = false;
    setDialogOpen(false);
    releaseAppDialog("account");
    const current = toastIdRef.current;
    queueToast(current && itemsRef.current.some((item) => item.id === current && !item.is_read)
      ? current
      : unread?.id || null);
  }, [queueToast]);

  const headers = useMemo<Record<string, string>>(
    () => token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>,
    [token],
  );

  const fetchPage = useCallback(async ({
    cursor = null,
    unreadOnly = false,
    limit,
    signal,
  }: {
    cursor?: string | null;
    unreadOnly?: boolean;
    limit: number;
    signal: AbortSignal;
  }): Promise<AccountNotificationPage> => {
    const search = new URLSearchParams({ limit: String(limit) });
    if (cursor) search.set("cursor", cursor);
    if (unreadOnly) search.set("unreadOnly", "true");
    const response = await fetch(`/api/notifications/user?${search.toString()}`, {
      headers,
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error(await responseMessage(response, "账号消息暂时无法读取"));
    const payload = await response.json() as Record<string, unknown>;
    const notifications = Array.isArray(payload.notifications)
      ? payload.notifications as AccountNotification[]
      : null;
    const unreadCount = Number(payload.unreadCount);
    const hasMore = payload.hasMore === true;
    const nextCursor = typeof payload.nextCursor === "string" && payload.nextCursor
      ? payload.nextCursor
      : null;
    if (!notifications
      || !Number.isSafeInteger(unreadCount)
      || unreadCount < 0
      || (hasMore && !nextCursor)) {
      throw new Error("账号消息分页响应无效");
    }
    return { notifications, unreadCount, hasMore, nextCursor };
  }, [headers]);

  const fetchAllUnread = useCallback(async (signal: AbortSignal) => {
    for (let round = 0; round < MAX_BACKLOG_SYNC_ROUNDS; round += 1) {
      const unreadById = new Map<string, AccountNotification>();
      const seenCursors = new Set<string>();
      let cursor: string | null = null;
      let observedUnreadCount = 0;
      let completed = false;
      for (let pageNumber = 0; pageNumber < MAX_BACKLOG_PAGES; pageNumber += 1) {
        const page = await fetchPage({ cursor, unreadOnly: true, limit: BACKLOG_PAGE_SIZE, signal });
        observedUnreadCount = page.unreadCount;
        for (const notification of page.notifications) {
          if (!notification.is_read) unreadById.set(notification.id, notification);
        }
        if (!page.hasMore) {
          completed = true;
          break;
        }
        if (!page.nextCursor || seenCursors.has(page.nextCursor)) {
          throw new Error("账号消息分页游标未前进");
        }
        seenCursors.add(page.nextCursor);
        cursor = page.nextCursor;
      }
      if (!completed) throw new Error("未读消息过多，请稍后重试");
      if (unreadById.size === observedUnreadCount) {
        return {
          notifications: [...unreadById.values()].sort(sortNotifications),
          unreadCount: observedUnreadCount,
        };
      }
    }
    throw new Error("账号消息正在更新，请稍后重试");
  }, [fetchPage]);

  const load = useCallback(async () => {
    if (!authenticated) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const sequence = ++requestRef.current;
    if (itemsRef.current.length === 0) setLoading(true);
    try {
      const recentPage = await fetchPage({ limit: RECENT_PAGE_SIZE, signal: controller.signal });
      if (sequence !== requestRef.current) return;
      setLoadError("");
      const recent = recentPage.notifications;
      const optimistic = mergeNotifications(
        itemsRef.current.filter((item) => !item.is_read),
        recent,
      );
      let unread = optimistic.filter((item) => !item.is_read);
      let authoritativeUnreadCount = recentPage.unreadCount;
      if (unread.length !== authoritativeUnreadCount) {
        const backlog = await fetchAllUnread(controller.signal);
        if (sequence !== requestRef.current) return;
        unread = backlog.notifications;
        authoritativeUnreadCount = backlog.unreadCount;
      }
      const next = mergeNotifications(
        recent.filter((item) => item.is_read),
        unread,
      );
      if (next.filter((item) => !item.is_read).length !== authoritativeUnreadCount) {
        throw new Error("未读消息数量校验失败，请重试");
      }
      const unreadItems = next.filter((item) => !item.is_read && !dismissedRemindersRef.current.has(item.id));
      const backlogLoad = !initializedRef.current;
      const newlyArrived = backlogLoad
        ? null
        : recent.find((item) => !item.is_read && !knownIdsRef.current.has(item.id) && !dismissedRemindersRef.current.has(item.id)) || null;

      const hasNewRecharge = next.some(item => !item.is_read && !knownIdsRef.current.has(item.id) && onlineRechargeNoticeHref(item));
      initializedRef.current = true;
      knownIdsRef.current = new Set(next.map((item) => item.id));
      writeDeliverySession(sessionIdentity, knownIdsRef.current);
      itemsRef.current = next;
      setItems(next);
      if (hasNewRecharge) invalidatePaymentWallet(token);
      if (newlyArrived) {
        queueToast(newlyArrived.id);
      } else if (!dialogOpenRef.current && unreadItems.length > 0 && (!toastIdRef.current || !unreadItems.some(item => item.id === toastIdRef.current))) {
        queueToast(unreadItems[0].id);
      } else if (unreadItems.length === 0) {
        queueToast(null);
      }
    } catch (loadFailure) {
      if (sequence === requestRef.current && !(loadFailure instanceof DOMException && loadFailure.name === "AbortError")) {
        setLoadError(loadFailure instanceof Error ? loadFailure.message : "账号消息暂时无法读取");
      }
    } finally {
      if (sequence === requestRef.current) {
        if (loadAbortRef.current === controller) loadAbortRef.current = null;
        setLoading(false);
      }
    }
  }, [authenticated, fetchAllUnread, fetchPage, queueToast, sessionIdentity, token]);

  useEffect(() => {
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    requestRef.current += 1;
    const previousSessionIdentity = previousSessionIdentityRef.current;
    if (!sessionIdentity && previousSessionIdentity) {
      try { sessionStorage.removeItem(DELIVERY_SESSION_KEY); } catch { /* no-op */ }
    }
    previousSessionIdentityRef.current = sessionIdentity;
    readPending.current = null;
    setSaving(false);
    setCornerError("");
    const deliverySession = sessionIdentity
      ? readDeliverySession(sessionIdentity)
      : { initialized: false, knownIds: new Set<string>() };
    initializedRef.current = deliverySession.initialized;
    knownIdsRef.current = deliverySession.knownIds;
    dismissedRemindersRef.current = dismissedReminders("account", userId);
    itemsRef.current = [];
    setItems([]);
    dialogOpenRef.current = false;
    setDialogOpen(false);
    releaseAppDialog("account");
    setSelectedId(null);
    queueToast(null);
    setError("");
    setLoadError("");
    setLoading(false);
  }, [queueToast, sessionIdentity, userId]);

  useEffect(() => {
    if (!authenticated) return;
    void load();
    const poll = () => { if (document.visibilityState === "visible") void load(); };
    const onFocus = () => void load();
    const onVisibility = () => { if (document.visibilityState === "visible") void load(); };
    const onOpen = () => {
      const preferred = itemsRef.current.find((item) => !item.is_read) || itemsRef.current[0] || null;
      openDialog(preferred?.id || null);
      void load();
    };
    const onRefresh = () => void load();
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("open-account-notifications", onOpen);
    window.addEventListener("refresh-account-notifications", onRefresh);
    window.addEventListener(ACCOUNT_NOTICE_READ, onRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("open-account-notifications", onOpen);
      window.removeEventListener("refresh-account-notifications", onRefresh);
      window.removeEventListener(ACCOUNT_NOTICE_READ, onRefresh);
    };
  }, [authenticated, load, openDialog]);

  useEffect(() => {
    const onClaimed = (event: Event) => {
      refreshDialogQueueState((revision) => revision + 1);
      const owner = (event as CustomEvent<{ owner?: string }>).detail?.owner;
      if (owner === "account" || !dialogOpenRef.current) return;
      dialogOpenRef.current = false;
      setDialogOpen(false);
      queueToast(itemsRef.current.find((item) => !item.is_read && !dismissedRemindersRef.current.has(item.id))?.id || null);
    };
    const onReleased = () => refreshDialogQueueState((revision) => revision + 1);
    window.addEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
    window.addEventListener(APP_DIALOG_RELEASED_EVENT, onReleased);
    return () => {
      window.removeEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
      window.removeEventListener(APP_DIALOG_RELEASED_EVENT, onReleased);
      releaseAppDialog("account");
    };
  }, [queueToast]);

  useEffect(() => {
    const onToastClaimed = () => refreshToastQueueState((revision) => revision + 1);
    const onToastReleased = () => {
      refreshToastQueueState((revision) => revision + 1);
      if (toastIdRef.current) {
        claimAppToast("account", APP_TOAST_PRIORITY.account);
      }
    };
    window.addEventListener(APP_TOAST_CLAIMED_EVENT, onToastClaimed);
    window.addEventListener(APP_TOAST_RELEASED_EVENT, onToastReleased);
    return () => {
      window.removeEventListener(APP_TOAST_CLAIMED_EVENT, onToastClaimed);
      window.removeEventListener(APP_TOAST_RELEASED_EVENT, onToastReleased);
      releaseAppToast("account");
    };
  }, []);

  useEffect(() => {
    if (!authenticated || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;
    channel.onmessage = () => window.dispatchEvent(new Event(ACCOUNT_NOTICE_READ));
    return () => {
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [authenticated, load]);

  const unreadCount = useMemo(() => items.filter((item) => !item.is_read).length, [items]);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("account-notification-unread", { detail: unreadCount }));
  }, [unreadCount]);
  useEffect(() => {
    const report = () => window.dispatchEvent(new CustomEvent("account-notification-unread", { detail: unreadCount }));
    window.addEventListener("request-account-notification-unread", report);
    return () => window.removeEventListener("request-account-notification-unread", report);
  }, [unreadCount]);

  const selected = items.find((item) => item.id === selectedId)
    || items.find((item) => !item.is_read)
    || items[0]
    || null;
  const toastItem = items.find((item) => item.id === toastId && !item.is_read) || null;

  const markRead = useCallback(async (notification: AccountNotification) => {
    if (notification.is_read) return true;
    if (readPending.current || saving || previousSessionIdentityRef.current !== sessionIdentity) return false;
    readPending.current = notification.id;
    const current = () => previousSessionIdentityRef.current === sessionIdentity && readPending.current === notification.id;
    setCornerError("");
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/notifications/user", {
        method: "PUT", keepalive: true, signal: AbortSignal.timeout(8000),
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: notification.id }),
      });
      const receipt = await response.json().catch(() => null) as {
        success?: unknown;
        status?: unknown;
        notificationId?: unknown;
        readAt?: unknown;
        error?: unknown;
      } | null;
      if (!current()) return false;
      const readAt = typeof receipt?.readAt === "string" && Number.isFinite(Date.parse(receipt.readAt))
        ? receipt.readAt
        : "";
      if (!response.ok
        || receipt?.success !== true
        || receipt.status !== "read"
        || receipt.notificationId !== notification.id
        || !readAt) {
        throw new Error(typeof receipt?.error === "string" && receipt.error ? receipt.error : "已读状态保存失败");
      }
      loadAbortRef.current?.abort();
      requestRef.current += 1;
      const next = itemsRef.current.map((item) => item.id === notification.id
        ? { ...item, is_read: true, read_at: readAt }
        : item);
      itemsRef.current = next;
      setItems(next);
      closeDialog();
      try { channelRef.current?.postMessage({ type: "read" }); } catch { /* The receipt is already saved. */ }
      window.dispatchEvent(new Event(ACCOUNT_NOTICE_READ));
      return true;
    } catch (markError) {
      if (!current()) return false;
      if (isRechargeNotice(notification)) {
        setCornerError(notification.id);
        setError("已读状态未保存，请重试。无需重复充值。");
      } else {
        setError(markError instanceof Error ? markError.message : "已读状态保存失败");
      }
      return false;
    } finally {
      if (current()) {
        readPending.current = null;
        setSaving(false);
      }
    }
  }, [closeDialog, headers, saving, sessionIdentity]);

  function dismissReader() {
    if (selected && !selected.is_read && isRechargeNotice(selected)) {
      void markRead(selected);
      return;
    }
    if (selected && !selected.is_read) dismissReminder("account", userId, dismissedRemindersRef.current, selected.id);
    closeDialog();
  }

  if (!authenticated) return null;

  return (
    <>
      {!hideCornerReminder && toastItem && !dialogOpen && !currentAppDialogOwner() && currentAppToastOwner() === "account" && (
        <PushNotificationReminder
          testId="account-notification-toast"
          surface="account-toast"
          label={toastItem.type.startsWith("wallet_") ? "资产到账" : "账号通知"}
          icon={toastItem.type.startsWith("wallet_") ? WalletCards : Bell}
          title={toastItem.title}
          description={toastItem.content}
          receipt={isRechargeNotice(toastItem) ? {
            saving, time: rechargeTimeLabel(toastItem.credited_at, toastItem.created_at),
            error: cornerError === toastItem.id ? "已读状态未保存，请重试。无需重复充值。" : "",
            onLater: () => {
              dismissReminder("account", userId, dismissedRemindersRef.current, toastItem.id);
              queueToast(null);
            },
          } : undefined}
          onOpen={() => openDialog(toastItem.id)}
          onDismiss={() => {
            if (isRechargeNotice(toastItem)) {
              void markRead(toastItem);
              return;
            }
            dismissReminder("account", userId, dismissedRemindersRef.current, toastItem.id);
            queueToast(null);
          }}
        />
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) dismissReader(); }}>
        <DialogContent data-testid="account-notification-dialog" data-platform-popup="account-reader" data-tone="normal" showCloseButton={false} onOpenAutoFocus={focusPushNotificationTitle} className="push-notification-surface push-notification-reader">
          <PushNotificationHeader label="账号消息" unreadCount={unreadCount} icon={Bell} closeLabel={selected && isRechargeNotice(selected) && !selected.is_read ? "已阅读并关闭" : "关闭账号消息"} onClose={dismissReader} />

          <div className="notice-reader-body min-h-0 overflow-y-auto overscroll-contain">
            {loadError && (
              <div role="alert" data-testid="account-notification-inbox-error" className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/8 px-4 py-3 text-sm text-rose-500">
                <span>{loadError}</span>
                <button type="button" onClick={() => void load()} disabled={loading} className="shrink-0 rounded-lg border border-current/30 px-3 py-1.5 text-xs font-bold hover:bg-rose-500/10 disabled:opacity-50">{loading ? "重试中..." : "重新读取"}</button>
              </div>
            )}
            {selected ? (
              <article className="notice-article">
                {isRechargeNotice(selected) ? (
                  <RechargeMessage title={selected.title} content={selected.content}
                    creditedAt={selected.credited_at} notifiedAt={selected.created_at} />
                ) : <>
                  <div className="notice-meta">
                    {selected.type.startsWith("wallet_") && <span className="notice-category">资产到账</span>}
                    <time dateTime={selected.created_at}>{formatBeijing(selected.created_at)}</time>
                  </div>
                  <h2 tabIndex={-1}>{selected.title}</h2>
                  <p className="notice-copy">{selected.content}</p>
                </>}
                {onlineRechargeNoticeHref(selected) && <button className="notice-button notice-button-accent" type="button" disabled={saving} onClick={async () => { if (await markRead(selected)) {closeDialog();router.push(onlineRechargeNoticeHref(selected)!);} }}>查看到账详情</button>}
                {feedbackNoticeHref(selected) && <button className="notice-button notice-button-accent" type="button" onClick={()=>{ void markRead(selected); closeDialog(); router.push(feedbackNoticeHref(selected)!); }}>查看反馈</button>}
                {selected.has_cami_code && selected.cami_status && (
                  <p className="mt-5 text-xs font-medium text-[var(--secondary-foreground)]">
                    {selected.cami_status === "redeemed" ? "已兑换" : selected.cami_status === "expired" ? "卡密已过期" : "凭证不可用"}
                  </p>
                )}
                {selected.has_cami_code && !selected.cami_status && (
                  <div className="mt-5 rounded-xl border border-amber-500/25 bg-amber-500/8 p-3">
                    <p className="font-mono text-sm font-bold tracking-[0.22em] text-amber-600">激活凭证：••••••••</p>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--secondary-foreground)]">凭证已安全绑定当前账号，明文不会显示、复制或进入剪贴板。前往个人中心一键激活后，套餐与权限才会正式生效。</p>
                    <button
                      data-testid="notification-cami-redeem-link"
                      type="button"
                      onClick={() => { closeDialog(); router.push("/profile?tab=notifications"); }}
                      className="mt-3 h-9 rounded-lg bg-amber-500 px-4 text-xs font-black text-white hover:bg-amber-600"
                    >去个人中心一键激活</button>
                  </div>
                )}
                {selected.is_read && <p className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-500"><Check className="h-4 w-4" />已阅读</p>}
              </article>
            ) : !loadError ? (
              <div className="notice-empty">暂无账号消息</div>
            ) : null}
            {error && <p role="alert" className="mt-3 text-xs font-semibold text-rose-500">{error}</p>}
          </div>

          <footer className="notice-reader-footer">
            {selected && isRechargeNotice(selected) && cornerError === selected.id ?
              <button type="button" className="notice-button notice-button-quiet" disabled={saving} onClick={() => {
                dismissReminder("account", userId, dismissedRemindersRef.current, selected.id);
                closeDialog();
              }}>稍后处理</button> : (
            <button type="button" disabled={saving} onClick={async () => {
              if (selected && isRechargeNotice(selected) && !selected.is_read && !await markRead(selected)) return;
              closeDialog(); router.push("/profile?tab=notifications");
            }} className="notice-button notice-button-quiet notice-footer-action">消息中心</button>)}
            {selected && !selected.is_read && <button type="button" onClick={() => void markRead(selected)} disabled={saving} className="notice-button notice-button-primary">{saving ? "保存中..." : isRechargeNotice(selected) ? (cornerError === selected.id ? "重试保存已读" : "已阅读") : "已知晓"}</button>}
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}
