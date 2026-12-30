"use client";

import { observeWorkspaceUpdates } from "@/lib/workspace-updates";
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MemberWorkspaceAccess } from "@/components/member-access-prompt";
import { useApp } from "@/contexts/app-context";
import { ShieldAlert } from "lucide-react";
import { getPrimaryNavigationItem, supportsMemberFeaturePreview } from "@/lib/marketplace-navigation";
import {
  featurePermissionForPath,
  hasFeaturePermission,
  type MemberPermissionSnapshot,
} from "@/lib/member-permissions";
import type { MarketplaceNavigationEntry } from "@/lib/marketplace-navigation-version";
import { getClientBootstrapAgentCatalog } from "@/lib/client-bootstrap-cache";
import { createClientAccountScope } from "@/lib/client-account-scope";
import { MAIN_SITE_LOGIN, requiresMainSiteSignIn } from "@/lib/auth-route-boundary";

type NavigationMenu = {
  revision: number;
  entries: MarketplaceNavigationEntry[];
  checkedAt: number;
};
export const PUBLIC_CATALOG_DISPLAY_MS = 120_000;
type PublicCatalogDisplay = {
  etag: string | null;
  identityKey: string;
  checkedAt: number;
  agentIds: Set<string>;
  navigationKeys: Set<string>;
};
type NavigationMenuSlot = { current: NavigationMenu | null; catalogCheckedAt: number; publicCatalog: PublicCatalogDisplay | null };

type ClientPermissionState = {
  navigationMenu: NavigationMenuSlot;
  status: "idle" | "loading" | "ready" | "anonymous" | "error";
  snapshot: MemberPermissionSnapshot | null;
  error: string;
  refresh: () => Promise<void>;
};

const MemberPermissionContext = createContext<ClientPermissionState>({
  navigationMenu: { current: null, catalogCheckedAt: 0, publicCatalog: null },
  status: "idle",
  snapshot: null,
  error: "",
  refresh: async () => undefined,
});

export function MemberPermissionProvider({ children }: { children: React.ReactNode }) {
  const { state } = useApp();
  const pathname = usePathname();
  const scopeOwner = useRef(createClientAccountScope());
  const scope = scopeOwner.current.prepare(state.auth);
  useLayoutEffect(() => scopeOwner.current.activate(scope), [scope]);
  const abortRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    epoch: string;
    status: ClientPermissionState["status"];
    snapshot: MemberPermissionSnapshot | null;
    error: string;
  } | null>(null);

  const accepted = useRef<{ epoch: string; tag: string } | null>(null);
  const refresh = useCallback(async (background = false) => {
    if (!scope?.isCurrent()) return;
    const isCurrent = scope.beginRequest("permissions");
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    // Never unmount the editor to check an unchanged grant. Reuse is restricted
    // to the last accepted snapshot in this exact sign-in epoch.
    const previous = background === true && accepted.current?.epoch === scope.epoch ? accepted.current : null;
    if (!previous) {
      accepted.current = null;
      setResult({ epoch: scope.epoch, status: "loading", snapshot: null, error: "" });
    }
    try {
      const response = await fetch("/api/member-permissions", {
        headers: { Authorization: `Bearer ${scope.token}`, ...(previous?.tag ? { "If-None-Match": previous.tag } : {}) },
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (!isCurrent() || (response.status === 304 && previous?.tag)) return;
      // A transport outage during a quiet check should not discard unsaved work.
      // Every action remains authorized by the server. Revoked or mismatched grants fail closed.
      if (previous && (response.status >= 500 || [408, 429].includes(response.status))) return;
      const body = await response.json().catch(() => ({}));
      if (!isCurrent()) return;
      if (!response.ok || !body?.permission || body.permission.userId !== scope.userId
        || !Array.isArray(body.permission.agentNavigationKeys) || !body.permission.agentNavigationKeys.every((key: unknown) => typeof key === "string")
        || !Array.isArray(body.permission.featureNavigationKeys) || !body.permission.featureNavigationKeys.every((key: unknown) => typeof key === "string")) {
        accepted.current = null;
        setResult({ epoch: scope.epoch, snapshot: null,
          error: typeof body?.error === "string" && body.error ? body.error : "会员权限校验失败",
          status: response.status === 401 ? "anonymous" : "error" });
        return;
      }
      accepted.current = { epoch: scope.epoch, tag: response.headers.get("etag") ?? "" };
      setResult({ epoch: scope.epoch, status: "ready", snapshot: body.permission as MemberPermissionSnapshot, error: "" });
    } catch {
      if (!isCurrent() || previous) return;
      accepted.current = null;
      setResult({ epoch: scope.epoch, snapshot: null, error: "会员权限校验暂不可用", status: "error" });
    }
  }, [scope]);

  useEffect(() => {
    void refresh();
    const stop = scope ? observeWorkspaceUpdates("permissions", () => void refresh(true)) : undefined;
    return () => { stop?.(); abortRef.current?.abort(); };
  }, [refresh, scope]);
  useEffect(() => {
    const handleRefresh = () => { void refresh(); };
    window.addEventListener("member-permissions:refresh", handleRefresh);
    return () => window.removeEventListener("member-permissions:refresh", handleRefresh);
  }, [refresh]);

  // Scope changes must hide the old ready snapshot in this render, before effects.
  // Only keep the display menu in this tab. A new identity or permission
  // snapshot gets an empty slot before its first render.
  const permission = scope && result?.epoch === scope.epoch ? result.snapshot : null;
  const agentKeys = permission?.agentNavigationKeys.join("|");
  const featureKeys = permission?.featureNavigationKeys.join("|");
  const navigationMenu = useMemo<NavigationMenuSlot>(() => ({ current: null, catalogCheckedAt: 0, publicCatalog: null }),
    [scope, permission?.revision, permission?.checksum, agentKeys, featureKeys, state.auth.user?.role]);
  // Refresh only a previously viewed catalog in a visible secondary workspace.
  // A changed permission or catalog drops the old projection before a return.
  const awayFromMarketplace = !!pathname && pathname !== "/";
  useEffect(() => {
    if (!awayFromMarketplace || !scope || !permission?.integrityValid || !navigationMenu.publicCatalog?.etag) return;
    let active = true;
    let timer: number;
    let pending = false;
    const schedule = () => {
      window.clearTimeout(timer);
      const saved = navigationMenu.publicCatalog;
      if (!active || !saved || pending || document.visibilityState !== "visible") return;
      timer = window.setTimeout(check, Math.max(0, saved.checkedAt + PUBLIC_CATALOG_DISPLAY_MS - 20_000 - Date.now()));
    };
    async function check() {
      const saved = navigationMenu.publicCatalog;
      if (!saved || pending || !scope?.isCurrent() || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const response = await getClientBootstrapAgentCatalog(scope.token, { force: true });
        if (!active || !scope.isCurrent() || navigationMenu.publicCatalog !== saved) return;
        if (response.ok && saved.etag && response.headers.get("etag") === saved.etag) {
          saved.checkedAt = Date.now();
        } else {
          navigationMenu.publicCatalog = null;
          navigationMenu.catalogCheckedAt = 0;
        }
      } catch {
        if (active && scope.isCurrent() && navigationMenu.publicCatalog === saved) {
          navigationMenu.publicCatalog = null;
          navigationMenu.catalogCheckedAt = 0;
        }
      } finally {
        pending = false;
        schedule();
      }
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [awayFromMarketplace, scope, permission?.integrityValid, navigationMenu]);
  const value = useMemo<ClientPermissionState>(() => ({
    navigationMenu,
    status: scope ? result?.epoch === scope.epoch ? result.status : "loading" : "anonymous",
    snapshot: scope && result?.epoch === scope.epoch ? result.snapshot : null,
    error: scope && result?.epoch === scope.epoch ? result.error : "",
    refresh,
  }), [navigationMenu, refresh, result, scope]);
  return <MemberPermissionContext.Provider value={value}>{children}</MemberPermissionContext.Provider>;
}

export function useMemberPermissions() {
  return useContext(MemberPermissionContext);
}

export function MemberFeatureBoundary({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const permission = useMemberPermissions();
  const { checkAuth, state } = useApp();
  const requiredFeature = featurePermissionForPath(pathname || "/");
  const preview = requiredFeature && supportsMemberFeaturePreview(requiredFeature)
    ? getPrimaryNavigationItem(requiredFeature) : null;
  // AppProvider owns session restoration and anonymous/expired-session redirects.
  // Its initial unverified state is not a completed feature-permission denial.
  const authPending = !state.auth.isAuthenticated;
  const loginRequired = requiresMainSiteSignIn(pathname);
  const [checkedPath, setCheckedPath] = useState<string | null>(null);
  const allowed = requiredFeature == null || (
    permission.status === "ready"
    && state.auth.isAuthenticated
    && Boolean(state.auth.token)
    && permission.snapshot != null
    && permission.snapshot.userId === state.auth.user?.id
    && permission.snapshot.integrityValid
    && hasFeaturePermission(
      permission.snapshot.role,
      permission.snapshot.featureNavigationKeys,
      requiredFeature,
    )
  );

  useEffect(() => {
    if (!loginRequired || !authPending) return;
    let current = true;
    void checkAuth().finally(() => {
      if (current) setCheckedPath(pathname);
    });
    return () => { current = false; };
  }, [authPending, checkAuth, loginRequired, pathname]);

  useEffect(() => {
    if (loginRequired && authPending && checkedPath === pathname) router.replace(MAIN_SITE_LOGIN);
  }, [authPending, checkedPath, loginRequired, pathname, router]);

  useEffect(() => {
    if (preview || !requiredFeature || allowed || authPending || permission.status === "idle" || permission.status === "loading") return;
    const timer = window.setTimeout(() => router.replace("/"), 2500);
    return () => window.clearTimeout(timer);
  }, [allowed, authPending, permission.status, preview, requiredFeature, router]);

  if (loginRequired && authPending) return <div className="grid min-h-screen place-items-center text-sm text-[var(--muted-foreground)]" role="status">正在核对登录状态…</div>;
  if (requiredFeature && permission.snapshot && permission.snapshot.userId !== state.auth.user?.id) {
    return <div role="alert" data-testid="member-feature-owner-changed">账号已切换，请刷新页面后继续。</div>;
  }
  // The server checks the current account for these workspace routes before
  // rendering either the workspace or its access landing. Reusing the older
  // browser snapshot here can wrongly deny an account after a fresh grant.
  if (preview && loginRequired) return <>{children}</>;
  if (!requiredFeature || allowed) return <>{children}</>;
  if (authPending || permission.status === "idle" || permission.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] text-sm text-[var(--muted-foreground)]" role="status">
        正在核对会员功能权限…
      </div>
    );
  }
  if (preview) return <MemberWorkspaceAccess key={pathname} name={preview.label} description={preview.description} unavailable={permission.status !== "ready"} />;
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6">
      <div className="max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card)] p-7 text-center shadow-xl" role="alert" data-testid="member-feature-access-denied">
        <ShieldAlert className="mx-auto mb-3 h-9 w-9 text-amber-500" aria-hidden="true" />
        <h1 className="text-lg font-semibold text-[var(--foreground)]">此功能尚未开通</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
          {permission.error || "当前会员没有该业务功能权限。页面与接口均未放行，正在返回应用首页。"}
        </p>
        <button type="button" onClick={() => router.replace("/")} className="mt-5 rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]">
          返回首页
        </button>
      </div>
    </div>
  );
}
