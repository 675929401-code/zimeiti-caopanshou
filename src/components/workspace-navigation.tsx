"use client";

import { observeWorkspaceUpdates } from "@/lib/workspace-updates";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleUserRound } from "lucide-react";
import { useMemberPermissions } from "./member-permission-boundary";
import { observeWorkspaceMenu } from "./observe-workspace-menu";
import { usePublishedMenu } from "./square-navigation";
import { usePlatformBranding, platformBrandLogoUrl, handlePlatformBrandLogoError } from "@/hooks/use-platform-branding";
import { useApp } from "@/contexts/app-context";
import { featurePermissionForPath } from "@/lib/member-permissions";
import type { MarketplaceNavigationEntry } from "@/lib/marketplace-navigation-version";
import { applicationLinks, type AppLink } from "./application-links";
import { shortcutLinks, useApplicationShortcuts } from "./application-shortcuts";
import { workspaceHref } from "./workspace-route";
import { ApplicationRail } from "./application-rail";
import { SidebarAccount, useVerifiedAdministrator } from "./sidebar-account";
import { MAIN_WORKBENCH_PATHS } from "./secondary-page-return-guard";
import "./square-workspace.css";
import "./workspace-navigation.css";

export function usesWorkspaceNavigation(pathname: string) {
  // Keep standalone products, native publishing, public pages and management out of this layout.
  return MAIN_WORKBENCH_PATHS.includes(pathname) || pathname.startsWith("/tools/") ||
    pathname.startsWith("/voice-studio/") || ["/media-history", "/creation-center", "/digital-human",
      "/extract", "/formatter", "/segmenter", "/navigation", "/creative-horizon"].includes(pathname);
}

type Frame = { pathname: string; children: ReactNode };
type Menu = { userId: string; entries: MarketplaceNavigationEntry[] };

function MainFrame({ children, pathname }: Frame) {
  const { state: { auth } } = useApp();
  const authority = useVerifiedAdministrator();
  const { navigationMenu, status, snapshot, refresh } = useMemberPermissions();
  const { menu, failed, reload } = usePublishedMenu(true, navigationMenu);
  const verified = useMemo(() => {
    if (!auth.token || !auth.isAuthenticated || !auth.user || status !== "ready" ||
        !snapshot?.integrityValid || snapshot.userId !== auth.user.id || !menu) return;
    const allowed = new Set<string>(snapshot.featureNavigationKeys);
    return { userId: snapshot.userId, entries: menu.entries.filter(entry => allowed.has(entry.featureKey)) };
  }, [auth.token, auth.isAuthenticated, auth.user, status, snapshot, menu]);
  return <WorkspaceFrame pathname={pathname} currentMenu={verified} scope={navigationMenu} failed={failed || status === "error"}
    reload={status === "error" ? refresh : reload} account={<SidebarAccount square expanded={false} authority={authority}/>}>{children}</WorkspaceFrame>;
}

// Direct publishing visits run without AppProvider. Never bootstrap chats or wallet listeners here.
export function WorkspaceNavigation({ publishing, ...props }: Frame & { publishing: boolean }) {
  return publishing ? <PublishingFrame {...props}/> : <MainFrame {...props}/>;
}

function PublishingFrame(props: Frame) {
  const [menu, setMenu] = useState<Menu>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => observeWorkspaceMenu({
    surface: "rail",
    watch: read => observeWorkspaceUpdates("menu", read),
    credential: () => localStorage.getItem("auth_token"),
    reset: () => setMenu(undefined),
    publish: data => {
      setMenu(data?.userId ? { userId: data.userId, entries: data.entries } : undefined);
      setFailed(!data?.userId);
    },
  }), [retry]);
  return <WorkspaceFrame {...props} currentMenu={menu} failed={failed} reload={() => setRetry(n => n + 1)}
    account={<a className="wb-profile" href="/profile" title="个人中心">
      <CircleUserRound size={22}/><span>个人中心</span></a>}/>;
}

function WorkspaceBrand() {
  const branding = usePlatformBranding();
  const src = platformBrandLogoUrl(branding, "square");
  const name = branding.brand.name || (branding.displayScope === "white_label" ? "品牌服务" : "自媒体操盘手");
  return <div className="wb-brand sq-brand" title={name}>
    {src ? <img width={34} height={34} alt={name} src={src} onError={e => handlePlatformBrandLogoError(e, branding)}/>
      : <span aria-label={name}>{name.slice(0, 1)}</span>}
    <strong aria-hidden="true">{name}</strong>
  </div>;
}

function WorkspaceFrame({ children, pathname, currentMenu, scope, account, failed, reload }: Frame & {
  currentMenu?: Menu; scope?: object; account: ReactNode; failed: boolean; reload: () => void;
}) {
  const router = useRouter();
  const allowed = useMemo(() => new Set<string>(currentMenu?.entries.map(e => e.featureKey)), [currentMenu]);
  const { visibleShortcuts } = useApplicationShortcuts(allowed, !!currentMenu, scope);
  const items = useMemo(() => applicationLinks(currentMenu?.entries || [], allowed, shortcutLinks(visibleShortcuts)),
    [currentMenu, allowed, visibleShortcuts]);

  function go(item: AppLink) {
    if (item.external) window.open(item.route, "_blank", "noopener,noreferrer");
    else if (pathname === "/tools" && item.route.startsWith("/tools?tab=")) {
      // Same workspace, same mounted editors. Let Next's native history bridge
      // update useSearchParams in the rail and the active editor together.
      if (item.route !== location.pathname + location.search) history.pushState(null, "", item.route);
    } else if (item.route !== pathname) router.push(workspaceHref(item.route));
  }
  return <div className="workbench-nav" data-page={pathname}>
    <WorkspaceBrand/>
    <Suspense fallback={null}>
      <RouteRail pathname={pathname} square={{
        items, go, expanded: false, failed, reload,
      }}/>
    </Suspense>
    <div className="sq-account" data-rail>{account}</div>
    <div className="wb-stage">{children}</div>
  </div>;
}

function RouteRail({ pathname, square }: { pathname: string; square: React.ComponentProps<typeof ApplicationRail>["square"] }) {
  const params = useSearchParams();
  const current = pathname === "/tools" ? "/tools?tab=" + (params.get("tab") || "text") : pathname;
  const activeKey = pathname.startsWith("/tools/") && pathname !== "/tools/video/kling-video"
    ? "toolbox" : featurePermissionForPath(pathname) || undefined;
  return <ApplicationRail square={square} current={current} activeKey={activeKey}/>;
}
