"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PaymentWalletSync } from "@/components/payment-wallet-sync";
import { TrialUpgradePrompt } from "@/components/member-upgrade-offer";
import { AppProvider } from "@/contexts/app-context";
import { ErrorBoundary } from "@/components/error-boundary";
import { MemberFeatureBoundary, MemberPermissionProvider } from "@/components/member-permission-boundary";
import { WorkspaceNavigation, usesWorkspaceNavigation } from "./workspace-navigation";
import { SecondaryPageReturnGuard } from "@/components/secondary-page-return-guard";
import { SecurityInterruptionDialog } from "@/components/security-interruption-dialog";
import { AnnouncementPopup } from "@/components/announcement-popup";
import { AccountNotificationCenter } from "@/components/account-notification-center";
import { DiagnosticSentry } from "@/components/diagnostic-sentry";
import { VersionChecker } from "@/components/version-checker";
import { Toaster } from "@/components/ui/sonner";
import { resolveRouteProviderSurface, retainMainProviderRuntime } from "@/lib/route-provider-surface";
import { PRIMARY_NAVIGATION } from "@/lib/marketplace-navigation";
import { modeForTheme, normalizeTheme } from "@/lib/themes";
import { INDEPENDENT_STUDIO_PATH, STUDIO_HOST_THEME, usesWorkspacePalette } from "@/lib/workspace-palette";
import { MAIN_SITE_LOGIN, requiresMainSiteSignIn } from "@/lib/auth-route-boundary";

// These studios bootstrap their own providers and don't mount the main AppProvider.
function StandaloneMainSiteEntry({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "error">("checking");
  useEffect(() => {
    const controller = new AbortController();
    const token = localStorage.getItem("auth_token");
    void fetch("/api/auth/me", {
      ...(token ? { headers: { Authorization: "Bearer " + token } } : {}),
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) router.replace(MAIN_SITE_LOGIN);
      else if (response.ok && (await response.json()).user?.id) {
        if (!controller.signal.aborted) setStatus("ready");
      } else setStatus("error");
    }).catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [router]);
  if (status === "ready") return children;
  return <div data-workspace-loading={status === "checking" || undefined} className="grid min-h-screen place-items-center text-sm" role="status">
    {status === "error" ? <a href={MAIN_SITE_LOGIN}>登录状态暂不可用，返回首页</a> : "正在核对登录状态…"}
  </div>;
}

/**
 * A cold publishing page uses its own authenticated host-session projection.
 * Once this document has mounted the main runtime, retain that exact provider:
 * SPA navigation must not tear down a running chat stream or its pending save.
 */
export function RouteProviderBoundary({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (usesWorkspacePalette(pathname) && root.dataset.displayBrandScope !== "white_label") {
      // Preserve the original palette on management, account and standalone pages.
      const creator = pathname === "/voice-studio" || pathname?.startsWith("/voice-studio/")
        || PRIMARY_NAVIGATION.some(({ route }) => pathname === route || (route !== "/" && pathname?.startsWith(route + "/")));
      root.setAttribute("data-workspace-palette", creator ? "creator" : "");
    } else {
      root.removeAttribute("data-workspace-palette");
    }
    return () => root.removeAttribute("data-workspace-palette");
  }, [pathname]);
  // Account refreshes can reapply global colors after navigation. Pin only the
  // rendered pair on studio routes, never their own appearance or the saved
  // site selection. Restore the latest selection before showing the main site.
  const independent = !!pathname && INDEPENDENT_STUDIO_PATH.test(pathname);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!independent || root.dataset.displayBrandScope === "white_label") return;
    const renderTheme = (theme: string) => {
      const mode = modeForTheme(theme);
      if (root.dataset.theme !== theme) root.dataset.theme = theme;
      if (root.dataset.mode !== mode) root.dataset.mode = mode;
    };
    const keepStudioHost = () => renderTheme(STUDIO_HOST_THEME);
    keepStudioHost();
    const observer = new MutationObserver(keepStudioHost);
    observer.observe(root, { attributeFilter: ["data-theme", "data-mode"] });
    return () => {
      observer.disconnect();
      renderTheme(normalizeTheme(root.dataset.themeSelection));
    };
  }, [independent]);
  const surface = resolveRouteProviderSurface(pathname);
  const admin = pathname === "/admin" || pathname?.startsWith("/admin/");
  const [mainRuntimeMounted, setMainRuntimeMounted] = useState(surface === "main");
  const keepMainRuntime = retainMainProviderRuntime(mainRuntimeMounted, surface);
  // This one-way update happens before children commit; an unresolved pathname
  // never mounts the main runtime, even briefly during the first client render.
  if (keepMainRuntime && !mainRuntimeMounted) setMainRuntimeMounted(true);

  // A direct publishing visit still boots in isolation. In a signed-in SPA
  // keep the verified application rail visible while the studio checks its session.
  const sharedPublishing = keepMainRuntime && surface === "publishing" && pathname === "/publish-center";
  const content = pathname && usesWorkspaceNavigation(pathname)
    ? <WorkspaceNavigation pathname={pathname} publishing={surface === "publishing" && !sharedPublishing}>
        {sharedPublishing ? <StandaloneMainSiteEntry>{children}</StandaloneMainSiteEntry> : children}
      </WorkspaceNavigation>
    : children;
  const page = surface === "pending" || surface === "commerce" ? null : <ErrorBoundary>
    {surface === "main" || sharedPublishing ? <MemberFeatureBoundary>{content}</MemberFeatureBoundary> : <StandaloneMainSiteEntry>{content}</StandaloneMainSiteEntry>}
  </ErrorBoundary>;

  return <>
    {keepMainRuntime ? <AppProvider>
      <PaymentWalletSync />
      <MemberPermissionProvider>
        {surface !== "pending" && surface !== "commerce" && <SecondaryPageReturnGuard />}
        {page}
        {surface === "main" && <>
          <ErrorBoundary><SecurityInterruptionDialog /></ErrorBoundary>
          {!admin && <>
            <ErrorBoundary><AnnouncementPopup /></ErrorBoundary>
            <ErrorBoundary><AccountNotificationCenter /></ErrorBoundary>
            <ErrorBoundary><TrialUpgradePrompt /></ErrorBoundary>
          </>}
        </>}
        {surface !== "commerce" && <Toaster position="top-center" richColors />}
      </MemberPermissionProvider>
    </AppProvider> : surface === "publishing" ? <>
      <SecondaryPageReturnGuard />
      {page}
      <Toaster position="top-center" richColors />
    </> : null}
    {surface === "commerce" && <ErrorBoundary>
      {requiresMainSiteSignIn(pathname) ? <StandaloneMainSiteEntry>{children}</StandaloneMainSiteEntry> : children}
      <Toaster position="top-center" richColors />
    </ErrorBoundary>}
    {surface !== "pending" && <DiagnosticSentry monitorOnly={surface === "commerce"} />}
    {surface !== "pending" && surface !== "commerce" && <VersionChecker />}
  </>;
}
