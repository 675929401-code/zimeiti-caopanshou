import { videoWaitNotice } from "./video-task-progress";
import { storyboardBillingReview } from "@/lib/storyboard-history-export";
import { confirmedVideoCharge } from "./video-charge-evidence";
import { isStoryboardVideoTask } from "./storyboard-video-archive-policy";
import { toPublicModelId } from "@/lib/public-model-dto";
import { classifyVideoProviderError, localVideoTaskFailureMessage } from "@/lib/video-error-policy";
import { canRetryVideoHistoryTask } from "@/lib/video-history-presentation";

import { videoPlaybackIssue } from "@/lib/video-playback-availability";
export { videoPlaybackIssue };

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export type StoryboardVideoStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export type StoryboardVideoTaskSnapshot = {
  batch_id?: unknown;
  card_index?: unknown;
  id?: unknown;
  task_id_external?: unknown;
  client_request_id?: unknown;
  task_label?: unknown;
  storage_url?: unknown;
  video_url?: unknown;
  storyboard_archive_expires_at?: unknown;
  model_id?: unknown;
  status?: unknown;
  error_message?: unknown;
  submission_error_code?: unknown;
  provider_poll_failures?: unknown;
  created_at?: unknown;
  billing_state?: unknown;
  price_charged?: unknown;
  provider_result_url?: unknown;
  completed_at?: unknown;
  source_expired_at?: unknown;
  history_hidden_at?: unknown;
};

type StoryboardCardLike = Record<string, unknown> & {
  videoTaskId?: unknown;
  videoTaskModelId?: unknown;
  videoStatus?: unknown;
};

type StoryboardDocumentLike = Record<string, unknown> & {
  cards?: unknown;
};

const completedStatuses = new Set(["completed", "success", "succeeded", "ready", "done"]);
const failedStatuses = new Set(["failed", "error", "failure", "terminated", "expired", "rejected"]);
const cancelledStatuses = new Set(["cancelled", "canceled"]);
const queuedStatuses = new Set(["queued", "pending", "waiting", "submitted", "created", "initializing"]);
const runningStatuses = new Set(["processing", "running", "generating", "in_progress", "trimming", "finalizing", "asset_persisting", "billing_pending"]);

function normalizedString(value: unknown) {
  return String(value || "").trim();
}

export function normalizeStoryboardVideoTaskStatus(status: unknown): StoryboardVideoStatus | null {
  const normalized = normalizedString(status).toLowerCase();
  if (completedStatuses.has(normalized)) return "done";
  if (failedStatuses.has(normalized)) return "failed";
  if (cancelledStatuses.has(normalized)) return "cancelled";
  if (queuedStatuses.has(normalized)) return "queued";
  if (runningStatuses.has(normalized)) return "running";
  return null;
}

function cardsOf(value: unknown): StoryboardCardLike[] {
  if (!value || typeof value !== "object") return [];
  const cards = (value as StoryboardDocumentLike).cards;
  return Array.isArray(cards)
    ? cards.filter((card): card is StoryboardCardLike => Boolean(card) && typeof card === "object")
    : [];
}

function sameTaskModel(card: StoryboardCardLike, task: StoryboardVideoTaskSnapshot) {
  const cardModelId = normalizedString(card.videoTaskModelId);
  const taskModelId = normalizedString(task.model_id);
  return Boolean(cardModelId && taskModelId)
    && (cardModelId === taskModelId || cardModelId === toPublicModelId("video", taskModelId));
}

export function findStoryboardVideoTask(
  card: StoryboardCardLike,
  tasks: readonly StoryboardVideoTaskSnapshot[],
): StoryboardVideoTaskSnapshot | undefined {
  const taskId = normalizedString(card.videoTaskId);
  if (!taskId) return undefined;
  const requestId = normalizedString(card.videoClientRequestId);
  const compatible = (task: StoryboardVideoTaskSnapshot) => !requestId || !task.client_request_id
    || normalizedString(task.client_request_id) === requestId;
  const internal = tasks.find(task => normalizedString(task.id) === taskId);
  if (internal) return compatible(internal) ? internal : undefined;
  const matches = tasks.filter(task => normalizedString(task.task_id_external) === taskId && sameTaskModel(card, task) && compatible(task));
  return matches.length === 1 ? matches[0] : undefined;
}

export function collectStoryboardVideoTaskIds(
  documents: readonly unknown[],
  options: { onlyActive?: boolean } = {},
) {
  const taskIds = new Set<string>();
  for (const document of documents) {
    for (const card of cardsOf(document)) {
      if (options.onlyActive && card.videoStatus !== "queued" && card.videoStatus !== "running") continue;
      const taskId = normalizedString(card.videoTaskId);
      if (taskId) taskIds.add(taskId);
    }
  }
  return [...taskIds];
}

function needsReceiptLookup(card: StoryboardCardLike) {
  return !normalizedString(card.videoTaskId)
    && (card.videoStatus === "queued" || card.videoStatus === "running" || card.videoSameRequestKeyRequired === true)
    && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(normalizedString(card.videoClientRequestId));
}

export function collectMissingStoryboardReceipts(documents: readonly unknown[]) {
  return [...new Set(documents.flatMap(document => cardsOf(document).filter(needsReceiptLookup)
    .map(card => normalizedString(card.videoClientRequestId))))];
}

// Recover a lost POST response on reopen, even outside the recent-history
// window. The caller scopes the query by owner. Never match by prompt or title.
function recoverReceipt(document: unknown, card: StoryboardCardLike, tasks: readonly StoryboardVideoTaskSnapshot[]) {
  if (!needsReceiptLookup(card)) return;
  const project = normalizedString((document as StoryboardDocumentLike).id);
  if (!project || !Number.isSafeInteger(card.order) || Number(card.order) < 1) return;
  const matches = tasks.filter(task => normalizedString(task.client_request_id) === card.videoClientRequestId
    && normalizedString(task.batch_id) === project && Number(task.card_index) === card.order
    && isStoryboardVideoTask(task) && sameTaskModel(card, task) && normalizedString(task.id));
  return matches.length === 1 ? matches[0] : undefined;
}

function taskTimestamp(task: StoryboardVideoTaskSnapshot) {
  const timestamp = Date.parse(normalizedString(task.completed_at));
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function applyTaskMetadata(card: StoryboardCardLike, task: StoryboardVideoTaskSnapshot) {
  const billingState = normalizedString(task.billing_state);
  if (billingState) card.videoBillingState = billingState;
  const priceCharged = confirmedVideoCharge(task.price_charged);
  if (priceCharged !== undefined) card.videoPriceCharged = priceCharged;
  else if ("price_charged" in task) delete card.videoPriceCharged;
  const lastCheckedAt = taskTimestamp(task);
  if (lastCheckedAt !== undefined) card.videoLastCheckedAt = lastCheckedAt;
}

function publicFailure(task: StoryboardVideoTaskSnapshot) {
  const status = normalizedString(task.status).toLowerCase();
  const code = normalizedString(task.submission_error_code);
  const localMessage = localVideoTaskFailureMessage(code);
  const retryCandidate = status === "expired" ? { ...task, status: "failed" } : task;
  const safelyRetryable = canRetryVideoHistoryTask(retryCandidate as Record<string, unknown>);
  if (status === "expired") {
    return { message: localMessage || "视频任务已过期，请重新生成", retryable: safelyRetryable };
  }
  const classified = classifyVideoProviderError(task.error_message || "视频生成失败");
  return {
    message: localMessage || classified.publicMessage,
    retryable: safelyRetryable && (code === "VIDEO_SUBMISSION_CONFIRMATION_EXPIRED" || !localMessage && classified.retryable),
  };
}

function applyTerminalState(
  card: StoryboardCardLike,
  task: StoryboardVideoTaskSnapshot,
  status: "done" | "failed" | "cancelled",
) {
  card.videoStatus = status;
  delete card.videoMonitoringPaused;
  card.videoPollFailures = 0;
  delete card.videoLifecycle;
  delete card.videoLifecycleError;
  if (status === "done") {
    card.videoProgress = 100;
    card.videoRetryable = false;
    const issue = videoPlaybackIssue(task);
    if (issue) {
      const message = issue.message;
      card.videoStatusDetail = message;
      card.videoError = message;
      delete card.videoUrl;
      delete card.videoContentUrl;
      delete card.videoThumbnailUrl;
      return;
    }
    card.videoStatusDetail = "生成成功，播放地址正在同步";
    delete card.videoError;
    return;
  }
  delete card.videoProgress;
  if (status === "cancelled") {
    card.videoRetryable = true;
    card.videoStatusDetail = "视频任务已终止，可以重新生成";
    delete card.videoError;
    return;
  }
  const failure = publicFailure(task);
  card.videoRetryable = failure.retryable;
  card.videoError = failure.message;
  card.videoStatusDetail = failure.message;
}

/**
 * Return a response-only project snapshot reconciled with authoritative owned
 * video task rows. Raw provider diagnostics never enter the project document.
 */
export function reconcileStoryboardProjectVideoTasks<T>(
  input: T,
  tasks: readonly StoryboardVideoTaskSnapshot[],
): T {
  if (!input || typeof input !== "object") return input;
  const document = structuredClone(input) as T;
  for (const card of cardsOf(document)) {
    const task = findStoryboardVideoTask(card, tasks) ?? recoverReceipt(document, card, tasks);
    if (!task) continue;
    const status = normalizeStoryboardVideoTaskStatus(task.status);
    if (!status) continue;
    if (!card.videoTaskId) {
      card.videoTaskId = normalizedString(task.id);
      delete card.videoSameRequestKeyRequired;
      card.videoRetryable = false;
      card.videoPollFailures = 0;
    }
    applyTaskMetadata(card, task);
    if (status === "done" || status === "failed" || status === "cancelled") {
      applyTerminalState(card, task, status);
      continue;
    }
    card.videoStatus = status;
    const review = storyboardBillingReview(task.billing_state);
    const startedAt = Date.parse(String(task.created_at || ""));
    if (Number.isFinite(startedAt)) card.videoStartedAt = startedAt;
    const notice = videoWaitNotice({ status: task.status, startedAt: card.videoStartedAt,
      errorCode: task.submission_error_code, taskIdExternal: task.task_id_external || undefined,
      providerPollFailures: task.provider_poll_failures, billingState: task.billing_state });
    if (review || (notice && task.billing_state !== "usage_pending")) {
      card.videoMonitoringPaused = true;
      card.videoRetryable = false;
      delete card.videoProgress;
      delete card.videoLifecycle;
    }
    card.videoStatusDetail = review || notice?.detail || (task.billing_state === "usage_pending" ? "视频已生成，正在核对原任务用量"
      : status === "queued" ? "视频任务正在排队" : "视频任务正在生成");
    delete card.videoError;
  }
  return document;
}

export function isStoryboardProjectActive(value: unknown) {
  return cardsOf(value).some((card) => card.imageStatus === "queued" || card.imageStatus === "running"
    || card.videoStatus === "queued" || card.videoStatus === "running");
}

export function isStoryboardProjectRecentBeijingDay(
  value: string | null | undefined,
  now: number | Date = Date.now(),
) {
  const timestamp = Date.parse(String(value || ""));
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (!Number.isFinite(timestamp) || !Number.isFinite(nowMs)) return false;
  const currentDay = Math.floor((nowMs + BEIJING_OFFSET_MS) / DAY_MS);
  const projectDay = Math.floor((timestamp + BEIJING_OFFSET_MS) / DAY_MS);
  const ageInCalendarDays = currentDay - projectDay;
  return ageInCalendarDays >= 0 && ageInCalendarDays <= 2;
}

export function shouldRetainStoryboardProject(
  document: unknown,
  submittedAt: string | null | undefined,
  now: number | Date = Date.now(),
) {
  // Project visibility must not expire a still-deliverable provider result.
  // Explicit user deletion and confirmed source expiry are separate controls.
  void submittedAt;
  void now;
  return Boolean(document && typeof document === "object");
}
