import { videoPlaybackIssue } from "./video-playback-availability";
import { storyboardVideoDeliveryState, isStoryboardVideoTask } from "./storyboard-video-archive-policy";
import { isVideoHistoryProtected } from "./video-history-policy";

export const deliveryReasons = {
  imageHeld: "原图已保存，账号交付待确认",
  imageSave: "原图保存未完成",
  imageMissing: "图片缺少可用文件",
  imageUnknown: "生图结果待核对",
  videoPolling: "视频进度长时间未更新",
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
  if (row.status === "billing_pending" && elapsed >= 5 * minute) return "settlement";
  return elapsed >= 30 * minute || age(row.provider_last_polled_at || row.created_at, now) >= 5 * minute ? "videoPolling" : null;
}

export function deliveryTransition(previous: DeliveryReport | undefined, next: DeliveryReport) {
  const key = (r: DeliveryReport) => [r.partial, r.count, ...r.issues.map(i => i.id + "/" + i.reason)].join("|");
  if (previous && key(previous) === key(next)) return null;
  if (next.count || next.partial) return "attention";
  return previous && (previous.partial || previous.count) ? "recovered" : null;
}
