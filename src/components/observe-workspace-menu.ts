import type { MarketplaceNavigationEntry } from "@/lib/marketplace-navigation-version";

type MenuSnapshot = { entries: MarketplaceNavigationEntry[]; revision: number; userId?: string };
type Subscription = {
  surface: "square" | "rail";
  credential: () => string | null;
  publish: (menu: MenuSnapshot | null) => void;
  initial?: boolean;
  reset?: () => void;
  watch?: (read: () => void) => () => void;
};

function usableEntry(entry: MarketplaceNavigationEntry) {
  return entry && typeof entry.key === "string" && typeof entry.label === "string" &&
    typeof entry.featureKey === "string" && typeof entry.enabled === "boolean" &&
    typeof entry.route === "string" && entry.route.startsWith("/") && !/^\/[\\/]/.test(entry.route);
}

// Publishing has no app provider. Its server-filtered rail must never share
// credentials or responses with the square's permission-scoped projection.
export function observeWorkspaceMenu({ surface, credential, publish, reset, watch, initial = true }: Subscription) {
  let pending: AbortController | undefined;
  let disposed = false;
  let tag = "";
  let identity: string | null | undefined;
  const readCredential = () => {
    try { return credential(); } catch { return null; }
  };
  const refresh = async () => {
    if (disposed) return;
    const token = readCredential();
    if (identity !== token) {
      pending?.abort();
      pending = undefined;
      if (identity !== undefined) reset?.();
      tag = "";
      identity = token;
    }
    if (!token) { publish(null); return; }
    if (pending) return;
    const owner = new AbortController();
    pending = owner;
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(15_000)]);
    let menu: MenuSnapshot | null = null;
    let transient = false;
    try {
      const path = surface === "rail" ? "/api/marketplace-navigation?surface=rail" : "/api/marketplace-navigation";
      const response = await fetch(path, { cache: "no-store", headers: {
        Authorization: "Bearer " + token, ...(tag ? { "If-None-Match": tag } : {}),
      }, signal });
      if (disposed || owner.signal.aborted) return;
      if (response.status === 304 && tag && readCredential() === token) {
        pending = undefined;
        return;
      }
      transient = response.status >= 500 || response.status === 408 || response.status === 429;
      const data = response.ok && await response.json();
      if (Number.isSafeInteger(data?.revision) && Array.isArray(data.entries) && data.entries.every(usableEntry) &&
          (surface !== "rail" || (typeof data.userId === "string" && data.userId))) {
        if (disposed || owner.signal.aborted) return;
        menu = data;
        tag = response.headers?.get("etag") ?? "";
      }
    } catch (error) {
      transient = signal.aborted || error instanceof TypeError;
    }
    if (disposed || owner.signal.aborted) return;
    pending = undefined;
    if (readCredential() !== token) { void refresh(); return; }
    // Retain an already verified menu only through network errors in this session.
    if (tag && transient) return;
    if (signal.aborted || !menu) tag = "";
    publish(signal.aborted ? null : menu);
  };
  const sync = (event: StorageEvent) => {
    if (event.key === "auth_token" || !event.key) void refresh();
  };
  if (initial) void refresh();
  const stopWatching = watch?.(() => {
    pending?.abort();
    pending = undefined;
    void refresh();
  });
  if (!watch) window.addEventListener("focus", refresh);
  if (surface === "rail") window.addEventListener("storage", sync);
  return () => {
    disposed = true;
    pending?.abort();
    stopWatching?.();
    window.removeEventListener("focus", refresh);
    if (surface === "rail") window.removeEventListener("storage", sync);
  };
}
