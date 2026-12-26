"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { observeWorkspaceMenu } from "./observe-workspace-menu";
import { workspaceHref } from "./workspace-route";
import { useRouter } from "next/navigation";
import { useApp } from "@/contexts/app-context";
import { useLocalIdList } from "@/hooks/use-local-id-list";
import { useMemberPermissions } from "./member-permission-boundary";
import { applicationLinks, type AppLink } from "./application-links";
export type { AppLink } from "./application-links";
import { requestMarketplaceShowAll } from "@/lib/marketplace-navigation";
import { MANGA_WORKBENCH_AGENT_ID } from "@/lib/virtual-chat-agents";
import type { Conversation } from "@/types/coze";

export const searchAliases: Record<string, string> = {
  clone: "深度复刻 爆款裂变 分镜复刻 元素替换", voice: "配音 语音合成 智音工坊 声音制作",
  create: "视频制作 文生视频 图生视频", storyboard_workbench: "AI 分镜编排 分镜工作台",
};
export const defaultPosters = ["storyboard_workbench", "clone", "voice"];
export function isHistoryRow(conv: Conversation, draftIds: ReadonlySet<string>) {
  return !!conv.id && conv.source !== "video" && conv.agentId !== MANGA_WORKBENCH_AGENT_ID &&
    (draftIds.has(conv.id) || !!conv.lastMessage?.trim() || conv.messages.some(m =>
      m.role === "assistant" && !!(m.content?.trim() || m.reasoningContent?.trim() || m.generatedImages?.length)));
}

// History may only contain the server's last-message preview until a chat is opened.
// Extract a human-readable topic from structured script previews without changing the record.
export function conversationTitle(conv: Conversation) {
  const title = conv.title?.trim();
  const generated = !title || ["新对话", "新建对话", conv.agentName, "与 " + conv.agentName + " 的对话"].includes(title);
  if (!generated && !/^(?:segmented_script|script|content|text)\s*[:：]/i.test(title)) return title;
  const source = (generated ? conv.messages.find(m => m.role === "user")?.content?.trim() || conv.lastMessage : title) || "";
  const intro = source.slice(0, 1024).trim()
    .replace(/^(?:segmented_script|script|content|text)\s*[:：]\s*/i, "")
    .replace(/^[#>*\s]*模式\s*[:：]\s*(?:普通|角色参考)模式[\s*#\-—]*/, "")
    .replace(/^[#>*\s]+/, "");
  const segment = intro.match(/^(?:段落\s*\d+\s*\**\s*[:：]?\s*|\d+[.、．]\s*(?=【))【?([^】\n]+)/)?.[1];
  const asset = intro.match(/^视觉资产\s*[:：]\s*([^*\n]+)/)?.[1];
  const summary = (segment || asset || intro).replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return summary.slice(0, 80) || conv.agentName || "新对话";
}

type NavigationSlot = ReturnType<typeof useMemberPermissions>["navigationMenu"];
// Other consumers (including the phone drawer) read the same account-scoped projection.
function publishMenu(slot: NavigationSlot, menu: NavigationSlot["current"]) {
  slot.current = menu;
  return { slot, menu, failed: !menu };
}

export function usePublishedMenu(enabled: boolean, slot: NavigationSlot) {
  const { state: { auth: { token } } } = useApp();
  const { status } = useMemberPermissions();
  const [response, setResponse] = useState({ slot, menu: slot.current, failed: false });
  const menu = response.slot === slot ? response.menu : slot.current;
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled || !token || status !== "ready") return;
    return observeWorkspaceMenu({
      surface: "square",
      credential: () => token,
      initial: revision > 0 || !slot.current || Date.now() - slot.current.checkedAt > 30_000,
      publish: data => setResponse(publishMenu(slot, data && {
        revision: data.revision, entries: data.entries, checkedAt: Date.now(),
      })),
    });
  }, [enabled, slot, status, token, revision]);

  return { menu, failed: response.slot === slot && response.failed, reload: () => setRevision(n => n + 1) };
}

// The square and chat share one published menu. Responses belong to the current permission slot.
export function useSquare(enabled: boolean, chat: boolean) {
  const { state, dispatch } = useApp();
  const router = useRouter();
  const { navigationMenu: slot, status, snapshot } = useMemberPermissions();
  const { user } = state.auth;
  const owner = enabled ? user?.id : undefined;
  const { ids: recentIds, update: remember } = useLocalIdList("square.recent.v1", enabled && user ? user.id : "");
  const activeAgent = enabled && chat
    ? state.conversations.find(c => c.id === state.activeConversationId)?.agentId : undefined;
  useEffect(() => {
    if (activeAgent) remember(ids => [activeAgent, ...ids.filter(id => id !== activeAgent)].slice(0, 20));
  }, [activeAgent, remember, state.activeConversationId]);
  const { menu, failed, reload } = usePublishedMenu(enabled, slot);

  const [extra, setExtra] = useState<{ slot: typeof slot; links: AppLink[] }>();
  const setShortcuts = useCallback((links: AppLink[]) => setExtra({ slot, links }), [slot]);
  const items = useMemo(() => {
    if (!enabled || !menu || status !== "ready" || !snapshot?.integrityValid) return [];
    const allowed = new Set<string>(snapshot.featureNavigationKeys);
    return applicationLinks(menu.entries, allowed, extra?.slot === slot ? extra.links : []);
  }, [enabled, menu, status, snapshot, slot, extra]);

  const [favoritesRequested, showFavorites] = useState(false);
  useEffect(() => { showFavorites(false); }, [owner]);
  const [panel, setPanel] = useState<"search" | "switch" | null>(null);
  useEffect(() => { setPanel(null); }, [owner, chat, slot]);
  useEffect(() => {
    if (!enabled) return;
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setPanel(chat || !items.some(i => i.key === "marketplace") ? "switch" : "search");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [enabled, chat, items]);

  function go(item: AppLink) {
    setPanel(null);
    if (item.route === "/") {
      if (!chat) requestMarketplaceShowAll();
      dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" });
    } else if (item.external) {
      window.open(item.route, "_blank", "noopener,noreferrer");
    } else router.push(workspaceHref(item.route));
  }
  // Page identity determines the rail on the first render, including browser back/forward.
  // Keep chat history available without reserving a column on small desktops.
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    if (!enabled) return;
    const screen = window.matchMedia("(max-width: 1099px)");
    const sync = () => setNarrow(screen.matches);
    sync();
    screen.addEventListener("change", sync);
    return () => screen.removeEventListener("change", sync);
  }, [enabled]);
  const historyAuto = !chat || narrow;
  return enabled ? { historyAuto, favoritesRequested, showFavorites, expanded: !chat, chat, items, menu, go, panel, setPanel, setShortcuts,
    failed, reload, recentIds,
    directory: items.flatMap(item => [item, ...(item.children || [])]) } : undefined;
}
export type Square = NonNullable<ReturnType<typeof useSquare>>;
