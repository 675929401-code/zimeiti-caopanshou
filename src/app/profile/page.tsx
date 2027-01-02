"use client";

import { formatCreditBalance } from "@/lib/wallet-display";
import { useState, useEffect, useLayoutEffect, useCallback, useRef, Suspense } from "react";
import { MemberFeedbackPanel } from "@/components/member-feedback-panel";
import { feedbackNoticeHref } from "@/lib/member-feedback";
import { notifyPaymentCredited, onlineRechargeNoticeHref, subscribePaymentWallet } from "@/lib/payment-wallet-client";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, ChevronRight, Coins, Copy, CreditCard, Check, Gift, Eye, EyeOff, ReceiptText, RefreshCw, UsersRound, Wallet } from "lucide-react";
import { WalletCardReceipt } from "@/components/wallet-card-receipt";
import { ACCOUNT_NOTICE_READ, announceNoticeRead, isRechargeNotice, rechargeTimeLabel } from "@/lib/recharge-notice-client";
import { RechargeDialog } from "@/components/recharge-dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ProfileTransactions, type ProfileTransaction } from "./profile-transactions";
import { ProfileSecurityActivity } from "./profile-security-activity";
import { InvitationEnvelope } from "./invitation-envelope";
import profileStyles from "./profile-layout.module.css";
import walletStyles from "./wallet-overview.module.css";
import { useApp } from "@/contexts/app-context";
import { ProfileMembershipOffer } from "@/components/member-upgrade-offer";
import { INVITATION_INTEGRITY_COPY, getInvitationShareText, type InvitationMonthlyReward, type InvitationProgress, type InvitationRewardReceipt, type WelcomeOffer, type WelcomeReceipt } from "@/lib/invitation-share";
import { isQqEmail, normalizeQqEmail } from "@/lib/qq-email";
import { USER_PROFILE_AVATAR_PRESETS } from "@/lib/user-profile-avatar";
import { createClientAccountScope, type ClientAccountScope } from "@/lib/client-account-scope";

const profileSections = [
  { label: "资产与卡密", landing: "cami" },
  { label: "邀请好友", landing: "invitation" },
  { label: "账户与安全", landing: "security" },
  { label: "消息与反馈", landing: "announcements" },
] as const;
const messageTabs = [["announcements", "公告"], ["notifications", "站内通知"], ["feedback", "我的反馈"]] as const;
type SecurityAction = "password" | "phone" | "email";
type ProfileSection = typeof profileSections[number]["landing"];
type ProfileTab = ProfileSection | SecurityAction | "overview" | "records" | typeof messageTabs[number][0];

function resolveProfileTab(value: string | null): ProfileTab {
  switch (value) {
    case "recharge": return "cami";
    case "membership": case "overview": return "overview";
    case "invite-progress": return "invitation";
    case "cami": case "records": case "invitation":
    case "security": case "password": case "phone": case "email":
    case "announcements": case "notifications": case "feedback": return value;
    default: return "cami";
  }
}

function sectionFor(tab: ProfileTab): ProfileSection {
  switch (tab) {
    case "password": case "phone": case "email": return "security";
    case "notifications": case "feedback": return "announcements";
    case "overview": case "records": return "cami";
    default: return tab;
  }
}

const assetAnchors: Partial<Record<ProfileTab, string>> = {
  overview: "profile-membership",
  records: "profile-transactions",
};

function profileHref(tab: ProfileTab, fromCommerce: boolean) {
  const params = new URLSearchParams();
  if (tab !== "cami") params.set("tab", tab);
  if (fromCommerce) params.set("from", "commerce");
  return params.size ? "/profile?" + params.toString() : "/profile";
}

const invitationPageSize = 5;
const rewardStageLabel = { registration: "好友注册奖励", activation: "正式会员邀请奖励", monthly: "月度邀请奖励" };

function ProfilePager({ page, hasNext, onChange, disabled = false, label = "分页" }: {
  page: number; hasNext: boolean; onChange: (page: number) => void; disabled?: boolean; label?: string;
}) {
  if (page === 1 && !hasNext) return null;
  return <nav aria-label={label} className="flex items-center justify-end gap-3 text-xs text-[var(--text-secondary)]">
    <Button size="sm" variant="outline" disabled={disabled || page === 1} onClick={() => onChange(page - 1)}>上一页</Button>
    <span>第 {page} 页</span>
    <Button size="sm" variant="outline" disabled={disabled || !hasNext} onClick={() => onChange(page + 1)}>下一页</Button>
  </nav>;
}

interface UserInfo {
  id: string;
  username: string;
  display_name: string;
  phone: string;
  email: string;
  role: string;
  credits: number;
  memberStatus?: string;
  hasPassword?: boolean;
  avatarUrl?: string;
}

interface Announcement {
  id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  created_at: string;
  summary?: string | null;
  priority?: "normal" | "important" | "urgent";
}

interface UserAssets {
  credits: {
    balance: number;
    totalRecharged: number;
    totalConsumed: number;
    totalGifted?: number;
  };
  cash: {
    balance: number;
    totalRecharged: number;
    totalConsumed: number;
    totalGifted?: number;
  };
  recentCreditTransactions: CreditTxRecord[];
  recentCashTransactions: CashTxRecord[];
}

function validUserAssets(value: unknown): value is UserAssets {
  if (!value || typeof value !== "object") return false;
  const data = value as UserAssets;
  return [data.credits,data.cash].every(wallet => wallet &&
    [wallet.balance,wallet.totalRecharged,wallet.totalConsumed].every(Number.isFinite)) &&
    Array.isArray(data.recentCreditTransactions) && Array.isArray(data.recentCashTransactions);
}

interface CreditTxRecord {
  id: string;
  type: string;
  amount: number;
  description: string;
  balance_after: number;
  created_at: string;
  metadata?: {
    agent_name?: string;
    prompt_tokens?: number;
    completion_tokens?: number;
    cached_tokens?: number;
    actual_cost_rmb?: number;
  };
}

interface CashTxRecord {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string;
  reference_id?: string;
  created_at: string;
}

function OverviewWallet({ kind, balance, totals, onRecharge }: {
  kind: "credits" | "cash";
  balance: number;
  totals?: UserAssets["cash"];
  onRecharge: () => void;
}) {
  const cash = kind === "cash";
  const name = cash ? "现金" : "积分";
  const format = (value: number) => cash
    ? value.toLocaleString("zh-CN", { style: "currency", currency: "CNY" })
    : value.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
  const formatTotal = (value?: number) => value === undefined ? "—" : format(value);

  return (
    <section className={walletStyles.card} data-wallet={kind} aria-labelledby={"wallet-heading-" + kind}>
      <h3 className={walletStyles.header} id={"wallet-heading-" + kind}>{name}余额</h3>
      <div className={walletStyles.main}>
        <p className={walletStyles.balance}>{cash ? format(balance) : formatCreditBalance(balance)}{!cash && <span className={walletStyles.unit}>积分</span>}</p>
        <Button size="sm" variant="outline" type="button" aria-haspopup="dialog" onClick={onRecharge}>{name}充值</Button>
      </div>
      <dl className={walletStyles.totals}>
        <div><dt>累计充值</dt><dd>{formatTotal(totals?.totalRecharged)}</dd></div>
        <div><dt>累计赠送</dt><dd>{formatTotal(totals?.totalGifted)}</dd></div>
        <div><dt>累计消耗</dt><dd>{formatTotal(totals?.totalConsumed)}</dd></div>
      </dl>
    </section>
  );
}

function maskSecurityEmail(email: string): string {
  const [local, domain] = normalizeQqEmail(email).split("@");
  if (!local || !domain) return "未绑定";
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(3, Math.min(6, local.length - visible.length)))}@${domain}`;
}

function PasswordField({ id, label, value, onChange, visible, onToggle, autoComplete }: {
  id: string; label: string; value: string; onChange: (value: string) => void;
  visible: boolean; onToggle: () => void; autoComplete: "current-password" | "new-password";
}) {
  return <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
    <div className="relative">
      <Input id={id} type={visible ? "text" : "password"} autoComplete={autoComplete}
        value={value} onChange={event => onChange(event.target.value)} className="pr-10" />
      <button type="button" onClick={onToggle} aria-pressed={visible} aria-label={(visible ? "隐藏" : "显示") + label}
        className="absolute inset-y-1 right-1 grid w-8 place-items-center rounded-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
        {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  </div>;
}

function SecurityCodeField({ id, value, onChange, send, disabled, sending, countdown }: {
  id: string; value: string; onChange: (value: string) => void; send: () => void;
  disabled: boolean; sending: boolean; countdown: number;
}) {
  return <div>
    <label className="mb-1.5 block text-sm font-medium" htmlFor={id}>邮箱验证码</label>
    <div className="flex gap-2">
      <Input id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
        value={value} onChange={event => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
        placeholder="6 位验证码" className="min-w-0" />
      <Button type="button" variant="outline" onClick={send} disabled={disabled || sending || countdown > 0}>
        {sending ? "发送中…" : countdown > 0 ? countdown + " 秒后重发" : "获取验证码"}
      </Button>
    </div>
  </div>;
}

function SecurityMessage({ message }: { message: string }) {
  if (!message) return null;
  const positive = message.includes("成功") || message.includes("已发送");
  return <p role={positive ? "status" : "alert"}
    className={positive ? "text-sm text-[var(--foreground)]" : "text-sm text-[var(--destructive)]"}>{message}</p>;
}

export default function ProfilePage() {
  const { state } = useApp();
  const scopeOwner = useRef(createClientAccountScope());
  const scope = scopeOwner.current.prepare(state.auth);
  useLayoutEffect(() => scopeOwner.current.activate(scope), [scope]);
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-[var(--foreground)]">加载中...</div>}>
      {scope
        ? <ProfilePageContent key={scope.epoch} scope={scope} />
        : <div className="min-h-screen flex items-center justify-center text-[var(--foreground)]" role="status">正在核对登录状态…</div>}
    </Suspense>
  );
}

function ProfilePageContent({ scope }: { scope: ClientAccountScope }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { dispatch, fetchAgents, checkAuth } = useApp();
  const mountedRef = useRef(true);
  const isScopeCurrent = useCallback(() => mountedRef.current && scope.isCurrent(), [scope]);
  const beginRead = useCallback((lane: string) => {
    const isLatest = scope.beginRequest(lane);
    return () => isScopeCurrent() && isLatest();
  }, [isScopeCurrent, scope]);
  // 组件卸载时清理所有倒计时 timer
  const emailTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phoneTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const passwordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (emailTimerRef.current) clearInterval(emailTimerRef.current);
      if (phoneTimerRef.current) clearInterval(phoneTimerRef.current);
      if (passwordTimerRef.current) clearInterval(passwordTimerRef.current);
    };
  }, []);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [assetReadFailed, setAssetReadFailed] = useState(false);
  const [assets, setAssets] = useState<UserAssets | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementRead, setAnnouncementRead] = useState<"loading" | "ready" | "failed">("loading");
  const [loading, setLoading] = useState(true);
  const [hasUnreadAnnouncements, setHasUnreadAnnouncements] = useState(false);
  const [hasUnreadNotifications, setHasUnreadNotifications] = useState(false);
  useEffect(() => {
    const announcements = (event: Event) => setHasUnreadAnnouncements(Number((event as CustomEvent).detail) > 0);
    const notifications = (event: Event) => setHasUnreadNotifications(Number((event as CustomEvent).detail) > 0);
    window.addEventListener("announcement-unread", announcements);
    window.addEventListener("account-notification-unread", notifications);
    window.dispatchEvent(new Event("request-announcement-unread"));
    window.dispatchEvent(new Event("request-account-notification-unread"));
    return () => {
      window.removeEventListener("announcement-unread", announcements);
      window.removeEventListener("account-notification-unread", notifications);
    };
  }, []);
  const [inviteCodePage, setInviteCodePage] = useState(1);
  const [inviteRecordPage, setInviteRecordPage] = useState(1);
  const [inviteRewardPage, setInviteRewardPage] = useState(1);
  const fromCommerce = searchParams.get("from") === "commerce";
  const activeTab = resolveProfileTab(searchParams.get("tab"));
  const activeSection = sectionFor(activeTab);
  const securityAction: SecurityAction | null = activeTab === "password" || activeTab === "phone" || activeTab === "email" ? activeTab : null;
  const securityTrigger = useRef<HTMLButtonElement | null>(null);
  const scrollArea = useRef<HTMLElement | null>(null);
  const profileReady = !loading && Boolean(user);
  useEffect(() => {
    if (!profileReady || activeSection !== "cami") return;
    if (window.location.hash === "#profile-invitations") {
      window.history.replaceState(null, "", profileHref("invitation", fromCommerce));
      scrollArea.current?.scrollTo(0, 0);
      return;
    }
    const anchor = window.location.hash.slice(1) || assetAnchors[activeTab];
    if (!anchor) return;
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [activeTab, activeSection, profileReady, fromCommerce]);
  const selectTab = (tab: ProfileTab, replace = false) => {
    if (tab === activeTab && (tab !== "cami" || !window.location.hash)) {
      if (tab === "cami") scrollArea.current?.scrollTo(0, 0);
      return;
    }
    setNoticeId(null);
    const openSecurityPanel = sectionFor(tab) === "security" && tab !== "security";
    const fromSettings = window.history.state?.profileSecurityFrom === "security";
    if (replace && tab === "security" && securityAction && fromSettings) {
      window.history.back();
      return;
    }
    const url = profileHref(tab, fromCommerce);
    const state = openSecurityPanel && (activeTab === "security" || fromSettings) ? { profileSecurityFrom: "security" } : null;
    if (replace) window.history.replaceState(state, "", url);
    else window.history.pushState(state, "", url);
    if (!openSecurityPanel) scrollArea.current?.scrollTo(0, 0);
  };

  // 卡密兑换相关
  const [camiCode, setCamiCode] = useState("");
  const [camiRedeeming, setCamiRedeeming] = useState(false);
  const camiInFlight = useRef(false);
  const [camiResult, setCamiResult] = useState<{
    success: boolean;
    message: string;
    kind?: "recharge" | "membership";
    alreadyRedeemed?: boolean;
    client_request_id?: string;
    credited_at?: string | null;
    credits?: number;
    cash_balance?: number;
    duration_days?: number | null;
    plan_name?: string;
    allowed_categories?: string[];
  } | null>(null);
  const [cashBalance, setCashBalance] = useState(0);
  const [rechargeType, setRechargeType] = useState<"cash" | "credits" | null>(() =>
    fromCommerce && searchParams.get("recharge") === "cash" ? "cash" : null);

  // 刷新资产数据（充值成功后调用）
  const refreshAssets = useCallback(async () => {
    const isCurrent = beginRead("assets");
    if (!isCurrent()) return;
    const headers = { Authorization: `Bearer ${scope.token}` };
    try {
      const userId = scope.userId;
      const [creditsRes, assetsRes] = await Promise.all([
        userId ? fetch(`/api/credits?user_id=${encodeURIComponent(userId)}&include_transactions=0`, { headers }) : Promise.resolve(null),
        fetch("/api/user/assets", { headers }),
      ]);
      if (!isCurrent()) return;
      if (creditsRes && creditsRes.ok) {
        const creditsData = await creditsRes.json();
        if (!isCurrent()) return;
        setCashBalance(creditsData.cashBalance ?? 0);
      }
      const assetsData: unknown = assetsRes.ok ? await assetsRes.json() : null;
        if (!isCurrent()) return;
        if (validUserAssets(assetsData)) { setAssets(assetsData); setAssetReadFailed(false); }
        else { setAssets(null); setAssetReadFailed(true); }
    } catch { if (isCurrent()) setAssetReadFailed(true); }
  }, [beginRead, scope]);

  // 充值记录相关
  const [txData, setTxData] = useState<{
    transactions: ProfileTransaction[];
    summary: {
      totalCreditsRecharged: number;
      totalCreditsConsumed: number;
      creditBalance: number;
      totalCashRecharged: number;
      totalCashConsumed: number;
      cashBalance: number;
    };
    pagination: { page: number; pageSize: number; total: number; creditTotal: number; cashTotal: number; videoTotal: number; paymentTotal: number };
  } | null>(null);
  const [txError, setTxError] = useState(false);
  const [txLoading, setTxLoading] = useState(false);
  const [txPage, setTxPage] = useState(1);
  const [txAttemptPage, setTxAttemptPage] = useState(1);
  const [txDetail, setTxDetail] = useState<string | null>(null);
  const [txType, setTxType] = useState<"all" | "credits" | "cash">("all");
  const [txDirection, setTxDirection] = useState<"all" | "recharge" | "consume" | "gift" | "membership">("all");
  const txRequestRef = useRef(0);

  // 修改密码
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMsg, setPasswordMsg] = useState("");
  const [passwordEmailCode, setPasswordEmailCode] = useState("");
  const [passwordCodeCountdown, setPasswordCodeCountdown] = useState(0);
  const [sendingPasswordCode, setSendingPasswordCode] = useState(false);
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    if (securityAction !== "password") return;
    return () => {
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordEmailCode("");
      setPasswordMsg("");
      setShowOldPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
    };
  }, [securityAction]);

  // 绑定手机
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneMsg, setPhoneMsg] = useState("");
  const [phoneEmailCode, setPhoneEmailCode] = useState("");
  const [phoneCodeCountdown, setPhoneCodeCountdown] = useState(0);
  const [sendingPhoneCode, setSendingPhoneCode] = useState(false);

  // 绑定邮箱
  const [emailInput, setEmailInput] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailMsg, setEmailMsg] = useState("");
  const [emailCodeCountdown, setEmailCodeCountdown] = useState(0);
  const [sendingEmailCode, setSendingEmailCode] = useState(false);

  // 头像
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState("");
  const [avatarStatus, setAvatarStatus] = useState<"idle" | "success" | "error">("idle");
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const avatarTrigger = useRef<HTMLButtonElement | null>(null);

  // 邀请码相关
  const [inviteCodes, setInviteCodes] = useState<Array<{ id: string; code: string; is_used: boolean; used_at: string | null; created_at: string }>>([]);
  const [inviteRecords, setInviteRecords] = useState<InvitationProgress[]>([]);
  const [inviteStats, setInviteStats] = useState<{ totalInvited: number; awaitingCount: number; formalCount: number; vipCount: number } | null>(null);
  const [monthlyReward, setMonthlyReward] = useState<InvitationMonthlyReward | null>(null);
  const [invitePayouts, setInvitePayouts] = useState<{ records: InvitationRewardReceipt[]; incomplete: boolean } | null>(null);
  const [invitationReadFailed, setInvitationReadFailed] = useState(false);
  const [inviteCodesRead, setInviteCodesRead] = useState<"loading" | "ready" | "failed">("loading");
  const [inviteBenefitsFailed, setInviteBenefitsFailed] = useState(false);
  const [invitationRefreshing, setInvitationRefreshing] = useState(false);
  const invitationRequest = useRef<AbortController | null>(null);
  const [inviteQuota, setInviteQuota] = useState({
    monthlyLimit: 6,
    issuedThisMonth: 0,
    remainingThisMonth: 6,
    resetsAt: "",
    canGenerate: true,
  });
  const [welcome,setWelcome]=useState<{offer:WelcomeOffer;receipt:WelcomeReceipt|null} | null>(null);

  const [generatingCode, setGeneratingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const inviteOwnerEligible = user?.role === "admin" || user?.memberStatus === "active";
  const availableInviteCode = inviteCodes.find(code => !code.is_used);
  const usedInviteCodes = inviteCodes.filter(code => code.is_used);

  // 通知中心
  const [noticeCursors, setNoticeCursors] = useState<(string | null)[]>([null]);
  const [noticeNextCursor, setNoticeNextCursor] = useState<string | null>(null);
  const [noticeId, setNoticeId] = useState<string | null>(null);
  const [noticeRead, setNoticeRead] = useState<"loading" | "ready" | "failed">("loading");
  const noticeCursor = noticeCursors[noticeCursors.length - 1];
  const [userNotifications, setUserNotifications] = useState<Array<{
    id: string; type: string; title: string; content: string;
    has_cami_code: boolean; is_read: boolean; created_at: string; credited_at?: string | null; metadata?: Record<string, unknown>;
    cami_status?: "redeemed" | "expired" | "unavailable" | null;
  }>>([]);

  const getToken = () => scope.token;

  useEffect(() => {
    void loadData();
    // The outer scope key remounts all profile state after any auth change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadData = async () => {
    const isCurrent = beginRead("profile-data");
    if (!isCurrent()) return;
    try {
      setLoading(true);
      const headers = { Authorization: `Bearer ${scope.token}` };

      // 先获取用户信息（包含积分）
      const meRes = await fetch("/api/auth/me", { headers, cache: "no-store" });
      if (!isCurrent()) return;

      let userData: Record<string, unknown> | null = null;
      if (meRes.ok) {
        const meData = await meRes.json();
        if (!isCurrent()) return;
        userData = meData.user;
        if (userData?.id !== scope.userId) return;
        if (userData) {
          setUser({
            id: userData.id as string,
            username: userData.username as string,
            display_name: (userData.displayName || userData.display_name || userData.username) as string,
            phone: (userData.phone || "") as string,
            email: (userData.email || "") as string,
            role: userData.role as string,
            credits: userData.credits as number,
            memberStatus: (userData.memberStatus || userData.member_status) as string | undefined,
            hasPassword: userData.hasPassword as boolean | undefined,
            avatarUrl: (userData.avatarUrl || "") as string,
          });
          setPhoneInput("");
          setEmailInput((userData.email || "") as string);
        }
      } else {
        router.push("/");
        return;
      }

      const creditsRes = await fetch("/api/credits?user_id=" + encodeURIComponent(scope.userId) + "&include_transactions=0", { headers }).catch(() => null);
      if (!isCurrent()) return;

      // /api/credits 同时返回 credits + cashBalance + transactions
      if (creditsRes && creditsRes.ok) {
        const creditsData = await creditsRes.json();
        if (!isCurrent()) return;
        setCashBalance(creditsData.cashBalance ?? 0);
      }

      // 获取用户资产概览（充值/消耗/余额统计）
      try {
        const assetsRes = await fetch("/api/user/assets", { headers });
        if (!isCurrent()) return;
        const assetsData: unknown = assetsRes.ok ? await assetsRes.json() : null;
        if (!isCurrent()) return;
        if (validUserAssets(assetsData)) { setAssets(assetsData); setAssetReadFailed(false); }
        else { setAssets(null); setAssetReadFailed(true); }
      } catch { if (isCurrent()) setAssetReadFailed(true); }

    } catch (err) {
      if (!isCurrent()) return;
      console.error("Failed to load profile data:", err);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const loadAnnouncements = useCallback(async () => {
    const isCurrent = beginRead("announcements");
    setAnnouncementRead("loading");
    try {
      const response = await fetch("/api/announcements");
      if (!response.ok) throw new Error("ANNOUNCEMENTS_UNAVAILABLE");
      const data = await response.json();
      if (!isCurrent()) return;
      setAnnouncements(data.announcements || []);
      setAnnouncementRead("ready");
    } catch {
      if (isCurrent()) setAnnouncementRead("failed");
    }
  }, [beginRead]);

  useEffect(() => {
    if (activeTab === "announcements") void loadAnnouncements();
  }, [activeTab, loadAnnouncements]);

  // 以真实 API 筛选充值或消费记录。
  const loadTransactions = async (page = 1) => {
    const isCurrent = beginRead("transactions");
    if (!isCurrent()) return;
    const requestId = ++txRequestRef.current;
    setTxAttemptPage(page);
    try {
      setTxError(false);
      setTxLoading(true);
      const token = getToken();
      const params = new URLSearchParams({
        type: txDirection === "membership" ? "all" : txType,
        page: page.toString(),
        pageSize: "5",
        transactionType: txDirection,
      });
      const res = await fetch(`/api/user/transactions?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!isCurrent()) return;
      if (!res.ok) throw new Error("TRANSACTIONS_UNAVAILABLE");
      {
        const data = await res.json();
        if (!data.success) throw new Error("TRANSACTIONS_UNAVAILABLE");
        if (!isCurrent()) return;
        if (requestId !== txRequestRef.current) return;
        setTxData(data.data);
        setTxPage(page);
        setTxDetail(null);
      }
    } catch (err) {
      if (!isCurrent()) return;
      if (requestId === txRequestRef.current) setTxError(true);
    } finally {
      if (isCurrent() && requestId === txRequestRef.current) setTxLoading(false);
    }
  };

  // 当筛选条件变化时重新加载
  useEffect(() => {
    if (activeSection === "cami") {
      setTxData(null);
      loadTransactions(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, txType, txDirection]);

  useEffect(() => {
    if (activeTab !== "notifications") return;
    const refresh=()=>void loadUserNotifications();
    refresh();
    window.addEventListener(ACCOUNT_NOTICE_READ,refresh);
    return ()=>window.removeEventListener(ACCOUNT_NOTICE_READ,refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, noticeCursor]);

  useEffect(() => subscribePaymentWallet(id => {
    if (id !== scope.userId) return;
    void refreshAssets();
    if (activeSection === "cami") void loadTransactions(1);
    if (activeTab === "notifications") void loadUserNotifications();
    // The active tab and filters decide which live member view to refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [activeSection, activeTab, refreshAssets, scope.userId, txType, txDirection]);

  const loadInvitationData = useCallback(async (replacePending = false) => {
    if (!isScopeCurrent() || (invitationRequest.current && !replacePending)) return;
    invitationRequest.current?.abort();
    const controller = new AbortController();
    invitationRequest.current = controller;
    const isCurrent = beginRead("invitations");
    setInvitationRefreshing(true);
    const headers = { Authorization: "Bearer " + scope.token };
    const read = async (path: string) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (controller.signal.aborted || !isCurrent()) break;
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        const response = await fetch("/api/invitation/" + path, { headers, cache: "no-store", signal }).catch(() => null);
        if (controller.signal.aborted || !isCurrent()) break;
        if (response?.ok) {
          const data = await response.json();
          if (data.success) return data;
          break;
        }
        if (response && response.status < 500 && response.status !== 429) break;
      }
      throw new Error("INVITATION_UNAVAILABLE");
    };

    try {
      const [codes, progress, benefits] = await Promise.allSettled([read("my-codes"), read("records"), read("benefits")]);
      if (!isCurrent() || controller.signal.aborted) return;

      setInviteCodesRead(previous => codes.status === "fulfilled" || previous === "ready" ? "ready" : "failed");
      if (codes.status === "fulfilled") {
        const nextCodes: typeof inviteCodes = codes.value.codes;
        setInviteCodes(nextCodes);
        if (codes.value.quota) setInviteQuota(codes.value.quota);
        setInviteCodePage(page => Math.min(page, Math.max(1, Math.ceil(nextCodes.filter(code => code.is_used).length / 3))));
      }
      setInvitationReadFailed(progress.status === "rejected");
      if (progress.status === "fulfilled") {
        setInviteRecords(progress.value.records);
        setInviteStats(progress.value.stats);
        setMonthlyReward(progress.value.monthlyReward ?? null);
        setInviteRecordPage(page => Math.min(page, Math.max(1, Math.ceil(progress.value.records.length / invitationPageSize))));
        const payoutRecords: InvitationRewardReceipt[] = progress.value.rewardHistory ?? [];
        setInvitePayouts({ records: payoutRecords, incomplete: progress.value.rewardHistoryIncomplete === true });
        setInviteRewardPage(page => Math.min(page, Math.max(1, Math.ceil(payoutRecords.length / invitationPageSize))));
      }
      setInviteBenefitsFailed(benefits.status === "rejected");
      if (benefits.status === "fulfilled") {
        setWelcome({ offer: benefits.value.offer, receipt: benefits.value.receipt });
      }
    } finally {
      if (invitationRequest.current === controller) {
        invitationRequest.current = null;
        if (isCurrent()) setInvitationRefreshing(false);
      }
    }
  }, [beginRead, isScopeCurrent, scope.token]);

  useEffect(() => {
    if (activeSection !== "invitation") return;
    void loadInvitationData();
    const refreshVisible = () => { if (document.visibilityState === "visible") void loadInvitationData(); };
    const timer = window.setInterval(refreshVisible, 20000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      invitationRequest.current?.abort();
      invitationRequest.current = null;
    };
  }, [activeSection, loadInvitationData]);

  // 加载用户通知
  const loadUserNotifications = async () => {
    const isCurrent = beginRead("notifications");
    if (!isCurrent()) return;
    const token = getToken();
    const headers = { Authorization: `Bearer ${token}` };
    setNoticeRead("loading");
    const params = new URLSearchParams({ limit: "5" });
    if (noticeCursor) params.set("cursor", noticeCursor);
    try {
      const res = await fetch(`/api/notifications/user?${params}`, { headers, cache: "no-store" });
      if (!res.ok) throw Error("NOTIFICATIONS_UNAVAILABLE");
      const data = await res.json();
      if (!isCurrent()) return;
      setUserNotifications(data.notifications);
      setNoticeNextCursor(data.nextCursor || null);
      setNoticeRead("ready");
    } catch {
      if (isCurrent()) setNoticeRead("failed");
    }
  };

  // 凭通知 ID 兑换已绑定的激活卡；卡密明文永不进入浏览器。
  const handleRedeemCamiFromNotification = async (notificationId: string) => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    try {
      const token = getToken();
      const res = await fetch("/api/cami", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": `cami-notification:${notificationId}`,
        },
        body: JSON.stringify({ notificationId, client_request_id: `cami-notification:${notificationId}` }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (data.success) {
        setUserNotifications(current => current.map(notification => notification.id === notificationId
          ? { ...notification, cami_status: "redeemed" }
          : notification));
        alert(data.message || "会员激活成功！");
        notifyPaymentCredited(token, true);
        // 标记通知已读
        await fetch("/api/notifications/user", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ notificationId }),
        });
        if (!isCurrent()) return;
        void loadUserNotifications();
        await checkAuth();
        if (isCurrent()) await fetchAgents();
      } else {
        alert(data.error || "卡密兑换失败");
      }
    } catch {
      if (!isCurrent()) return;
      alert("网络错误，请重试");
    }
  };

  const handleMarkUserNotificationRead = async (notificationId: string) => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    const token = getToken();
    try {
      const response = await fetch("/api/notifications/user", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ notificationId }),
      });
      if (!isCurrent()) return;
      const receipt = await response.json();
      if (!isCurrent()) return;
      if (!response.ok || receipt?.success !== true || receipt.status !== "read" ||
        receipt.notificationId !== notificationId || typeof receipt.readAt !== "string" || !Number.isFinite(Date.parse(receipt.readAt))) {
        throw new Error("已读状态保存失败");
      }
      setUserNotifications((current) => current.map((notification) => notification.id === notificationId
        ? { ...notification, is_read: true }
        : notification));
      announceNoticeRead();
    } catch {
      if (!isCurrent()) return;
      alert("已读状态保存失败，请稍后重试");
    }
  };

  const handleGenerateCode = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    if (!inviteOwnerEligible) {
      alert("邀请码仅向有效期内的正式会员开放；体验会员或未激活账号不能生成邀请码。");
      return;
    }
    if (inviteCodes.some((code) => !code.is_used)) {
      alert("当前一次性邀请码尚未使用；好友注册成功后才能生成下一枚。");
      return;
    }
    setGeneratingCode(true);
    try {
      const token = getToken();
      const res = await fetch("/api/invitation/generate", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (data.success) {
        if (data.quota) setInviteQuota(data.quota);
        await loadInvitationData(true);
        if (!isCurrent()) return;
      } else {
        if (data.quota) setInviteQuota(data.quota);
        alert(data.error || "生成邀请码失败");
      }
    } catch {
      if (!isCurrent()) return;
      alert("网络错误，请重试");
    } finally {
      if (isCurrent()) setGeneratingCode(false);
    }
  };

  // 复制完整邀请说明，好友打开链接后邀请码会自动填入注册表单。
  const handleCopyCode = async (code: string) => {
    if (!isScopeCurrent()) return;
    try {
      const shareText = await getInvitationShareText(code);
      if (!isScopeCurrent()) return;
      await navigator.clipboard.writeText(shareText);
      if (!isScopeCurrent()) return;
      setCopiedCode(code);
      setTimeout(() => { if (isScopeCurrent()) setCopiedCode(null); }, 2000);
    } catch {
      if (isScopeCurrent()) alert("未能复制邀请说明，请检查网络和剪贴板权限后重试。");
    }
  };

  const handleSendPasswordCode = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setPasswordMsg("");
    if (!user?.email || !isQqEmail(user.email)) {
      setPasswordMsg("请先绑定已验证的QQ邮箱");
      return;
    }
    if (passwordCodeCountdown > 0) return;
    setSendingPasswordCode(true);
    try {
      const token = getToken();
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "send_code" }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (!res.ok) {
        setPasswordMsg(data.error || "验证码发送失败");
        return;
      }
      setPasswordCodeCountdown(60);
      const timer = setInterval(() => {
        if (!isCurrent()) { clearInterval(timer); return; }
        setPasswordCodeCountdown((previous) => {
          if (previous <= 1) {
            clearInterval(timer);
            passwordTimerRef.current = null;
            return 0;
          }
          return previous - 1;
        });
      }, 1000);
      passwordTimerRef.current = timer;
      setPasswordMsg("验证码发送成功，请查收当前QQ邮箱");
    } catch {
      if (!isCurrent()) return;
      setPasswordMsg("网络错误");
    } finally {
      if (isCurrent()) setSendingPasswordCode(false);
    }
  };

  const handleChangePassword = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setPasswordMsg("");
    if (!newPassword || !confirmPassword) {
      setPasswordMsg("请填写所有字段");
      return;
    }
    // 已有密码时需要验证旧密码
    if (user?.hasPassword !== false && !oldPassword) {
      setPasswordMsg("请输入当前密码");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg("两次输入的新密码不一致");
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordMsg("新密码至少8位，且需同时包含字母和数字");
      return;
    }
    if (!passwordEmailCode) {
      setPasswordMsg("请输入QQ邮箱验证码");
      return;
    }

    try {
      const token = getToken();
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "change", oldPassword, newPassword, emailCode: passwordEmailCode }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (data.success) {
        setPasswordMsg("密码保存成功");
        setUser(previous => previous ? { ...previous, hasPassword: true } : previous);
        setOldPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordEmailCode("");
      } else {
        setPasswordMsg(data.error || "修改失败");
      }
    } catch {
      if (!isCurrent()) return;
      setPasswordMsg("网络错误");
    }
  };

  const handleSendPhoneCode = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setPhoneMsg("");
    if (!phoneInput || !/^1[3-9]\d{9}$/.test(phoneInput)) {
      setPhoneMsg("请输入正确的手机号");
      return;
    }
    if (!user?.email || !isQqEmail(user.email)) {
      setPhoneMsg("请先绑定QQ安全邮箱");
      return;
    }
    if (phoneCodeCountdown > 0) return;

    setSendingPhoneCode(true);
    try {
      const token = getToken();
      const res = await fetch("/api/auth/change-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "send_code", phone: phoneInput }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (!res.ok) {
        setPhoneMsg(data.error || "验证码发送失败");
        return;
      }
      setPhoneMsg(data.message || "验证码已发送至当前安全邮箱");
      setPhoneCodeCountdown(60);
      const timer = setInterval(() => {
        if (!isCurrent()) { clearInterval(timer); return; }
        setPhoneCodeCountdown(previous => {
          if (previous <= 1) {
            clearInterval(timer);
            phoneTimerRef.current = null;
            return 0;
          }
          return previous - 1;
        });
      }, 1000);
      phoneTimerRef.current = timer;
    } catch {
      if (!isCurrent()) return;
      setPhoneMsg("网络错误");
    } finally {
      if (isCurrent()) setSendingPhoneCode(false);
    }
  };

  const handleBindPhone = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setPhoneMsg("");
    if (!phoneInput || !/^1[3-9]\d{9}$/.test(phoneInput)) {
      setPhoneMsg("请输入正确的手机号");
      return;
    }
    if (phoneEmailCode.length !== 6) {
      setPhoneMsg("请输入6位QQ邮箱验证码");
      return;
    }

    try {
      const token = getToken();
      const res = await fetch("/api/auth/change-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "change", phone: phoneInput, emailCode: phoneEmailCode }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (!res.ok) {
        setPhoneMsg(data.error || "手机号更新失败");
        return;
      }
      setUser(prev => prev ? { ...prev, phone: phoneInput } : prev);
      setPhoneEmailCode("");
      setPhoneInput("");
      setPhoneMsg("手机号更新成功");
      await checkAuth();
      if (!isCurrent()) return;
    } catch {
      if (!isCurrent()) return;
      setPhoneMsg("网络错误");
    }
  };

  // 发送邮箱验证码
  const handleSendEmailCode = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setEmailMsg("");
    if (!emailInput) {
      setEmailMsg("请输入QQ邮箱");
      return;
    }
    if (!isQqEmail(emailInput)) {
      setEmailMsg("请输入QQ邮箱（例如 123456789@qq.com）");
      return;
    }
    if (emailCodeCountdown > 0) return;

    setSendingEmailCode(true);
    try {
      const token = getToken();
      const res = await fetch("/api/auth/bind-email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "send_code", email: normalizeQqEmail(emailInput) }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;

      if (!res.ok) {
        setEmailMsg(data.error || "发送失败");
        return;
      }

      setEmailCodeCountdown(60);
      const timer = setInterval(() => {
        if (!isCurrent()) { clearInterval(timer); return; }
        setEmailCodeCountdown(prev => {
          if (prev <= 1) {
            clearInterval(timer);
            emailTimerRef.current = null;
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      emailTimerRef.current = timer;
    } catch {
      if (!isCurrent()) return;
      setEmailMsg("网络错误");
    } finally {
      if (isCurrent()) setSendingEmailCode(false);
    }
  };

  // 绑定邮箱
  const handleBindEmail = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    setEmailMsg("");
    if (!emailInput) {
      setEmailMsg("请输入QQ邮箱");
      return;
    }
    if (!isQqEmail(emailInput)) {
      setEmailMsg("请输入QQ邮箱（例如 123456789@qq.com）");
      return;
    }
    if (!emailCode) {
      setEmailMsg("请输入验证码");
      return;
    }

    try {
      const token = getToken();
      const res = await fetch("/api/auth/bind-email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: "bind",
          email: normalizeQqEmail(emailInput),
          code: emailCode,
        }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (data.success) {
        setUser(prev => prev ? { ...prev, email: normalizeQqEmail(emailInput) } : prev);
        setEmailMsg("QQ邮箱验证并绑定成功");
        setEmailCode("");
      } else {
        setEmailMsg(data.error || "绑定失败");
      }
    } catch {
      if (!isCurrent()) return;
      setEmailMsg("网络错误");
    }
  };

  const saveAvatarPreset = async (presetUrl: string) => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarMsg("");
    setAvatarStatus("idle");
    try {
      const res = await fetch("/api/auth/avatar", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ presetUrl }),
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (!res.ok) {
        setAvatarMsg(data.error || "头像保存失败");
        setAvatarStatus("error");
        return;
      }
      setUser(previous => previous ? { ...previous, avatarUrl: data.avatarUrl } : previous);
      setAvatarMsg("预设头像已保存");
      setAvatarStatus("success");
      await checkAuth();
      if (!isCurrent()) return;
    } catch {
      if (!isCurrent()) return;
      setAvatarMsg("网络错误，请稍后重试");
      setAvatarStatus("error");
    } finally {
      if (isCurrent()) setAvatarBusy(false);
    }
  };

  const uploadAvatar = async (file: File | undefined) => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    if (!file || avatarBusy) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarMsg("仅支持 PNG、JPEG 或 WebP 图片");
      setAvatarStatus("error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarMsg("头像图片必须在5MB以内");
      setAvatarStatus("error");
      return;
    }
    setAvatarBusy(true);
    setAvatarMsg("正在安全上传并自动裁切…");
    setAvatarStatus("idle");
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch("/api/auth/avatar", {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
        body: form,
      });
      if (!isCurrent()) return;
      const data = await res.json();
      if (!isCurrent()) return;
      if (!res.ok) {
        setAvatarMsg(data.error || "头像上传失败");
        setAvatarStatus("error");
        return;
      }
      setUser(previous => previous ? { ...previous, avatarUrl: data.avatarUrl } : previous);
      setAvatarMsg("头像已保存");
      setAvatarStatus("success");
      await checkAuth();
      if (!isCurrent()) return;
    } catch {
      if (!isCurrent()) return;
      setAvatarMsg("网络错误，请稍后重试");
      setAvatarStatus("error");
    } finally {
      if (isCurrent()) setAvatarBusy(false);
      if (isCurrent() && avatarFileRef.current) avatarFileRef.current.value = "";
    }
  };

  const formatTime = (ts: number | string) => {
    const d = new Date(typeof ts === "number" ? ts : ts);
    return d.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // 卡密兑换
  const handleCamiRedeem = async () => {
    const isCurrent = isScopeCurrent;
    if (!isCurrent()) return;
    if (!camiCode.trim() || camiInFlight.current) return;
    camiInFlight.current = true;
    setCamiRedeeming(true);
    setCamiResult(null);
    try {
      const token = getToken();
      const requestId = "cami-profile:" + crypto.randomUUID();
      const resp = await fetch("/api/cami", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
          "Idempotency-Key": requestId,
        },
        body: JSON.stringify({ code: camiCode.trim().toUpperCase(), client_request_id: requestId }),
      });
      const data = await resp.json();
      if (!isCurrent()) return;
      if (!resp.ok || data.success !== true) {
        setCamiResult({ success: false, message: data.error || "卡密兑换未完成，请核对后重试。" });
        return;
      }
      setCamiResult({...data,client_request_id:requestId});
      setCamiCode("");
      notifyPaymentCredited(token, data.kind === "membership");
      if (data.kind !== "recharge") {
        void checkAuth().then(() => { if (isCurrent()) return fetchAgents(); }).catch(() => undefined);
      }
    } catch {
      if (isCurrent()) setCamiResult({ success: false, message: "暂时无法读取兑换结果，请用同一卡密核对。" });
    } finally {
      camiInFlight.current = false;
      if (isCurrent()) setCamiRedeeming(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
        <div className="text-[var(--foreground)]">加载中...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
        <div className="text-center">
          <p className="text-[var(--foreground)] mb-4">请先登录</p>
          <Button onClick={() => { if (!isScopeCurrent()) return; dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" }); router.push("/"); }} className="bg-[var(--primary)] text-black hover:bg-[var(--primary)]/80">
            去登录
          </Button>
        </div>
      </div>
    );
  }

  const securityTitle = securityAction === "password" ? (user.hasPassword === false ? "设置登录密码" : "修改登录密码")
    : securityAction === "phone" ? (user.phone ? "更换安全手机" : "绑定安全手机")
    : "安全邮箱";
  const validNewPhone = /^1[3-9]\d{9}$/.test(phoneInput);

  return (
    <div className={profileStyles.shell} data-testid="profile-page">
      <header className={profileStyles.header}>
        <div className={profileStyles.frame}>
          <div className={profileStyles.headingBar}>
            <button type="button" aria-label={fromCommerce ? "返回带货 Agent 首页" : "返回工作台"} className={profileStyles.back}
              onClick={() => {
                if (!isScopeCurrent()) return;
                if (fromCommerce) { router.replace("/commerce"); return; }
                dispatch({ type: "SET_ACTIVE_VIEW", payload: "marketplace" });
                router.push("/");
              }}>
              <ArrowLeft aria-hidden="true" /><span>返回</span>
            </button>
            <h1>个人中心</h1>
          </div>
          <nav aria-label="个人中心" data-testid="profile-tab-navigation" className={profileStyles.navigation}>
            {profileSections.map(section => (
              <button key={section.landing} id={"profile-nav-" + section.landing} type="button"
                aria-current={activeSection === section.landing ? "page" : undefined}
                aria-description={section.landing === "announcements" && (hasUnreadAnnouncements || hasUnreadNotifications) ? "有未读消息" : undefined}
                onClick={() => selectTab(section.landing)}>
                {section.landing === "invitation" && <Gift className={profileStyles.navGift} aria-hidden="true" />}
                {section.label}
                {section.landing === "announcements" && (hasUnreadAnnouncements || hasUnreadNotifications) &&
                  <span className={profileStyles.unread} aria-hidden="true" />}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main ref={scrollArea} tabIndex={0} aria-label="个人中心内容"
        className={activeSection === "invitation" ? profileStyles.scrollArea + " " + profileStyles.invitationScrollArea : profileStyles.scrollArea} data-testid="profile-scroll-area">
        {activeSection === "announcements" && <nav aria-label="消息与反馈子导航" className={profileStyles.subnav}>
          {messageTabs.map(([key, label]) => <button key={key} type="button"
            aria-current={activeTab === key ? "page" : undefined} onClick={() => selectTab(key)}>{label}</button>)}
        </nav>}

        {activeSection === "security" && (
          <div className="space-y-3" data-testid="profile-security-page">
            <section className={profileStyles.section} aria-labelledby="profile-account-title" data-testid="profile-identity-card">
              <div className={profileStyles.profileRow}>
                <div className={profileStyles.avatar}>
                  {user.avatarUrl ? <img src={user.avatarUrl} alt="个人头像" /> : <span aria-hidden="true">{user.display_name?.[0] || user.username[0]}</span>}
                </div>
                <div className={profileStyles.identity}>
                  <h2 id="profile-account-title" data-testid="profile-display-name" className={profileStyles.sectionTitle}>{user.display_name || user.username}</h2>
                  <p>登录账号 {user.username} · {user.role === "admin" ? "管理员" : "学员"}</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={event => { avatarTrigger.current = event.currentTarget; setAvatarMsg(""); setAvatarStatus("idle"); setAvatarPickerOpen(true); }}
                  data-testid="profile-open-avatar-settings">更换头像</Button>
              </div>
              <div className={profileStyles.settingRow}>
                <div><h3>登录密码</h3><p>用于账号登录</p></div>
                <span>{user.hasPassword === false ? "未设置" : "已设置"}</span>
                <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={event => {
                  securityTrigger.current = event.currentTarget;
                  selectTab("password");
                }}>{user.hasPassword === false ? "设置密码" : "修改密码"}</Button>
              </div>
              <div className={profileStyles.settingRow} data-testid="phone-security-row">
                <div><h3>安全手机</h3><p>更换时需验证安全邮箱</p></div>
                <span>{user.phone ? user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2") : "未绑定"}</span>
                <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={event => {
                  securityTrigger.current = event.currentTarget;
                  selectTab("phone");
                }}>{user.phone ? "更换手机" : "绑定手机"}</Button>
              </div>
              <div className={profileStyles.settingRow} data-testid="security-email-row">
                <div><h3>安全邮箱</h3><p>用于接收身份验证码</p></div>
                <span>{user.email ? <>{maskSecurityEmail(user.email)} <small className={profileStyles.boundLabel}>已绑定</small></> : "未绑定"}</span>
                <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={event => {
                  securityTrigger.current = event.currentTarget;
                  selectTab("email");
                }}>{user.email ? "查看邮箱" : "绑定邮箱"}</Button>
              </div>
            </section>
            <ProfileSecurityActivity token={scope.token} formatTime={formatTime} />
          </div>
        )}

        {activeSection === "cami" && (
          <div className={profileStyles.assetPage}>
            <section className={profileStyles.section} aria-labelledby="profile-assets-title">
              <header className={profileStyles.sectionHeader}>
                <h2 id="profile-assets-title" className={profileStyles.moduleTitle}>
                  <span className={profileStyles.assetIcon}><Wallet aria-hidden="true" /></span>资产概况
                </h2>
                <a className={profileStyles.sectionLink} href="#profile-membership">会员与升级<ChevronRight aria-hidden="true" /></a>
              </header>
              <div className={walletStyles.grid} data-testid="profile-wallets">
                {(["credits", "cash"] as const).map(kind => (
                  <OverviewWallet key={kind} kind={kind}
                    balance={assets?.[kind].balance ?? (kind === "credits" ? user.credits : cashBalance)}
                    totals={assets?.[kind]} onRecharge={() => setRechargeType(kind)} />
                ))}
              </div>
              {assetReadFailed && <div role="status" className="mx-5 pb-2 text-sm">资产概况暂时无法读取。<Button variant="link" onClick={() => void refreshAssets()}>刷新资产</Button></div>}
              <div className={profileStyles.redeem}>
                <div>
                  <h2 className={profileStyles.moduleTitle}>
                    <span className={profileStyles.redeemIcon}><CreditCard aria-hidden="true" /></span>卡密兑换
                  </h2>
                  <form className={profileStyles.redeemForm + " mt-2"} onSubmit={event => { event.preventDefault(); void handleCamiRedeem(); }}>
                    <label htmlFor="profile-redeem-code" className="sr-only">卡密代码</label>
                    <Input id="profile-redeem-code" className={profileStyles.redeemInput}
                      placeholder="输入卡密" autoComplete="off" spellCheck={false} maxLength={35}
                      value={camiCode} onChange={event => setCamiCode(event.target.value.toUpperCase())} />
                    <Button type="submit" disabled={camiRedeeming || !camiCode.trim()}>{camiRedeeming ? "兑换中…" : "兑换"}</Button>
                  </form>
                  {camiResult?.success && !camiResult.alreadyRedeemed && camiResult.kind==="recharge" && camiResult.client_request_id
                    ? <WalletCardReceipt token={scope.token} requestId={camiResult.client_request_id} creditedAt={camiResult.credited_at}
                      credits={Number(camiResult.credits||0)} cash={Number(camiResult.cash_balance||0)} onClose={()=>setCamiResult(null)}/>
                    : camiResult && <div role={camiResult.success ? "status" : "alert"} className={profileStyles.receipt}>
                    <p>{camiResult.message}</p>
                    {camiResult.success && !camiResult.alreadyRedeemed && <ul>
                      {Number(camiResult.credits) > 0 && <li>+{camiResult.credits} 积分</li>}
                      {Number(camiResult.cash_balance) > 0 && <li>+¥{Number(camiResult.cash_balance).toFixed(2)} 现金</li>}
                      {camiResult.kind !== "recharge" && camiResult.plan_name && <li>{camiResult.plan_name}</li>}
                      {camiResult.kind !== "recharge" && camiResult.duration_days === 0 && <li>长期会员</li>}
                      {camiResult.kind !== "recharge" && Number(camiResult.duration_days) > 0 && <li>{camiResult.duration_days} 天会员</li>}
                      {camiResult.kind === "membership" && Boolean(camiResult.allowed_categories?.length) && <li>已开通智能体权限</li>}
                    </ul>}
                  </div>}
                </div>
                <dl className={profileStyles.redeemGuide}>
                  <dt>钱包充值卡</dt><dd>各等级通用，只增加现金或积分</dd>
                  <dt>会员激活卡</dt><dd>{user.role === "admin" ? "可自兑套餐权益，保留管理员权限" : "首次开通会员，按套餐发放权益"}</dd>
                </dl>
              </div>
            </section>
            <div id="profile-membership" tabIndex={-1} data-testid="profile-overview">
              <ProfileMembershipOffer token={scope.token} canActivate={user.role !== "admin" && user.memberStatus !== "active" && user.memberStatus !== "expired"} />
            </div>
            <section id="profile-transactions" tabIndex={-1} className={profileStyles.section} aria-labelledby="profile-transactions-title" aria-busy={txLoading}>
              <header className={profileStyles.sectionHeader}>
                <div className={profileStyles.billingTitle}>
                  <h2 id="profile-transactions-title" className={profileStyles.moduleTitle}>
                    <span className={profileStyles.assetIcon}><ReceiptText aria-hidden="true" /></span>充值与消费
                  </h2>
                  <span>每页 5 条</span>
                </div>
                <div className={profileStyles.recordsFilters}>
                  <div><label htmlFor="profile-record-direction">记录</label>
                    <select id="profile-record-direction" value={txDirection} onChange={event => { setTxDirection(event.target.value as typeof txDirection); setTxPage(1); }}>
                      <option value="all">全部记录</option><option value="recharge">充值记录</option><option value="consume">消费记录</option>
                      <option value="gift">赠送记录</option><option value="membership">会员订单</option>
                    </select>
                  </div>
                  {txDirection !== "membership" && <div><label htmlFor="profile-record-asset">资产</label>
                    <select id="profile-record-asset" value={txType} onChange={event => { setTxType(event.target.value as typeof txType); setTxPage(1); }}>
                      <option value="all">全部类型</option><option value="credits">积分</option><option value="cash">现金</option>
                    </select>
                  </div>}
                </div>
              </header>
              {txError && <div role="alert" className={profileStyles.tableState}>
                交易记录暂时无法读取。
                <Button size="sm" variant="outline" onClick={() => void loadTransactions(txAttemptPage)}>重新加载</Button>
              </div>}
              {txLoading && !txData ? <div className={profileStyles.tableState} role="status">正在读取账单…</div>
                : !txError && txData && txData.transactions.length === 0
                  ? <div className={profileStyles.tableState}>暂无{{ all: "交易记录", recharge: "充值记录", consume: "消费记录", gift: "赠送记录", membership: "会员订单" }[txDirection]}</div>
                  : txData && txData.transactions.length > 0 && (
                    <>
                      <ProfileTransactions rows={txData.transactions} selectedId={txDetail} onSelect={setTxDetail} formatTime={formatTime} />
                      <div className={profileStyles.recordsFooter}>
                        <p>共 {txData.pagination.total} 条记录</p>
                        <ProfilePager page={txPage} hasNext={txData.pagination.total > txPage * txData.pagination.pageSize}
                          disabled={txLoading} onChange={page => void loadTransactions(page)} />
                      </div>
                    </>
                  )}
            </section>
          </div>
        )}

        {activeSection === "invitation" && (
          <section id="profile-invitations" tabIndex={-1} aria-labelledby="profile-invitations-title" className={profileStyles.invitation}>
            <header className={profileStyles.invitationPoster}>
              <div className={profileStyles.invitationFrame + " " + profileStyles.posterInner}>
                <div className={profileStyles.posterCopy}>
                  <span className={profileStyles.posterEmblem} aria-hidden="true"><Gift /></span>
                  <h2 id="profile-invitations-title">邀请好友，一起创作</h2>
                  <p className={profileStyles.posterIntro}>把专属邀请发给好友，注册时会自动填好邀请码。</p>
                  {welcome && (welcome.offer.automatic && welcome.offer.credits > 0 || welcome.offer.registrationReward > 0 || welcome.offer.activationReward > 0) ? (
                    <dl className={profileStyles.posterRewards} aria-label="邀请奖励">
                      {[
                        ["好友注册", welcome.offer.automatic ? welcome.offer.credits : 0, "好友获得"],
                        ["好友注册", welcome.offer.registrationReward, "你获得"],
                        ["好友首次开通会员", welcome.offer.activationReward, "你获得"],
                      ].filter(([, points]) => Number(points) > 0).map(([stage, points, owner]) => (
                        <div key={stage + String(owner)}>
                          <dt>{stage}<span>{owner}</span></dt>
                          <dd>{Number(points).toLocaleString("zh-CN")} <small>积分</small></dd>
                        </div>
                      ))}
                    </dl>
                  ) : inviteBenefitsFailed ? (
                    <Button variant="outline" size="sm" disabled={invitationRefreshing} onClick={() => void loadInvitationData()}>重新加载邀请奖励</Button>
                  ) : null}
                  <div className={profileStyles.posterAction} data-testid={availableInviteCode ? "invitation-code-row" : undefined}>
                    {availableInviteCode ? (
                      <>
                        <div className={profileStyles.posterCode}>
                          <span>我的邀请码</span><code>{availableInviteCode.code}</code>
                        </div>
                        <Button className={profileStyles.posterButton} size="sm" onClick={() => void handleCopyCode(availableInviteCode.code)}>
                          {copiedCode === availableInviteCode.code ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                          {copiedCode === availableInviteCode.code ? "邀请说明已复制" : "复制邀请说明"}
                        </Button>
                      </>
                    ) : inviteCodesRead === "failed" ? (
                      <Button variant="outline" size="sm" disabled={invitationRefreshing} onClick={() => void loadInvitationData()}>重新加载邀请码</Button>
                    ) : (
                      <Button className={profileStyles.posterButton} size="sm"
                        onClick={handleGenerateCode}
                        disabled={inviteCodesRead !== "ready" || !inviteOwnerEligible || generatingCode || inviteQuota.remainingThisMonth <= 0}>
                        <Gift aria-hidden="true" />
                        {!inviteOwnerEligible ? "正式会员可生成" : generatingCode ? "生成中…" : inviteCodesRead === "loading" ? "正在读取邀请码…" : inviteQuota.remainingThisMonth <= 0 ? "本月额度已用完" : inviteCodes.length > 0 ? "生成下一枚" : "生成邀请码"}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              <InvitationEnvelope />
            </header>
            <div className={profileStyles.invitationFrame}>
              {monthlyReward && (
                <section className={profileStyles.monthlyReward} aria-labelledby="invitation-monthly-title">
                  <div className={profileStyles.monthlyDescription}>
                    <span className={profileStyles.monthlyIcon} aria-hidden="true"><Coins /></span>
                    <div>
                      <h3 id="invitation-monthly-title">邀请月度奖励</h3>
                      <p>邀请满 {monthlyReward.threshold} 位符合条件的正式会员或超级 VIP，每个自然月自动到账一次。</p>
                    </div>
                  </div>
                  <div className={profileStyles.monthlyProgress}>
                    <div>
                      <span>符合条件的好友</span>
                      <strong>{monthlyReward.qualifiedCount} / {monthlyReward.threshold} 位</strong>
                    </div>
                    <progress aria-label="符合月奖条件的好友" max={monthlyReward.threshold} value={Math.min(monthlyReward.qualifiedCount, monthlyReward.threshold)} />
                  </div>
                  <div className={profileStyles.monthlyAmount}>
                    <strong>{monthlyReward.points.toLocaleString("zh-CN")} <small>积分 / 月</small></strong>
                    <span>{monthlyReward.creditedAt ? "本月已到账" : monthlyReward.qualifiedCount >= monthlyReward.threshold ? "已达标，等待自动发放" : `还差 ${monthlyReward.threshold - monthlyReward.qualifiedCount} 位`}</span>
                  </div>
                </section>
              )}
              <section aria-labelledby="invitation-progress-title" className={profileStyles.invitationOverview}>
                <div className={profileStyles.invitationActivityHeader}>
                  <h3 id="invitation-progress-title">邀请进度</h3>
                  <Button size="sm" variant="ghost" aria-label="刷新邀请信息" disabled={invitationRefreshing} onClick={() => void loadInvitationData()}>
                    <RefreshCw aria-hidden="true" />{invitationRefreshing ? "刷新中…" : "刷新"}
                  </Button>
                </div>
                {inviteStats && <dl className={profileStyles.invitationStats}>
                  {[
                    ["累计邀请", inviteStats.totalInvited],
                    ["待开通", inviteStats.awaitingCount],
                    ["正式会员", inviteStats.formalCount],
                    ["超级 VIP", inviteStats.vipCount],
                    ["已到期", Math.max(0, inviteStats.totalInvited - inviteStats.awaitingCount - inviteStats.formalCount - inviteStats.vipCount)],
                  ].map(([label, value]) => <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>)}
                </dl>}
              </section>
              <div className={profileStyles.invitationActivity}>
                <section aria-labelledby="invitation-friends-title" className={profileStyles.invitationPane}>
                  <div className={profileStyles.invitationActivityHeader}>
                    <h3 id="invitation-friends-title"><UsersRound aria-hidden="true" />好友记录</h3>
                  </div>
                  {inviteRecords.length > 0 ? <table className={profileStyles.invitationTable} aria-label="好友邀请记录">
                    <thead className="text-[var(--text-secondary)]"><tr>
                      <th scope="col" className="w-2/5 py-2 font-medium">好友</th>
                      <th scope="col" className="w-1/5 py-2 font-medium">当前状态</th>
                      <th scope="col" className="py-2 font-medium">我的奖励</th>
                    </tr></thead>
                    <tbody>{inviteRecords.slice((inviteRecordPage - 1) * invitationPageSize, inviteRecordPage * invitationPageSize).map(row => <tr key={row.id} className="border-t border-[var(--border)]">
                      <td className="break-words py-3 pr-3"><div className="font-medium">{row.name}</div><div className="mt-1 text-xs text-[var(--text-secondary)]">{formatTime(row.registeredAt)} 注册</div></td>
                      <td className="py-3 pr-3">
                        {({ registered: "已注册", trial: "体验中", formal: "正式会员", vip: "超级 VIP", expired: "会员已到期" } as const)[row.status]}
                        {row.countsForMonthly === true && <div className={profileStyles.monthlyQualified}>计入月奖</div>}
                      </td>
                      <td className="py-3">{row.rewards.length === 0 && <span className={profileStyles.sectionNote}>暂无奖励记录</span>}
                      {row.rewards.map(reward => <div key={reward.stage} className="py-0.5">
                        {reward.stage === "registration" ? "注册奖励" : "首开奖励"} · {({ sent: "已到账", pending: "待发放", upcoming: "待达成", unavailable: "未发放" } as const)[reward.state]}
                      </div>)}</td>
                    </tr>)}</tbody>
                  </table> : inviteStats ? <p className={profileStyles.invitationEmpty}>暂无好友注册记录</p>
                    : invitationReadFailed ? (
                      <Button variant="outline" size="sm" disabled={invitationRefreshing} onClick={() => void loadInvitationData()}>重新加载邀请记录</Button>
                    ) : <p role="status" className={profileStyles.sectionNote}>正在读取邀请记录…</p>}
                  <ProfilePager label="好友邀请记录分页" page={inviteRecordPage} hasNext={inviteRecordPage * invitationPageSize < inviteRecords.length} onChange={setInviteRecordPage} />
                </section>
                <section aria-labelledby="invitation-payout-title" className={profileStyles.invitationPane}>
                  <div className={profileStyles.invitationActivityHeader}>
                    <h3 id="invitation-payout-title"><ReceiptText aria-hidden="true" />发放记录</h3>
                    {invitePayouts && !invitePayouts.incomplete && invitePayouts.records.length > 0 && <span className={profileStyles.sectionNote}>已到账 {invitePayouts.records.length} 笔</span>}
                  </div>
                  {invitePayouts && invitePayouts.records.length > 0 ? (
                    <div>
                      <div className={profileStyles.payoutColumns}><span>奖励</span><span>到账金额</span></div>
                      <ul className={profileStyles.invitationPayoutList}>
                        {invitePayouts.records.slice((inviteRewardPage - 1) * invitationPageSize, inviteRewardPage * invitationPageSize).map(receipt => (
                          <li key={receipt.id}>
                            <div>
                              <strong>{rewardStageLabel[receipt.stage]}</strong>
                              <div className={profileStyles.payoutMeta}>
                                {receipt.inviteeName || (receipt.month ? receipt.month.replace("-", " 年 ") + " 月" : "")}
                                <time dateTime={receipt.sentAt}>{formatTime(receipt.sentAt)}</time>
                              </div>
                            </div>
                            <div className={profileStyles.payoutAmount}>
                              {receipt.points > 0 && <span>+{receipt.points.toLocaleString("zh-CN")} 积分</span>}
                              {receipt.cash > 0 && <span>+¥{receipt.cash.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : invitePayouts && !invitePayouts.incomplete ? (
                    <p className={profileStyles.invitationEmpty}>暂无已到账奖励</p>
                  ) : !invitationReadFailed && !invitePayouts ? (
                    <p role="status" className={profileStyles.sectionNote}>正在读取发放记录…</p>
                  ) : null}
                  {(invitationReadFailed || invitePayouts?.incomplete) && <div className={profileStyles.payoutRetry}>
                    <span role="status">{invitePayouts ? "部分发放记录暂未更新" : "发放记录暂时无法读取"}</span>
                    <Button variant="ghost" size="sm" disabled={invitationRefreshing} onClick={() => void loadInvitationData()}>重试</Button>
                  </div>}
                  {invitePayouts && <ProfilePager label="发放记录分页" page={inviteRewardPage} hasNext={inviteRewardPage * invitationPageSize < invitePayouts.records.length} onChange={setInviteRewardPage} />}
                </section>
              </div>
              <div className={profileStyles.invitationDetails}>
                <section>
                  <header className={profileStyles.invitationDetailHeader}>
                    <h3><CreditCard aria-hidden="true" />邀请码记录</h3>
                  </header>
                  <div className="space-y-3 py-3">
                    <p className={profileStyles.sectionNote}>
                      每枚邀请码可邀请一位好友。{inviteCodesRead === "ready" && <>本月额度 {inviteQuota.monthlyLimit} 枚，剩余 {inviteQuota.remainingThisMonth} 枚。</>}
                    </p>
                    {usedInviteCodes.length > 0 ? (
                      <div className="space-y-2">
                        {usedInviteCodes.slice((inviteCodePage - 1) * 3, inviteCodePage * 3).map(ic => (
                          <div key={ic.id} data-testid="invitation-code-row" className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-2">
                            <span className="font-mono text-sm font-semibold">{ic.code}</span>
                            <span className={profileStyles.sectionNote}>已使用{ic.used_at ? ` · ${formatTime(ic.used_at)}` : ""}</span>
                          </div>
                        ))}
                        <ProfilePager page={inviteCodePage} hasNext={inviteCodePage * 3 < usedInviteCodes.length} onChange={setInviteCodePage} />
                      </div>
                    ) : inviteCodesRead === "ready" && <p className={profileStyles.sectionNote}>暂无已使用的邀请码。</p>}
                  </div>
                </section>
                <section>
                  <header className={profileStyles.invitationDetailHeader}><h3><Coins aria-hidden="true" />活动说明</h3></header>
                  <div className="space-y-3 py-3 text-sm">
                    {welcome && <>
                      <p className={profileStyles.sectionNote}>完成注册或首次开通正式会员、超级 VIP，并通过资格核对后，按对应规则发放奖励。{welcome.offer.automatic && welcome.offer.durationDays > 0 && `好友的体验权益有效 ${welcome.offer.durationDays} 天。`}</p>
                      {welcome.receipt && <p>我的新人奖励 · {welcome.receipt.state === "sent" ? `已到账 ${Number(welcome.receipt.amount).toLocaleString("zh-CN")} 积分` : welcome.receipt.state === "pending" ? "待发放" : "本次未发放"}</p>}
                    </>}
                    {monthlyReward && <p className={profileStyles.sectionNote}>月奖按北京时间核算。通过你的邀请码注册、首次开通且当前仍有效的正式会员和超级 VIP，经核验后计入。低于 {monthlyReward.threshold} 位的月份暂停发放。</p>}
                    <p className={profileStyles.sectionNote}>{INVITATION_INTEGRITY_COPY}</p>
                  </div>
                </section>
              </div>
            </div>
          </section>
        )}

        {activeTab === "announcements" && (
          <section className={profileStyles.section} data-testid="profile-announcement-center">
            <header className={profileStyles.sectionHeader}>
              <h2>平台公告</h2>
              <Button variant="ghost" size="sm" onClick={() => router.push("/announcements")}>全部公告 <ChevronRight className="size-4" /></Button>
            </header>
            <div className="px-5">
              {announcementRead === "failed" && <div className={profileStyles.tableState} role="alert">
                公告暂时无法读取。<Button size="sm" variant="outline" onClick={() => void loadAnnouncements()}>重新加载</Button>
              </div>}
              {announcementRead === "loading" && announcements.length === 0 && <p className={profileStyles.activityState} role="status">正在读取公告…</p>}
              {announcementRead === "ready" && announcements.length === 0 && <p className={profileStyles.activityState}>暂无公告</p>}
              {announcements.length > 0 && (
                <ul className="divide-y divide-[var(--border)]">
                  {announcements.slice(0, 5).map(announcement => (
                    <li key={announcement.id}>
                      <button type="button" onClick={() => router.push(`/announcements?id=${encodeURIComponent(announcement.id)}`)}
                        className={profileStyles.messageRow}>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{announcement.is_pinned && <span className="mr-2 text-xs font-medium text-[var(--primary)]">置顶</span>}{announcement.title}</span>
                          <span className="mt-1 block truncate text-xs text-[var(--text-secondary)]">{announcement.summary || announcement.content}</span>
                        </span>
                        <time dateTime={announcement.created_at} className="whitespace-nowrap text-xs text-[var(--text-secondary)]">{formatTime(announcement.created_at)}</time>
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {activeTab === "feedback" && <div className={profileStyles.feedback}>
          <MemberFeedbackPanel key={scope.userId} token={scope.token} initialTicket={searchParams.get("ticket")} />
        </div>}
        {/* 通知中心 */}
        {activeTab === "notifications" && (
          <section className={profileStyles.section}>
            <header className={profileStyles.sectionHeader}>
                <h2>站内通知</h2>
                {noticeId && <Button size="sm" variant="outline" onClick={() => setNoticeId(null)}>返回通知列表</Button>}
            </header>
            <div className="px-5 pb-3">
              {noticeRead === "failed" && <div role="alert" className="text-sm">通知读取失败。<Button variant="link" onClick={() => void loadUserNotifications()}>重试</Button></div>}
              {noticeRead === "loading" && userNotifications.length === 0 && <p role="status" className="py-4 text-sm">正在读取通知…</p>}
              {noticeRead === "ready" && userNotifications.length === 0 && <p className="py-4 text-sm text-[var(--text-secondary)]">暂无通知</p>}
              <div className="divide-y divide-[var(--border)]">
                  {userNotifications.filter(n => !noticeId || n.id === noticeId).map(n => (
                    !noticeId ? <button key={n.id} type="button" onClick={() => {
                      setNoticeId(n.id);
                      if (!n.is_read && isRechargeNotice(n)) void handleMarkUserNotificationRead(n.id);
                    }}
                      className={profileStyles.messageRow}>
                      <span className="min-w-0"><span className="block truncate text-sm font-semibold">{!n.is_read ? <span className="mr-2 text-xs text-[var(--primary)]">未读</span> : isRechargeNotice(n) && <span className="mr-2 text-xs text-[var(--text-secondary)]">已阅读</span>}{n.title}</span>
                        <span className="mt-1 block truncate text-xs text-[var(--text-secondary)]">{n.content}</span></span>
                      <time className="text-xs text-[var(--text-secondary)]" dateTime={n.credited_at || n.created_at}>{isRechargeNotice(n) ? rechargeTimeLabel(n.credited_at, n.created_at) : formatTime(n.created_at)}</time>
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button> : <div key={n.id} className="py-2">
                      <div className="flex items-center gap-2 mb-2">
                        {!n.is_read ? <span className="w-2 h-2 rounded-full bg-[var(--primary)]" /> : isRechargeNotice(n) && <span className="text-xs text-emerald-600">已阅读</span>}
                        <span className="text-[var(--foreground)] font-medium text-sm">{n.title}</span>
                        <span className="text-[var(--text-secondary)] text-xs ml-auto">{isRechargeNotice(n) ? rechargeTimeLabel(n.credited_at, n.created_at) : formatTime(n.created_at)}</span>
                      </div>
                      {onlineRechargeNoticeHref(n) && <button type="button" className="fb-secondary" onClick={() => { if (!n.is_read) void handleMarkUserNotificationRead(n.id); router.push(onlineRechargeNoticeHref(n)!); }}>查看到账详情</button>}
                      {feedbackNoticeHref(n) && <button type="button" className="fb-secondary" onClick={() => { if (!n.is_read) void handleMarkUserNotificationRead(n.id); router.push(feedbackNoticeHref(n)!); }}>查看反馈</button>}
                      {n.content && (
                        <p className="mb-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text-secondary)]">{n.content}</p>
                      )}
                      {n.has_cami_code && n.cami_status && (
                        <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                          {n.cami_status === "redeemed" ? "已兑换" : n.cami_status === "expired" ? "卡密已过期" : "凭证不可用"}
                        </p>
                      )}
                      {n.has_cami_code && !n.cami_status && (
                        <div className="mt-3 pt-3 border-t border-[var(--border)]">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2">
                              <Gift className="w-4 h-4 text-[var(--primary)]" />
                              <span className="text-[var(--foreground)] text-xs">激活凭证</span>
                              <code className="bg-[var(--primary)]/10 text-[var(--primary)] px-2 py-0.5 rounded font-mono text-sm tracking-[0.22em]">••••••••</code>
                              <span className="text-[var(--text-secondary)] text-xs">已安全绑定，无需复制</span>
                            </div>
                            <Button
                              size="sm"
                              data-testid="notification-cami-redeem-link"
                              className="h-7 px-3 text-xs"
                              onClick={() => handleRedeemCamiFromNotification(n.id)}
                            >
                              一键激活
                            </Button>
                          </div>
                        </div>
                      )}
                      {!n.is_read && (!n.has_cami_code || n.cami_status) && (
                        <div className="mt-3 flex justify-end border-t border-[var(--border)] pt-3">
                          <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => void handleMarkUserNotificationRead(n.id)}>
                            标记已读
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                  {!noticeId && <div className="pt-3"><ProfilePager page={noticeCursors.length} hasNext={Boolean(noticeNextCursor)}
                    disabled={noticeRead !== "ready"} onChange={page => {
                      setUserNotifications([]);
                      setNoticeRead("loading");
                      setNoticeCursors(current => page < current.length ? current.slice(0, -1) : [...current, noticeNextCursor]);
                    }} /></div>}
              </div>
            </div>
          </section>
        )}

      </main>

      <Sheet open={securityAction !== null} onOpenChange={open => { if (!open) selectTab("security", true); }}>
        <SheetContent className="w-full gap-0 bg-[var(--card)] sm:max-w-md" data-testid="profile-security-sheet"
          onCloseAutoFocus={event => {
            const target = securityTrigger.current?.isConnected ? securityTrigger.current : document.getElementById("profile-nav-security");
            if (target) { event.preventDefault(); target.focus(); }
          }}>
          <SheetHeader className="border-b border-[var(--border)] px-6 py-5 pr-11">
            <SheetTitle className="text-base">{securityTitle}</SheetTitle>
            <SheetDescription>{securityAction === "email"
              ? "用于接收登录验证、修改密码或更换手机号时的验证码。"
              : isQqEmail(user.email) ? "验证码发送至 " + maskSecurityEmail(user.email) : "请先绑定可接收验证码的 QQ 邮箱。"}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {securityAction === "password" && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void handleChangePassword(); }}>
              {user.hasPassword !== false && <PasswordField id="profile-current-password" label="当前密码" autoComplete="current-password"
                value={oldPassword} onChange={setOldPassword} visible={showOldPassword} onToggle={() => setShowOldPassword(value => !value)} />}
              <PasswordField id="profile-new-password" label="新密码" autoComplete="new-password"
                value={newPassword} onChange={setNewPassword} visible={showNewPassword} onToggle={() => setShowNewPassword(value => !value)} />
              <p className="text-xs text-[var(--muted-foreground)]">至少 8 位，包含字母和数字。</p>
              <PasswordField id="profile-confirm-password" label="确认新密码" autoComplete="new-password"
                value={confirmPassword} onChange={setConfirmPassword} visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(value => !value)} />
              <SecurityCodeField id="profile-password-code" value={passwordEmailCode} onChange={setPasswordEmailCode}
                send={() => void handleSendPasswordCode()} disabled={!isQqEmail(user.email)}
                sending={sendingPasswordCode} countdown={passwordCodeCountdown} />
              <SecurityMessage message={passwordMsg} />
              <Button type="submit" disabled={!isQqEmail(user.email) || passwordEmailCode.length !== 6}>{user.hasPassword === false ? "设置密码" : "保存新密码"}</Button>
            </form>}

            {securityAction === "phone" && <form className="space-y-4" data-testid="phone-security-card"
              onSubmit={event => { event.preventDefault(); void handleBindPhone(); }}>
              <div>
                <label className="mb-1.5 block text-sm font-medium" htmlFor="profile-new-phone">新手机号</label>
                <Input id="profile-new-phone" type="tel" autoComplete="tel-national" placeholder="输入 11 位手机号"
                  maxLength={11} value={phoneInput} onChange={event => setPhoneInput(event.target.value.replace(/\D/g, ""))} />
              </div>
              <SecurityCodeField id="profile-phone-code" value={phoneEmailCode} onChange={setPhoneEmailCode}
                send={() => void handleSendPhoneCode()} disabled={!validNewPhone || !isQqEmail(user.email)}
                sending={sendingPhoneCode} countdown={phoneCodeCountdown} />
              <SecurityMessage message={phoneMsg} />
              <Button type="submit" disabled={!validNewPhone || !isQqEmail(user.email) || phoneEmailCode.length !== 6}>验证并保存</Button>
            </form>}

            {(securityAction === "password" || securityAction === "phone") && !isQqEmail(user.email) &&
              <Button variant="link" className="mt-3 h-auto px-0" onClick={() => selectTab("email", true)}>{user.email ? "查看安全邮箱" : "绑定安全邮箱"}</Button>}

            {securityAction === "email" && <div className="space-y-4" data-testid="immutable-security-email-card">
              {user.email ? <>
                <dl className={profileStyles.detailList}>
                  <div><dt>状态</dt><dd>已绑定</dd></div>
                  <div><dt>邮箱</dt><dd>{maskSecurityEmail(user.email)}</dd></div>
                </dl>
                <p className={profileStyles.sectionNote}>绑定后不可自行更换。</p>
                <details className="text-sm">
                  <summary className="cursor-pointer text-[var(--primary)]">无法访问邮箱？</summary>
                  <p className="mt-2 text-[var(--muted-foreground)]">如果你无法登录这个邮箱，可联系平台核验身份。</p>
                  <Button variant="link" className="h-auto px-0 py-2" onClick={() => selectTab("feedback", true)}>前往我的反馈</Button>
                </details>
                <SecurityMessage message={emailMsg} />
              </> : <form className="space-y-4" onSubmit={event => { event.preventDefault(); void handleBindEmail(); }}>
                <div>
                  <label htmlFor="profile-bind-email" className="mb-1.5 block text-sm font-medium">QQ 邮箱</label>
                  <Input id="profile-bind-email" type="email" autoComplete="email" value={emailInput}
                    onChange={event => setEmailInput(event.target.value.trim())} placeholder="例如 123456789@qq.com" />
                </div>
                <SecurityCodeField id="profile-bind-email-code" value={emailCode} onChange={setEmailCode}
                  send={() => void handleSendEmailCode()} disabled={!isQqEmail(emailInput)} sending={sendingEmailCode} countdown={emailCodeCountdown} />
                <p className={profileStyles.sectionNote}>验证并绑定后，邮箱不可自行更换。</p>
                <SecurityMessage message={emailMsg} />
                <Button type="submit" disabled={!isQqEmail(emailInput) || emailCode.length !== 6}>验证并绑定</Button>
              </form>}
            </div>}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={avatarPickerOpen} onOpenChange={setAvatarPickerOpen}>
        <SheetContent className="w-full gap-0 bg-[var(--card)] sm:max-w-md" data-testid="profile-avatar-settings-dialog"
          onCloseAutoFocus={event => {
            if (avatarTrigger.current?.isConnected) { event.preventDefault(); avatarTrigger.current.focus(); }
          }}>
          <SheetHeader className="border-b border-[var(--border)] px-6 py-5 pr-11">
            <SheetTitle className="text-base">更换头像</SheetTitle>
            <SheetDescription>选择预设头像或上传图片，保存后立即生效。</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="flex items-center gap-3">
              <div className={profileStyles.avatar}>
                {user.avatarUrl ? <img src={user.avatarUrl} alt="当前个人头像" /> : <span>{user.display_name?.[0] || user.username[0]}</span>}
              </div>
              <span className={profileStyles.sectionNote}>当前头像</span>
            </div>
            <section aria-labelledby="preset-avatar-heading">
              <h3 id="preset-avatar-heading" className="mb-2 text-sm font-semibold">预设头像</h3>
              <div className="grid grid-cols-4 gap-2" data-testid="profile-avatar-preset-grid">
                {USER_PROFILE_AVATAR_PRESETS.map(preset => {
                  const selected = user.avatarUrl === preset.src;
                  return <button key={preset.id} type="button" disabled={avatarBusy}
                    aria-label={"选择" + preset.label} aria-pressed={selected}
                    onClick={() => void saveAvatarPreset(preset.src)}
                    className={profileStyles.avatarPreset} data-testid="profile-avatar-preset">
                    <span className="relative block aspect-square overflow-hidden rounded">
                      <img src={preset.src} alt="" className="h-full w-full object-cover" />
                      {selected && <span className="absolute right-1 top-1 rounded bg-[var(--primary)] p-0.5 text-[var(--primary-foreground)]">
                        <Check className="size-3.5" aria-hidden="true" />
                      </span>}
                    </span>
                    <span className="mt-1 block truncate text-xs">{preset.label}</span>
                  </button>;
                })}
              </div>
            </section>
            <section className="border-t border-[var(--border)] pt-4" data-testid="profile-avatar-upload-panel">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold">上传头像</h3>
                  <p className={profileStyles.sectionNote}>PNG、JPEG、WebP，最大 5 MB。</p>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={avatarBusy}
                  onClick={() => avatarFileRef.current?.click()} data-testid="profile-avatar-upload-button">
                  {avatarBusy ? "正在保存…" : "选择图片"}
                </Button>
                <input ref={avatarFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                  onChange={event => void uploadAvatar(event.target.files?.[0])} data-testid="profile-avatar-file-input" />
              </div>
            </section>
            {avatarMsg && <p role={avatarStatus === "error" ? "alert" : "status"} data-testid="profile-avatar-status"
              className={avatarStatus === "error" ? "text-sm text-[var(--destructive)]" : "text-sm"}>{avatarMsg}</p>}
          </div>
        </SheetContent>
      </Sheet>

      {/* 扫码充值弹窗 */}
      {rechargeType && <RechargeDialog
        key={rechargeType}
        open
        onOpenChange={open => { if (!open) setRechargeType(null); }}
        credits={assets ? assets.credits.balance : (user?.credits ?? 0)}
        cashBalance={cashBalance}
        mode={rechargeType}
        onCreditsUpdated={(newCredits) => {
          if (!isScopeCurrent()) return;
          // 同步到 AppContext 全局状态（侧边栏积分显示会实时更新）
          dispatch({ type: "SET_CREDITS", payload: { total: newCredits, used: 0, remaining: newCredits, costPerMessage: 0 } });
          refreshAssets();
        }}
        onCashUpdated={(newCash) => {
          if (!isScopeCurrent()) return;
          setCashBalance(newCash);
          // 同步到 AppContext 全局状态
          dispatch({ type: "SET_CASH_BALANCE", payload: newCash });
          refreshAssets();
        }}
      />}

    </div>
  );
}
