"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { workbenchUserStorageKey } from "@/lib/workbench-user-storage";

const changed = "workbench-id-list-changed";

function parseIds(raw: string | null): string[] {
  try {
    const ids: unknown = raw && JSON.parse(raw);
    return Array.isArray(ids) ? [...new Set(ids.filter((v): v is string => typeof v === "string" && !!v))] : [];
  } catch {
    return [];
  }
}

// Persist opaque IDs only. Each view still intersects them with its own permitted catalog.
export function useLocalIdList(scope: string, userId: string) {
  const key = userId ? workbenchUserStorageKey(scope, userId) : "";
  const subscribe = useCallback((notify: () => void) => {
    if (!key) return () => {};
    const sync = (e: StorageEvent) => { if (!e.key || e.key === key) notify(); };
    const refresh = (e: Event) => { if ((e as CustomEvent).detail === key) notify(); };
    window.addEventListener("storage", sync);
    window.addEventListener(changed, refresh);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(changed, refresh);
    };
  }, [key]);
  const raw = useSyncExternalStore(subscribe, () => {
    try { return key ? localStorage.getItem(key) : null; } catch { return null; }
  }, () => null);
  const ids = useMemo(() => parseIds(raw), [raw]);
  const update = useCallback((modify: (current: string[]) => string[]) => {
    if (!key) return false;
    try {
      const before = localStorage.getItem(key);
      const next = JSON.stringify(modify(parseIds(before)));
      if (before !== next) {
        localStorage.setItem(key, next);
        window.dispatchEvent(new CustomEvent(changed, { detail: key }));
      }
      return true;
    } catch { return false; }
  }, [key]);
  return { ids, update };
}
