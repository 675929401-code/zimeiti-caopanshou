"use client";

import { useEffect, useMemo, useState } from "react";
import { SHORTCUT_LAYOUT_UPDATE, hasValidShortcutDestination } from "@/lib/shortcut-layout";
import { featurePermissionForPath } from "@/lib/member-permissions";
import { supportsMemberFeaturePreview } from "@/lib/marketplace-navigation";

export function repairMojibake(value: string) {
  if (!value || !/[ÃÂÄÅÆÇÈÉÒÓÔÕÖØÙÚÛÜÝÞßà-ÿ]|[æåçèéä]|[\u0080-\u009f]/.test(value)) return value;
  try {
    const bytes = new Uint8Array(Array.from(value, (char) => char.charCodeAt(0) & 0xff));
    const repaired = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return repaired.includes("�") ? value : repaired;
  } catch {
    return value;
  }
}

export interface ShortcutItem {
  id: string;
  title: string;
  icon_svg: string;
  icon_color: string;
  link_type: string;
  link_value: string;
}

export function shortcutLinks(visibleShortcuts: ShortcutItem[]) {
  return visibleShortcuts.filter(i => i.link_type !== "action" && i.link_value !== "/" && i.title !== "应用广场")
      .map(i => ({ key: "shortcut-" + i.id, label: repairMojibake(i.title), route: i.link_value, external: i.link_type === "external" }));
}

// Reuse display metadata only within one verified menu lifetime. Reapply the
// current feature filter below, including when the permission revision changes.
const recentShortcuts = new WeakMap<object, ShortcutItem[]>();

export function useApplicationShortcuts(grantedFeatureKeys: ReadonlySet<string>, ready: boolean, scope?: object) {
  const [response, setResponse] = useState<{ scope?: object; items: ShortcutItem[] }>();
  const shortcuts = response && response.scope === scope ? response.items : scope ? recentShortcuts.get(scope) ?? null : null;
  const [shortcutFailed, setShortcutFailed] = useState(false);
  const [retryShortcuts, setRetryShortcuts] = useState(0);

  const visibleShortcuts = useMemo(() => {
    if (!shortcuts || !ready) return [];
    return shortcuts.filter((item) => {
      if (!hasValidShortcutDestination(item.link_type, item.link_value)) return false;
      if (item.link_type !== "action") {
        try {
          const path = decodeURIComponent(new URL(item.link_value, location.origin).pathname);
          if (/^\/(?:admin|api)(?:\/|$)/i.test(path) || /管理后台|管理员后台/.test(item.title)) return false;
        } catch { return false; }
      }
      const isMarketplace = item.link_value === "marketplace" || repairMojibake(item.title) === "应用广场";
      const required = isMarketplace
        ? "marketplace"
        : featurePermissionForPath(item.link_value.startsWith("/") ? item.link_value : "/navigation");
      return required
        ? isMarketplace || grantedFeatureKeys.has(required) || supportsMemberFeaturePreview(required)
        : grantedFeatureKeys.has("marketplace");
    });
  }, [grantedFeatureKeys, ready, shortcuts]);

  useEffect(() => {
    let request: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async (retried = false) => {
      clearTimeout(retry);
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch("/api/shortcuts", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!Array.isArray(data?.shortcuts)) throw Error();
        if (request !== controller) return;
        if (scope) recentShortcuts.set(scope, data.shortcuts);
        setResponse({ scope, items: data.shortcuts });
        setShortcutFailed(false);
      } catch {
        if (request !== controller) return;
        if (!retried) retry = setTimeout(() => void refresh(true), 1500);
        else setShortcutFailed(true);
      } finally {
        clearTimeout(timeout);
      }
    };
    const reload = () => { void refresh(); };
    const onStorage = (event: StorageEvent) => { if (event.key === SHORTCUT_LAYOUT_UPDATE) reload(); };
    reload();
    window.addEventListener(SHORTCUT_LAYOUT_UPDATE, reload);
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", reload);
    return () => {
      clearTimeout(retry);
      request?.abort();
      request = undefined;
      window.removeEventListener(SHORTCUT_LAYOUT_UPDATE, reload);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", reload);
    };
  }, [retryShortcuts, scope]);

  return { shortcuts, visibleShortcuts, shortcutFailed, setShortcutFailed, setRetryShortcuts };
}
