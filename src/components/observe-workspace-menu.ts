import type { MarketplaceNavigationEntry } from "@/lib/marketplace-navigation-version";

type MenuSnapshot = { entries: MarketplaceNavigationEntry[]; revision: number; userId?: string };
type Subscription = {
  surface: "square" | "rail";
  credential: () => string | null;
  publish: (menu: MenuSnapshot | null) => void;
  initial?: boolean;
  reset?: () => void;
};

function usableEntry(entry: MarketplaceNavigationEntry) {
  return entry && typeof entry.key === "string" && typeof entry.label === "string" &&
    typeof entry.featureKey === "string" && typeof entry.enabled === "boolean" &&
    typeof entry.route === "string" && entry.route.startsWith("/") && !/^\/[\\/]/.test(entry.route);
}

// Publishing has no app provider. Its server-filtered rail must never share
// credentials or responses with the square's permission-scoped projection.
export function observeWorkspaceMenu({ surface, credential, publish, reset, initial = true }: Subscription) {
  let pending: AbortController | undefined;
  let disposed = false;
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
      identity = token;
    }
    if (!token) { publish(null); return; }
    if (pending) return;
    const owner = new AbortController();
    pending = owner;
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(15_000)]);
    let menu: MenuSnapshot | null = null;
    try {
      const path = surface === "rail" ? "/api/marketplace-navigation?surface=rail" : "/api/marketplace-navigation";
      const response = await fetch(path, { cache: "no-store", headers: { Authorization: "Bearer " + token }, signal });
      const data = response.ok && await response.json();
      if (Number.isSafeInteger(data?.revision) && Array.isArray(data.entries) && data.entries.every(usableEntry) &&
          (surface !== "rail" || (typeof data.userId === "string" && data.userId))) {
        menu = data;
      }
    } catch {
      // A failed or timed-out read clears the projection and exposes the existing retry action.
    }
    if (disposed || owner.signal.aborted) return;
    pending = undefined;
    if (readCredential() !== token) { void refresh(); return; }
    publish(signal.aborted ? null : menu);
  };
  const sync = (event: StorageEvent) => {
    if (event.key === "auth_token" || !event.key) void refresh();
  };
  if (initial) void refresh();
  window.addEventListener("focus", refresh);
  if (surface === "rail") window.addEventListener("storage", sync);
  return () => {
    disposed = true;
    pending?.abort();
    window.removeEventListener("focus", refresh);
    if (surface === "rail") window.removeEventListener("storage", sync);
  };
}
