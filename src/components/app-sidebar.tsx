"use client";

import { useApp } from "@/contexts/app-context";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  Search,
  MessageSquare,
  ChevronDown,
  Plus,
  LayoutGrid,
  Monitor,
  Film,
  Palette,
  FileSearch,
  PenTool,
  Bell
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { UserThemeSwitcher } from "@/components/user-theme-switcher";
import { resolveAgentAvatarUrl, resolveAvatarUrl } from "@/lib/utils";
import { usesWorkspacePalette } from "@/lib/workspace-palette";
import { getSemanticAgentAvatarFallback } from "@/lib/agent-avatar-aliases";
import { safeShortcutSvg } from "@/lib/shortcut-layout";
import {
  handlePlatformBrandLogoError,
  platformBrandLogoUrl,
  usePlatformBranding,
} from "@/hooks/use-platform-branding";
import { SidebarAccount, useVerifiedAdministrator } from "./sidebar-account";
import { PresetDialog } from "@/components/preset-dialog";
import type { PresetField } from "@/types/coze";
import { useRouter, usePathname } from "next/navigation";
import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from "react";
import { requestMarketplaceShowAll } from "@/lib/marketplace-navigation";
import { featurePermissionForPath } from "@/lib/member-permissions";
import { useMemberPermissions } from "@/components/member-permission-boundary";
import { useApplicationShortcuts, repairMojibake, shortcutLinks, type ShortcutItem } from "./application-shortcuts";
import { Fragment } from "react";
import { HistoryDock } from "./square-history";
import { SquareChrome } from "./square-chrome";
import { conversationTitle, isHistoryRow, type Square } from "./square-navigation";

function BrandMark({
  src,
  fallbackText,
  onError,
}: {
  src?: string;
  fallbackText: string;
  onError: (event: SyntheticEvent<HTMLImageElement>) => void;
}) {
  if (!src) return <span aria-hidden="true">{fallbackText.slice(0, 1)}</span>;
  return (
    <img
      src={src}
      alt=""
      className="h-full w-full scale-[1.025] object-cover"
      onError={onError}
    />
  );
}

// 平台品牌只从后台品牌中心读取。侧栏不再维护一份浏览器本地副本，
// 避免管理员在这里改名/换图后只对当前浏览器生效、刷新或换设备丢失。
function SidebarProfile({ horizontal = false }: { horizontal?: boolean } = {}) {
  const platformBranding = usePlatformBranding();
  const platformLogoUrl = platformBrandLogoUrl(platformBranding, "square");
  const displayName = platformBranding.brand.name
    || (platformBranding.displayScope === "white_label" ? "品牌服务" : "自媒体操盘手");
  if (horizontal) return <div className="sq-brand" data-testid="sidebar-platform-brand">
    <BrandMark src={platformLogoUrl} fallbackText={displayName} onError={e => handlePlatformBrandLogoError(e, platformBranding)}/>
    <strong title={displayName}>{displayName}</strong>
  </div>;
  const publishedWechat = platformBranding.brand.contact.wechat.trim();
  const displaySubtitle = publishedWechat
    ? `微信：${publishedWechat}`
    : platformBranding.brand.slogan
    || platformBranding.brand.description
    || "AI 内容经营系统";

  return (
    <div
      data-testid="sidebar-platform-brand"
      className="sidebar-brand-card mt-0 px-3 rounded-none"
    >
      <div className="flex items-center gap-3">
        <Avatar className="ring-2 ring-[var(--sb-primary)]/30" style={{ width: `calc(40px * var(--sidebar-scale, 1))`, height: `calc(40px * var(--sidebar-scale, 1))`, minWidth: '32px', minHeight: '32px' }}>
          <AvatarFallback className="bg-transparent p-0 text-white" style={{ fontSize: `calc(16px * var(--sidebar-scale, 1))` }}>
            <BrandMark
              src={platformLogoUrl}
              fallbackText={displayName}
              onError={(event) => handlePlatformBrandLogoError(event, platformBranding)}
            />
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="font-bold text-[clamp(14px,calc(15px*var(--sidebar-scale,1)),18px)] text-[var(--foreground)] truncate leading-tight">
            {displayName}
          </div>
          <div
            className="text-[clamp(11px,calc(12px*var(--sidebar-scale,1)),14px)] text-[var(--text-secondary)] truncate mt-0.5"
            title={displaySubtitle}
          >
            {displaySubtitle}
          </div>
        </div>
      </div>
    </div>
  );
}

function highlightHistory(value: string, term: string) {
  if (!term) return value;
  const lower = value.toLocaleLowerCase();
  const parts = [];
  let start = 0;
  for (let i = lower.indexOf(term); i !== -1; i = lower.indexOf(term, start)) {
    parts.push(value.slice(start, i), <mark key={i}>{value.slice(i, i + term.length)}</mark>);
    start = i + term.length;
  }
  return [...parts, value.slice(start)];
}

const historyClock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });

function dateGroup(timestamp: number) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (timestamp >= +today) return "今天";
  if (timestamp >= today.setDate(today.getDate() - 1)) return "昨天";
  if (timestamp >= today.setDate(today.getDate() - 5)) return "近七天";
  return "更早";
}

export function AppSidebar({ square, compact = false, isMobile, phoneDrawer = false, onNavigate }: { square?: Square; compact?: boolean; isMobile?: boolean; phoneDrawer?: boolean; onNavigate?: () => void }) {
  const { state, dispatch, composerDraftsRef, selectConversation, deleteConversation, startChat, startFreeChat, setPendingPresetMessage } = useApp();
  const memberPermission = useMemberPermissions();
  const router = useRouter();
  const pathname = usePathname();
  const [removal, setRemoval] = useState<{ id: string; name: string; owner: typeof composerDraftsRef } | null>(null);
  const draftIds = useSyncExternalStore(composerDraftsRef.subscribe, composerDraftsRef.getIndex, composerDraftsRef.getIndex);
  useEffect(() => { setRemoval(null); }, [composerDraftsRef]);

  // Keep the current task visible; opening recharge is an explicit user action.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: string; message?: string }>).detail;
      const title = detail?.mode === "cash" ? "现金余额不足" : "积分不足";
      toast.error(title, {
        id: "insufficient-balance",
        description: detail?.message || "请充值后重新提交，当前任务会保留。",
        duration: 10000,
        action: { label: "去充值", onClick: () => router.push("/profile?tab=cami") },
      });
    };
    window.addEventListener("insufficient-balance", handler);
    return () => window.removeEventListener("insufficient-balance", handler);
  }, [router]);

  // 监听会员未激活/已过期事件，跳转个人中心卡密兑换
  useEffect(() => {
    const handler = () => router.push("/profile?tab=cami");
    window.addEventListener("membership-required", handler);
    return () => window.removeEventListener("membership-required", handler);
  }, [router]);


  const [presetAgent, setPresetAgent] = useState<{ id: string; name: string; iconUrl: string; presetFields: PresetField[] } | null>(null);
  // History uses one fixed desktop layout. Keep the scale stable so an
  // administrator cannot accidentally push the delete action over the title.
  const sidebarFontSize = 1.1;

  const { agents, conversations, activeConversationId, pinnedAgentIds, auth, view } = state;
  const user = auth?.user;
  const authority = useVerifiedAdministrator();
  const { isAdmin } = authority;
  const grantedFeatureKeys = useMemo(
    () => new Set(memberPermission.snapshot?.featureNavigationKeys || []),
    [memberPermission.snapshot?.featureNavigationKeys],
  );
  const canUseMarketplace = Boolean(
    memberPermission.status === "ready" && grantedFeatureKeys.has("marketplace")
  );
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");
  useEffect(() => { setHistoryFilter(""); setShortcutsOpen(false); }, [user?.id]);
  const historyTerm = compact ? historyFilter.trim().toLocaleLowerCase() : "";
  const squareHistory = !!square;
  const visibleConversations = useMemo(() => conversations
    .filter((conv) => {
      // Conversation history belongs to the signed-in account. Keep it
      // visible while the optional marketplace permission snapshot is loading
      // or temporarily unavailable; that snapshot must not make persisted
      // conversations disappear from the sidebar.
      if (!auth?.isAuthenticated || !user) return false;
      if (!isHistoryRow(conv, draftIds)) return false;
      if (historyTerm && ![conv.title, conv.agentName, conv.lastMessage, squareHistory ? conversationTitle(conv) : "",
        agents.find(a => a.id === conv.agentId || a.botId === conv.agentId)?.name,
      ].some(value => value?.toLocaleLowerCase().includes(historyTerm))) return false;
      return true;
    })
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)),
    [conversations, auth?.isAuthenticated, user, draftIds, historyTerm, squareHistory, agents],
  );
  const formatConversationTime = (timestamp?: number) => {
    if (!timestamp) return "";
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "";
    const clock = historyClock.format(date);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    if (date.getTime() >= startOfToday.getTime()) return clock;
    if (date.getTime() >= startOfToday.getTime() - 86_400_000) return square ? clock : "昨天";
    return `${date.getMonth() + 1}.${date.getDate()}`;
  };

  const pinnedAgents = agents.filter((a) => {
    if (!canUseMarketplace) return false;
    if (a.id === "__free_chat__") return false; // 排除虚拟自由对话智能体
    if (!pinnedAgentIds.includes(a.id)) return false;
    // 非管理员过滤隐藏的智能体（无权限分类的智能体已在后端过滤）
    if (!isAdmin && a.user_access === "hidden") return false;
    return true;
  });

  // ── 快捷图标：从后端动态加载 ──
  const { shortcuts, visibleShortcuts, shortcutFailed, setShortcutFailed, setRetryShortcuts } =
    useApplicationShortcuts(grantedFeatureKeys, memberPermission.status === "ready", memberPermission.navigationMenu);

  const publishShortcuts = square?.setShortcuts;
  useEffect(() => {
    publishShortcuts?.(shortcutLinks(visibleShortcuts));
  }, [publishShortcuts, visibleShortcuts]);

  const permissionFailed = memberPermission.status === "error";
  const navigationFailed = shortcutFailed || permissionFailed;
  const navigationPending = !navigationFailed && (
    shortcuts === null || memberPermission.status === "loading" || memberPermission.status === "idle"
  );

  // 快捷图标点击处理
  const handleShortcutClick = useCallback((item: ShortcutItem) => {
    setShortcutsOpen(false);
    // 后台快捷项可能把“应用广场”保存成 internal；按标题也统一走主视图并重置筛选。
    if (item.link_value === "marketplace" || repairMojibake(item.title) === "应用广场") {
      dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" });
      requestMarketplaceShowAll();
      onNavigate?.();
      return;
    }
    if (phoneDrawer) {
      if (item.link_type !== "internal" || item.link_value.split(/[?#]/)[0] !== "/tools") {
        toast.info(repairMojibake(item.title) + "仅限电脑端使用", { id: "phone-shortcut" });
        return;
      }
      const menu = memberPermission.navigationMenu.current;
      const published = menu?.entries.find(entry => entry.featureKey === "toolbox" && entry.enabled);
      if (!grantedFeatureKeys.has("toolbox") || (menu && menu.revision > 0 && !published)) {
        toast.info("当前账号暂未开通效率工具", { id: "phone-shortcut" });
        return;
      }
      const route = published?.route || item.link_value;
      router.push(route === "/tools" ? "/tools?tab=text" : route);
      onNavigate?.();
      return;
    }
    if (item.link_type === "action") {
      return;
    } else if (item.link_type === "internal") {
      if (featurePermissionForPath(item.link_value.split("#")[0]) === "publish_center") {
        window.open(item.link_value, "_blank", "noopener,noreferrer");
        return;
      }
      if (item.link_value === "/commerce") window.open(item.link_value, "_blank", "noopener");
      else router.push(item.link_value);
      onNavigate?.();
    } else if (item.link_type === "external") {
      window.open(item.link_value, "_blank", "noopener");
    }
  }, [dispatch, grantedFeatureKeys, memberPermission.navigationMenu, onNavigate, phoneDrawer, router]);

  const handleSelectConversation = (id: string) => {
    selectConversation(id);
    onNavigate?.();
  };

  const handleSelectAgent = (agentId: string) => {
    const agent = state.agents.find(a => a.id === agentId);
    if (!agent) return;

    // ── 前端安全拦截：已下架智能体禁止选择 ──
    if (!agent.is_active && state.auth.user?.role !== "admin") {
      toast.warning("该智能体已下架，暂不可使用");
      return;
    }

    // 如果智能体有预设字段，弹出配置对话框
    if (agent.presetFields && agent.presetFields.length > 0) {
      setPresetAgent({
        id: agent.id,
        name: agent.name,
        iconUrl: agent.iconUrl || "",
        presetFields: agent.presetFields,
      });
      return;
    }

    // 智能回溯逻辑：
    // - 如果当前正在与该智能体对话（点击同一智能体），则创建新对话（用户想重新开始）
    // - 如果切换到另一个智能体，优先恢复最近与该智能体的对话（回溯）
    // - 如果没有历史对话，则创建新对话
    // 侧边栏点击智能体始终创建新对话
    createConversationAndChat(agentId);
  };

  const createConversationAndChat = (agentId: string, presetValues?: Record<string, string>) => {
    const agent = state.agents.find(a => a.id === agentId);
    if (!agent) return;

    const conversationId = startChat(agentId);
    if (!conversationId) return;
    onNavigate?.();

    // ChatView waits for this exact conversation to mount before sending.
    if (presetValues && agent.presetFields) {
      const sortedFields = [...agent.presetFields].sort((a, b) => a.order - b.order);
      const formattedMessage = sortedFields
        .filter((f) => presetValues[f.id]?.trim())
        .map((f) => presetValues[f.id].trim())
        .join("\n");

      if (formattedMessage) {
        setPendingPresetMessage({ convId: conversationId, content: formattedMessage });
      }
    }
  };

  const handleNewConversation = () => {
    if (!auth?.isAuthenticated || !user) {
      try { sessionStorage.removeItem("entered_app"); } catch {}
      window.location.replace("/");
      return;
    }
    if (!canUseMarketplace) return;

    if (square) setHistoryFilter("");
    startFreeChat();
    onNavigate?.();
  };

  const handlePresetStart = (values: Record<string, string>) => {
    if (presetAgent) {
      createConversationAndChat(presetAgent.id, values);
    }
    setPresetAgent(null);
  };

  const handlePresetSkip = () => {
    if (presetAgent) {
      createConversationAndChat(presetAgent.id);
    }
    setPresetAgent(null);
  };

  const handlePresetClose = () => {
    // 关闭弹窗，不进入对话
    setPresetAgent(null);
  };


  const handleUnpin = (agentId: string) => {
    dispatch({ type: "UNPIN_AGENT", payload: agentId });
  };

  const sidebarWidth = state.sidebarWidth || 300;
  const [announcementUnread, setAnnouncementUnread] = useState(0);
  const [accountNotificationUnread, setAccountNotificationUnread] = useState(0);

  // 监听通知未读数
  useEffect(() => {
    const handler = (e: Event) => setAnnouncementUnread((e as CustomEvent).detail || 0);
    window.addEventListener("announcement-unread", handler);
    window.dispatchEvent(new Event("request-announcement-unread"));
    return () => window.removeEventListener("announcement-unread", handler);
  }, []);
  useEffect(() => {
    const handler = (event: Event) => setAccountNotificationUnread((event as CustomEvent).detail || 0);
    window.addEventListener("account-notification-unread", handler);
    window.dispatchEvent(new Event("request-account-notification-unread"));
    return () => window.removeEventListener("account-notification-unread", handler);
  }, []);
  // 可拖拽调整宽度
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    const onMouseMove = (ev: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = Math.min(460, Math.max(280, startWidth + ev.clientX - startX));
      dispatch({ type: "SET_SIDEBAR_WIDTH", payload: newWidth });
    };
    const onMouseUp = () => {
      isDragging.current = false;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, [sidebarWidth, dispatch]);

  const historySearch = <label className="home-history-search">
    <Search size={15} aria-hidden="true"/>
    <input type="search" aria-label="搜索对话历史" placeholder={square ? "搜索对话或助手" : "搜索助手或最近消息"} value={historyFilter}
      onChange={event => setHistoryFilter(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" && historyFilter) { event.preventDefault(); setHistoryFilter(""); }
        if (square && event.key === "Enter" && historyTerm && visibleConversations.length === 1) {
          event.preventDefault();
          sidebarRef.current?.querySelector<HTMLButtonElement>('.sidebar-conv-item [aria-label^="打开对话"]')?.click();
        }
      }}/>
  </label>;

  return (<>
    {square && <SquareChrome square={square} brand={<SidebarProfile horizontal/>}
      count={announcementUnread + accountNotificationUnread}
      notify={() => window.dispatchEvent(new Event(accountNotificationUnread > 0 ? "open-account-notifications" : "open-announcements"))}/>}
    <div
      ref={sidebarRef}
      className="sidebar-shell h-full bg-[var(--sidebar)] border-r border-[var(--sidebar-border)] flex flex-col overflow-hidden relative"
      // 桌面宽度由 page.tsx 外层统一控制（含新增的20px呼吸缝），侧栏内容铺满外框；移动抽屉仍固定280px。
      style={{ width: isMobile ? "280px" : "100%", minWidth: isMobile ? "280px" : "0", maxWidth: isMobile ? "280px" : "none", "--sidebar-scale": String(sidebarFontSize) } as React.CSSProperties}
    >
      {/* 个人信息模块 */}
      {!square && <SidebarProfile />}
      {/* 快捷导航入口 — 工具功能收拢到单一工具箱，其他业务保持独立入口 */}
      {!square && <>{compact && <div className="home-side-tools">
        {view !== "marketplace" && view !== "chat" && canUseMarketplace && <button type="button" onClick={() => {
          setShortcutsOpen(false);
          dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" });
        }}><LayoutGrid size={16}/>应用广场</button>}
        <button type="button" aria-expanded={shortcutsOpen} aria-controls="desktop-tools"
          onClick={() => setShortcutsOpen(open => !open)}>
          {(view === "marketplace" || view === "chat") && <LayoutGrid size={16}/>}快捷导航
          <ChevronDown size={14}/>
        </button>
      </div>}
      <div id={compact ? "desktop-tools" : undefined} hidden={compact && !shortcutsOpen} className="sidebar-shortcut-section px-3 pb-2.5 pt-2 border-b border-[var(--border)]/40">
        <div className="sidebar-tool-heading mb-2 flex items-center gap-1.5 px-1 text-[clamp(13px,calc(13px*var(--sidebar-scale,1)),15px)] font-bold text-[var(--muted-foreground)]">
          <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          <span>快捷导航</span>
          {navigationFailed ? <button type="button" className="ml-auto font-medium text-[var(--primary)]"
            title="快捷导航加载失败，重新加载" onClick={() => {
              if (permissionFailed) void memberPermission.refresh();
              if (shortcutFailed) { setShortcutFailed(false); setRetryShortcuts(n => n + 1); }
            }}>
            重新加载
          </button> : <span role="status" className="ml-auto font-medium opacity-70">
            {navigationPending ? "加载中…" : visibleShortcuts.length + " 项"}
          </span>}
        </div>
        <div className="sidebar-shortcut-grid grid grid-cols-3 gap-2" aria-busy={navigationPending}>
          {/* Reserve the three desktop rows without exposing any unverified shortcut. */}
          {navigationPending && Array.from({ length: 9 }, (_, i) => (
            <div key={i} aria-hidden="true" className="sidebar-shortcut-card flex min-h-16 flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--border)]/60">
              <span className="size-7 rounded-lg bg-[var(--muted)]" />
              <span className="h-2 w-11 rounded bg-[var(--muted)]" />
            </div>
          ))}
          {visibleShortcuts.map((item) => {
            const displayTitle = repairMojibake(item.title);
            const desktopOnly = phoneDrawer && item.link_value !== "marketplace" && displayTitle !== "应用广场"
              && !(item.link_type === "internal" && item.link_value.split(/[?#]/)[0] === "/tools");
            const isMarketplace = item.link_value === "marketplace" || displayTitle === "应用广场";
            const shortcutKey = isMarketplace
              ? "marketplace"
              : item.link_type === "internal" ? featurePermissionForPath(item.link_value.split("#")[0]) : null;
            const isShortcutActive = isMarketplace
              ? pathname === "/" && state.view === "marketplace"
              : item.link_type === "internal" && item.link_value.startsWith("/")
                ? pathname === item.link_value || pathname.startsWith(`${item.link_value}/`)
                : false;
            return (
              <button
                key={item.id}
                data-shortcut-id={item.id}
                data-shortcut-tone={shortcutKey ?? undefined}
                onClick={() => handleShortcutClick(item.link_value === "/tools" && item.link_type === "internal"
                  ? { ...item, link_value: "/tools?tab=text" } : item)}
                aria-current={isShortcutActive ? "page" : undefined}
                data-local-palette={item.link_type === "internal" && !usesWorkspacePalette(item.link_value) ? "" : undefined}
                className="sidebar-tool-card sidebar-shortcut-card group flex min-h-16 flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--card)] px-1 py-1 text-[var(--text-secondary)] transition-[transform,background-color,border-color,box-shadow] duration-200 hover:border-[var(--primary)]/35 hover:bg-[var(--accent)] hover:text-[var(--primary)] hover:shadow-sm"
                style={{ "--shortcut-accent": item.icon_color } as CSSProperties}
                title={desktopOnly ? displayTitle + "仅限电脑端使用" : (shortcutKey === "publish_center" || item.link_value === "/commerce" || item.link_type === "external") ? displayTitle + "（在新标签页打开）" : displayTitle}
              >
                <span className="sidebar-shortcut-icon flex h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-[var(--accent)] text-current transition-transform duration-200" aria-hidden="true">
                  <svg
                    className="h-[18px] w-[18px]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    dangerouslySetInnerHTML={{ __html: safeShortcutSvg(item.icon_svg) }}
                  />
                </span>
                <span className="max-w-full text-center text-[clamp(13px,calc(13px*var(--sidebar-scale,1)),15px)] font-semibold leading-tight text-[var(--foreground)]">{displayTitle}</span>
                {desktopOnly && <small className="phone-shortcut-device"><Monitor size={10} aria-hidden="true" /><span className="sr-only">仅限电脑端</span></small>}
              </button>
            );
          })}
        </div>
      </div>

      </>}
      <HistoryDock key={user?.id} square={square}>{() => <>
      {square && historySearch}
      {/* 新建对话：沿用应用广场访问权限。打开已有会话不走这里。 */}
      {canUseMarketplace && <div className="sq-new px-2.5 pb-2 pt-1 shrink-0">
        <button
          onClick={handleNewConversation}
          type="button"
          className="new-chat-btn flex w-full cursor-pointer items-center justify-center gap-2 py-2 font-semibold"
        >
          <Plus className="w-4 h-4" strokeWidth={2.5} />
          <span>新建对话</span>
        </button>
      </div>}
      {/* 🔒 新建对话按钮 — 锁定区域结束 */}

      {/* 收藏的智能体 + 对话历史标题 — 固定不随对话列表滚动 */}
      {!square && <div className="shrink-0">
        {pinnedAgents.length > 0 && (
          <div className="sidebar-pinned-agents px-3">
            <div className="my-1 border-t border-[var(--border)]/40" />
            {pinnedAgents.map((agent) => (
              <button
                key={agent.id}
                onClick={() => handleSelectAgent(agent.id)}
                className="sidebar-conversation-item w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-[var(--accent)]"
              >
                <Avatar className="rounded-md w-8 h-8 shrink-0">
                  <AvatarImage src={resolveAgentAvatarUrl(agent.id, agent.name, agent.iconUrl)} alt={agent.name} />
                  <AvatarFallback
                    className="font-medium rounded-md text-[11px]"
                    style={{ backgroundColor: stringToColor(agent.name), color: "#fff" }}
                  >
                    {agent.name[0]}
                  </AvatarFallback>
                </Avatar>
                <span className="text-[13px] text-[var(--foreground)]/65 font-normal truncate">{agent.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* 对话历史 */}
        <div className="mt-1 pt-1 border-t border-[var(--border)]/30">
          <div className="px-3 py-1 flex items-center">
            <span className="text-[clamp(11px,calc(12px*var(--sidebar-scale,1)),14px)] font-semibold tracking-wider uppercase text-[var(--text-secondary)]/80">
              对话历史
            </span>
          </div>
        </div>
      </div>}

      {/* 对话列表 — 高度受限，内部滚动，自然延伸至底部固定区域上方 */}
      {compact && !square && historySearch}
      <div className="sidebar-scroll min-h-0 overflow-y-auto flex-1">

          {visibleConversations.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <MessageSquare className="w-8 h-8 mx-auto mb-2 text-[var(--text-secondary)] opacity-40" />
              <p className="text-[12px] text-[var(--text-secondary)]">{historyTerm ? "没有找到匹配的对话" : "暂无对话记录"}</p>
            </div>
          ) : (
            <div className="sidebar-conv-list">
              {/* 广场与对话页共用历史列表。保留原有行高与头像尺寸。 */}
            {visibleConversations.map((conv, index) => {
              // 从 agents 列表同步获取最新的智能体信息
              // 优先按 id 查找，回退按 botId 查找（处理 chat/route 存储 Coze botId 的情况）
              const convAgent = agents.find((a) => a.id === conv.agentId) || agents.find((a) => a.botId && a.botId === conv.agentId);
              const agentName = convAgent?.name || conv.agentName || "智能体";
              const fallbackAgentIcon = getSemanticAgentAvatarFallback(conv.agentId || conv.id, agentName);
              const agentIcon = resolveAgentAvatarUrl(convAgent?.id || conv.agentId || conv.id, agentName, convAgent?.iconUrl || conv.agentIconUrl || "");
              const agentFirstChar = agentName[0] || "?";
              const isActive = view === "chat" && activeConversationId === conv.id;
              const hasDraft = draftIds.has(conv.id);
              // 格式化时间
              const timeStr = formatConversationTime(conv.updatedAt || conv.createdAt);
              const title = square ? conversationTitle(conv) : agentName;
              const original = title === agentName ? conv.lastMessage?.trim() || "新对话" : title;
              const hit = square && historyTerm && ![agentName, original].some(t => t.toLocaleLowerCase().includes(historyTerm))
                ? [conv.title, conv.lastMessage, conv.agentName].find(t => t?.toLocaleLowerCase().includes(historyTerm)) : "";
              const summary = hit ? (hit.toLocaleLowerCase().indexOf(historyTerm) > 12 ? "…" : "") +
                hit.slice(Math.max(0, hit.toLocaleLowerCase().indexOf(historyTerm) - 12)).slice(0, 160) : original;
              const label = square ? `${agentName} · ${summary}` : agentName;
              const group = dateGroup(conv.updatedAt || conv.createdAt);
              const previous = visibleConversations[index - 1];
              return (
                <Fragment key={conv.id}>
                {square && (!previous || group !== dateGroup(previous.updatedAt || previous.createdAt)) && <div className="sq-day">{group}</div>}
                <div className={`sidebar-conv-item${isActive ? " active" : ""}`}>
                  <button type="button"
                    data-preview={square ? summary : undefined}
                    aria-label={`打开对话：${label}${hasDraft ? "，有草稿" : ""}，${timeStr}`}
                    aria-current={isActive ? "true" : undefined}
                    className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
                    onClick={() => handleSelectConversation(conv.id)} />
                  {/* 删除按钮 — hover 行才浮现，浮于右端 */}
                  <button className="sidebar-conv-delete"
                    type="button"
                    onClick={() => setRemoval({ id: conv.id, name: title, owner: composerDraftsRef })}
                    title="删除对话"
                    aria-label={`删除对话：${label}`}>
                    <svg className="sidebar-conv-delete-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    </svg>
                  </button>
                                {/* 智能体头像 — 视频任务用Film图标 */}
                  <Avatar data-testid={`sidebar-history-avatar-${conv.id}`} className="shrink-0 rounded-lg" style={{ width: "calc(30px * var(--sidebar-scale, 1))", height: "calc(30px * var(--sidebar-scale, 1))", minWidth: "28px", minHeight: "28px" }}>
                    {conv.source === "video" ? (
                      <AvatarFallback
                        className="font-medium rounded-md"
                        style={{
                          fontSize: `calc(${10 * sidebarFontSize}px * var(--sidebar-scale, 1))`,
                          backgroundColor: "var(--primary)",
                          color: "#fff",
                        }}
                      >
                        <Film style={{ width: `calc(${10 * sidebarFontSize}px * var(--sidebar-scale, 1))`, height: `calc(${10 * sidebarFontSize}px * var(--sidebar-scale, 1))` }} />
                      </AvatarFallback>
                    ) : (
                      <>
                        <AvatarImage
                          src={agentIcon}
                          alt={agentName}
                          onError={(event) => {
                            const image = event.currentTarget;
                            if (image.dataset.fallback !== "1") {
                              image.dataset.fallback = "1";
                              image.src = fallbackAgentIcon;
                            }
                          }}
                        />
                        <AvatarFallback
                          className="font-medium rounded-md"
                          style={{
                            fontSize: `calc(${10 * sidebarFontSize}px * var(--sidebar-scale, 1))`,
                            backgroundColor: stringToColor(agentName),
                            color: "#fff",
                          }}
                        >
                          {agentFirstChar}
                        </AvatarFallback>
                      </>
                    )}
                  </Avatar>
                  {/* 第一行保留智能体和时间，下一行展示当前对话摘要。 */}
                  <span className="sidebar-conv-text">
                    <span className="sidebar-conv-name" title={agentName} style={{ fontSize: "clamp(13px, calc(14px * var(--sidebar-scale, 1)), 17px)" }}>{!square && hasDraft && <span className="mr-1 text-[var(--primary)]">草稿</span>}{square ? highlightHistory(agentName, historyTerm) : agentName}</span>
                    {square && (
                      <span className="sq-subject" title={summary}>
                        {hasDraft && <span className="mr-1 text-[var(--primary)]">草稿</span>}{highlightHistory(summary, historyTerm)}
                      </span>
                    )}
                    {timeStr && (
                      <span className="sidebar-conv-time" title={new Date(conv.updatedAt || conv.createdAt || 0).toLocaleString("zh-CN")} style={{ fontSize: "clamp(10px, calc(11px * var(--sidebar-scale, 1)), 13px)" }}>{timeStr}</span>
                    )}
                  </span>
                </div>
                </Fragment>
              );
            })}
            </div>
          )}

      </div>
      </>}</HistoryDock>

      {/* 广场账号只占应用导航底部，历史独立延伸到视口下沿。 */}
      <div
        className="sq-account mt-auto shrink-0"
        data-rail={(square && !square.expanded) || undefined}
        style={{
          borderTop: '1px solid color-mix(in srgb, var(--sidebar-border) 60%, transparent)',
        }}
      >
        {/* 用户菜单 — 玻璃卡：触发器与通知铃铛兄弟布局 */}
        <div className="sidebar-glass-card hoverable mx-2 mb-1.5 mt-2 rounded-xl flex items-center gap-1 pl-2.5 pr-1 py-1.5 transition-all duration-300">
          <SidebarAccount square={!!square} expanded={square?.expanded} authority={authority} onNavigate={onNavigate} chat={view === "chat"}
            onFavorites={square && canUseMarketplace ? () => {
              dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" });
              square.setPanel(null);
              square.showFavorites(true);
            } : undefined}/>
          {!square && <><UserThemeSwitcher menuSide="top" />
          {/* 通知铃铛 — 从积分条迁至用户行，功能分组更清晰 */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(accountNotificationUnread > 0 ? "open-account-notifications" : "open-announcements"))}
            className="sidebar-bell-btn relative grid size-10 shrink-0 place-items-center rounded-lg cursor-pointer transition-colors duration-200"
            title="消息中心"
            aria-label="消息中心"
          >
            <Bell className="text-[var(--text-secondary)]" style={{ width: `calc(15px * var(--sidebar-scale, 1))`, height: `calc(15px * var(--sidebar-scale, 1))` }} />
            {announcementUnread + accountNotificationUnread > 0 && (
              <span
                className="absolute -top-1 -right-1 min-w-[17px] h-[17px] flex items-center justify-center text-white text-[11px] font-bold leading-none px-1"
                style={{
                  background: 'linear-gradient(135deg, #ef4444 0%, #f97316 100%)',
                  borderRadius: '999px',
                  boxShadow: '0 0 8px rgba(239,68,68,0.5)',
                }}
              >
                {announcementUnread + accountNotificationUnread > 99 ? "99+" : announcementUnread + accountNotificationUnread}
              </span>
            )}
          </button></>}
        </div>
      </div>


      <AlertDialog open={Boolean(removal && removal.owner === composerDraftsRef)}
        onOpenChange={open => { if (!open) setRemoval(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这条对话？</AlertDialogTitle>
            <AlertDialogDescription>将删除「{removal?.name}」的这条对话及未发送的草稿，删除后无法恢复。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (removal?.owner === composerDraftsRef) void deleteConversation(removal.id);
            }}>确认删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 预设配置弹窗 */}
      {presetAgent && (
        <PresetDialog
          agentId={presetAgent.id}
          previewToken={auth.token}
          agentName={presetAgent.name}
          agentIconUrl={presetAgent.iconUrl}
          fields={presetAgent.presetFields}
          onStart={handlePresetStart}
          onSkip={handlePresetSkip}
          onClose={handlePresetClose}
        />
      )}
    </div></>
  );
}

// 字符串转颜色
function stringToColor(str: string): string {
  const colors = [
    "#165dff",
    "#00A3FF",
    "#9C6ADE",
    "#FFB020",
    "#E06C75",
    "#4CAF50",
    "#FF6B9D",
    "#5C6BC0",
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}
