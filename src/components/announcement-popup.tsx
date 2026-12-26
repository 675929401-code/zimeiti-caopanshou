"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { dismissReminder, dismissedReminders } from "@/lib/dismissed-reminders";
import { useDeferToolNotifications } from "@/hooks/use-defer-tool-notifications";
import {
  AlertTriangle,
  Bell,
  Check,
  ExternalLink,
  Info,
  Megaphone,
  ShieldAlert,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AnnouncementArticle, focusPushNotificationTitle, PushNotificationHeader, PushNotificationReminder } from "@/components/push-notification-card";
import { useApp } from "@/contexts/app-context";
import { MARKETPLACE_POPUP_NAME, type AnnouncementEventType, type AnnouncementRecord } from "@/lib/announcement-domain";
import {
  normalizeAnnouncementDisplayLedger,
  recordAnnouncementImpression,
  type AnnouncementDisplayLedger,
} from "@/lib/announcement-client-policy";
import {
  APP_DIALOG_CLAIMED_EVENT,
  APP_DIALOG_PRIORITY,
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
  resetLoginNotificationSession,
  tryShowLoginNotification,
} from "@/lib/client-dialog-queue";

const INBOX_ENDPOINT = "/api/announcements/inbox";
const POLL_INTERVAL_MS = 15_000;
const BROADCAST_CHANNEL = "announcement-inbox-v1";
const DISPLAY_LEDGER_KEY = "announcement_display_ledger_v1";
const DELIVERY_SESSION_KEY = "announcement_delivery_session_v1";

interface AnnouncementInboxItem extends AnnouncementRecord {
  revision?: number;
  pushRevision?: number;
  read_at?: string | null;
  readAt?: string | null;
  is_read?: boolean;
  isRead?: boolean;
  receipt?: {
    revision?: number;
    push_revision?: number;
    pushRevision?: number;
    read_at?: string | null;
    readAt?: string | null;
  } | null;
  delivery?: {
    revision?: number;
    push_revision?: number;
    pushRevision?: number;
    read_at?: string | null;
    readAt?: string | null;
  } | null;
}

type InboxChannelMessage = {
  type: "read" | "refresh";
  userId?: string;
  announcementId?: string;
  revision?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractInboxItems(payload: unknown): AnnouncementInboxItem[] {
  if (!isRecord(payload)) return [];
  const candidate = Array.isArray(payload.announcements)
    ? payload.announcements
    : Array.isArray(payload.items)
      ? payload.items
      : Array.isArray(payload.inbox)
        ? payload.inbox
        : [];
  return candidate.filter(isRecord) as unknown as AnnouncementInboxItem[];
}

function pushRevisionOf(announcement: AnnouncementInboxItem): number {
  const candidates = [
    announcement.revision,
    announcement.push_revision,
    announcement.pushRevision,
    announcement.receipt?.revision,
    announcement.receipt?.push_revision,
    announcement.receipt?.pushRevision,
    announcement.delivery?.revision,
    announcement.delivery?.push_revision,
    announcement.delivery?.pushRevision,
  ];
  const revision = candidates.find((value) => typeof value === "number" && Number.isFinite(value));
  return typeof revision === "number" ? Math.max(0, Math.trunc(revision)) : 1;
}

function readAtOf(announcement: AnnouncementInboxItem): string | null {
  if (announcement.is_read || announcement.isRead) return announcement.updated_at || announcement.created_at;
  const readAt = announcement.read_at
    || announcement.readAt
    || announcement.receipt?.read_at
    || announcement.receipt?.readAt
    || announcement.delivery?.read_at
    || announcement.delivery?.readAt;
  return typeof readAt === "string" && readAt ? readAt : null;
}

function isRead(announcement: AnnouncementInboxItem): boolean {
  return Boolean(readAtOf(announcement));
}

function deliveryKey(announcement: AnnouncementInboxItem): string {
  return `${announcement.id}:${pushRevisionOf(announcement)}`;
}

function latestMarketplaceNotice(items: AnnouncementInboxItem[]): AnnouncementInboxItem | null {
  let latest: AnnouncementInboxItem | null = null;
  let latestTime = -Infinity;
  for (const item of items) {
    if (!item.require_ack) continue;
    const time = Date.parse(item.last_pushed_at || item.created_at) || 0;
    if (time <= latestTime) continue;
    latest = item;
    latestTime = time;
  }
  return latest;
}

function fingerprintToken(token: string): string {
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
    if (!isRecord(parsed) || parsed.sessionIdentity !== sessionIdentity || !Array.isArray(parsed.knownDeliveryKeys)) {
      return { initialized: false, knownDeliveryKeys: new Set<string>() };
    }
    return {
      initialized: true,
      knownDeliveryKeys: new Set(parsed.knownDeliveryKeys.filter((value): value is string => typeof value === "string")),
    };
  } catch {
    return { initialized: false, knownDeliveryKeys: new Set<string>() };
  }
}

function writeDeliverySession(sessionIdentity: string, knownDeliveryKeys: Set<string>) {
  try {
    sessionStorage.setItem(DELIVERY_SESSION_KEY, JSON.stringify({
      sessionIdentity,
      knownDeliveryKeys: [...knownDeliveryKeys].slice(-500),
    }));
  } catch {
    // The server receipt remains authoritative when session storage is unavailable.
  }
}

function readDisplayLedger(identity: string): AnnouncementDisplayLedger {
  try {
    const parsed = JSON.parse(localStorage.getItem(DISPLAY_LEDGER_KEY) || "{}") as unknown;
    if (!isRecord(parsed) || parsed.identity !== identity) return {};
    return normalizeAnnouncementDisplayLedger(parsed.records);
  } catch {
    return {};
  }
}

function writeDisplayLedger(identity: string, ledger: AnnouncementDisplayLedger) {
  try {
    const entries = Object.entries(ledger).slice(-500);
    localStorage.setItem(DISPLAY_LEDGER_KEY, JSON.stringify({ identity, records: Object.fromEntries(entries) }));
  } catch {
    // The server read receipt remains authoritative; local policy storage only
    // prevents repeated automatic interruptions in this browser.
  }
}

function announcementEventKey(
  announcement: AnnouncementInboxItem,
  event: AnnouncementEventType,
): string {
  return `announcement:${announcement.id}:r${pushRevisionOf(announcement)}:${event}:v1`;
}

function recordAnalytics(
  announcement: AnnouncementInboxItem,
  event: AnnouncementEventType,
  token: string,
) {
  if (!token) return;
  const revision = pushRevisionOf(announcement);
  const send = () => fetch("/api/announcements/events", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id: announcement.id, event, pushRevision: revision, eventKey: announcementEventKey(announcement, event) }),
    keepalive: true,
  });
  void (async () => {
    // The database deduplicates by account, revision and event, including lost replies.
    for (const delay of [0, 800, 2500]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const response = await send().catch(() => null);
      if (response?.ok) return;
      if (response && response.status < 500 && response.status !== 429) break;
    }
    console.warn(`[announcement-events] ${event} receipt unavailable`);
  })();
}

function formatDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? `今天 ${date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`
    : date.toLocaleDateString("zh-CN", { year: "numeric", month: "short", day: "numeric" });
}

async function responseMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json() as unknown;
    if (isRecord(body) && typeof body.error === "string" && body.error) return body.error;
  } catch {
    // Use the stable fallback when the response is not JSON.
  }
  return fallback;
}

const priorityUi = {
  normal: {
    label: "系统公告",
    icon: Info,
  },
  important: {
    label: "重要公告",
    icon: AlertTriangle,
  },
  urgent: {
    label: "紧急公告",
    icon: ShieldAlert,
  },
} as const;

export function AnnouncementBell({ onClick, unread }: { onClick: () => void; unread: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-transparent transition-colors hover:border-[var(--border)] hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      aria-label={`平台通知${unread > 0 ? `，${unread}条未读` : ""}`}
      title="平台通知"
    >
      <Bell className="h-4 w-4 text-[var(--muted-foreground)]" />
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}

export function AnnouncementPopup() {
  const router = useRouter();
  const pathname = usePathname();
  const deferReminder = useDeferToolNotifications(pathname);
  const hideCornerReminder = deferReminder || pathname === "/announcements" || pathname === "/profile";
  const { state } = useApp();
  const userId = state.auth.user?.id ? String(state.auth.user.id) : "";
  const token = state.auth.token || "";
  const isAuthenticated = Boolean(state.auth.isAuthenticated && userId && token);
  const sessionIdentity = isAuthenticated ? `${userId}:${fingerprintToken(token)}` : "";

  const [announcements, setAnnouncements] = useState<AnnouncementInboxItem[]>([]);
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState<string | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);
  const [loginPresentation, setLoginPresentation] = useState(false);
  const [onlineToastKey, setOnlineToastKey] = useState<string | null>(null);
  const [dialogQueueRevision, refreshDialogQueueState] = useState(0);
  const [loading, setLoading] = useState(false);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [toastQueueRevision, refreshToastQueueState] = useState(0);

  const announcementsRef = useRef<AnnouncementInboxItem[]>([]);
  const readerOpenRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  const readerDeliveryRef = useRef<string | null>(null);
  const onlineToastKeyRef = useRef<string | null>(null);
  const dismissedRemindersRef = useRef(new Set<string>());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const requestSequenceRef = useRef(0);
  const confirmedReadsRef = useRef(new Map<string, string>());
  const cursorRef = useRef("");
  const initializedRef = useRef(false);
  const knownDeliveryKeysRef = useRef(new Set<string>());
  const openedDetailsRef = useRef(new Set<string>());
  const automaticImpressionsRef = useRef(new Set<string>());
  const previousSessionIdentityRef = useRef("");

  useEffect(() => { announcementsRef.current = announcements; }, [announcements]);
  useEffect(() => { readerOpenRef.current = readerOpen; }, [readerOpen]);
  useEffect(() => { onlineToastKeyRef.current = onlineToastKey; }, [onlineToastKey]);

  const recordAutomaticDisplay = useCallback((announcement: AnnouncementInboxItem) => {
    if (!sessionIdentity) return;
    const key = deliveryKey(announcement);
    if (automaticImpressionsRef.current.has(key)) return;
    automaticImpressionsRef.current.add(key);
    const next = recordAnnouncementImpression(announcement, readDisplayLedger(sessionIdentity));
    writeDisplayLedger(sessionIdentity, next);
    recordAnalytics(announcement, "impression", token);
  }, [sessionIdentity, token]);

  const queueToast = useCallback((announcement: AnnouncementInboxItem | null) => {
    const key = announcement ? deliveryKey(announcement) : null;
    onlineToastKeyRef.current = key;
    setOnlineToastKey(key);
    if (announcement) {
      claimAppToast(
        "announcement",
        announcement.priority === "urgent"
          ? APP_TOAST_PRIORITY.announcementUrgent
          : APP_TOAST_PRIORITY.announcement,
      );
    } else {
      releaseAppToast("announcement");
    }
  }, []);

  const nextReminder = useCallback((items: AnnouncementInboxItem[]) => items.find((item) => (
    !isRead(item) && !dismissedRemindersRef.current.has(deliveryKey(item))
  )) || null, []);

  const closeReader = useCallback((recordClose = true) => {
    const available = announcementsRef.current;
    const selected = available.find((item) => deliveryKey(item) === readerDeliveryRef.current && !isRead(item));
    if (recordClose && selected) {
      recordAnalytics(selected, "close", token);
      dismissReminder("announcement", userId, dismissedRemindersRef.current, deliveryKey(selected));
    }
    const pending = available.find((item) => deliveryKey(item) === onlineToastKeyRef.current && !isRead(item));
    readerDeliveryRef.current = null;
    readerOpenRef.current = false;
    setReaderOpen(false);
    setActionError("");
    releaseAppDialog("announcement");
    queueToast(pending || (selected && !dismissedRemindersRef.current.has(deliveryKey(selected)) ? selected : nextReminder(available)));
  }, [nextReminder, queueToast, token, userId]);

  const openReader = useCallback((
    announcementId?: string | null,
    options: { automatic?: boolean } = {},
  ) => {
    const selected = announcementsRef.current.find((announcement) => (
      announcement.id === (announcementId || selectedIdRef.current)
    ));
    const priority = selected?.priority === "urgent"
      ? APP_DIALOG_PRIORITY.announcementUrgent
      : APP_DIALOG_PRIORITY.announcement;
    if (!claimAppDialog("announcement", priority)) return false;
    setActionError("");
    if (announcementId) {
      selectedIdRef.current = announcementId;
      setSelectedAnnouncementId(announcementId);
    }
    readerDeliveryRef.current = selected ? deliveryKey(selected) : null;
    readerOpenRef.current = true;
    setLoginPresentation(Boolean(options.automatic));
    setReaderOpen(true);
    queueToast(null);
    return true;
  }, [queueToast]);

  const showLoginNotice = useCallback((items: AnnouncementInboxItem[]) => {
    if (sessionIdentity !== previousSessionIdentityRef.current) return false;
    if (pathname !== "/" || state.view !== "marketplace" || sessionStorage.getItem("entered_app") !== "1") return false;
    const candidate = latestMarketplaceNotice(items);
    if (candidate && dismissedRemindersRef.current.has(deliveryKey(candidate))) return false;
    return Boolean(candidate && !isRead(candidate) && !readerOpenRef.current && tryShowLoginNotification(
      sessionIdentity,
      deliveryKey(candidate),
      () => openReader(candidate.id, { automatic: true }),
    ));
  }, [openReader, pathname, sessionIdentity, state.view]);

  useEffect(() => {
    if (isAuthenticated) showLoginNotice(announcementsRef.current);
  }, [announcements, dialogQueueRevision, isAuthenticated, readerOpen, showLoginNotice]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const onEnterMainSite = () => showLoginNotice(announcementsRef.current);
    window.addEventListener("main-site-entered", onEnterMainSite);
    return () => window.removeEventListener("main-site-entered", onEnterMainSite);
  }, [isAuthenticated, showLoginNotice]);

  useEffect(() => { selectedIdRef.current = selectedAnnouncementId; }, [selectedAnnouncementId]);

  const authHeaders = useMemo(
    (): Record<string, string> => token ? { Authorization: `Bearer ${token}` } : {},
    [token],
  );

  const applyReadLocally = useCallback((announcementId: string, revision: number, readAt: string) => {
    confirmedReadsRef.current.set(`${announcementId}:${revision}`, readAt);
    const next = announcementsRef.current.map((announcement) => (
      announcement.id === announcementId && pushRevisionOf(announcement) === revision
        ? { ...announcement, read_at: readAt, readAt, is_read: true, isRead: true }
        : announcement
    ));
    announcementsRef.current = next;
    setAnnouncements(next);
  }, []);

  const fetchInbox = useCallback(async (allowAutoOpen = true) => {
    if (!isAuthenticated) return;
    const requestSequence = ++requestSequenceRef.current;
    setLoading((current) => current || announcementsRef.current.length === 0);

    try {
      const endpoint = cursorRef.current
        ? `${INBOX_ENDPOINT}?cursor=${encodeURIComponent(cursorRef.current)}`
        : INBOX_ENDPOINT;
      const response = await fetch(endpoint, {
        headers: authHeaders,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await responseMessage(response, "公告收件箱暂时不可用"));
      const payload = await response.json() as unknown;
      if (requestSequence !== requestSequenceRef.current) return;
      setLoadError("");
      if (isRecord(payload) && typeof payload.cursor === "string") cursorRef.current = payload.cursor;
      if (isRecord(payload) && payload.unchanged === true) return;

      const items = extractInboxItems(payload).map((item) => {
        const confirmedAt = confirmedReadsRef.current.get(deliveryKey(item));
        return confirmedAt && !isRead(item) ? { ...item, readAt: confirmedAt, isRead: true } : item;
      });
      const backlogLoad = !initializedRef.current;
      const newlyPushed = backlogLoad
        ? null
        : items.find((announcement) => (
          !isRead(announcement)
          && !knownDeliveryKeysRef.current.has(deliveryKey(announcement))
          && !dismissedRemindersRef.current.has(deliveryKey(announcement))
        )) || null;
      initializedRef.current = true;
      knownDeliveryKeysRef.current = new Set(items.map(deliveryKey));
      writeDeliverySession(sessionIdentity, knownDeliveryKeysRef.current);
      announcementsRef.current = items;
      setAnnouncements(items);

      const selectedStillExists = selectedIdRef.current
        && items.some((announcement) => announcement.id === selectedIdRef.current);
      if (!selectedStillExists && (!readerOpenRef.current || !selectedIdRef.current)) {
        const preferred = items.find((announcement) => !isRead(announcement)) || items[0] || null;
        selectedIdRef.current = preferred?.id || null;
        setSelectedAnnouncementId(preferred?.id || null);
      }

      if (readerOpenRef.current && readerDeliveryRef.current
        && !items.some((item) => deliveryKey(item) === readerDeliveryRef.current)) {
        closeReader(false);
      }
      if (allowAutoOpen && newlyPushed) {
        queueToast(newlyPushed);
      } else if (allowAutoOpen && !readerOpenRef.current
        && !items.some((item) => deliveryKey(item) === onlineToastKeyRef.current && !isRead(item))) {
        queueToast(nextReminder(items));
      }
    } catch (error) {
      console.warn("[announcement-inbox] fetch failed:", error);
      if (requestSequence === requestSequenceRef.current) {
        setLoadError(error instanceof Error ? error.message : "公告收件箱暂时不可用");
      }
    } finally {
      if (requestSequence === requestSequenceRef.current) setLoading(false);
    }
  }, [authHeaders, closeReader, isAuthenticated, nextReminder, queueToast, sessionIdentity]);

  useEffect(() => {
    requestSequenceRef.current += 1;
    const previousSessionIdentity = previousSessionIdentityRef.current;
    if (!sessionIdentity && previousSessionIdentity) {
      try { sessionStorage.removeItem(DELIVERY_SESSION_KEY); } catch { /* no-op */ }
      resetLoginNotificationSession();
    }
    previousSessionIdentityRef.current = sessionIdentity;
    setActionError("");
    setLoadError("");
    setAnnouncements([]);
    announcementsRef.current = [];
    setSelectedAnnouncementId(null);
    selectedIdRef.current = null;
    readerDeliveryRef.current = null;
    setReaderOpen(false);
    readerOpenRef.current = false;
    releaseAppDialog("announcement");
    queueToast(null);
    const deliverySession = sessionIdentity
      ? readDeliverySession(sessionIdentity)
      : { initialized: false, knownDeliveryKeys: new Set<string>() };
    initializedRef.current = deliverySession.initialized;
    knownDeliveryKeysRef.current = deliverySession.knownDeliveryKeys;
    automaticImpressionsRef.current = new Set();
    openedDetailsRef.current.clear();
    dismissedRemindersRef.current = dismissedReminders("announcement", userId);
    confirmedReadsRef.current.clear();
    cursorRef.current = "";
    setReadingId(null);
  }, [queueToast, sessionIdentity, userId]);

  useEffect(() => {
    if (!isAuthenticated) return;

    void fetchInbox(true);
    const poll = () => {
      if (document.visibilityState === "visible") void fetchInbox(true);
    };
    const onFocus = () => void fetchInbox(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void fetchInbox(true);
    };
    const onRefresh = () => void fetchInbox(true);
    const onOpen = () => {
      const current = announcementsRef.current;
      const preferred = current.find((announcement) => !isRead(announcement)) || current[0] || null;
      if (preferred) {
        selectedIdRef.current = preferred.id;
        setSelectedAnnouncementId(preferred.id);
      }
      openReader(preferred?.id || null);
      void fetchInbox(false);
    };

    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("refresh-announcements", onRefresh);
    window.addEventListener("open-announcements", onOpen);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("refresh-announcements", onRefresh);
      window.removeEventListener("open-announcements", onOpen);
    };
  }, [fetchInbox, isAuthenticated, openReader]);

  useEffect(() => {
    const onClaimed = (event: Event) => {
      refreshDialogQueueState((revision) => revision + 1);
      const owner = (event as CustomEvent<{ owner?: string }>).detail?.owner;
      if (owner === "announcement" || !readerOpenRef.current) return;
      readerDeliveryRef.current = null;
      readerOpenRef.current = false;
      setReaderOpen(false);
      queueToast(nextReminder(announcementsRef.current));
    };
    const onReleased = () => refreshDialogQueueState((revision) => revision + 1);
    window.addEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
    window.addEventListener(APP_DIALOG_RELEASED_EVENT, onReleased);
    return () => {
      window.removeEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
      window.removeEventListener(APP_DIALOG_RELEASED_EVENT, onReleased);
      releaseAppDialog("announcement");
    };
  }, [nextReminder, queueToast]);

  useEffect(() => {
    const onToastClaimed = () => refreshToastQueueState((revision) => revision + 1);
    const onToastReleased = () => {
      refreshToastQueueState((revision) => revision + 1);
      const pending = announcementsRef.current.find((announcement) => (
        onlineToastKeyRef.current === deliveryKey(announcement) && !isRead(announcement)
      ));
      if (pending) {
        claimAppToast(
          "announcement",
          pending.priority === "urgent"
            ? APP_TOAST_PRIORITY.announcementUrgent
            : APP_TOAST_PRIORITY.announcement,
        );
      }
    };
    window.addEventListener(APP_TOAST_CLAIMED_EVENT, onToastClaimed);
    window.addEventListener(APP_TOAST_RELEASED_EVENT, onToastReleased);
    return () => {
      window.removeEventListener(APP_TOAST_CLAIMED_EVENT, onToastClaimed);
      window.removeEventListener(APP_TOAST_RELEASED_EVENT, onToastReleased);
      releaseAppToast("announcement");
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(BROADCAST_CHANNEL);
    channelRef.current = channel;
    channel.onmessage = (event: MessageEvent<InboxChannelMessage>) => {
      const message = event.data;
      if (!message || message.userId !== userId) return;
      if (message.type === "read" && message.announcementId && typeof message.revision === "number") {
        applyReadLocally(message.announcementId, message.revision, new Date().toISOString());
      } else if (message.type === "refresh") {
        void fetchInbox(true);
      }
    };
    return () => {
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [applyReadLocally, fetchInbox, isAuthenticated, userId]);

  const unreadCount = useMemo(
    () => announcements.filter((announcement) => !isRead(announcement)).length,
    [announcements],
  );

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("announcement-unread", { detail: unreadCount }));
  }, [unreadCount]);

  useEffect(() => {
    const reportUnread = () => {
      window.dispatchEvent(new CustomEvent("announcement-unread", { detail: unreadCount }));
    };
    window.addEventListener("request-announcement-unread", reportUnread);
    return () => window.removeEventListener("request-announcement-unread", reportUnread);
  }, [unreadCount]);

  const selectedAnnouncement = announcements.find((announcement) => announcement.id === selectedAnnouncementId)
    || (!readerOpen ? announcements.find((announcement) => !isRead(announcement)) || announcements[0] : null)
    || null;
  const selectedUi = selectedAnnouncement ? priorityUi[selectedAnnouncement.priority] : priorityUi.normal;
  const SelectedIcon = selectedUi.icon;
  const onlineToastAnnouncement = announcements.find((announcement) => (
    onlineToastKey === deliveryKey(announcement) && !isRead(announcement)
  )) || null;

  useEffect(() => {
    if (readerOpen && loginPresentation && selectedAnnouncement && isRead(selectedAnnouncement)) closeReader(false);
  }, [closeReader, loginPresentation, readerOpen, selectedAnnouncement]);

  useEffect(() => {
    const trackVisibleSurface = () => {
      if (document.visibilityState !== "visible" || !sessionIdentity) return;
      if (readerOpen && selectedAnnouncement && currentAppDialogOwner() === "announcement") {
        if (loginPresentation) recordAutomaticDisplay(selectedAnnouncement);
        const key = deliveryKey(selectedAnnouncement);
        if (openedDetailsRef.current.has(key)) return;
        openedDetailsRef.current.add(key);
        recordAnalytics(selectedAnnouncement, "detail_open", token);
      } else if (!readerOpen && !hideCornerReminder && onlineToastAnnouncement
        && !currentAppDialogOwner() && currentAppToastOwner() === "announcement") {
        recordAutomaticDisplay(onlineToastAnnouncement);
      }
    };
    trackVisibleSurface();
    document.addEventListener("visibilitychange", trackVisibleSurface);
    return () => document.removeEventListener("visibilitychange", trackVisibleSurface);
  }, [dialogQueueRevision, loginPresentation, hideCornerReminder, onlineToastAnnouncement, readerOpen,
    recordAutomaticDisplay, selectedAnnouncement, sessionIdentity, toastQueueRevision, token]);

  const markRead = useCallback(async (announcement: AnnouncementInboxItem) => {
    const revision = pushRevisionOf(announcement);
    const response = await fetch(`/api/announcements/${encodeURIComponent(announcement.id)}/read`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ revision }),
    });
    const receipt = await response.json().catch(() => null) as {
      success?: unknown;
      announcementId?: unknown;
      revision?: unknown;
      readAt?: unknown;
      status?: unknown;
      error?: unknown;
    } | null;
    const readAt = typeof receipt?.readAt === "string" && Number.isFinite(Date.parse(receipt.readAt))
      ? receipt.readAt
      : "";
    if (!response.ok
      || receipt?.success !== true
      || receipt.announcementId !== announcement.id
      || receipt.revision !== revision
      || receipt.status !== "read"
      || !readAt) {
      throw new Error(typeof receipt?.error === "string" && receipt.error ? receipt.error : "已阅读状态保存失败");
    }
    if (previousSessionIdentityRef.current !== sessionIdentity) return;
    applyReadLocally(announcement.id, revision, readAt);
    recordAnalytics(announcement, "read", token);
    channelRef.current?.postMessage({
      type: "read",
      userId,
      announcementId: announcement.id,
      revision,
    } satisfies InboxChannelMessage);
  }, [applyReadLocally, authHeaders, sessionIdentity, token, userId]);

  const markSelectedRead = async () => {
    if (!selectedAnnouncement || isRead(selectedAnnouncement)) return;
    const delivery = deliveryKey(selectedAnnouncement);
    if (readingId === delivery) return;
    setActionError("");
    setReadingId(delivery);
    try {
      await markRead(selectedAnnouncement);
      if (previousSessionIdentityRef.current === sessionIdentity && readerDeliveryRef.current === delivery) closeReader(false);
    } catch (error) {
      if (previousSessionIdentityRef.current === sessionIdentity && readerDeliveryRef.current === delivery) {
        setActionError(error instanceof Error ? error.message : "已阅读状态保存失败");
        void fetchInbox(false);
      }
    } finally {
      if (previousSessionIdentityRef.current === sessionIdentity) {
        setReadingId((current) => current === delivery ? null : current);
      }
    }
  };

  const openLinkedContent = () => {
    if (!selectedAnnouncement?.link_url) return;
    recordAnalytics(selectedAnnouncement, "click", token);
    closeReader(false);
    if (selectedAnnouncement.link_url.startsWith("/")) router.push(selectedAnnouncement.link_url);
    else window.open(selectedAnnouncement.link_url, "_blank", "noopener,noreferrer");
  };

  if (!isAuthenticated) return null;

  return (
    <>
      {!hideCornerReminder && onlineToastAnnouncement && !readerOpen && !currentAppDialogOwner() && currentAppToastOwner() === "announcement" && (
        <PushNotificationReminder
          testId="announcement-online-toast"
          surface="announcement-toast"
          label={priorityUi[onlineToastAnnouncement.priority].label}
          icon={priorityUi[onlineToastAnnouncement.priority].icon}
          tone={onlineToastAnnouncement.priority}
          title={onlineToastAnnouncement.title}
          description={onlineToastAnnouncement.summary || onlineToastAnnouncement.content}
          onOpen={() => openReader(onlineToastAnnouncement.id)}
          onDismiss={() => {
            dismissReminder("announcement", userId, dismissedRemindersRef.current, deliveryKey(onlineToastAnnouncement));
            recordAnalytics(onlineToastAnnouncement, "close", token);
            queueToast(null);
          }}
        />
      )}
      <Dialog open={readerOpen} onOpenChange={(open) => { if (!open) closeReader(); }}>
      <DialogContent
        data-testid="announcement-reader"
        data-platform-popup="announcement-reader"
        data-tone={selectedAnnouncement?.priority || "normal"}
        showCloseButton={false}
        onOpenAutoFocus={focusPushNotificationTitle}
        onPointerDownOutside={(event) => event.preventDefault()}
        className="push-notification-surface push-notification-reader"
      >
        <PushNotificationHeader
          label={loginPresentation ? MARKETPLACE_POPUP_NAME : "系统公告"}
          unreadCount={unreadCount}
          icon={SelectedIcon}
          tone={selectedAnnouncement?.priority}
          closeLabel="暂时关闭公告"
          onClose={() => closeReader()}
        />

        <div data-testid="announcement-reader-content" className="notice-reader-body announcement-reader-body min-h-0 overflow-y-auto overscroll-contain" role="region" aria-label="公告正文" tabIndex={0}>
          {loadError && (
            <div role="alert" data-testid="announcement-inbox-error" className="mb-5 flex items-center justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/8 px-4 py-3 text-sm text-rose-500">
              <span>{loadError}</span>
              <button type="button" onClick={() => void fetchInbox(false)} disabled={loading} className="shrink-0 rounded-lg border border-current/30 px-3 py-1.5 text-xs font-bold hover:bg-rose-500/10 disabled:opacity-50">{loading ? "重试中..." : "重新读取"}</button>
            </div>
          )}
          {loading && announcements.length === 0 && <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--muted-foreground)]"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />正在加载公告</div>}
          {!loading && !loadError && !selectedAnnouncement && <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-[var(--muted-foreground)]"><Megaphone className="h-10 w-10 opacity-45" />{selectedAnnouncementId ? "这条公告已不可查看" : "暂无公告"}</div>}
          {selectedAnnouncement && (
            <AnnouncementArticle
              announcement={selectedAnnouncement}
              timeLabel={selectedAnnouncement.last_pushed_at ? "推送于 " : "发布于 "}
              formatDate={formatDate}
              linkAction={selectedAnnouncement.link_url ? <button type="button" onClick={openLinkedContent} className="notice-text-link"><span>{selectedAnnouncement.link_text || "查看相关内容"}</span><ExternalLink size={14} aria-hidden="true" /></button> : null}
            />
          )}
        </div>

        <footer className="notice-reader-footer">
          {actionError && <p role="alert" className="notice-error">{actionError}</p>}
          {selectedAnnouncement && !isRead(selectedAnnouncement) ? (
            <button data-testid="announcement-mark-read" type="button" onClick={() => void markSelectedRead()} disabled={readingId === deliveryKey(selectedAnnouncement)} className="notice-button notice-button-primary notice-footer-action">{readingId === deliveryKey(selectedAnnouncement) ? "保存中..." : "已知晓"}</button>
          ) : selectedAnnouncement ? (
            <span className="notice-read-state notice-footer-action"><Check size={16} aria-hidden="true" />已知晓</span>
          ) : null}
        </footer>
      </DialogContent>
      </Dialog>
    </>
  );
}
