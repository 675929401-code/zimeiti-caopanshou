import "server-only";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { buildVideoGenerationRequestSnapshot, reserveVideoGenerationTask } from "@/lib/video-budget-reservation";
import { buildVideoRoutingSnapshot, persistVideoProviderDispatchReceipt, persistVideoProviderSubmissionReceipt } from "@/lib/video-routing-snapshot";
import {
  bindVideoProviderTask, buildVideoRequestFingerprint, buildVideoTaskIdentity, finalizeVideoGenerationFailure,
  finalizeVideoGenerationSuccess, markVideoSubmissionFailed, requireVideoPriceSnapshot,
} from "@/lib/video-terminal-finalizer";
import type { VideoGenerateParams, VideoTaskResult } from "@/lib/video-adapter";
import { isDoubaoSeedanceModel } from "@/lib/video-doubao-seedance-relay";
import type { VideoProviderRequestReceipt } from "@/lib/video-provider-request-audit";
import type { VideoTokenQuoteSnapshot } from "@/lib/video-token-billing";
import { authorizeCurrentCommerceOwner } from "./main-account-access";
import { readAsset } from "./assets";
import { get } from "./store";
import type { Job } from "./jobs";
import type {DepthQuote} from './depth-video-clone-claim';
import {matchesDepthWalletQuote} from './depth-video-token';

export type CommerceVideoWalletReservation = {
  taskIdInternal: string;
  userId: string;
  userRole: "admin" | "student";
  requestFingerprint: string;
  maxChargeYuan: number;
};

type NativeVideoRow = Record<string, unknown> & { api_protocol_config?: Record<string, unknown> };

export function isCommerceNativeVideoTokenModel(model: NativeVideoRow) {
  const config = model.api_protocol_config;
  if (config?.provider_billing_unit !== "token" || config.token_billing_adapter_ready !== true
      || config.token_billing_adapter_version !== "video_token_quote.v1") return false;
  if (model.protocol_type === "toapis_video") return true;
  if (model.protocol_type !== "secure_skill_doubao_seedance" || model.provider !== "secure_skill_doubao_seedance"
      || !isDoubaoSeedanceModel(model.model_name)) return false;
  if (config.public_billing_pending === true) return false;
  try {
    const endpoint = new URL(String(model.api_endpoint));
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port
      || endpoint.search || endpoint.hash || endpoint.pathname !== "/") return false;
    const channel = String(config.provider_channel ?? "");
    if (endpoint.hostname === "token.secure-skill.com") {
      return channel === "secure-skill:48" || channel === "secure-skill:60";
    }
    // Bind the official connection and any separately configured native-compatible
    // relay to the exact Ark request, receipt and usage format used by the adapter.
    if (endpoint.hostname === "ark.cn-beijing.volces.com") {
      if (channel !== "volcengine-ark-direct" || !String(model.model_name).startsWith("doubao-seedance-")) return false;
    } else if (!channel || /^(?:secure-skill:|volcengine-ark)/i.test(channel)
      || !Array.isArray(config.result_hostnames) || !config.result_hostnames.length
      || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(endpoint.hostname)
      || /\.(?:local|localhost|invalid)$/i.test(endpoint.hostname)) return false;
    return config.billing_unit === "token" && config.submit_path === "/api/v3/contents/generations/tasks"
      && config.poll_path === "/api/v3/contents/generations/tasks/{id}" && config.result_url_path === "content.video_url"
      && config.usage_total_tokens_path === "usage.total_tokens" && config.usage_completion_tokens_path === "usage.completion_tokens";
  } catch { return false; }
}

export async function prepareCommerceVideoWallet(input: {
  jobId: string;
  owner: string;
  publicModelId: string;
  configHash: string;
  dispatchSha256: string;
  model: NativeVideoRow;
  params: VideoGenerateParams;
}) {
  const { jobId, owner, model, params } = input;
  const job = get<Job>("jobs", jobId, owner);
  const checkout = job?.configurationSnapshot?.tokenCheckout;
  if (!job || !checkout || !isCommerceNativeVideoTokenModel(model)
      || job.status !== "running" || job.input.kind !== "video"
      || !(job.route?.id === "video.generate" || job.route?.id === "commerce-canary.video" && job.input.purpose === "commerce-canary"
        || job.input.depthQuoteId && params.sourceVideoUrl && matchesDepthWalletQuote(owner,job,get<DepthQuote>("depth-video-quotes",job.input.depthQuoteId,owner),checkout))
      || job.input.rollingPlan || job.input.rollingChild || !job.configurationSnapshot?.quoteId
      || job.model.id !== input.publicModelId || job.model.configHash !== input.configHash
      || job.configurationSnapshot.modelConfigHash !== input.configHash
      || !/^[a-f0-9]{64}$/u.test(input.dispatchSha256) || job.configurationSnapshot.tokenDispatchSha256 !== input.dispatchSha256
      || job.compiledPrompt !== params.prompt || Number(job.input.duration) !== params.duration
      || job.input.aspectRatio !== params.aspectRatio || job.input.resolution?.toLowerCase() !== params.resolutionTier
      || job.input.generateAudio !== params.generateAudio) throw new Error("COMMERCE_TOKEN_CHECKOUT_MISMATCH");
  const account = await authorizeCurrentCommerceOwner(owner);
  const resolution = String(params.resolutionTier || "");
  const price = requireVideoPriceSnapshot(model, resolution, params.duration, {
    hasReferenceVideo: Boolean(params.sourceVideoUrl),
    maxChargeYuan: checkout.maxChargeYuan,
    priceVersion: checkout.priceVersion,
  });
  if (!price.tokenQuote || !sameQuote(price.tokenQuote, checkout)) throw new Error("COMMERCE_TOKEN_QUOTE_CHANGED");
  const routing = buildVideoRoutingSnapshot(model);
  const clientRequestId = "commerce:" + jobId;
  const identity = buildVideoTaskIdentity(account.mainUserId, clientRequestId);
  const providerParams = { ...params, idempotencyKey: identity.providerIdempotencyKey };
  const requestSnapshot = buildVideoGenerationRequestSnapshot({
    userPrompt: job.input.prompt,
    effectivePrompt: params.prompt,
    promptNormalizations: [],
    negativePrompt: "",
    referenceAssets: (job.input.references || []).map((reference, index) => {
      const asset = readAsset(reference.id, job.owner);
      if (!asset) throw new Error("COMMERCE_TOKEN_REFERENCE_NOT_OWNED");
      const role = reference.slot === "first-frame" ? "first_frame"
        : reference.slot === "last-frame" ? "last_frame"
        : asset.type.startsWith("video/") ? "source_video"
        : asset.type.startsWith("audio/") ? "reference_audio_list" : "reference_image_list";
      return { role, index, ref: "asset://commerce/" + asset.id };
    }),
    targetDurationSeconds: Number(params.duration),
    effectiveDurationSeconds: Number(params.duration),
    aspectRatio: params.aspectRatio || "",
    resolution,
    fps: null,
    seed: null,
    generateAudio: params.generateAudio ?? null,
    publicModelId: input.publicModelId,
    routingConfigHash: routing.configVersion,
    adapterVersion: "commerce:" + routing.protocolType + ":v1",
    providerPayload: providerParams,
  });
  const requestFingerprint = buildVideoRequestFingerprint({
    requestSnapshot, quoteId: job.configurationSnapshot.quoteId,
    quotedInputSha256: job.configurationSnapshot.inputFingerprint,
    modelConfigHash: input.configHash,
    tokenQuote: price.tokenQuote,
  });
  const wallet: CommerceVideoWalletReservation = {
    taskIdInternal: identity.taskIdInternal,
    userId: account.mainUserId,
    userRole: account.role === "admin" ? "admin" : "student",
    requestFingerprint,
    maxChargeYuan: checkout.maxChargeYuan,
  };
  return {
    wallet,
    providerParams,
    async reserve() {
      return reserveVideoGenerationTask({
        ...wallet, modelId: routing.modelId, clientRequestId, routingSnapshot: routing, requestSnapshot,
        price, billingExempt: false,
        task: {
          taskLabel: "带货视频", prompt: job.input.prompt, aspectRatio: requestSnapshot.aspectRatio,
          resolution, durationSeconds: requestSnapshot.targetDurationSeconds,
        },
      });
    },
    async recordDispatch(receipt: VideoProviderRequestReceipt) {
      return persistVideoProviderDispatchReceipt({
        db: getSupabaseAdminClient(), ...wallet, snapshot: routing, receipt,
      });
    },
  };
}

function sameQuote(left: VideoTokenQuoteSnapshot, right: VideoTokenQuoteSnapshot) {
  return left.schema === right.schema && left.priceVersion === right.priceVersion
    && left.resolution === right.resolution && left.pricingClass === right.pricingClass
    && left.maxChargeYuan === right.maxChargeYuan
    && left.saleYuanPerMillionTokens === right.saleYuanPerMillionTokens
    && left.costYuanPerMillionTokens === right.costYuanPerMillionTokens;
}

export async function recordCommerceVideoWalletSubmission(wallet: CommerceVideoWalletReservation, result: VideoTaskResult) {
  const providerTaskId = result.taskId?.trim();
  if (result.submissionOutcome === "unknown" || (!providerTaskId && result.status !== "failed")) {
    await persistVideoProviderSubmissionReceipt({
      db: getSupabaseAdminClient(), ...wallet, outcome: "unknown", receipt: result.submissionReceipt,
    });
    return "unknown";
  }
  if (!providerTaskId) {
    await failCommerceVideoWalletBeforeAcknowledgement(wallet);
    return "failed";
  }
  await persistVideoProviderSubmissionReceipt({
    db: getSupabaseAdminClient(), ...wallet, outcome: "acknowledged", providerTaskId, receipt: result.submissionReceipt,
  });
  await bindVideoProviderTask({ ...wallet, providerTaskId, contentUrl: result.contentUrl });
  return "acknowledged";
}

export async function failCommerceVideoWalletBeforeAcknowledgement(wallet: CommerceVideoWalletReservation) {
  const recorded = await markVideoSubmissionFailed({
    ...wallet, errorCode: "COMMERCE_VIDEO_PROVIDER_REJECTED", errorMessage: "视频任务未被渠道受理",
  });
  if (!recorded) throw new Error("COMMERCE_TOKEN_FAILURE_WALLET_UNCONFIRMED");
}

export async function finalizeCommerceVideoWallet(wallet: CommerceVideoWalletReservation, providerTaskId: string, result: VideoTaskResult) {
  if (!providerTaskId || result.taskId !== providerTaskId) throw new Error("COMMERCE_TOKEN_PROVIDER_TASK_MISMATCH");
  if (result.status === "failed") {
    await finalizeVideoGenerationFailure({
      ...wallet, providerTaskId, errorCode: "COMMERCE_VIDEO_PROVIDER_FAILED", errorMessage: "供应商确认视频任务生成失败",
    });
    return { state: "failed" as const, priceCharged: 0 };
  }
  if (result.status !== "success" || !result.videoUrl) return undefined;
  return finalizeVideoGenerationSuccess({
    ...wallet, providerTaskId, providerVideoUrl: result.videoUrl, usage: result.usage,
  });
}

export async function readCommerceTokenCanaryBilling(job: Job, mainUserId: string) {
  const checkout = job.configurationSnapshot?.tokenCheckout;
  if (!checkout || job.input.purpose !== "commerce-canary" || job.status !== "succeeded" || !job.providerTaskId) return undefined;
  const { taskIdInternal } = buildVideoTaskIdentity(mainUserId, "commerce:" + job.id);
  const db = getSupabaseAdminClient();
  const task = await db.from("video_tasks").select("model_id,task_id_external,billing_token_quote,billing_operation_id,price_charged,billing_cost_price_yuan")
    .eq("id", taskIdInternal).eq("user_id", mainUserId).eq("status", "completed").eq("billing_state", "settled").maybeSingle();
  if (task.error || !task.data || !task.data.billing_operation_id || task.data.task_id_external !== job.providerTaskId
    || !task.data.billing_token_quote || !sameQuote(task.data.billing_token_quote as VideoTokenQuoteSnapshot, checkout)) return undefined;
  const amount = Number(task.data.price_charged), cost = Number(task.data.billing_cost_price_yuan);
  if (!Number.isFinite(amount) || amount <= 0 || amount > checkout.maxChargeYuan || !Number.isFinite(cost) || cost < 0) return undefined;
  const revenue = await db.from("revenue_records").select("cash_charged,cost_price,billing_exempt")
    .eq("task_id", taskIdInternal).eq("user_id", mainUserId).eq("model_id", task.data.model_id)
    .eq("record_type", "video").maybeSingle();
  if (revenue.error || !revenue.data || revenue.data.billing_exempt === true
    || Number(revenue.data.cash_charged) !== amount || Number(revenue.data.cost_price) !== cost) return undefined;
  return { status: "revenue_recorded" as const, adminExempt: false, costSource: "provider_actual" as const, actualCostAmount: cost, costAmount: cost };
}
