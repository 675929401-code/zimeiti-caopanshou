"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Download,
  Gift,
  Link2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  MemberPackageAssignmentDialog,
  type MemberPackageAssignmentReceipt,
} from "@/components/admin/member-package-assignment-dialog";

import { filterInvitationLedger, type InvitationLedgerFilter } from "@/lib/invitation-ledger-scope";

type Person = {
  accountAvailable: boolean;
  username?: string | null;
  display_name?: string | null;
  phone?: string | null;
  email?: string | null;
  member_status?: string | null;
  credits?: number | null;
  cash_balance?: number | null;
};

type RewardStage = "registration" | "invitee_welcome" | "activation";
type ReferralRewardStage = Exclude<RewardStage, "invitee_welcome">;
type RewardStatus = "pending" | "draft" | "sent" | "skipped";
type RewardFilter = InvitationLedgerFilter;

type RewardGrant = {
  id: string;
  reward_stage: RewardStage;
  recipient_user_id: string;
  status: RewardStatus;
  eligibility_at: string | null;
  credits: number;
  cash_amount: number;
  auto_credit_amount?: number | null;
  note: string;
  drafted_at: string | null;
  sent_at: string | null;
  notification_id: string | null;
  package_assignment_id?: string | null;
};

type InvitationRecord = {
  record_id: string;
  inviter_id: string | null;
  invitee_id: string | null;
  invitation_code: string | null;
  invitation_code_id?: string | null;
  invitation_code_status?: "consumed" | "open" | "historical";
  invitation_code_used_at?: string | null;
  attribution_status?: "exact" | "legacy-derived";
  invitee_activated: boolean;
  invited_at: string;
  activated_at: string | null;
  activation_method?: string | null;
  activation_fee?: number | null;
  activation_note?: string | null;
  risk_status?: "clear" | "review" | "cleared" | "blocked";
  risk_reasons?: string[];
  reward_network_blocked?: boolean;
  auto_milestone_rewards?: boolean;
  automatic_trial_eligible?: boolean;
  risk_reviewed_at?: string | null;
  risk_review_note?: string | null;
  inviter: Person;
  invitee: Person;
  rewards: RewardGrant[];
  package_assignment?: MemberPackageAssignmentReceipt | null;
  workflow: {
    immediatePending: boolean;
    pendingActions: Array<"risk_review" | "invitee_package" | "registration_reward" | "activation_reward">;
    registrationStageCompleted: boolean;
    waitingForActivation: boolean;
    completed: boolean;
    state: "pending" | "waiting_activation" | "completed" | "blocked";
  };
};


type InvitationSecurityPolicy = {
  monthlyCodeLimit: number;
  riskWindowDays: number;
  inviterBurstThreshold: number;
  revision: number;
  updatedAt: string | null;
};

type ActiveTask = { recordId: string; stage: ReferralRewardStage };

const MAX_REWARD_AMOUNT = 100_000_000;
const RISK_REASON_LABELS: Record<string, string> = {
  SAME_IP_RECENT: "同一网络近期出现其他受邀注册",
  SAME_DEVICE_RECENT: "同一浏览器设备近期出现其他受邀注册",
  SAME_IP_AS_INVITER: "新人注册 IP 与邀请人登录 IP 一致",
  SAME_NETWORK_REWARD_REUSED: "该 IP 已用于新人奖励登记",
  INVITER_BURST_24H: "同一邀请人 24 小时内注册较集中",
};
type RewardMessageTemplateId = "concise" | "thanks";

const REWARD_MESSAGE_TEMPLATE_OPTIONS: Array<{
  id: RewardMessageTemplateId;
  label: string;
  description: string;
}> = [
  { id: "concise", label: "简洁到账", description: "直接说明邀请结果、奖励金额和到账位置。" },
  { id: "thanks", label: "感谢邀请", description: "在到账信息之外，增加感谢与继续推荐的表达。" },
];

function rewardMessageTemplate(id: RewardMessageTemplateId, stage: ReferralRewardStage) {
  const event = stage === "registration" ? "完成注册" : "完成正式会员激活";
  if (id === "thanks") {
    return `感谢您成功邀请新会员${event}！本次奖励为 {{积分}} 积分和 ¥{{现金}} 现金，现已自动发放至您的账户。感谢您的推荐与支持。`;
  }
  return `您邀请的新会员已${event}，平台已向您的账户发放 {{积分}} 积分和 ¥{{现金}} 现金奖励。奖励已自动到账，无需领取，可前往个人中心查看。`;
}

function formatRewardCredits(value: number) {
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 }).format(Number.isFinite(value) ? value : 0);
}

function renderRewardMessage(template: string, credits: number, cashAmount: number) {
  return template
    .replaceAll("{{积分}}", formatRewardCredits(credits))
    .replaceAll("{{现金}}", (Number.isFinite(cashAmount) ? cashAmount : 0).toFixed(2));
}

function personName(person: Person) {
  if (!person.accountAvailable) return "账号资料缺失";
  return person.display_name || person.username || "未填写姓名";
}

function formatBeijing(value?: string | null) {
  if (!value) return "暂无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "暂无";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function activationMethodLabel(method?: string | null) {
  if (method === "admin_manual") return "人工确认付款";
  if (method === "cami") return "会员卡密兑换";
  if (method === "legacy") return "历史激活";
  return "尚未激活";
}

function rewardFor(record: InvitationRecord, stage: RewardStage) {
  return record.rewards?.find((reward) => reward.reward_stage === stage);
}

function RewardStatusBadge({
  reward,
  stage,
  packageAssignment,
  blocked = false,
}: {
  reward?: RewardGrant;
  stage: RewardStage;
  packageAssignment?: MemberPackageAssignmentReceipt | null;
  blocked?: boolean;
}) {
  if (blocked && reward?.status !== "sent") {
    return <span className="rounded-full bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-600">奖励已拦截</span>;
  }
  if (stage === "invitee_welcome" && packageAssignment) {
    return <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-600">套餐已开通</span>;
  }
  if (!reward) {
    return <span className="rounded-full bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-600">缺少奖励记录</span>;
  }
  if (!reward.eligibility_at) {
    return <span className="rounded-full bg-slate-500/10 px-2.5 py-1 text-[11px] font-bold text-slate-500">{stage === "activation" ? "等待正式激活" : "尚未开放"}</span>;
  }
  const pendingLabel = stage === "registration" ? "待发注册奖励" : stage === "activation" ? "待发正式奖励" : "待选择套餐";
  const sentLabel = stage === "registration" ? "注册奖励已入账" : stage === "activation" ? "正式奖励已入账" : "套餐已开通";
  const labels: Record<RewardStatus, string> = {
    pending: pendingLabel,
    draft: "额度已保存，待派发",
    sent: sentLabel,
    skipped: "已处理（本次不发）",
  };
  const tones: Record<RewardStatus, string> = {
    pending: "bg-amber-500/10 text-amber-600",
    draft: "bg-blue-500/10 text-blue-600",
    sent: "bg-emerald-500/10 text-emerald-600",
    skipped: "bg-slate-500/10 text-slate-500",
  };
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${tones[reward.status]}`}>{labels[reward.status]}</span>;
}

function RewardDecisionEditor({
  token,
  record,
  stage,
  reward,
  suggestedCredits,
  onChanged,
}: {
  token: string;
  record: InvitationRecord;
  stage: ReferralRewardStage;
  reward?: RewardGrant;
  suggestedCredits: number;
  onChanged: (message: string) => Promise<void>;
}) {
  const [credits, setCredits] = useState(String(suggestedCredits));
  const [cashAmount, setCashAmount] = useState(String(Number(reward?.cash_amount || 0)));
  const [selectedTemplateId, setSelectedTemplateId] = useState<RewardMessageTemplateId | null>(reward?.note ? null : "concise");
  const [messageTemplate, setMessageTemplate] = useState(reward?.note || rewardMessageTemplate("concise", stage));
  const [busy, setBusy] = useState<"skip" | "send" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setCredits(String(suggestedCredits));
    setCashAmount(String(Number(reward?.cash_amount || 0)));
    setSelectedTemplateId(reward?.note ? null : "concise");
    setMessageTemplate(reward?.note || rewardMessageTemplate("concise", stage));
    setError("");
  }, [reward?.id, reward?.cash_amount, reward?.note, reward?.status, stage, suggestedCredits]);

  const eligible = Boolean(reward?.eligibility_at);
  const sent = reward?.status === "sent";
  const stageLabel = stage === "registration" ? "邀请人注册奖励" : "邀请人正式会员奖励";
  const numericCredits = Number(credits || 0);
  const numericCash = Number(cashAmount || 0);
  const validAmounts = Number.isFinite(numericCredits)
    && Number.isFinite(numericCash)
    && numericCredits >= 0
    && numericCash >= 0
    && numericCredits <= MAX_REWARD_AMOUNT
    && numericCash <= MAX_REWARD_AMOUNT;
  const hasAmount = numericCredits > 0 || numericCash > 0;
  const hasBothVariables = messageTemplate.includes("{{积分}}") && messageTemplate.includes("{{现金}}");
  const renderedMessage = renderRewardMessage(messageTemplate.trim(), numericCredits, numericCash);
  const validMessage = hasBothVariables && renderedMessage.length > 0 && renderedMessage.length <= 2000;
  const draftMatchesSaved = reward?.status === "draft"
    && numericCredits === Number(reward.credits || 0)
    && numericCash === Number(reward.cash_amount || 0)
    && renderedMessage === (reward.note || "");

  const skipReward = async () => {
    if (!reward || !eligible || sent || busy) return;
    if (!confirm(`确认本次暂不发放“${stageLabel}”？以后仍可重新填写并发放。`)) return;
    setBusy("skip");
    setError("");
    try {
      const response = await fetch("/api/admin/invitations/rewards", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          recordId: record.record_id,
          stage,
          decision: "skip",
          credits: 0,
          cashAmount: 0,
          note: "",
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "奖励决策保存失败");
      await onChanged(`${stageLabel}已记录为“本次暂不发”`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "奖励决策保存失败");
    } finally {
      setBusy(null);
    }
  };

  const sendReward = async () => {
    if (!reward || !eligible || sent || busy) return;
    if (!validAmounts || !hasAmount) {
      setError("请填写大于 0 的积分或现金；本次不发请使用“本次不发”。");
      return;
    }
    if (!validMessage) {
      setError("通知文案必须保留 {{积分}} 和 {{现金}} 两个变量，且不能超过 2000 字。");
      return;
    }
    const amountCopy = [
      numericCredits > 0 ? `${numericCredits.toLocaleString()} 积分` : "",
      numericCash > 0 ? `¥${numericCash.toFixed(2)} 现金` : "",
    ].filter(Boolean).join("、");
    if (!confirm(`确认向邀请人“${personName(record.inviter)}”发放“${stageLabel}”：${amountCopy}？\n确认后将立即入账并推送站内通知，不能撤销或重复发放。`)) return;
    const idempotencyKey = `invitation-reward:${reward.id}:${crypto.randomUUID()}`;
    setBusy("send");
    setError("");
    try {
      if (!draftMatchesSaved) {
        const saveResponse = await fetch("/api/admin/invitations/rewards", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            recordId: record.record_id,
            stage,
            decision: "draft",
            credits: numericCredits,
            cashAmount: numericCash,
            note: renderedMessage,
          }),
        });
        const savePayload = await saveResponse.json().catch(() => ({}));
        if (!saveResponse.ok) throw new Error(savePayload.error || "奖励额度保存失败");
      }
      const response = await fetch("/api/admin/invitations/rewards", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ recordId: record.record_id, stage, idempotencyKey }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "奖励发放失败");
      const receipt = payload.reward || {};
      const receiptCopy = [
        Number(receipt.credits || 0) > 0 ? `${Number(receipt.credits).toLocaleString()} 积分` : "",
        Number(receipt.cash_amount || 0) > 0 ? `¥${Number(receipt.cash_amount).toFixed(2)} 现金` : "",
      ].filter(Boolean).join("、");
      await onChanged(`${stageLabel}已给 ${personName(record.inviter)} 入账并推送通知：${receiptCopy}`);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "奖励发放失败");
    } finally {
      setBusy(null);
    }
  };

  if (!reward) {
    return <div role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/8 p-4 text-sm font-semibold text-rose-600">奖励节点没有初始化。本次不能发放，请先修复数据后重试。</div>;
  }

  if (!eligible) {
    return (
      <div data-testid="invitation-activation-opening-rules" className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--muted)]/20 p-4 text-sm text-[var(--muted-foreground)]">
        <p className="font-bold text-[var(--foreground)]">尚未开放派发</p>
        <p className="mt-1">好友首次成为正式会员后，{record.auto_milestone_rewards ? "系统按邀请记录的配置自动发给邀请人。" : "可在这里向邀请人补发奖励。"}</p>
      </div>
    );
  }

  if (sent) {
    return (
      <div data-testid="invitation-reward-receipt" className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-4 text-sm">
        <div className="flex items-center gap-2 font-bold text-emerald-700"><BadgeCheck className="h-4 w-4" />派发回执</div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
          <div><dt className="text-[var(--muted-foreground)]">已入账</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{Number(reward.credits || 0).toLocaleString()} 积分 · ¥{Number(reward.cash_amount || 0).toFixed(2)}</dd></div>
          <div><dt className="text-[var(--muted-foreground)]">完成时间</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{formatBeijing(reward.sent_at)}</dd></div>
          <div><dt className="text-[var(--muted-foreground)]">礼包流水</dt><dd className="mt-1 break-all font-mono text-[11px] text-[var(--foreground)]">{reward.id}</dd></div>
          <div><dt className="text-[var(--muted-foreground)]">用户通知</dt><dd className="mt-1 break-all font-mono text-[11px] text-[var(--foreground)]">{reward.notification_id || "已入账，通知编号待回读"}</dd></div>
        </dl>
        {reward.note && <p className="mt-3 border-t border-emerald-500/15 pt-3 text-xs text-[var(--secondary-foreground)]">通知文案：{reward.note}</p>}
      </div>
    );
  }

  return (
      <div data-testid={`invitation-reward-editor-${stage}`}>
      <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs text-[var(--secondary-foreground)]">
        <strong className="text-blue-700">只需填数后确认：</strong> 系统会自动保存额度、写入邀请人余额、生成审计流水并推送通知，不需要再点第二次。
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-[var(--muted-foreground)]">积分
          <input data-testid="invitation-reward-credits" type="number" min={0} max={MAX_REWARD_AMOUNT} step="0.01" value={credits} onChange={(event) => setCredits(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)]" />
        </label>
        <label className="text-xs font-semibold text-[var(--muted-foreground)]">现金（元）
          <input data-testid="invitation-reward-cash" type="number" min={0} max={MAX_REWARD_AMOUNT} step="0.01" value={cashAmount} onChange={(event) => setCashAmount(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)]" />
        </label>
      </div>
      <div data-testid="invitation-reward-variable-map" className="mt-3 flex flex-wrap gap-2 text-[11px]">
        <span className="rounded-lg border border-sky-500/20 bg-sky-500/6 px-2.5 py-1.5 text-sky-700"><strong>{"{{积分}}"}</strong> 发送时替换为 <strong>{formatRewardCredits(numericCredits)} 积分</strong></span>
        <span className="rounded-lg border border-emerald-500/20 bg-emerald-500/6 px-2.5 py-1.5 text-emerald-700"><strong>{"{{现金}}"}</strong> 发送时替换为 <strong>¥{numericCash.toFixed(2)} 现金</strong></span>
      </div>
      <div className="mt-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><p className="text-xs font-semibold text-[var(--foreground)]">选择通知模板</p><p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">只有积分和现金是变量；选择后仍可编辑文字。</p></div>
          <span className="text-[10px] text-[var(--muted-foreground)]">双花括号是变量标记，不会原样发给会员</span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {REWARD_MESSAGE_TEMPLATE_OPTIONS.map((template) => {
            const selected = selectedTemplateId === template.id;
            return (
              <button
                key={template.id}
                data-testid={`invitation-reward-template-${template.id}`}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setSelectedTemplateId(template.id);
                  setMessageTemplate(rewardMessageTemplate(template.id, stage));
                  setError("");
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${selected ? "border-[var(--primary)] bg-[var(--primary)]/8" : "border-[var(--border)] bg-[var(--background)]/45 hover:border-[var(--primary)]/40"}`}
              >
                <span className="block text-xs font-bold text-[var(--foreground)]">{template.label}</span>
                <span className="mt-1 block text-[10px] leading-4 text-[var(--muted-foreground)]">{template.description}</span>
              </button>
            );
          })}
        </div>
      </div>
      <label className="mt-3 block text-xs font-semibold text-[var(--muted-foreground)]">通知模板原文（变量会在发送前替换，可手动编辑）
        <textarea
          data-testid="invitation-reward-message-template"
          value={messageTemplate}
          maxLength={2000}
          onChange={(event) => { setMessageTemplate(event.target.value); setSelectedTemplateId(null); }}
          rows={4}
          className="mt-1.5 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)]"
        />
      </label>
      <div data-testid="invitation-reward-message-preview" className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-500/6 p-3">
        <p className="text-[11px] font-bold text-emerald-700">实际发送内容（变量已替换为本次数字）</p>
        <p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-[var(--secondary-foreground)]">{renderedMessage || "请填写通知文案"}</p>
      </div>
      {!validAmounts && <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">金额必须在 0 至 1 亿元之间。</p>}
      {!hasBothVariables && <p role="alert" className="mt-2 text-xs font-semibold text-amber-600">请保留 {"{{积分}}"} 和 {"{{现金}}"}，系统才能保证预览与实际到账金额一致。</p>}
      {renderedMessage.length > 2000 && <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">实际通知不能超过 2000 字。</p>}
      {reward.status === "draft" && <p className="mt-2 text-xs font-semibold text-blue-600">上次填写的额度已保存；可以直接确认发放，也可以修改后按新数字发放。</p>}
      {error && <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void skipReward()} className="rounded-xl border border-[var(--border)] px-3.5 py-2 text-xs font-bold text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)]/35 disabled:opacity-40">{busy === "skip" ? "保存中…" : "本次不发"}</button>
        <button data-testid="invitation-reward-send" type="button" disabled={Boolean(busy) || !validAmounts || !hasAmount || !validMessage} onClick={() => void sendReward()} className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--primary-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-35"><Send className="h-3.5 w-3.5" />{busy === "send" ? "入账并推送中…" : `确认发给 ${personName(record.inviter)}`}</button>
      </div>
    </div>
  );
}

export function InvitationAttributionPanel({
  token,
  focusUserId = "",
  focusUserLabel = "",
  onClearFocus,
  sensitiveUnlocked,
  onRequestUnlock,
  canManagePackages = false,
  canExportBilling = false,
}: {
  token: string;
  focusUserId?: string;
  focusUserLabel?: string;
  onClearFocus?: () => void;
  sensitiveUnlocked: boolean;
  onRequestUnlock: () => void;
  canManagePackages?: boolean;
  canExportBilling?: boolean;
}) {
  const [records, setRecords] = useState<InvitationRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RewardFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTask, setActiveTask] = useState<ActiveTask | null>(null);
  const [packageRecordId, setPackageRecordId] = useState<string | null>(null);
  const [registrationPackageAutoEnabled, setRegistrationPackageAutoEnabled] = useState<boolean | null>(null);
  const [milestoneAmounts, setMilestoneAmounts] = useState<Partial<Record<ReferralRewardStage, number>>>({});
  const [securityPolicy, setSecurityPolicy] = useState<InvitationSecurityPolicy>({
    monthlyCodeLimit: 6,
    riskWindowDays: 30,
    inviterBurstThreshold: 3,
    revision: 1,
    updatedAt: null,
  });
  const [policyBusy, setPolicyBusy] = useState(false);
  const [riskBusyId, setRiskBusyId] = useState<string | null>(null);
  const [networkEvidence, setNetworkEvidence] = useState<{ recordId: string; message: string } | null>(null);
  const [networkLoading, setNetworkLoading] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(null);
  const [monthlyLimitDraft, setMonthlyLimitDraft] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [response, automationResponse] = await Promise.all([
        fetch("/api/admin/invitations", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }),
        canManagePackages
          ? fetch("/api/admin/member-packages/automation", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
          : Promise.resolve(null),
      ]);
      const [payload, automationPayload] = await Promise.all([
        response.json().catch(() => ({})),
        automationResponse?.json().catch(() => ({})) ?? Promise.resolve({}),
      ]);
      if (!response.ok) throw new Error(payload.error || "邀请归属读取失败");
      setRecords(Array.isArray(payload.records) ? payload.records : []);
      if (payload.policy) setSecurityPolicy(payload.policy);
      setMilestoneAmounts(payload.milestoneAmounts ?? {});
      setRegistrationPackageAutoEnabled(
        automationResponse?.ok ? automationPayload.automation?.enabled === true : null,
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "邀请归属读取失败");
    } finally {
      setLoading(false);
    }
  }, [canManagePackages, token]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!canManagePackages) setPackageRecordId(null);
  }, [canManagePackages]);
  useEffect(() => {
    if (!sensitiveUnlocked) setActiveTask(null);
  }, [sensitiveUnlocked]);

  const filtered = useMemo(() => filterInvitationLedger(records, {
    memberId: focusUserId, query, filter, canManagePackages,
  }), [canManagePackages, filter, focusUserId, query, records]);

  useEffect(() => {
    setExpandedRecordId((current) =>
      current && filtered.some((record) => record.record_id === current) ? current : null,
    );
  }, [filtered]);

  const activeRecord = activeTask ? records.find((record) => record.record_id === activeTask.recordId) : undefined;
  const activeReward = activeTask && activeRecord ? rewardFor(activeRecord, activeTask.stage) : undefined;
  const packageRecord = packageRecordId ? records.find((record) => record.record_id === packageRecordId) : undefined;

  const refreshAfterChange = async (message: string) => {
    await load();
    setNotice(message);
    window.setTimeout(() => setNotice(""), 6000);
  };

  const handleChanged = async (message: string) => {
    setActiveTask(null);
    await refreshAfterChange(message);
  };

  const downloadLedger = async () => {
    if (!token || exporting || !canExportBilling) return;
    setExporting(true);
    setError("");
    try {
      const params = new URLSearchParams({ format: "csv" });
      if (focusUserId) params.set("member", focusUserId);
      if (query.trim()) params.set("q", query.trim());
      if (filter !== "all") params.set("status", filter);
      const response = await fetch(`/api/admin/invitations?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "邀请关系账单下载失败");
      }
      if (!response.headers.get("content-type")?.startsWith("text/csv")) throw new Error("账单格式不正确，请重试");
      const blob = await response.blob();
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `邀请关系账单-${new Date().toLocaleDateString("sv-SE")}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      setNotice("当前筛选范围的邀请账单已下载。");
      window.setTimeout(() => setNotice(""), 6000);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "邀请关系账单下载失败");
    } finally {
      setExporting(false);
    }
  };

  const startReward = (record: InvitationRecord, stage: ReferralRewardStage) => {
    if (!sensitiveUnlocked) {
      onRequestUnlock();
      return;
    }
    setActiveTask({ recordId: record.record_id, stage });
  };

  const saveMonthlyLimit = async () => {
    if (policyBusy || monthlyLimitDraft === null || monthlyLimitDraft === securityPolicy.monthlyCodeLimit) return;
    if (!sensitiveUnlocked) {
      onRequestUnlock();
      return;
    }
    setPolicyBusy(true);
    setError("");
    try {
      const idempotencyKey = `invitation-policy:${crypto.randomUUID()}`;
      const response = await fetch("/api/admin/invitations", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ monthlyCodeLimit: monthlyLimitDraft, idempotencyKey }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "月度额度保存失败");
      if (!payload.policy) throw new Error("未收到保存回执，请刷新核对限额");
      setSecurityPolicy(payload.policy);
      setMonthlyLimitDraft(null);
      setNotice(`已保存：每位会员每月最多生成 ${payload.policy.monthlyCodeLimit} 枚一次性邀请码`);
      window.setTimeout(() => setNotice(""), 6000);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "月度额度保存失败");
    } finally {
      setPolicyBusy(false);
    }
  };

  const readNetworkEvidence = async (recordId: string) => {
    if (!sensitiveUnlocked) { onRequestUnlock(); return; }
    if (networkLoading) return;
    setNetworkLoading(recordId);
    setNetworkEvidence(null);
    try {
      const response = await fetch("/api/admin/invitations/network-evidence?record=" + encodeURIComponent(recordId), {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
      });
      const result = await response.json();
      setNetworkEvidence({ recordId, message: response.ok ? result.ip || "这条记录没有留存可查看的 IP" : result.error || "异常 IP 暂时无法读取" });
    } catch {
      setNetworkEvidence({ recordId, message: "异常 IP 暂时无法读取" });
    } finally {
      setNetworkLoading(null);
    }
  };

  const reviewRisk = async (record: InvitationRecord, decision: "cleared" | "blocked") => {
    if (riskBusyId) return;
    if (!sensitiveUnlocked) {
      onRequestUnlock();
      return;
    }
    const action = decision === "cleared" ? "确认属于真实新人注册" : "确认为异常注册";
    if (!confirm(`${action}？\n\n复核结论用于记录核查结果。同 IP 触发的邀请积分拦截会继续生效。`)) return;
    const note = window.prompt("复核备注（可选，例如：已电话核实／公司共用网络）", "") || "";
    const idempotencyKey = `invitation-risk:${record.record_id}:${crypto.randomUUID()}`;
    setRiskBusyId(record.record_id);
    setError("");
    try {
      const response = await fetch("/api/admin/invitations", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ recordId: record.record_id, decision, note, idempotencyKey }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "风险复核保存失败");
      await handleChanged(decision === "cleared" ? "风险复核已通过；该新人可由管理员人工派发体验包" : "已确认为异常注册；体验包派发已禁止");
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "风险复核保存失败");
    } finally {
      setRiskBusyId(null);
    }
  };

  const summary = [
    { label: "邀请注册", value: filtered.length },
    { label: "正式激活", value: filtered.filter(record => record.invitee_activated).length },
    { label: "待处理", value: filtered.filter((record) => record.workflow.pendingActions.some(
      (action) => canManagePackages || action !== "invitee_package",
    )).length },
    { label: "待核对资料", value: filtered.filter((record) => !record.inviter.accountAvailable || !record.invitee.accountAvailable).length },
  ];

  const filters: Array<{ key: RewardFilter; label: string }> = [
    { key: "all", label: "全部关系" },
    { key: "pending", label: "待处理" },
    { key: "anomaly", label: "异常奖励" },
    { key: "inactive", label: "注册未激活" },
    { key: "active", label: "已正式激活" },
    { key: "completed", label: "已闭环" },
  ];

  return (
    <section data-testid="admin-invitation-attribution" className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">邀请关系</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">查看谁邀请了谁，以及注册、激活和奖励进度。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExportBilling && <button data-testid="download-invitation-ledger" type="button" onClick={() => void downloadLedger()} disabled={exporting || loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-sm hover:bg-[var(--muted)] disabled:opacity-60"><Download className="h-4 w-4" />{exporting ? "导出中…" : "下载当前结果"}</button>}
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-sm hover:bg-[var(--muted)] disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />刷新</button>
        </div>
      </div>

      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] sm:grid-cols-4" aria-label="邀请概况">
        {summary.map(({ label, value }) => (
          <div key={label} className="flex items-baseline justify-between gap-2 px-4 py-2.5 sm:justify-start sm:gap-3 sm:border-r sm:border-[var(--border)] sm:last:border-r-0">
            <dt className="text-sm text-[var(--muted-foreground)]">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-[var(--foreground)]">{(loading || error) && !records.length ? "—" : value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <details data-testid="invitation-workflow" className="rounded-xl border border-[var(--border)] bg-[var(--card)]">
        <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-[var(--foreground)]">
          邀请规则 <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">{loading || error && !records.length ? "" : `每人每月 ${securityPolicy.monthlyCodeLimit} 枚`}</span>
        </summary>
        <div data-testid="invitation-security-policy" className="flex flex-wrap items-start justify-between gap-3 border-t border-[var(--border)] px-4 py-3">
          <div className="space-y-1 text-sm text-[var(--muted-foreground)]">
            <p>邀请码限用一次。集中注册会进入人工复核。</p>
            {canManagePackages && <a data-testid="open-benefit-packages" href="/admin?tab=benefit-packages#registration-welcome" className="inline-block text-[var(--primary)] hover:underline">新人体验包 · {registrationPackageAutoEnabled === true ? "注册即发" : registrationPackageAutoEnabled === false ? "人工开通" : "查看设置"}</a>}
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm text-[var(--muted-foreground)]">每人每月
              <select data-testid="invitation-monthly-limit" disabled={policyBusy || loading} value={monthlyLimitDraft ?? securityPolicy.monthlyCodeLimit} onChange={(event) => setMonthlyLimitDraft(Number(event.target.value))} className="ml-2 h-9 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-sm text-[var(--foreground)]">
                {[4, 5, 6].map((value) => <option key={value} value={value}>{value} 枚</option>)}
              </select>
            </label>
            <button data-testid="save-invitation-monthly-limit" type="button" disabled={policyBusy || loading || monthlyLimitDraft === null || monthlyLimitDraft === securityPolicy.monthlyCodeLimit} onClick={() => void saveMonthlyLimit()} className="h-9 rounded-lg bg-[var(--primary)] px-3 text-sm font-medium text-[var(--primary-foreground)] disabled:opacity-55">{policyBusy ? "保存中…" : "保存限额"}</button>
          </div>
        </div>
      </details>

      {focusUserId && (
        <div className="flex items-center justify-between rounded-xl border border-blue-500/20 bg-blue-500/8 px-4 py-3 text-sm text-blue-700">
          <span>当前只看：<strong>{focusUserLabel || "所选会员"}</strong> 作为邀请人或受邀人的关系与奖励</span>
          <button type="button" onClick={onClearFocus} className="font-semibold hover:underline">查看全部关系</button>
        </div>
      )}

      {notice && <div role="status" data-testid="invitation-reward-success" className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 text-sm font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" />{notice}</div>}

      {error && <div role="alert" className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-4 py-2.5 text-sm text-rose-700">{error}</div>}
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1" aria-label="筛选邀请关系">
            {filters.map((item) => (
              <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)} className={`rounded-md px-2.5 py-1.5 text-sm transition-colors ${filter === item.key ? "bg-[var(--primary)]/10 font-semibold text-[var(--primary)]" : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]"}`}>{item.label}</button>
            ))}
          </div>
          <label className="relative block w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" /><input aria-label="搜索邀请关系" data-testid="invitation-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索姓名、账号或邀请码" className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] pl-9 pr-2 text-sm text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]" /></label>
        </div>

        {loading && !records.length ? (
          <p role="status" className="p-8 text-center text-sm text-[var(--muted-foreground)]">正在读取邀请关系…</p>
        ) : !records.length ? (
          <p data-testid="invitation-empty-state" className="p-8 text-center text-sm text-[var(--muted-foreground)]">{error ? "刷新后重试。" : "暂无邀请记录。会员使用邀请码注册后，记录将显示在这里。"}</p>
        ) : !filtered.length ? (
          <p className="p-8 text-center text-sm text-[var(--muted-foreground)]">没有符合条件的邀请关系。</p>
        ) : (
          <div data-testid="invitation-person-rows" className="divide-y divide-[var(--border)]">
            <div className="hidden grid-cols-[1.1fr_1.1fr_1fr_1fr_6rem] gap-3 bg-[var(--background)] px-4 py-2 text-xs font-semibold text-[var(--muted-foreground)] md:grid">
              <span>邀请人</span><span>受邀人</span><span>处理状态</span><span>注册时间</span><span className="text-right">操作</span>
            </div>
            {filtered.map((record) => {
              const registrationReward = rewardFor(record, "registration");
              const welcomeReward = rewardFor(record, "invitee_welcome");
              const activationReward = rewardFor(record, "activation");
              const isExpanded = expandedRecordId === record.record_id;
              const pendingLabels = {
                risk_review: "风险复核",
                invitee_package: "发放新人体验包",
                registration_reward: "发邀请注册奖励",
                activation_reward: "发正式会员邀请奖励",
              } as const;
              const visiblePendingActions = record.workflow.pendingActions.filter(
                (action) => canManagePackages || action !== "invitee_package",
              );
              const missingAccount = !record.inviter.accountAvailable || !record.invitee.accountAvailable;
              const hasRewardToHandle = visiblePendingActions.includes("registration_reward")
                || visiblePendingActions.includes("activation_reward");
              const status = record.workflow.state === "blocked" ? "风险已拦截"
                : record.risk_status === "review" ? "待复核"
                : record.workflow.completed ? "已完成"
                : visiblePendingActions.length > 0 ? "待处理"
                : missingAccount ? "资料待核对"
                : record.workflow.waitingForActivation ? "待正式激活" : "无需处理";
              return (
                <article
                  key={record.record_id}
                  data-testid="invitation-attribution-row"
                  data-expanded={isExpanded ? "true" : "false"}
                >
                  <div className="grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3 text-sm md:grid-cols-[1.1fr_1.1fr_1fr_1fr_6rem]">
                    <div className="min-w-0 break-words font-medium text-[var(--foreground)]"><span className="mr-1 text-xs font-normal text-[var(--muted-foreground)] md:hidden">邀请人</span>{personName(record.inviter)}</div>
                    <div className="min-w-0 break-words font-medium text-[var(--foreground)]"><span className="mr-1 text-xs font-normal text-[var(--muted-foreground)] md:hidden">受邀人</span>{personName(record.invitee)}</div>
                    <div><span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${status === "已完成" ? "bg-emerald-500/10 text-emerald-700" : status === "待复核" || status === "资料待核对" || status === "风险已拦截" ? "bg-amber-500/10 text-amber-800" : "bg-[var(--background)] text-[var(--secondary-foreground)]"}`}>{status}</span></div>
                    <div className="text-xs tabular-nums text-[var(--muted-foreground)]">{formatBeijing(record.invited_at)}</div>
                    <button type="button" aria-expanded={isExpanded} onClick={() => setExpandedRecordId(isExpanded ? null : record.record_id)} className="col-span-2 inline-flex items-center gap-1 py-1.5 text-sm font-medium text-[var(--primary)] hover:underline md:col-span-1 md:justify-self-end">
                      {isExpanded ? "收起详情" : hasRewardToHandle ? "处理奖励" : "查看详情"}<ChevronDown className={`h-3.5 w-3.5 ${isExpanded ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="space-y-3 border-t border-[var(--border)] bg-[var(--background)]/45 px-4 py-4" data-testid="invitation-row-details">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                        <span>{record.invitee_activated ? "受邀人已正式激活" : record.package_assignment?.membership_status === "trial" ? "受邀人试用中" : "受邀人未正式激活"}</span>
                        {record.invitee_activated && <span className="text-[var(--muted-foreground)]">{activationMethodLabel(record.activation_method)} · {formatBeijing(record.activated_at)}</span>}
                        {record.activation_fee != null && <span className="text-[var(--muted-foreground)]">实收 ¥{Number(record.activation_fee).toFixed(2)}</span>}
                      </div>
                      {missingAccount && <p data-testid="invitation-missing-account" className="rounded-lg bg-amber-500/8 px-3 py-2 text-sm text-amber-800">{!record.inviter.accountAvailable ? "找不到邀请人的账号，无法向该账号发放奖励。" : ""}{!record.invitee.accountAvailable ? "找不到受邀人的账号，无法为该账号开通套餐。" : ""}</p>}
                      {(record.reward_network_blocked || record.risk_status && record.risk_status !== "clear") && (
                        <div data-testid="invitation-risk-review" className={`mt-3 rounded-xl border p-3 text-xs ${record.risk_status === "blocked" ? "border-rose-500/25 bg-rose-500/6" : record.risk_status === "cleared" ? "border-emerald-500/25 bg-emerald-500/6" : "border-amber-500/25 bg-amber-500/6"}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold text-[var(--foreground)]">{record.reward_network_blocked ? "同 IP 异常 · 邀请奖励已拦截" : record.risk_status === "review" ? "需人工复核 · 自动发放已暂缓" : record.risk_status === "cleared" ? "已人工复核" : "已确认为异常注册"}</p>
                            {record.risk_status === "review" && (
                              <div className="flex gap-2">
                                <button type="button" disabled={riskBusyId === record.record_id} onClick={() => void reviewRisk(record, "cleared")} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white disabled:opacity-50">核验通过</button>
                                <button type="button" disabled={riskBusyId === record.record_id} onClick={() => void reviewRisk(record, "blocked")} className="rounded-lg border border-rose-500/30 px-2.5 py-1.5 font-bold text-rose-600 disabled:opacity-50">确认异常</button>
                              </div>
                            )}
                          </div>
                          {(record.risk_reasons || []).length > 0 && <p className="mt-1.5 leading-5 text-[var(--muted-foreground)]">风险信号：{(record.risk_reasons || []).map((reason) => RISK_REASON_LABELS[reason] || reason).join("；")}</p>}
                          {record.reward_network_blocked && <div className="mt-2 flex flex-wrap items-center gap-2">
                            <button type="button" disabled={Boolean(networkLoading)} onClick={() => void readNetworkEvidence(record.record_id)} className="rounded-lg border border-[var(--border)] px-2 py-1 font-medium">
                              {networkLoading === record.record_id ? "读取中…" : sensitiveUnlocked ? "查看异常 IP" : "解锁后查看异常 IP"}
                            </button>
                            {sensitiveUnlocked && networkEvidence?.recordId === record.record_id && <span role="status" className="tabular-nums">{networkEvidence.message}</span>}
                          </div>}
                          {record.risk_review_note && <p className="mt-1 text-[var(--muted-foreground)]">复核备注：{record.risk_review_note}</p>}
                        </div>
                      )}
                  <div data-testid="invitation-workflow-state" className={`rounded-lg border px-3.5 py-2.5 text-xs ${record.workflow.completed ? "border-emerald-500/20 bg-emerald-500/6 text-emerald-700" : record.workflow.waitingForActivation ? "border-blue-500/20 bg-blue-500/6 text-blue-700" : record.workflow.state === "blocked" ? "border-rose-500/20 bg-rose-500/6 text-rose-700" : "border-amber-500/20 bg-amber-500/6 text-amber-700"}`}>
                    <strong>{record.workflow.completed ? "已闭环：" : record.workflow.waitingForActivation ? "注册阶段已完成：" : record.workflow.state === "blocked" ? "风险已拦截：" : "当前待处理："}</strong>
                    {record.workflow.completed
                      ? "套餐、注册奖励和正式会员奖励均已处理，本关系已自动移出待处理。"
                      : record.workflow.waitingForActivation
                        ? record.auto_milestone_rewards ? "好友首次开通正式会员后，系统自动发放邀请奖励。" : "等好友正式激活后，可处理这条历史邀请的正式会员奖励。"
                        : record.workflow.state === "blocked"
                          ? `不派发奖励；记录保留在全部关系${canExportBilling ? "和账单" : ""}中供审计。`
                          : visiblePendingActions.length > 0
                            ? visiblePendingActions.map((action) => pendingLabels[action]).join("、")
                            : missingAccount ? "当前没有可执行的奖励或套餐待办，请查看账号资料。" : "当前岗位暂无可执行操作。"}
                  </div>

                  <div className={`grid gap-3 ${canManagePackages ? "lg:grid-cols-3" : "sm:grid-cols-2"}`}>
                    {canManagePackages && <div data-testid="invitation-package-workflow-card" className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                      <div className="flex items-center justify-between gap-2"><p className="text-sm font-black text-[var(--foreground)]">新人体验包</p><RewardStatusBadge reward={welcomeReward} stage="invitee_welcome" packageAssignment={record.package_assignment} /></div>
                      <p className="mt-2 text-xs text-[var(--muted-foreground)]">收件人：<strong className="text-[var(--foreground)]">{personName(record.invitee)}</strong></p>
                      <p className="mt-1 min-h-5 text-xs font-semibold text-[var(--foreground)]">{record.package_assignment ? `${record.package_assignment.package_name} · ${Number(record.package_assignment.credits || 0).toLocaleString()} 积分` : visiblePendingActions.includes("invitee_package") ? "按当前新人体验包模板发放" : "当前无需发放"}</p>
                      {(record.package_assignment || visiblePendingActions.includes("invitee_package")) && <button data-testid="open-member-package" type="button" onClick={() => setPackageRecordId(record.record_id)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700"><Gift className="h-3.5 w-3.5" />{record.package_assignment ? "查看体验包回执" : "发放体验包"}</button>}
                    </div>}
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                      <div className="flex items-center justify-between gap-2"><p className="text-sm font-black text-[var(--foreground)]">注册奖励</p><RewardStatusBadge reward={registrationReward} stage="registration" blocked={record.reward_network_blocked} /></div>
                      <p className="mt-2 text-xs text-[var(--muted-foreground)]">收件人：<strong className="text-[var(--foreground)]">{personName(record.inviter)}</strong></p>
                      <p className="mt-1 min-h-5 text-xs font-semibold text-[var(--foreground)]">{registrationReward && (registrationReward.status === "draft" || registrationReward.status === "sent") ? `${Number(registrationReward.credits || 0).toLocaleString()} 积分 · ¥${Number(registrationReward.cash_amount || 0).toFixed(2)}` : record.reward_network_blocked ? "本次暂停结算" : record.auto_milestone_rewards ? "符合条件后自动到账" : "新人注册成功后可人工发放"}</p>
                      {registrationReward && (registrationReward.status === "sent" || record.inviter.accountAvailable && !record.reward_network_blocked && record.risk_status !== "review" && record.risk_status !== "blocked") && <button type="button" onClick={() => startReward(record, "registration")} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 px-3 py-2 text-xs font-bold text-sky-700 hover:bg-sky-500/8"><CircleDollarSign className="h-3.5 w-3.5" />{registrationReward.status === "skipped" ? "查看处理记录" : registrationReward.status === "sent" ? "查看注册奖励回执" : "发给邀请人"}</button>}
                    </div>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3">
                      <div className="flex items-center justify-between gap-2"><p className="text-sm font-black text-[var(--foreground)]">激活奖励</p><RewardStatusBadge reward={activationReward} stage="activation" blocked={record.reward_network_blocked} /></div>
                      <p className="mt-2 text-xs text-[var(--muted-foreground)]">收件人：<strong className="text-[var(--foreground)]">{personName(record.inviter)}</strong></p>
                      <p className="mt-1 min-h-5 text-xs font-semibold text-[var(--foreground)]">{activationReward && (activationReward.status === "draft" || activationReward.status === "sent") ? `${Number(activationReward.credits || 0).toLocaleString()} 积分 · ¥${Number(activationReward.cash_amount || 0).toFixed(2)}` : record.reward_network_blocked ? "本次暂停结算" : record.auto_milestone_rewards ? "好友首次开通正式会员后自动到账" : activationReward?.eligibility_at ? "已开放，可人工决定额度" : "正式会员开通后开放"}</p>
                      {activationReward && (activationReward.status === "sent" || record.inviter.accountAvailable && !record.reward_network_blocked && record.risk_status !== "review" && record.risk_status !== "blocked") && <button type="button" onClick={() => startReward(record, "activation")} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-500/8"><Gift className="h-3.5 w-3.5" />{activationReward.status === "skipped" ? "查看处理记录" : activationReward.status === "sent" ? "查看正式奖励回执" : activationReward?.eligibility_at ? "发给邀请人" : "查看开放条件"}</button>}
                    </div>
                  </div>
                      <details className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
                        <summary className="cursor-pointer font-medium text-[var(--foreground)]">核对信息</summary>
                        <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
                          <div><dt>邀请码</dt><dd className="break-all font-mono">{record.invitation_code || "历史未留存"}</dd></div>
                          <div><dt>归属依据</dt><dd>{record.attribution_status === "exact" ? "注册时记录" : "历史关系推导"}</dd></div>
                          <div><dt>邀请人账号编号</dt><dd className="break-all font-mono">{record.inviter_id || "未留存"}</dd></div>
                          <div><dt>受邀人账号编号</dt><dd className="break-all font-mono">{record.invitee_id || "未留存"}</dd></div>
                        </dl>
                      </details>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {canManagePackages && packageRecord?.invitee_id && (
        <div data-testid="invitation-package-assignment-dialog">
          <MemberPackageAssignmentDialog
            open
            token={token}
            recordId={packageRecord.record_id}
            userId={packageRecord.invitee_id}
            userName={personName(packageRecord.invitee)}
            userAccount={packageRecord.invitee.username || packageRecord.invitee.email || packageRecord.invitee.phone}
            existingAssignment={packageRecord.package_assignment}
            onClose={() => setPackageRecordId(null)}
            onChanged={refreshAfterChange}
          />
        </div>
      )}

      {sensitiveUnlocked && activeTask && activeRecord && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 p-3 sm:p-6 backdrop-blur-[2px]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveTask(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="invitation-reward-dialog-title" data-testid="invitation-reward-dialog" className="max-h-[calc(100vh-48px)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-2xl">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--border)] bg-[var(--card)] px-5 py-4">
              <div><h2 id="invitation-reward-dialog-title" className="mt-1 text-lg font-black text-[var(--foreground)]">{activeTask.stage === "registration" ? "发放邀请注册奖励" : "发放正式会员邀请奖励"}</h2></div>
              <button type="button" aria-label="关闭奖励窗口" onClick={() => setActiveTask(null)} className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/35"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-5">
              <div className="mb-5 grid grid-cols-3 gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 p-4 text-xs">
                <div><p className="text-[var(--muted-foreground)]">奖励接收人（老会员）</p><p className="mt-1 font-bold text-[var(--foreground)]">{personName(activeRecord.inviter)}</p></div>
                <div><p className="text-[var(--muted-foreground)]">对应受邀学员</p><p className="mt-1 font-bold text-[var(--foreground)]">{personName(activeRecord.invitee)}</p></div>
                <div><p className="text-[var(--muted-foreground)]">邀请码</p><p className="mt-1 font-mono font-bold text-[var(--foreground)]">{activeRecord.invitation_code || "历史未留存"}</p></div>
              </div>

              <RewardDecisionEditor key={`${activeRecord.record_id}:${activeTask.stage}:${activeReward?.status || "missing"}`} token={token} record={activeRecord} stage={activeTask.stage} reward={activeReward}
                suggestedCredits={Number(activeReward?.status === "pending"
                  ? activeReward.auto_credit_amount ?? milestoneAmounts[activeTask.stage] ?? activeReward.credits ?? 0
                  : activeReward?.credits ?? 0)}
                onChanged={handleChanged} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
