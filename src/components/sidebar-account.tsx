"use client";

import { formatCreditBalance } from "@/lib/wallet-display";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ChevronUp, Gift, Heart, LayoutDashboard, LogOut, MessageSquare, Shield } from "lucide-react";
import type { AdminAccessClientState } from "@/lib/admin-governance";
import { useApp } from "@/contexts/app-context";
import { PartnerMenuLink } from "@/components/partner-entry";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FeedbackComposer, feedbackOrigin, type FeedbackOrigin } from "@/components/member-feedback-composer";
import { getClientBootstrapAuthMe } from "@/lib/client-bootstrap-cache";
import { readPaymentWallet, type PaymentWallet } from "@/lib/payment-wallet-client";
import accountMenuStyles from "./sidebar-account-menu.module.css";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Use the signed-in main wallet. A missing or stale response never becomes a zero balance.
function SidebarBalance({ expanded, descriptionId }: { expanded: boolean; descriptionId: string }) {
  const { state: { auth, cashBalance, credits } } = useApp();
  const id = auth.user?.id, token = auth.token;
  const [snapshot, setSnapshot] = useState<{ token: string; wallet: PaymentWallet }>();
  useEffect(() => {
    if (!id || !token) return;
    let current = true;
    function refresh() {
      if (!token || !id) return;
      void readPaymentWallet(token).then(wallet => {
        if (current) setSnapshot(wallet?.userId === id ? { token, wallet } : undefined);
      });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [id, token, cashBalance, credits.remaining]);

  const wallet = snapshot && snapshot.wallet.userId === id && snapshot.token === token ? snapshot.wallet : null;
  const cash = wallet ? "¥" + wallet.cashBalance.toFixed(2) : "—";
  const points = wallet ? formatCreditBalance(wallet.credits) : "—";
  const description = wallet ? "现金余额 " + cash + (expanded ? "，积分 " + points : "") : "暂未获取余额";
  return <span className="sq-wallet" id={descriptionId} title={description} aria-label={description} role="group">
    {expanded ? <>
      <span className="sq-balance">现金<b>{cash}</b></span>
      <span className="sq-points">积分<b>{points}</b></span>
    </> : <span className="sq-balance">{cash}</span>}
  </span>;
}

export function useVerifiedAdministrator() {
  const { state: { auth } } = useApp();
  const [verified, setVerified] = useState<{ id: string; token: string }>();
  const [check, recheck] = useState(0);
  const { user, token, isAuthenticated } = auth;
  const id = user?.id;
  useEffect(() => {
    if (!isAuthenticated || !id || !token || user?.role !== "admin") { setVerified(undefined); return; }
    let pending: AbortController | undefined;
    async function verify() {
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      // Keep a verified identity stable while rechecking this same session. A mismatch or error revokes it.
      try {
        // Join a concurrent route check for this exact session, never reuse a settled identity.
        // Only cancel this consumer. The page may still be waiting on the shared request.
        if (!token) return;
        const res = await getClientBootstrapAuthMe(token, { force: true });
        if (signal.aborted) return;
        const data = res.ok && await res.json();
        if (signal.aborted) return;
        if (!token || !id || data?.user?.id !== id || data?.user?.role !== "admin") {
          setVerified(undefined);
          return;
        }
        const response = await fetch("/api/admin/access-control/self", {
          cache: "no-store", headers: { Authorization: "Bearer " + token }, signal,
        });
        const { access }: Partial<AdminAccessClientState> = response.ok ? await response.json() : {};
        const allowed = access?.authorityStatus === "ready" && access.integrityValid === true
          && access.profileActive === true && (access.adminLevel === "super_admin" || access.adminLevel === "admin");
        if (!signal.aborted) setVerified(allowed ? { token, id } : undefined);
      } catch {
        if (!signal.aborted) setVerified(undefined);
      }
    }
    void verify();
    window.addEventListener("focus", verify);
    return () => { pending?.abort(); window.removeEventListener("focus", verify); };
  }, [isAuthenticated, token, id, user?.role, check]);
  return { isAdmin: !!(isAuthenticated && token && user?.role === "admin" && verified?.token === token && verified.id === id),
    onMenuOpen: (open: boolean) => { if (open && user?.role === "admin") recheck(n => n + 1); } };
}


export function SidebarAccount({ square, expanded, authority, onNavigate, onFavorites, chat }: {
  square: boolean; expanded?: boolean; authority: ReturnType<typeof useVerifiedAdministrator>;
  onNavigate?: () => void; onFavorites?: () => void; chat?: boolean;
}) {
  const { state: { auth, activeConversationId }, logout } = useApp();
  const router = useRouter();
  const user = auth.user;
  const walletDescription = useId();
  const accountMenuTrigger = useRef<HTMLButtonElement>(null);
  const [feedbackSource,setFeedbackSource] = useState<{ owner: string; origin: FeedbackOrigin } | null>(null);
  useEffect(() => { setFeedbackSource(null); }, [user?.id]);
  const { isAdmin, onMenuOpen } = authority;
  const roleLabel = isAdmin ? "管理员" : user?.role === "admin" ? "用户" : "普通会员";
  const handleLogout = () => {
    // 完整清理登录凭据，再清除“已进入应用”标记。
    // 首页与应用广场共用 `/`，必须硬导航才能让 Home 重新读取 sessionStorage，
    // 否则只 dispatch LOGOUT 会继续停在应用层并显示登录界面。
    logout();
    try {
      sessionStorage.removeItem("entered_app");
      sessionStorage.removeItem("trial_dialog_dismissed");
    } catch {}
    window.location.replace("/");
  };

  return <>
    {feedbackSource && feedbackSource.owner === user?.id && auth.token && <FeedbackComposer key={user.id} token={auth.token} origin={feedbackSource.origin} close={()=>setFeedbackSource(null)}/>}
    <DropdownMenu modal={false} onOpenChange={onMenuOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          ref={accountMenuTrigger}
          data-testid="sidebar-user-menu-trigger"
          aria-label="打开账号菜单"
          aria-describedby={square ? walletDescription : undefined}
          title={square ? [user?.displayName, roleLabel].filter(Boolean).join(" · ") : undefined}
          className="user-menu-btn flex-1 min-w-0 flex items-center gap-2.5 px-0.5 py-1 rounded-lg cursor-pointer"
        >
        <Avatar
          className="rounded-full transition-all duration-300"
          style={{
            width: `calc(30px * var(--sidebar-scale, 1))`,
            height: `calc(30px * var(--sidebar-scale, 1))`,
            minWidth: '24px',
            minHeight: '24px',
            boxShadow: '0 0 0 1.5px color-mix(in srgb, var(--sb-primary) 55%, transparent), 0 0 10px color-mix(in srgb, var(--sb-primary) 28%, transparent)',
          }}
        >
          {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.displayName || "用户头像"} />}
          <AvatarFallback className="text-white font-bold rounded-full" style={{ background: 'var(--sb-gradient)', fontSize: `calc(13px * var(--sidebar-scale, 1))` }}>
            {user?.displayName?.[0] || "U"}
          </AvatarFallback>
        </Avatar>
        {square ? <>
          <span className="sq-identity"><strong>{user?.displayName}</strong><SidebarBalance expanded={!!expanded} descriptionId={walletDescription}/></span>
          <span className="sq-role" data-admin={isAdmin || undefined}>{roleLabel}</span>
          {expanded ? <ChevronUp size={16}/> : <ChevronRight size={16}/>}
        </> : <><div className="flex-1 text-left min-w-0 flex flex-col items-start gap-px">
          <div className="flex items-center gap-1.5 w-full min-w-0">
            <p className="text-[clamp(12px,calc(13px*var(--sidebar-scale,1)),16px)] font-semibold text-[var(--foreground)] truncate leading-tight">{user?.displayName}</p>
            <span
              className="inline-flex items-center min-h-5 px-1.5 py-px rounded-md text-[11px] font-bold shrink-0"
              style={{
                background: isAdmin ? 'var(--sb-gradient)' : 'color-mix(in srgb, var(--sb-primary) 12%, transparent)',
                color: isAdmin ? '#ffffff' : 'var(--sb-primary)',
                letterSpacing: '0.05em',
                boxShadow: isAdmin ? '0 1px 5px color-mix(in srgb, var(--sb-primary) 35%, transparent)' : 'none',
              }}
            >
              {isAdmin ? "管理员" : "用户"}
            </span>
          </div>
          <span className="sb-user-caption">个人中心</span>
        </div>
        <ChevronDown className="w-4 h-4 text-[var(--text-secondary)] shrink-0 transition-transform duration-300" /></>}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align={square ? (expanded ? "center" : "end") : "start"}
      alignOffset={square ? 0 : -11}
      side={square && !expanded ? "right" : "top"}
      sideOffset={square ? (expanded ? 8 : 12) : 13}
      collisionPadding={square ? (expanded ? 8 : 12) : undefined}
      data-square-account={square ? "" : undefined}
      data-testid="sidebar-account-menu"
      onInteractOutside={(event) => {
        const target = event.detail.originalEvent.target;
        // The trigger toggles the menu itself, even during its closing transition.
        if (target instanceof Node && accountMenuTrigger.current?.contains(target)) event.preventDefault();
      }}
      className={`${accountMenuStyles.menu} w-56 rounded-xl border-[var(--border)] bg-[var(--popover)] p-1.5 text-[var(--foreground)] shadow-lg`}
    >
      {square && <div className="sq-user-info">
        <Avatar aria-hidden="true">
          {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt=""/>}
          <AvatarFallback>{user?.displayName?.[0] || "U"}</AvatarFallback>
        </Avatar>
        <strong title={user?.displayName}>{user?.displayName}</strong>
        <span className="sq-role" data-admin={isAdmin || undefined}>{roleLabel}</span>
      </div>}
      <DropdownMenuItem onSelect={() => router.push("/profile")} className="font-semibold">
        <LayoutDashboard aria-hidden="true" className="text-[var(--primary)]" />
        <span>个人中心</span>
        <ChevronRight aria-hidden="true" className="size-4" />
      </DropdownMenuItem>
      {onFavorites && <DropdownMenuItem onSelect={onFavorites}><Heart size={16}/><span>我的收藏</span></DropdownMenuItem>}
      {!square && <DropdownMenuItem onSelect={() => router.push("/profile?tab=invitation")}>
        <Gift aria-hidden="true" className="size-4" />
        <span>邀请好友</span>
      </DropdownMenuItem>}
      {user && user.role !== "admin" && <PartnerMenuLink id={user.id} />}
      <DropdownMenuItem onSelect={() => user && setFeedbackSource({ owner: user.id, origin: feedbackOrigin(chat ? activeConversationId : document.querySelector<HTMLElement>("[data-feedback-reference]")?.dataset.feedbackReference) })}>
        <MessageSquare aria-hidden="true" className="size-4" />
        <span>反馈问题</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {isAdmin && (
        <DropdownMenuItem
          data-testid="sidebar-admin-entry"
          onSelect={() => {
            router.push("/admin");
            onNavigate?.();
          }}
        >
          <Shield aria-hidden="true" className="size-4" />
          <span>管理后台</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={handleLogout} variant="destructive">
        <LogOut aria-hidden="true" className="size-4" />
        <span>退出登录</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
    </DropdownMenu>
  </>;
}
