import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { StoryboardProjectId } from "@/lib/storyboard-project-contract";
import {
  collectStoryboardVideoTaskIds,
  findStoryboardVideoTask,
  normalizeStoryboardVideoTaskStatus,
} from "@/lib/storyboard-project-video-state";
import type { FeedbackRecord } from "@/lib/member-feedback";
import { isOwnedVideoPageTask } from "./video-workspace-source";

type Card = Record<string, unknown>;
const PAGE_SIZE = 12;
const RECORD_ID = /^[0-9a-f]{64}$/i;
const videoState = { queued: "等待中", running: "处理中", done: "生成完成", failed: "生成失败", cancelled: "已取消" };
const videoBilling: Record<string, string> = {
  charged: "已扣费", settled: "已结算", refunded: "已退回", released: "已释放预留",
  not_required: "无需扣费", submission_failed: "提交失败", pending: "待结算",
  reserved: "费用已预留", failed: "扣费未完成", billing_pending: "待结算", settled_pending_commit: "结算待确认",
  usage_pending: "等待实际用量", billing_review: "账单待核对", quote_exceeded: "实际费用超出上限",
  provider_submitted: "已提交生成", legacy_h3_settled: "历史任务已结算",
};
type VideoRow = {
  id: string;
  status: string;
  billing_state?: string | null;
  price_charged?: number | string | null;
  history_hidden_at?: string | null;
  source_expired_at?: string | null;
  storage_url?: string | null;
  video_url?: string | null;
  provider_result_url?: string | null;
};

function summarizeVideo(row: VideoRow, showBilling: boolean) {
  const status = normalizeStoryboardVideoTaskStatus(row.status);
  const outcome = row.history_hidden_at ? "历史已移除" : row.source_expired_at ? "结果已过期"
    : status === "done" && !(row.storage_url || row.video_url || row.provider_result_url) ? "生成完成，缺少交付记录"
    : status ? videoState[status] : "状态待核";
  if (!showBilling) return { outcome, billing: null };
  const billing = row.billing_state && Object.hasOwn(videoBilling, row.billing_state)
    ? videoBilling[row.billing_state] : "扣费状态待核";
  const amount = Number(row.price_charged);
  const billedAmount = row.billing_state === "settled" && Number.isFinite(amount) && amount > 0 ? " · ¥" + amount.toFixed(2) : "";
  return { outcome, billing: billing + billedAmount };
}

async function readVideoPageFeedback(db: SupabaseClient, memberId: string, reference: string, showBilling: boolean): Promise<FeedbackRecord> {
  const fields = "id,user_id,status,created_at,task_label,batch_id,client_request_id,history_hidden_at,source_expired_at,storage_url,video_url,provider_result_url"
    + (showBilling ? ",billing_state,price_charged" : "");
  const owned = () => db.from("video_tasks").select(fields).eq("user_id", memberId);
  const exact = await owned().eq("id", reference).maybeSingle();
  if (exact.error) throw new Error("FEEDBACK_TASK_READ_FAILED");
  const request = exact.data ? null : await owned().eq("client_request_id", reference).maybeSingle();
  if (request?.error) throw new Error("FEEDBACK_TASK_READ_FAILED");
  const row = (exact.data ?? request?.data) as unknown as (VideoRow & {
    user_id: string; created_at: string; task_label: string | null; batch_id: string | null; client_request_id: string | null;
  }) | undefined;
  if (!row || !await isOwnedVideoPageTask(memberId, row)) {
    return { status: "unavailable", reason: "未找到该会员在视频创作提交的原单。可从会员档案继续查找。" };
  }
  return { status: "task", id: row.id, title: "视频创作原单", createdAt: row.created_at, ...summarizeVideo(row, showBilling) };
}

export async function readMemberFeedbackRecord(
  db: SupabaseClient,
  memberId: string | null,
  path: string,
  reference: string | null,
  page: number,
  showBilling: boolean,
): Promise<FeedbackRecord> {
  if (!reference || !memberId) return { status: "unavailable", reason: "反馈缺少关联编号或会员账号已注销。" };
  const surface = path.replace(/\/$/, "");
  if (surface === "/video") return readVideoPageFeedback(db, memberId, reference, showBilling);
  if (surface !== "/storyboard-workbench") {
    return { status: "unavailable", reason: "这个页面尚未接入原单核对，可从会员档案继续查找。" };
  }
  if (!StoryboardProjectId.safeParse(reference).success) {
    return { status: "unavailable", reason: "这条反馈没有可核对的分镜项目编号。" };
  }

  const project = await db.from("storyboard_projects")
    .select("id,revision,updated_at,title,cards:document->cards")
    .eq("owner_id", memberId).eq("id", reference).eq("deleted", false).maybeSingle();
  if (project.error) throw new Error("FEEDBACK_PROJECT_READ_FAILED");
  if (!project.data) {
    return { status: "unavailable", reason: "未找到该会员已保存的分镜项目。项目可能尚未保存、已移除，或旧反馈缺少有效编号。" };
  }

  const allCards = (Array.isArray(project.data.cards) ? project.data.cards as Card[] : [])
    .filter(card => card && (typeof card.videoTaskId === "string" && card.videoTaskId
      || typeof card.imageRecordId === "string" && card.imageRecordId));
  const pageCount = Math.max(1, Math.ceil(allCards.length / PAGE_SIZE));
  const pageIndex = Math.min(page, pageCount - 1);
  const cards = allCards.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  const videos = collectStoryboardVideoTaskIds([{ cards }]).filter(id => /^[\w:-]{1,160}$/.test(id));
  const images = [...new Set(cards.map(card => String(card.imageRecordId || "")).filter(id => RECORD_ID.test(id)))];
  const videoFields = "id,task_id_external,model_id,status,history_hidden_at,source_expired_at,storage_url,video_url,provider_result_url"
    + (showBilling ? ",billing_state,price_charged" : "");
  const [internal, external, image] = await Promise.all([
    videos.length ? db.from("video_tasks").select(videoFields).eq("user_id", memberId).in("id", videos) : null,
    videos.length ? db.from("video_tasks").select(videoFields).eq("user_id", memberId).in("task_id_external", videos) : null,
    images.length ? db.from("image_generation_requests").select("record_id,state,delivery_state")
      .eq("user_id", memberId).eq("request_snapshot->>surface", "storyboard-workbench").in("record_id", images) : null,
  ]);
  if (internal?.error || external?.error || image?.error) throw new Error("FEEDBACK_TASK_READ_FAILED");
  const videoRows = [...(internal?.data ?? []), ...(external?.data ?? [])] as unknown as Array<VideoRow & {
    task_id_external: string | null; model_id: string;
  }>;
  const imageRows = new Map((image?.data ?? []).map(row => [row.record_id, row]));
  const tasks = cards.flatMap((card): Extract<FeedbackRecord, { status: "ready" }>["tasks"] => {
    const shot = Number.isInteger(card.order) && Number(card.order) > 0 ? "镜头 " + card.order : "分镜";
    const rows: Extract<FeedbackRecord, { status: "ready" }>["tasks"] = [];
    if (card.imageRecordId) {
      const row = imageRows.get(String(card.imageRecordId));
      rows.push({ shot, kind: "生图", id: row?.record_id ?? null,
        outcome: !row ? "缺少生图原单" : row.delivery_state === "delivered" ? "已交付"
          : row.state === "completed" ? "生成完成，交付待确认"
          : row.state === "rejected" || row.state === "failed" ? "生成失败" : "状态待核",
        billing: showBilling ? "请以原账单为准" : null });
    }
    if (card.videoTaskId) {
      const exact = videoRows.find(row => row.id === card.videoTaskId);
      const legacy = new Map(videoRows.filter(row => findStoryboardVideoTask(card, [row]))
        .map(row => [row.id, row]));
      const match = exact ?? (legacy.size === 1 ? legacy.values().next().value : undefined);
      const summary = match ? summarizeVideo(match, showBilling)
        : { outcome: "缺少视频原单", billing: showBilling ? "扣费状态待核" : null };
      rows.push({ shot, kind: "视频", id: match?.id ?? null, ...summary });
    }
    return rows;
  });

  return {
    status: "ready", projectId: project.data.id, title: project.data.title || "分镜项目",
    revision: project.data.revision, updatedAt: project.data.updated_at, tasks,
    page: pageIndex, pageCount,
  };
}
