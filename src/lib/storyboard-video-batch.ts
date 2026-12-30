import { confirmedVideoCharge } from "./video-charge-evidence";
export { confirmedVideoCharge };

// A refusal applying to the entire model, quote or wallet stops this batch
// only. Per-shot input errors and unconfirmed submissions stay independent.
const sharedRefusals = new Set([
  "MEDIA_STORAGE_PAUSED", "VIDEO_MODEL_LOOKUP_UNAVAILABLE",
  "CHANNEL_RATE_LIMITED", "MODEL_CHANNEL_UNAVAILABLE", "CHANNEL_AUTH_INVALID", "CHANNEL_QUOTA_UNAVAILABLE",
  "CHANNEL_CONFIGURATION_INCOMPLETE", "VIDEO_MODEL_SUBMISSION_PAUSED",
  "VIDEO_CONFIGURATION_PENDING", "VIDEO_TOKEN_BILLING_ADAPTER_REQUIRED", "MODEL_NOT_ASSIGNED_TO_WORKSPACE",
  "STORYBOARD_VIDEO_MODEL_RETIRED", "STORYBOARD_VIDEO_QUOTE_REQUIRED",
  "STORYBOARD_VIDEO_QUOTE_CHANGED", "VIDEO_TOKEN_PRICE_VERSION_CHANGED",
  "PENDING_EXCEEDS_BALANCE", "INSUFFICIENT_CASH_BALANCE", "VIDEO_BUDGET_RESERVATION_INSUFFICIENT",
]);

// One workbench instance, one model ID. No durable disable flag, wallet or provider data.
export type ChannelPause = { reason: string; until: number; observedAt: number };

export function videoPaymentLabel(state?: string, charged?: number) {
  const amount = confirmedVideoCharge(charged);
  if (state === "settled" && amount !== undefined) return `已结算 ¥${amount}`;
  if (amount === 0 && ["failed", "submission_failed", "not_required"].includes(state || "")) return "未扣费";
  if (state === "quote_exceeded") return "超出授权上限，未自动扣款，待核账";
  if (state === "usage_pending") return "等待渠道返回实际用量，尚未扣费";
  if (state === "billing_review") return "账单待确认，未追加扣费";
  if (state === "reserved") return "已预留额度，待原单结算";
  if (state === "pending") return "等待结算，预留金额不代表已扣费";
  return "费用待核对";
}
const channelPauseReasons = new Map([
  ["CHANNEL_QUOTA_UNAVAILABLE", "渠道额度不足"],
  ["CHANNEL_AUTH_INVALID", "渠道授权异常"],
  ["CHANNEL_RATE_LIMITED", "渠道暂时限流"],
]);

type DispatchReply = {
  task_submitted?: boolean | null;
  error_code?: string;
  status?: string;
  video_url?: string;
  content_url?: string;
};

export function hasVideoAcceptance(reply: DispatchReply) {
  if (reply.task_submitted === false || reply.status === "failed" || reply.status === "cancelled") return false;
  // A 202 and an internal task ID prove persistence only. Do not clear a hold on enqueue.
  return reply.task_submitted === true || Boolean(reply.video_url || reply.content_url);
}

export function videoStatusOutcome(data: {
  status?: string; billingState?: string; priceCharged?: number; errorCode?: string;
  errorMessage?: string; retryable?: boolean; providerAccepted?: boolean; providerCompleted?: boolean;
  videoUrl?: string; video_url?: string; storageUrl?: string;
}, status: string) {
  if (status === "failed" && data.billingState === "submission_failed" && data.retryable === true
    && confirmedVideoCharge(data.priceCharged) === 0 && data.errorCode
    && !data.providerAccepted && !data.providerCompleted && !data.videoUrl && !data.video_url && !data.storageUrl) {
    return { task_submitted: false, error_code: data.errorCode, error: data.errorMessage };
  }
  if (status !== "failed" && status !== "cancelled" && (data.providerAccepted === true || data.providerCompleted === true
    || (status === "done" && (data.videoUrl || data.video_url || data.storageUrl)))) {
    return { task_submitted: true };
  }
  return undefined;
}

export function nextChannelPause(
  current: ChannelPause | undefined,
  reply: { task_submitted?: boolean | null; error_code?: string },
  accepted: boolean, startedAt: number, now: number,
): ChannelPause | undefined {
  const reason = reply.task_submitted === false && channelPauseReasons.get(reply.error_code || "");
  if (reason) return { reason, observedAt: now, until: now + (reply.error_code === "CHANNEL_RATE_LIMITED" ? 60_000 : 300_000) };
  if (!current || now >= current.until) return undefined;
  // An earlier in-flight success is not evidence of recovery after the refusal.
  return accepted && reply.task_submitted !== false && startedAt >= current.observedAt ? undefined : current;
}

export function channelPauseMessage(pause?: ChannelPause, now = Date.now()) {
  if (!pause || now >= pause.until) return "";
  const time = (ms: number) => new Date(ms).toLocaleTimeString("zh-CN", { hour12: false });
  return time(pause.observedAt) + " " + pause.reason + "，此型号暂停批量提交至 " +
    time(pause.until) + "。可改选型号或确认单段重试。";
}

// Independent clips can be quoted separately. Never narrow a previously approved
// history selection or a continuous production chain without a fresh confirmation.
export function planIndependentVideos<T extends { order: number }>(candidates: T[], issueFor: (card: T) => string | null | undefined) {
  const ready: T[] = [];
  const skipped: { order: number; issue: string }[] = [];
  for (const card of candidates) {
    const issue = issueFor(card);
    if (issue) skipped.push({ order: card.order, issue });
    else ready.push(card);
  }
  return { ready, skipped };
}

export class StoryboardVideoBatch {
  readonly dispatched = new Set<string>();
  private readonly requests = new Map<string, string>();
  private resolveStop!: () => void;
  readonly stopped = new Promise<void>(resolve => { this.resolveStop = resolve; });
  pauseReason = "";

  bind(cardId: string, requestId: string) {
    this.dispatched.add(cardId);
    this.requests.set(cardId, requestId);
  }

  owns(cardId: string, requestId?: string) {
    return Boolean(requestId && this.requests.get(cardId) === requestId);
  }

  stop(reason: string) {
    if (this.pauseReason) return;
    this.pauseReason = reason;
    this.resolveStop();
    this.wake?.();
  }
  private wake?: () => void;

  observe(response: { task_submitted?: boolean | null; error_code?: string; error?: string; message?: string }) {
    if (this.pauseReason || response.task_submitted !== false || !sharedRefusals.has(response.error_code || "")) return;
    this.stop(response.error || response.message || "请重新核对模型和可用余额。");
  }

  // Only release the scheduling delay. Never cancel or replay any accepted job.
  wait(ms: number) {
    if (this.pauseReason) return Promise.resolve();
    return new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        this.wake = undefined;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this.wake = finish;
    });
  }
}
