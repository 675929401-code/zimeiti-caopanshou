import "server-only";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { DurableQueueLoop } from "@/lib/durable-queue-loop";
import { acquireProviderAdmission, ProviderAdmissionBusyError } from "@/lib/provider-admission-control";
import { readMemberPermissionSnapshot } from "@/lib/server/member-permission-authority";
import { isUserAccountDisabled } from "@/lib/user-account-status";
import { buildVideoRoutingSnapshot, parseVideoRoutingSnapshot, persistVideoProviderDispatchReceipt,
  persistVideoProviderSubmissionReceipt, resolveVideoRoutingCredential, videoModelConfigFromRoutingSnapshot } from "@/lib/video-routing-snapshot";
import { parseVideoGenerationRequestSnapshot, videoGenerationRequestSnapshotHash } from "@/lib/video-budget-reservation";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { classifyVideoProviderError } from "@/lib/video-error-policy";
import { videoBillingAdapterAdmission, videoOperatorSubmissionAdmission } from "@/lib/video-model-availability";
import { isRetiredVideoWorkspaceModel } from "@/lib/server/video-workspace-eligibility";
import { isWorkspaceModelAssigned, parseWorkspaceModelAssignmentOverrides, WORKSPACE_MODEL_ASSIGNMENT_SETTING_KEY } from "@/lib/workspace-model-assignment-settings";
import { evaluateWorkspaceModelCompatibility } from "@/lib/workspace-model-policy";
import { submitVideoTask, type VideoTaskResult } from "@/lib/video-adapter";
import { bindVideoProviderTask, buildVideoTaskIdentity, finalizeVideoGenerationFailure, finalizeVideoGenerationSuccess,
  markVideoSubmissionFailed, requireVideoPriceSnapshot } from "@/lib/video-terminal-finalizer";
import { recordVideoSubmission, recordVideoTerminalOutcome } from "@/lib/video-terminal-accounting";
import { resumeRequestedVideoCancellation } from "@/lib/video-cancellation-runtime";
import { refreshOwnedVideoTaskStatus } from "@/lib/video-task-status";
import { isLocalVideoWorker, openWorkspaceVideo, workspaceVideoEnabled } from "./workspace-video-envelope";
import { workspaceVideoRoute } from "./workspace-video-route";

type Job = { task_id: string; owner_id: string; lease: string; phase: "waiting" | "posting" | "watching";
  created_at: string; attempts: number };
type Action = "read" | "defer" | "arm" | "reject" | "observe";
async function advance(job: Job, action: Action, delay = 5) {
  const { data, error } = await getSupabaseAdminClient().rpc("advance_workspace_video_v1", {
    p_task: job.task_id, p_lease: job.lease, p_action: action, p_delay: delay,
  });
  if (error || typeof data !== "string") throw new Error("VIDEO_QUEUE_LEASE_UNAVAILABLE");
  return data;
}

async function loadTask(job: Job) {
  const { data, error } = await getSupabaseAdminClient().from("video_tasks").select(
    "id,user_id,model_id,status,task_id_external,client_request_id,request_fingerprint,batch_id,card_index,request_snapshot,request_snapshot_hash,routing_snapshot,billing_price_yuan,billing_token_quote,billing_unit",
  ).eq("id", job.task_id).eq("user_id", job.owner_id).single();
  if (error || !data) throw new Error("VIDEO_QUEUE_TASK_UNAVAILABLE");
  return data;
}

async function prepare(job: Job, task: Awaited<ReturnType<typeof loadTask>>) {
  const db = getSupabaseAdminClient();
  const identity = { userId: job.owner_id, taskIdInternal: job.task_id, requestFingerprint: String(task.request_fingerprint) };
  const payload = await advance(job, "read");
  if (payload.length < 40) return null;
  const [owner, model, assignment] = await Promise.all([
    db.from("users").select("role,is_active,status,cash_balance,member_status,member_expires_at").eq("id", job.owner_id).maybeSingle(),
    db.from("video_models").select("*").eq("id", task.model_id).maybeSingle(),
    db.from("platform_settings").select("setting_value").eq("setting_key", WORKSPACE_MODEL_ASSIGNMENT_SETTING_KEY).maybeSingle(),
  ]);
  if (owner.error || model.error || assignment.error) throw new Error("VIDEO_QUEUE_LOOKUP_UNAVAILABLE");
  const user = owner.data;
  const row = model.data;
  if (!user || isUserAccountDisabled(user) || !row?.is_active || row.is_hidden || isRetiredVideoWorkspaceModel(row)
    || !videoOperatorSubmissionAdmission(row.api_protocol_config, row).ready
    || !videoBillingAdapterAdmission(row.api_protocol_config).ready
    || !(Number(user.cash_balance) >= Number(task.billing_price_yuan))) return null;
  const role = user.role === "admin" ? "admin" as const : "student" as const;
  let inputs, snapshot, request;
  try {
    inputs = openWorkspaceVideo(identity, payload);
    snapshot = parseVideoRoutingSnapshot(task.routing_snapshot, task.model_id);
    request = parseVideoGenerationRequestSnapshot(task.request_snapshot);
    const current = workspaceVideoRoute(row, { endpoint: snapshot.apiEndpoint, version: snapshot.configVersion });
    if (buildVideoRoutingSnapshot(current).configVersion !== snapshot.configVersion
      || request.routingConfigHash !== snapshot.configVersion
      || videoGenerationRequestSnapshotHash(request) !== task.request_snapshot_hash
      || inputs.params.idempotencyKey !== buildVideoTaskIdentity(job.owner_id, task.client_request_id).providerIdempotencyKey
      || request.effectivePrompt !== inputs.params.prompt) return null;
    const price = requireVideoPriceSnapshot(current, request.resolution, request.targetDurationSeconds, {
      hasReferenceVideo: Boolean(inputs.params.sourceVideoUrl), maxChargeYuan: task.billing_token_quote?.maxChargeYuan,
      priceVersion: task.billing_token_quote?.priceVersion,
    });
    if (price.priceYuan !== Number(task.billing_price_yuan) || price.billingUnit !== task.billing_unit) return null;
  } catch { return null; }
  const surface = inputs.storyboard ? "storyboard-video" : "video-page";
  if (!evaluateWorkspaceModelCompatibility("video", row, surface).compatible ||
      !isWorkspaceModelAssigned(parseWorkspaceModelAssignmentOverrides(assignment.data?.setting_value), "video", row, surface)) return null;
  if (role !== "admin") {
    if (["inactive", "expired"].includes(user.member_status) ||
      (user.member_expires_at && Date.parse(user.member_expires_at) <= Date.now())) return null;
    const permissions = await readMemberPermissionSnapshot(job.owner_id, { knownRole: role });
    if (permissions.authorityStatus !== "ready" || !permissions.integrityValid) throw new Error("VIDEO_QUEUE_PERMISSION_UNAVAILABLE");
    if (!permissions.featureNavigationKeys.includes(inputs.storyboard ? "storyboard_workbench" : "create")) return null;
  }
  if (inputs.storyboard) {
    const project = await db.from("storyboard_projects").select("document").eq("owner_id", job.owner_id)
      .eq("id", task.batch_id).eq("deleted", false).maybeSingle();
    if (project.error) throw new Error("VIDEO_QUEUE_PROJECT_UNAVAILABLE");
    const cards = project.data?.document?.cards;
    if (!Array.isArray(cards) || !cards.some(card => card?.order === task.card_index
        && card.videoClientRequestId === task.client_request_id && card.videoTaskModelId === request.publicModelId
        && card.videoTaskDuration === request.targetDurationSeconds)) return null;
  }
  const secret = await resolveVideoRoutingCredential({ snapshot, resolveSecret: resolveProviderSecret,
    lookupModelCredential: async () => row.api_key });
  const config = videoModelConfigFromRoutingSnapshot(snapshot, secret);
  config.price_per_use = Number(task.billing_price_yuan);
  return { identity, role, snapshot, params: inputs.params, config };
}

async function dispatch(job: Job, task: Awaited<ReturnType<typeof loadTask>>, submit: typeof submitVideoTask) {
  const db = getSupabaseAdminClient();
  const prepared = await prepare(job, task);
  if (!prepared) { await advance(job, "reject"); return; }
  const { identity, config, params, role, snapshot } = prepared;
  const slot = await acquireProviderAdmission({
    provider: config.provider, channel: config.api_endpoint, memberId: identity.userId,
    model: config.model_name || config.id, videoTask: job.task_id, waitMs: 2000,
  });
  let armed = false;
  let remote = false;
  let dispatched = false;
  const started = Date.now();
  try {
    // This compare-and-set consumes the encrypted input once. No worker can
    // re-enter submit after cancellation, an expired lease or an ambiguous POST.
    if (await advance(job, "arm") !== "armed") return;
    armed = true;
    let result: VideoTaskResult;
    try {
      result = await submit(config, { ...params, inputOwnerId: identity.userId, onProviderRequest: async receipt => {
        await persistVideoProviderDispatchReceipt({ db, ...identity, snapshot, receipt });
        dispatched = remote = true;
      } });
    } catch {
      if (!dispatched) {
        await markVideoSubmissionFailed({ ...identity, errorCode: "VIDEO_QUEUE_SUBMISSION_PRECHECK",
          errorMessage: "视频提交前校验未通过，请检查素材或渠道配置后重试。" });
        return;
      }
      result = { status: "processing", taskId: "", submissionOutcome: "unknown" };
    }
    const sync = result.status === "success" && Boolean(result.videoUrl);
    const providerTaskId = result.taskId || (sync ? "sync_" + job.task_id.slice(3) : "");
    if (result.submissionOutcome === "unknown" || (!providerTaskId && (result.status !== "failed" || result.videoUrl || result.contentUrl))) {
      remote = true;
      if (dispatched) await persistVideoProviderSubmissionReceipt({ db, ...identity, outcome: "unknown", receipt: result.submissionReceipt });
      return;
    }
    if (providerTaskId) {
      remote = true;
      await bindVideoProviderTask({ ...identity, providerTaskId, contentUrl: result.contentUrl });
      await persistVideoProviderSubmissionReceipt({ db, ...identity, outcome: "acknowledged", providerTaskId,
        receipt: result.submissionReceipt || { schemaVersion: 1, receiptState: "provider_task_id_received" } });
    }
    if (result.status === "failed") {
      const failure = classifyVideoProviderError(result.error, config.name);
      if (result.refusalEvidence) {
        console.error("[Video/ProviderDiagnostic] queue submission refused", {
          taskId: job.task_id, modelId: config.id, code: failure.code, refusal: result.refusalEvidence,
        });
      }
      if (failure.code === "CHANNEL_RATE_LIMITED") await slot.cooldown?.();
      const reason = { ...identity, errorCode: failure.code, errorMessage: failure.publicMessage };
      if (providerTaskId) await finalizeVideoGenerationFailure({ ...reason, providerTaskId });
      else await markVideoSubmissionFailed(reason);
      remote = false;
      if (dispatched) await recordVideoTerminalOutcome({ modelId: config.id, outcome: "fail", countSubmission: true,
        responseMs: Date.now() - started, errorMessage: failure.publicMessage });
      return;
    }
    await recordVideoSubmission(config.id).catch(() => undefined);
    if (sync) {
      await finalizeVideoGenerationSuccess({ ...identity, userRole: role, providerTaskId, usage: result.usage,
        providerVideoUrl: result.videoUrl, responseMs: Date.now() - started });
      remote = false;
    } else {
      await resumeRequestedVideoCancellation({ userId: job.owner_id, clientRequestId: task.client_request_id, taskId: job.task_id });
    }
  } finally {
    await slot.release(remote).catch(() => undefined);
    if (armed) await advance(job, "observe", 5);
  }
}

export async function executeWorkspaceVideo(job: Job, submit = submitVideoTask) {
  try {
    const task = await loadTask(job);
    if (["failed", "completed", "cancelled", "expired"].includes(task.status)) {
      await advance(job, "observe");
    } else if (task.task_id_external || job.phase !== "waiting") {
      // Production uses the existing independent video-history worker. The
      // local preview polls only tasks accepted by this queue, never old orders.
      if (task.task_id_external && isLocalVideoWorker()) {
        const owner = await getSupabaseAdminClient().from("users").select("role").eq("id", job.owner_id).single();
        if (owner.error) throw new Error("VIDEO_QUEUE_USER_UNAVAILABLE");
        await refreshOwnedVideoTaskStatus({ userId: job.owner_id, role: owner.data.role === "admin" ? "admin" : "student" },
          new URLSearchParams({ taskId: job.task_id, modelId: task.model_id }));
      }
      await advance(job, "observe", 15);
    } else {
      await dispatch(job, task, submit);
    }
  } catch (error) {
    // Releasing a waiting lease is safe. After arm this can only watch an
    // existing task or quarantine it, regardless of the caller's view.
    await advance(job, "defer", error instanceof ProviderAdmissionBusyError ? error.retryAfterSeconds : 10)
      .catch(() => console.warn("[WorkspaceVideo] retained for lease recovery"));
  }
}

const runtime = globalThis as typeof globalThis & {
  __workspaceVideos?: { loop: DurableQueueLoop; active: Set<Promise<void>> };
};
export function startWorkspaceVideoWorker() {
  if (!workspaceVideoEnabled() || process.env.NEXT_PHASE === "phase-production-build" || process.argv.includes("build")) return false;
  if (!runtime.__workspaceVideos) {
    const active = new Set<Promise<void>>();
    const loop = new DurableQueueLoop({ name: "workspace-video", intervalMs: 1000, runOnce: async () => {
      if (active.size >= 32) return;
      const { data, error } = await getSupabaseAdminClient().rpc("claim_workspace_video_v1",
        { p_limit: Math.min(12, 32 - active.size), p_poll: isLocalVideoWorker() });
      if (error || !Array.isArray(data)) throw new Error("VIDEO_QUEUE_CLAIM_FAILED");
      for (const job of data as Job[]) {
        const work = executeWorkspaceVideo(job).finally(() => active.delete(work));
        active.add(work);
      }
    }, onError: () => console.warn("[WorkspaceVideo] queue unavailable, no new dispatch") });
    runtime.__workspaceVideos = { loop, active };
  }
  return runtime.__workspaceVideos.loop.start();
}
export async function stopWorkspaceVideoWorker(timeout: number) {
  const state = runtime.__workspaceVideos;
  if (!state) return true;
  const started = Date.now();
  if (!await state.loop.stop(timeout)) return false;
  if (!state.active.size) return true;
  return Promise.race([Promise.allSettled(state.active).then(() => true),
    new Promise<boolean>(resolve => setTimeout(() => resolve(false), Math.max(0, timeout - (Date.now() - started))).unref())]);
}
