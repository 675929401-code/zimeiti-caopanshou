import "server-only";

import { StoryboardProjectId } from "@/lib/storyboard-project-contract";
import { STORYBOARD_VIDEO_TASK_LABEL_PREFIX } from "@/lib/storyboard-video-archive-policy";
import { STORYBOARD_WORKSPACE_SURFACE } from "@/lib/storyboard-workspace-access";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

type StoryboardVideoAdmission = { ok: true } | { ok: false; status: number; code: string; error: string };

export async function authorizeStoryboardVideoSubmission(
  userId: string,
  value: unknown,
  idempotencyKey: string | null,
): Promise<StoryboardVideoAdmission> {
  const invalid: StoryboardVideoAdmission = { ok: false, status: 400, code: "STORYBOARD_VIDEO_REQUEST_INVALID",
    error: "分镜视频请求不完整，请返回分镜工作台确认当前分段。" };
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid;
  const body = value as Record<string, unknown>;
  const projectId = StoryboardProjectId.safeParse(body.batch_id);
  const order = body.card_index;
  const requestId = body.client_request_id;
  if (body.surface !== STORYBOARD_WORKSPACE_SURFACE || !projectId.success || typeof order !== "number"
    || !Number.isSafeInteger(order) || order < 1 || typeof requestId !== "string" || requestId !== idempotencyKey
    || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(requestId) || typeof body.model_id !== "string"
    || !/^pm_[A-Za-z0-9_-]{24}$/u.test(body.model_id) || typeof body.duration !== "number"
    || !Number.isFinite(body.duration) || body.duration <= 0
    || body.task_label !== `${STORYBOARD_VIDEO_TASK_LABEL_PREFIX}分段${order}`
    || body.admin_validation === true || body.health_recovery_canary === true || body.health_operator_retest === true) return invalid;

  const { data, error } = await getSupabaseAdminClient().from("storyboard_projects")
    .select("document").eq("id", projectId.data).eq("owner_id", userId).eq("deleted", false).maybeSingle();
  if (error) return { ok: false, status: 503, code: "STORYBOARD_VIDEO_PROJECT_UNAVAILABLE",
    error: "暂时无法核对分镜项目，原内容仍保留，请稍后重试。" };
  if (!data) return { ok: false, status: 404, code: "STORYBOARD_PROJECT_NOT_FOUND", error: "找不到该分镜项目或无权访问。" };
  const document = data.document as { cards?: Array<Record<string, unknown> | null> } | null;
  const card = Array.isArray(document?.cards) ? document.cards.find(item => item?.order === order) : null;
  if (!card || card.videoClientRequestId !== requestId || card.videoTaskModelId !== body.model_id || card.videoTaskDuration !== body.duration) {
    return { ok: false, status: 409, code: "STORYBOARD_VIDEO_BINDING_MISMATCH",
      error: "分镜项目未保存与当前提交一致的任务，请保存项目后重试。" };
  }
  return { ok: true };
}
