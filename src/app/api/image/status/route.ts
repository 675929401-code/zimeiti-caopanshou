import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withAuth } from "@/lib/api-middleware";
import {
  DatabaseImageExactlyOnceStore,
  ImageExactlyOnceError,
  getImageProviderCheckpointState,
  getImageRequestRejection,
  getImageRejectionBillingRelease,
  ImageRequestRejectedError,
  storyboardImageClosure,
  type ImageExactlyOnceRecord,
} from "@/lib/image-exactly-once";
import {
  imageFailureBillingReferenceId,
  imageFailureBillingReleaseProjection,
  imageFailureBillingStateFromOperations,
  parseImageFailureRequestSnapshot,
  type ImageFailureBillingState,
  type ImageFailureWalletOperation,
} from "@/lib/image-failure-history";
import { COVER_ATTEMPT_ACTIVE_STATES, coverAttemptProjection, isCoverAttemptRow } from "@/lib/cover-durable-attempt";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { imageProviderEvidenceProjection } from "@/lib/image-provider-request-audit";
import { imageEphemeralStatus, isImageEphemeralReceipt } from "@/lib/image-ephemeral-delivery";
import { readMemberPermissionSnapshot } from "@/lib/server/member-permission-authority";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const store = new DatabaseImageExactlyOnceStore();
const STALE_IMAGE_INTENT_SECONDS = 10 * 60;

function response(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", ...headers },
  });
}

function resumeInput(record: Awaited<ReturnType<DatabaseImageExactlyOnceStore["get"]>>) {
  const snapshot = parseImageFailureRequestSnapshot(record?.requestSnapshot);
  // Cover prompts are application-owned private configuration. The cover
  // operation/confirmation ID is sufficient for its server-side recovery.
  if (!snapshot || !["image-workbench", "storyboard-workbench"].includes(snapshot.surface)) return {};
  return {
    resumeInput: {
      prompt: snapshot.prompt,
      modelId: snapshot.publicModelId,
      mode: snapshot.publicModelId.startsWith("workflow:") ? "workflow" : "local",
      style: snapshot.style || "",
      aspectRatio: snapshot.aspectRatio,
      resolution: snapshot.resolution,
      coverText: snapshot.exactCoverText || "",
      referenceImageUrls: [],
      referenceUsage: snapshot.referenceUsage || "general",
      historySurface: snapshot.surface,
      resumeDeliveryOnly: true,
      ...(snapshot.deliveryRequirement === "recoverable_reference" ? {deliveryRequirement:"recoverable_reference"} : {}),
    },
    requestIntegrity: {
      schema: snapshot.schema,
      ...(snapshot.payloadFingerprint ? { payloadFingerprint: snapshot.payloadFingerprint } : {}),
      ...(snapshot.providerProtocol ? { providerProtocol: snapshot.providerProtocol } : {}),
      ...(snapshot.outputPixelSize ? { outputPixelSize: snapshot.outputPixelSize } : {}),
      imageCount: snapshot.imageCount || 1,
    },
  };
}

export async function GET(request: NextRequest) {
  return imageStatus(request, false);
}

export async function POST(request: NextRequest) {
  if (request.nextUrl.searchParams.get("surface") !== "storyboard-workbench"
    || request.nextUrl.searchParams.get("action") !== "stop"
    || request.headers.get("X-Storyboard-Action") !== "stop") {
    return response({ error: "请从分镜工作台操作原任务" }, 400);
  }
  return imageStatus(request, true);
}

async function imageStatus(request: NextRequest, stop: boolean) {
  return withAuth(request, async (user, authenticatedDb) => {

  const clientIdempotencyKey = request.nextUrl.searchParams.get("clientIdempotencyKey")?.trim() || "";
  const clientTraceId = request.nextUrl.searchParams.get("clientTraceId")?.trim() || "";
  const storyboardOnly = request.nextUrl.searchParams.get("surface") === "storyboard-workbench";

  try {
    let record = await store.get({
      userId: user.id,
      clientIdempotencyKey,
      clientTraceId,
      ...(storyboardOnly ? {
        acceptRecord: async (candidate: ImageExactlyOnceRecord) => {
          const savedSurface = candidate.requestSnapshot?.surface;
          if (stop) return savedSurface === "storyboard-workbench";
          if (savedSurface !== undefined && savedSurface !== null) return savedSurface === "storyboard-workbench";
          // Older receipts without a source are covered by their existing image permission.
          const permission = await readMemberPermissionSnapshot(user.id, { knownRole: user.role });
          return permission.featureNavigationKeys.includes("image_workbench");
        },
      } : {}),
    });

    if (!record) {
      if (!storyboardOnly && clientIdempotencyKey.startsWith("cover_") && clientTraceId.startsWith("cover_")) {
        const attempt = await getSupabaseClient().from("cover_generation_attempts")
          .select("id,user_id,surface,client_idempotency_key,client_trace_id,state,task,generation_input,requires_reference_reupload,background_asset_id,result_asset_id,history_record_id,error_code,created_at,updated_at,dispatched_at,completed_at")
          .eq("user_id", user.id).eq("surface", "cover-studio")
          .eq("client_idempotency_key", clientIdempotencyKey).eq("client_trace_id", clientTraceId)
          .in("state", [...COVER_ATTEMPT_ACTIVE_STATES]).maybeSingle();
        if (!attempt.error && isCoverAttemptRow(attempt.data)) {
          const projection = coverAttemptProjection(attempt.data);
          return response({
            success: true,
            state: attempt.data.state === "claimed" ? "claimed_not_dispatched" : "processing",
            canRecover: true,
            canResubmit: false,
            sameKeyCanResubmit: false,
            activeAttempt: projection,
            ...(projection.dispatchInput ? { resumeInput: projection.dispatchInput } : {}),
            message: attempt.data.state === "claimed"
              ? "封面任务已安全认领，确认尚未调用生图服务。"
              : "封面任务已提交，系统正在核验原结果，请勿重复提交。",
            updatedAt: attempt.data.updated_at,
          });
        }
      }
      return response({
        success: true,
        state: "not_found",
        canRecover: false,
        canResubmit: false,
        message: "暂未查到这次请求的结果，请稍后刷新状态。",
      });
    }

    if (storyboardOnly && storyboardImageClosure(record, stop)) {
      const closed = await store.closeStoryboardAttempt(record, user.id, stop);
      record = closed || await store.get({ userId: user.id, clientIdempotencyKey, clientTraceId,
        acceptRecord: candidate => candidate.requestSnapshot?.surface === "storyboard-workbench" }) || record;
    }
    if (stop && storyboardOnly && (record.providerDispatchReceipt || record.providerSubmissionReceipt)
      && !record.response && record.state === "intent") {
      // The image protocols here have no acknowledged upstream cancellation.
      // Return only state. Leave delivery, expiry and reconciliation to the
      // existing worker and normal status checks for the same owner.
      return response({ success: true, state: "processing", stopDisposition: "tracking",
        canRecover: false, canResubmit: false, sameKeyCanResubmit: false,
        message: "已停止前台等待。原单已发出，尚未确认取消。成功交付后按原单结算，可在历史中查看。",
        updatedAt: record.updatedAt });
    }
    if (record.state !== "completed" && record.requestSnapshot?.surface === "storyboard-workbench"
      && !getImageRequestRejection(record) && Date.now() - Date.parse(record.createdAt) >= 15 * 60_000) {
      const expired = await getSupabaseClient().rpc("expire_storyboard_image_v1", { p_actor: user.id, p_record: record.recordId });
      if (expired.error) throw new Error("STORYBOARD_TIMEOUT_CHECK_FAILED");
      if (expired.data === true) {
        record = await store.get({ userId: user.id, clientIdempotencyKey, clientTraceId }) || record;
      }
    }
    if ((record.state === "intent" || record.state === "failed_unknown")
      && !record.response
      && parseImageFailureRequestSnapshot(record.requestSnapshot)
      && Date.now() - Date.parse(record.updatedAt) >= STALE_IMAGE_INTENT_SECONDS * 1000) {
      record = await store.reconcileStaleIntent(record, user.id, STALE_IMAGE_INTENT_SECONDS) || record;
    }

    const rejection = getImageRequestRejection(record);
    if (rejection) {
      const snapshot = parseImageFailureRequestSnapshot(record.requestSnapshot);
      const billingReferenceId = imageFailureBillingReferenceId(user.id, record.clientIdempotencyKey);
      const durableRelease = getImageRejectionBillingRelease(record);
      let billingState: ImageFailureBillingState = snapshot?.billingExempt ? "exempt" : "unknown";
      if (snapshot) {
        const billing = await (authenticatedDb as SupabaseClient).from("wallet_operations")
          .select("idempotency_key,operation_kind,amount,status")
          .eq("user_id", user.id)
          .in("operation_kind", ["cash_charge", "cash_refund"])
          .in("idempotency_key", [billingReferenceId, `${billingReferenceId}:release`]);
        billingState = imageFailureBillingStateFromOperations({
          billingReferenceId,
          billingExempt: snapshot.billingExempt,
          operations: (billing.data || []) as ImageFailureWalletOperation[],
          queryFailed: Boolean(billing.error),
        }).state;
        if (billing.error && durableRelease?.state === "confirmed"
          && durableRelease.referenceId === billingReferenceId) {
          billingState = "not_charged";
        }
      }
      const release = imageFailureBillingReleaseProjection(billingState);
      return response({ success: true,
        providerEvidence: imageProviderEvidenceProjection(record),
        state: release.canResubmit ? "rejected" : "billing_release_pending",
        rejectionState: "rejected",
        code: rejection.code,
        canRecover: false, canResubmit: release.canResubmit, sameKeyCanResubmit: false,
        billingHeld: release.billingHeld,
        billingReleaseState: release.billingReleaseState,
        billingReconciliation: release.reconciliationState,
        billingReferenceId,
        ...(release.retryBlockReason ? { retryBlockReason: release.retryBlockReason } : {}),
        ...(rejection.upstreamStatus ? { upstreamStatus: rejection.upstreamStatus } : {}),
        message: release.canResubmit
          ? new ImageRequestRejectedError(rejection).message
          : "图片请求已明确拒绝，费用仍在自动对账或释放；确认完成前不可使用新键重提。",
        updatedAt: record.updatedAt });
    }

    if (record.state === "completed" && record.response) {
      if (isImageEphemeralReceipt(record.response)) return response({ success: true, state: "completed",
        ...imageEphemeralStatus(record.response), providerEvidence: imageProviderEvidenceProjection(record),
        message: "本次任务与费用收据已保留；图片仅在原页面临时交付，刷新后无法恢复。", updatedAt: record.updatedAt });
      const direct = record.response.deliveryMode === "provider_url" && typeof record.response.providerUrl === "string";
      if (record.response.sourceExpiredAt) return response({ success: true, state: "expired",recordId:record.recordId,...(direct?{deliveryMode:"provider_url",generationCompleted:true,mediaAvailable:false,cashCharged:parseImageFailureRequestSnapshot(record.requestSnapshot)?.quotedPriceYuan,billingReferenceId:imageFailureBillingReferenceId(user.id,record.clientIdempotencyKey)}:{}), canRecover: false, canResubmit: false, deliveryReady: false,images:[], message: "上游图片已确认失效，任务与账务记录仍保留。" });
      const delivered = record.deliveryState === "delivered" && (Boolean(record.deliveryAssetId) || direct);
      return response({
        success: true,
        providerEvidence: imageProviderEvidenceProjection(record),
        state: delivered ? "completed" : "provider_completed_pending_delivery",
        canRecover: direct && delivered ? false : true,
        canResubmit: false,
        deliveryReady: delivered,
        recordId: record.recordId,
        ...(direct ? { deliveryMode: "provider_url",generationCompleted:delivered,mediaAvailable:delivered,billingReferenceId:imageFailureBillingReferenceId(user.id,record.clientIdempotencyKey),cashCharged:parseImageFailureRequestSnapshot(record.requestSnapshot)?.quotedPriceYuan } : {}),
        ...(delivered && record.deliveryAssetId ? { assetId: record.deliveryAssetId } : {}),
        ...(direct && delivered ? {} : resumeInput(record)),
        message: delivered
          ? "图片已交付，可以继续查看。"
          : "图片已生成，系统将继续确认交付和展示。",
        updatedAt: record.updatedAt,
      });
    }

    const checkpoint = getImageProviderCheckpointState(record);
    if (checkpoint.hasCheckpoint) {
      return response({
        success: true,
        providerEvidence: imageProviderEvidenceProjection(record),
        state: "provider_completed_pending_delivery",
        canRecover: !checkpoint.persistenceInProgress,
        canResubmit: false,
        deliveryReady: false,
        ...(checkpoint.retryAfterMs > 0 ? { retryAfterMs: checkpoint.retryAfterMs } : {}),
        ...(!checkpoint.persistenceInProgress ? resumeInput(record) : {}),
        message: checkpoint.persistenceInProgress
          ? "图片已生成，系统正在保存原结果；请稍后刷新，不要重复提交。"
          : "图片已生成，系统将自动继续保存并展示原结果。",
        updatedAt: record.updatedAt,
      }, 200, checkpoint.retryAfterMs > 0
        ? { "Retry-After": String(Math.max(1, Math.ceil(checkpoint.retryAfterMs / 1000))) }
        : {});
    }

    if (record.state === "intent") {
      return response({
        success: true,
        providerEvidence: imageProviderEvidenceProjection(record),
        state: "processing",
        canRecover: false,
        canResubmit: false,
        message: "暂未取得生成结果，请稍后刷新状态。",
        updatedAt: record.updatedAt,
      });
    }

    return response({
      success: true,
      providerEvidence: imageProviderEvidenceProjection(record),
      state: "unknown",
      canRecover: false,
      canResubmit: false,
      message: "图片结果待确认，原请求已保留。请稍后刷新状态。",
      updatedAt: record.updatedAt,
    });
  } catch (error) {
    if (error instanceof ImageExactlyOnceError) {
      return response({ error: error.message, code: error.code }, error.status);
    }
    console.error("[Image/Status] read failed:", error instanceof Error ? error.name : "UnknownError");
    return response({
      error: "生图状态暂时无法确认；勿重复提交",
      code: "IMAGE_STATUS_UNAVAILABLE",
    }, 503);
  }
  });
}
