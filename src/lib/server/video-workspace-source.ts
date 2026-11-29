import { mediaHistoryCategoryFromVideoSource, mediaHistoryProjectUuid } from "@/lib/media-history-contract";
import { isStoryboardVideoTask } from "@/lib/storyboard-video-archive-policy";
import { getSupabaseClient } from "@/storage/database/supabase-client";

type VideoTaskSource = {
  user_id?: unknown;
  task_label?: unknown;
  batch_id?: unknown;
  client_request_id?: unknown;
};

export async function readShortDramaVideoBatches(userId: string, rows: readonly VideoTaskSource[]) {
  const ids = [...new Set(rows.flatMap(row => {
    const id = mediaHistoryProjectUuid(row.batch_id);
    return id ? [id.toLowerCase()] : [];
  }))];
  const projects = new Set<string>();
  if (ids.length === 0) return projects;

  const db = getSupabaseClient();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await db.from("short_drama_projects").select("id")
      .eq("user_id", userId).in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("SHORT_DRAMA_HISTORY_ORIGIN_UNAVAILABLE");
    for (const row of data || []) projects.add(String(row.id));
  }
  return projects;
}

export function videoTaskHistoryCategory(task: VideoTaskSource, shortDramaBatches: Pick<ReadonlySet<string>, "has">) {
  return mediaHistoryCategoryFromVideoSource({
    digitalHuman: String(task.task_label || "").startsWith("digital-human:"),
    storyboard: isStoryboardVideoTask(task),
    batchId: String(task.batch_id || ""),
    clientRequestId: String(task.client_request_id || ""),
    shortDrama: shortDramaBatches.has(mediaHistoryProjectUuid(task.batch_id)?.toLowerCase() || ""),
  });
}

export async function isOwnedVideoPageTask(userId: string, task: VideoTaskSource): Promise<boolean> {
  if (task.user_id && task.user_id !== userId) return false;
  return videoTaskHistoryCategory(task, await readShortDramaVideoBatches(userId, [task])) === "video-production";
}
