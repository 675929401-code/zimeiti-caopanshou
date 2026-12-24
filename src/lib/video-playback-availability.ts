import { isStoryboardArchiveExpired, isStoryboardVideoTask, usableStoryboardArchive, type StoryboardArchiveTask } from "./storyboard-video-archive-policy";
import { isVideoHistoryExplicitlyHidden } from "./video-history-policy";

type PlaybackTask = StoryboardArchiveTask & {
  history_hidden_at?: unknown;
  video_url?: unknown;
  provider_result_url?: unknown;
};

// A completed generation may outlive its media. A separately archived copy
// survives expiry of the original, but never an explicit removal or its own TTL.
export function videoPlaybackIssue(task: PlaybackTask, now = Date.now()) {
  const storyboard = isStoryboardVideoTask(task);
  const hidden = storyboard ? isVideoHistoryExplicitlyHidden(task) : Boolean(task.history_hidden_at);
  if (hidden) return { reason: "history_hidden", message: "视频记录已从历史中移除，当前不可播放；不会自动重新提交" };
  if (isStoryboardArchiveExpired(task, now)) {
    return { reason: "archive_expired", message: "视频的3天保留期已结束，任务和费用记录仍保留" };
  }
  if (task.source_expired_at && !usableStoryboardArchive(task, now)) {
    return { reason: "source_expired", message: "视频源已过期，当前不可播放；不会自动重新提交" };
  }
  if (storyboard && !task.storage_url && !task.provider_result_url && !task.video_url) {
    return { reason: "media_missing", message: "视频已生成，当前没有可播放的素材，任务和费用记录仍保留" };
  }
  return null;
}
