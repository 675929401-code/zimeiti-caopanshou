/**
 * 视频活跃任务查询 API
 * GET - 返回当前用户在独立视频创作页的活动任务和最近完成的任务
 *
 * 用途：用户离开视频页面再回来时，从云端恢复正在进行的任务状态，
 * 即使 localStorage 缓存过期或被清除，也能继续跟踪任务进度。
 */
import { videoTaskPercent } from "@/lib/video-task-progress";
import { confirmedVideoCharge } from "@/lib/video-charge-evidence";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { createVideoAccessUrl } from "@/lib/video-access-ticket";
import { toPublicModelId } from "@/lib/public-model-dto";
import {
  parseAutodlH3AssetRef,
  signAutodlH3OwnedAssetRefForUser,
} from "@/lib/autodl-h3-assets";
import { reconcileStaleVideoSubmissionsForUser } from "@/lib/video-submission-reconciliation";
import { readShortDramaVideoBatches, videoTaskHistoryCategory } from "@/lib/server/video-workspace-source";

async function loadOwnedImagePreview(raw: string, userId: string) {
  if (!parseAutodlH3AssetRef(raw)) return raw;
  try {
    return await signAutodlH3OwnedAssetRefForUser({
      userId,
      assetRef: raw,
      category: "image",
    });
  } catch {
    // A durable object ref is never exposed to the browser when ownership,
    // existence, or signing cannot be revalidated for the current user.
    return "";
  }
}

// Jobs can finish while the editor is closed. Both queries must restore the
// same owned inputs and parameters, without reusing a private provider URL.
const recoveryColumns = "id, model_id, client_request_id, task_label, prompt, first_frame_url, last_frame_url, reference_image_url, aspect_ratio, duration_seconds, resolution, status, batch_id, batch_topic, card_index";

function createRecoveryMapper() {
  // Batch tasks often reuse one asset. Share in-flight checks only within this GET.
  const previews = new Map<string, Promise<string>>();
  function resolveOwnedImagePreview(value: unknown, userId: string) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const key = JSON.stringify([userId, raw]);
    let preview = previews.get(key);
    if (!preview) {
      preview = loadOwnedImagePreview(raw, userId);
      previews.set(key, preview);
    }
    return preview;
  }

  return async (t: Record<string, unknown>, userId: string) => {
    const [firstFrameUrl, lastFrameUrl, referenceImageUrl] = await Promise.all([
      resolveOwnedImagePreview(t.first_frame_url, userId),
      resolveOwnedImagePreview(t.last_frame_url, userId),
      resolveOwnedImagePreview(t.reference_image_url, userId),
    ]);
    return {
      id: t.id,
      taskId: t.id,
      modelId: toPublicModelId("video", String(t.model_id || "")),
      taskLabel: t.task_label || "",
      prompt: t.prompt || "",
      firstFrameUrl,
      lastFrameUrl,
      referenceImageUrl,
      aspectRatio: t.aspect_ratio || (t.status === "completed" ? "" : "16:9"),
      resolution: t.resolution || "",
      durationSeconds: t.duration_seconds || (t.status === "completed" ? null : 5),
      status: t.status,
      batchId: t.batch_id || "",
      batchTopic: t.batch_topic || "",
      cardIndex: t.card_index || 0,
    };
  };
}

export async function GET(request: NextRequest) {
  try {
    const authorization = await authorizeCurrentApiUser(request);
    if (!authorization.ok) return authorization.response;
    const user = authorization.user;

    const supabase = getSupabaseClient();
    const userId = user.userId || user.username || "unknown";
    const reconciliation = await reconcileStaleVideoSubmissionsForUser({ userId, supabase });
    if (reconciliation.expiredCount > 0) {
      console.info("[active-tasks] Closed stale submission confirmations", {
        count: reconciliation.expiredCount,
      });
    }

    // 查询所有未完成的任务，不按提交日期截断；finalizing / billing_pending
    // 表示上游已完成、正在确认播放源或结算，刷新后仍必须恢复。
    const { data, error } = await supabase
      .from("video_tasks")
      .select(`${recoveryColumns}, created_at, provider_progress, provider_status_message, provider_last_polled_at, provider_poll_failures, submission_error_code, billing_state`)
      .eq("user_id", userId)
      .is("history_hidden_at", null)
      .in("status", ["pending", "queued", "processing", "generating", "finalizing", "billing_pending"])
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (error) {
      return NextResponse.json({ error: "实时视频任务数据暂不可用", code: "REALTIME_DATA_UNAVAILABLE" }, { status: 503 });
    }

    // 同时查询最近2小时内完成的任务（用户可能离开期间任务已完成）
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { data: recentCompleted, error: completedError } = await supabase
      .from("video_tasks")
      .select(`${recoveryColumns}, thumbnail_url, completed_at, price_charged`)
      .eq("user_id", userId)
      .is("history_hidden_at", null)
      .eq("status", "completed")
      .gte("completed_at", twoHoursAgo)
      .order("completed_at", { ascending: false })
      .order("id", { ascending: false });

    if (completedError) {
      console.warn("[active-tasks] 查询最近完成任务失败:", completedError.message);
    }

    const shortDramaBatches = await readShortDramaVideoBatches(userId, [...(data || []), ...(recentCompleted || [])]);
    const belongsToPage = (task: Record<string, unknown>) => videoTaskHistoryCategory(task, shortDramaBatches) === "video-production";
    const recoveryFields = createRecoveryMapper();
    const tasks = await Promise.all(
      (data || [])
        .filter(belongsToPage)
        .map(async (t: Record<string, unknown>) => {
          return {
            ...await recoveryFields(t, userId),
            createdAt: t.created_at,
            billingState: t.billing_state || undefined,
            processingStage: ["pending", "queued"].includes(String(t.status))
              && t.submission_error_code === "VIDEO_SUBMIT_OUTCOME_UNKNOWN" ? "confirming_submission" : undefined,
            progress: videoTaskPercent(t.status, t.provider_progress),
            providerStatusMessage: t.provider_status_message || "",
            providerLastPolledAt: t.provider_last_polled_at || "",
            providerPollFailures: Math.max(0, Number(t.provider_poll_failures) || 0),
          };
        }),
    );

    const recentlyCompleted = await Promise.all(
      (recentCompleted || [])
        .filter(belongsToPage)
        .map(async (t: Record<string, unknown>) => {
          const safeVideoUrl = await createVideoAccessUrl({
            taskId: String(t.id),
            userId,
            role: user.role,
            scope: "playback",
            videoPage: true,
          });
          return {
            ...await recoveryFields(t, userId),
            videoUrl: safeVideoUrl,
            thumbnailUrl: t.thumbnail_url || "",
            completedAt: t.completed_at || "",
            priceCharged: confirmedVideoCharge(t.price_charged),
          };
        }),
    );

    return NextResponse.json({
      activeTasks: tasks,
      recentlyCompleted,
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    console.error("[active-tasks] Realtime query failed:", err);
    return NextResponse.json({ error: "实时视频任务数据暂不可用", code: "REALTIME_DATA_UNAVAILABLE" }, { status: 503 });
  }
}
