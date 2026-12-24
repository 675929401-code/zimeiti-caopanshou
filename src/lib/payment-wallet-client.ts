const signalKey = "wallet-settlement-refresh.v1";
const checkoutReloadKey = "payment-checkout-on-reload.v1";
const recentCheckoutPrefix = "payment-recent-checkout.v1";
const recentCheckoutMaxAge = 35 * 60_000;

export type PaymentWallet = { userId: string; credits: number; cashBalance: number };
export type RechargeCheckoutType = "credits" | "cash";

export function rememberRechargeCheckout(token: string, type: RechargeCheckoutType, orderId: string): boolean {
  const userId = currentUserId(token);
  if (!userId || !/^[A-Za-z0-9_-]{1,160}$/u.test(orderId)) return false;
  try {
    sessionStorage.setItem(`${recentCheckoutPrefix}:${userId}:${type}`, JSON.stringify({ orderId, time: Date.now() }));
  } catch { /* The current dialog can still show the original order. */ }
  return true;
}

export function readRecentRechargeCheckout(token: string, type: RechargeCheckoutType): string | null {
  const userId = currentUserId(token);
  if (!userId) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(`${recentCheckoutPrefix}:${userId}:${type}`) || "null");
    const age = Date.now() - saved?.time;
    if (typeof saved?.orderId === "string" && /^[A-Za-z0-9_-]{1,160}$/u.test(saved.orderId) && Number.isFinite(saved.time)
      && age >= 0 && age < recentCheckoutMaxAge) return saved.orderId;
  } catch { /* An invalid local reference does not affect the payment ledger. */ }
  return null;
}

// Keep an open checkout watching its order even when payment or delivery is slow.
export function paymentPollDelay(startedAt: number) {
  return Date.now() - startedAt < 10 * 60_000 ? 5_000 : 30_000;
}

// Retain only the order reference when a tab leaves an open cashier. The
// authenticated result page reads both payment and wallet state from the server.
export function watchCheckoutReload(orderId: string) {
  const token = localStorage.getItem("auth_token") || "";
  const userId = currentUserId(token);
  const page = location.pathname + location.search;
  const remember = (event: PageTransitionEvent) => {
    if (event.persisted || !userId || currentUserId(token) !== userId) return;
    try {
      sessionStorage.setItem(checkoutReloadKey, JSON.stringify({ userId, orderId, page, time: Date.now() }));
    } catch { /* Storage can be disabled. The order remains in the member's records. */ }
  };
  window.addEventListener("pagehide", remember);
  return () => window.removeEventListener("pagehide", remember);
}

export function consumeReloadedCheckout(userId: string): string | null {
  try {
    const raw = sessionStorage.getItem(checkoutReloadKey);
    if (!raw) return null;
    sessionStorage.removeItem(checkoutReloadKey);
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const saved = JSON.parse(raw);
    if (navigation?.type === "reload" && saved?.userId === userId
      && saved.page === location.pathname + location.search
      && typeof saved.orderId === "string" && /^[A-Za-z0-9_-]{1,160}$/u.test(saved.orderId)
      && Number.isFinite(saved.time) && Date.now() - saved.time >= 0 && Date.now() - saved.time < 30 * 60_000) return saved.orderId;
  } catch { /* A missing browser record never changes settlement. */ }
  return null;
}

function currentUserId(token: string): string | null {
  if (!token || localStorage.getItem("auth_token") !== token) return null;
  try { return JSON.parse(localStorage.getItem("auth_user") || "null")?.id || null; }
  catch { return null; }
}

let walletRevision = 0;
let pending: { token: string; userId: string; revision: number; request: Promise<PaymentWallet | null> } | undefined;
const handledWalletStorageEvents = new WeakSet<StorageEvent>();

export function readPaymentWallet(token: string): Promise<PaymentWallet | null> {
  const userId = currentUserId(token);
  if (!userId) return Promise.resolve(null);
  const revision = walletRevision;
  if (pending?.token === token && pending.userId === userId && pending.revision === revision) return pending.request;
  const request = (async () => {
    const response = await fetch(`/api/credits?user_id=${encodeURIComponent(userId)}&include_transactions=0`, {
      cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (revision !== walletRevision || currentUserId(token) !== userId || !Number.isFinite(data.credits) || !Number.isFinite(data.cashBalance)) return null;
    return { userId, credits: data.credits as number, cashBalance: data.cashBalance as number };
  })().catch(() => null).finally(() => { if (pending?.request === request) pending = undefined; });
  pending = { token, userId, revision, request };
  return request;
}

// Only an invalidation crosses tabs. Each tab reads the authenticated user's own wallet.
export function invalidatePaymentWallet(token: string) {
  const userId = currentUserId(token);
  if (!userId) return;
  walletRevision++;
  window.dispatchEvent(new CustomEvent(signalKey, { detail: userId }));
  try { localStorage.setItem(signalKey, JSON.stringify([userId, Date.now(), Math.random()])); } catch { /* Same-tab refresh remains available. */ }
}

export function notifyPaymentCredited(token: string, membership = false) {
  if (!currentUserId(token)) return;
  invalidatePaymentWallet(token);
  if (membership) window.dispatchEvent(new Event("member-permissions:refresh"));
  window.dispatchEvent(new Event("refresh-account-notifications"));
}

export function onlineRechargeNoticeHref(notice: { type: string; metadata?: Record<string, unknown> }): string | null {
  const orderId = notice.metadata?.trade_order_id;
  return notice.type === "wallet_recharge" && notice.metadata?.source === "online_recharge"
    && typeof orderId === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(orderId)
    ? `/payment/result?order=${encodeURIComponent(orderId)}` : null;
}

export function subscribePaymentWallet(callback: (userId: string) => void) {
  const local = (e: Event) => { const id = (e as CustomEvent).detail; if (typeof id === "string") callback(id); };
  const storage = (e: StorageEvent) => {
    if (e.key !== signalKey || !e.newValue) return;
    try {
      const [id] = JSON.parse(e.newValue);
      const token = localStorage.getItem("auth_token") || "";
      if (typeof id !== "string" || currentUserId(token) !== id) return;
      if (!handledWalletStorageEvents.has(e)) {
        handledWalletStorageEvents.add(e);
        walletRevision++;
      }
      callback(id);
    } catch { /* Ignore invalid notifications. */ }
  };
  window.addEventListener(signalKey, local);
  window.addEventListener("storage", storage);
  return () => { window.removeEventListener(signalKey, local); window.removeEventListener("storage", storage); };
}
