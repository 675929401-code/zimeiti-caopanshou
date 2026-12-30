import { videoPlaybackIssue } from "./video-playback-availability";
import { storyboardVideoDeliveryState, isStoryboardVideoTask } from "./storyboard-video-archive-policy";
import { isVideoHistoryProtected } from "./video-history-policy";

export const deliveryReasons = {
  imageHeld: "原图已保存，账号交付待确认",
  imageSave: "原图保存未完成",
  imageMissing: "图片缺少可用文件",
  imageUnknown: "生图结果待核对",
  videoPolling: "视频进度长时间未更新",
  videoAuth: "原单查询权限异常，请核对原渠道和凭据，勿重发",
  videoUnknown: "提交结果未确认，请按原请求查单",
  channelReject: "同一渠道分组最近三笔均被拒绝，请核对额度、权限和型号",
  videoSave: "视频备份延迟或失败",
  videoMissing: "视频缺少可播放文件",
  settlement: "费用结算或释放待核对",
  objectRead: "存档读取异常",
} as const;

export type DeliveryIssue = { kind: "image" | "video"; id: string; reason: keyof typeof deliveryReasons };
export type DeliveryReport = {
  checkedAt: number; images: number; videos: number; checkedFiles: number;
  count: number; issues: DeliveryIssue[]; partial: boolean; recovered: number;
};
export type DeliveryRow = Record<string, unknown>;
const minute = 60_000;
function age(value: unknown, now: number) {
  const time = Date.parse(String(value || ""));
  return Number.isFinite(time) ? now - time : Infinity;
}

export function deliveryIssue(kind: DeliveryIssue["kind"], row: DeliveryRow, now: number): DeliveryIssue["reason"] | null {
  const elapsed = age(row.created_at, now);
  if (kind === "image") {
    if (row.surface !== "storyboard-workbench") return null;
    const stalled = age(row.updated_at || row.created_at, now);
    if (row.release === "pending" && stalled >= 3 * minute) return "settlement";
    if (row.state === "failed_unknown") {
      if (row.rejection === "STORYBOARD_IMAGE_NOT_SAVED") return "imageSave";
      return row.schema !== "image_request_rejection.v1" && elapsed >= 5 * minute ? "imageUnknown" : null;
    }
    if (row.state === "intent") {
      if (row.schema === "image_provider_checkpoint.v1") return elapsed >= 10 * minute ? "imageSave" : null;
      return elapsed >= 30 * minute ? "imageUnknown" : null;
    }
    if (row.state !== "completed") return null;
    if (row.delivery_state !== "delivered") return stalled >= 2 * minute ? "imageHeld" : null;
    if (row.delivery_asset_id) return null;
    if (row.mode === "provider_url" && !row.expired && row.hasSource) return null;
    return "imageMissing";
  }
  if (!isStoryboardVideoTask(row)) return null;
  if (["failed","cancelled","expired","completed"].includes(String(row.status))) {
    if (isVideoHistoryProtected(row, now) && elapsed >= 3 * minute) return "settlement";
    if (row.status !== "completed") {
      return Number(row.price_charged) > 0 && !["refunded","not_charged"].includes(String(row.billing_state)) ? "settlement" : null;
    }
    const problem = videoPlaybackIssue(row, now)?.reason;
    if (problem === "history_hidden" || problem === "archive_expired") return null;
    if (problem) return "videoMissing";
    const state = storyboardVideoDeliveryState(row, now);
    if (state === "failed" || (state === "saving" && age(row.completed_at || row.created_at, now) >= 5 * minute)) return "videoSave";
    return null;
  }
  if (["quote_exceeded", "billing_review"].includes(String(row.billing_state))
    || row.status === "billing_pending" && elapsed >= 5 * minute) return "settlement";
  if (Number(row.provider_poll_failures) >= 3 && String(row.provider_status_message).includes("查询权限异常")) return "videoAuth";
  if (elapsed >= 5 * minute && (row.submission_error_code === "VIDEO_SUBMIT_OUTCOME_UNKNOWN"
    || row.provider_reconciliation_state === "reconciliation_required")) return "videoUnknown";
  return elapsed >= 30 * minute || age(row.provider_last_polled_at || row.created_at, now) >= 5 * minute ? "videoPolling" : null;
}

// Keep only three attempts per original route. Never emit an endpoint, credential,
// error body or prompt in the monitor snapshot. Read order is by id, not time.
export function channelRejectionTracker(now: number) {
  const recent = new Map<string, { time: number; id: string; refused: boolean }[]>();
  const codes = new Set(["CHANNEL_QUOTA_UNAVAILABLE", "CHANNEL_AUTH_INVALID", "MODEL_CHANNEL_UNAVAILABLE", "CHANNEL_RATE_LIMITED"]);
  return {
    observe(row: DeliveryRow) {
      if (!isStoryboardVideoTask(row) || ["cancelled", "canceled"].includes(String(row.status))) return;
      const time = Date.parse(String(row.created_at));
      if (!Number.isFinite(time) || time > now || now - time > 72 * 60 * minute) return;
      const endpoint = String(row.route_endpoint || "").trim().replace(/\/+$/, "");
      const group = String(row.route_group ?? row.channel_group ?? "").trim();
      if (!endpoint || !row.route_protocol || !group || !row.model_id) return;
      const key = JSON.stringify([endpoint, row.route_protocol, group, row.model_id]);
      const list = recent.get(key) || [];
      const id = String(row.id);
      if (list.some(item => item.id === id)) return;
      list.push({ time, id, refused: row.status === "failed" && codes.has(String(row.submission_error_code)) });
      list.sort((a, b) => b.time - a.time || b.id.localeCompare(a.id));
      if (list.length > 3) list.pop();
      recent.set(key, list);
    },
    alerts() {
      return [...recent.values()].filter(list => list.length === 3 && list.every(item => item.refused))
        .map(list => list[0].id).sort();
    },
  };
}

export function deliveryTransition(previous: DeliveryReport | undefined, next: DeliveryReport) {
  const key = (r: DeliveryReport) => [r.partial, r.count, ...r.issues.map(i => i.id + "/" + i.reason)].join("|");
  if (previous && key(previous) === key(next)) return null;
  if (next.count || next.partial) return "attention";
  return previous && (previous.partial || previous.count) ? "recovered" : null;
}
