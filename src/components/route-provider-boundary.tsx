"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PaymentWalletSync } from "@/components/payment-wallet-sync";
import { TrialUpgradePrompt } from "@/components/member-upgrade-offer";
import { AppProvider } from "@/contexts/app-context";
import { ErrorBoundary } from "@/components/error-boundary";
import { MemberFeatureBoundary, MemberPermissionProvider } from "@/components/member-permission-boundary";
import { SecondaryPageReturnGuard } from "@/components/secondary-page-return-guard";
import { SecurityInterruptionDialog } from "@/components/security-interruption-dialog";
import { AnnouncementPopup } from "@/components/announcement-popup";
import { AccountNotificationCenter } from "@/components/account-notification-center";
import { DiagnosticSentry } from "@/components/diagnostic-sentry";
import { VersionChecker } from "@/components/version-checker";
import { Toaster } from "@/components/ui/sonner";
import { resolveRouteProviderSurface, retainMainProviderRuntime } from "@/lib/route-provider-surface";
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
  return <div className="grid min-h-screen place-items-center text-sm" role="status">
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
  const surface = resolveRouteProviderSurface(pathname);
  const admin = pathname === "/admin" || pathname?.startsWith("/admin/");
  const [mainRuntimeMounted, setMainRuntimeMounted] = useState(surface === "main");
  const keepMainRuntime = retainMainProviderRuntime(mainRuntimeMounted, surface);
  // This one-way update happens before children commit; an unresolved pathname
  // never mounts the main runtime, even briefly during the first client render.
  if (keepMainRuntime && !mainRuntimeMounted) setMainRuntimeMounted(true);

  const page = surface === "pending" || surface === "commerce" ? null : <ErrorBoundary>
    {surface === "main" ? <MemberFeatureBoundary>{children}</MemberFeatureBoundary> : <StandaloneMainSiteEntry>{children}</StandaloneMainSiteEntry>}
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
    {surface !== "pending" && surface !== "commerce" && <>
      <DiagnosticSentry />
      <VersionChecker />
    </>}
  </>;
}
