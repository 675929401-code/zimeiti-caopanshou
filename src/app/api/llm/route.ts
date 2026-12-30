import { resolveNativeAiConsumer, admitNativeAiConsumer, buildNativeAiPriceHash, toNativeAiReservationAmount, NativeAiAdmissionError, nativeAiAdmissionFailure } from "@/lib/server/native-ai-admission";
/**
 * 🔒 核心底层代码 — 锁定保护
 * 
 * 本文件是 LLM 对话的核心后端路由，属于系统核心底层架构。
 * 修改此文件需要用户明确同意，详见 AGENTS.md "核心底层代码保护规则" 章节。
 * 
 * 锁定范围：整个文件
 * 锁定原因：流式输出性能关键路径 + 计费安全 + 格式注入逻辑
 *
 * ⚠️ 经用户同意修改（2026-06-22）：
 * - wrappedStream 从 pull() 模式迁移到 start() 模式（push-based）
 * - 原因：pull() 模式每个 chunk 需 ReadableStream→controller 往返延迟
 *   与 llm-proxy 的 start() 模式叠加，导致"憋着然后爆发"的卡顿
 * - start() 模式持续循环读取+入队，消除逐 chunk 延迟
 * - 所有业务逻辑（计费提取、思考标签注入、快速透传）保持不变
 */

// LLM API proxy route — OpenAI-compatible format
// 计费引擎 v2：进货价驱动，自动换算售价和积分扣费
// 流式模式：请求 stream_options.include_usage=true 获取真实 token 用量
//
// ── 架构说明（v3 — 模块化重构）──
// 本文件仅负责：认证、权限、计费、上下文管理
// LLM 请求转发由独立模块 @/lib/llm-proxy 处理（隔离+默认模板+一键恢复）
// 出问题时：恢复 DEFAULT_PROXY_CONFIG 即可回到今天的状态

import { verifyToken } from "@/lib/auth";
import { authorizeAdminToken } from "@/lib/admin-auth";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { getLLMProxy } from "@/lib/llm-proxy";
import { shouldExtendHighEnergyStreamWait } from "@/lib/story-director-overtime-gate";
import {
  LlmProviderBindingError,
  llmProxyBindingConfig,
  resolveLlmProviderBinding,
} from "@/lib/llm-provider-contract";
import { checkPromptInjectionAsync, getBlockMessage, logGuardBlock, type GuardResult } from "@/lib/prompt-guard";
import { creatorCard } from "@/lib/business-ip/creator";
import { prepareCreatorTurn } from "@/lib/server/creator-turn";
import { bipAllowsSkills, bipStep } from "@/lib/business-ip/catalog";
import { checkBipInput, messageText } from "@/lib/business-ip/guard";
import type { ChatRequest } from "@/lib/llm-proxy";
import { runSecurityChecks } from "@/lib/llm-security";
import { prepareContext, type ChatMessage } from "@/lib/llm-context";
import {
  applyAgentIdentityEnvelope,
  wrapGlobalPresentationRules,
} from "@/lib/agent-identity-envelope";
import { buildWebsitePromoterKnowledgeContext } from "@/lib/website-promoter-context";
import { buildBusinessIpConsultationProfileContext } from "@/lib/server/business-ip-profile-store";
import { SearchClient, Config as SearchConfig } from "coze-coding-dev-sdk";
import {
  LLM_API_BASE,
  LLM_API_KEY,
  LLM_DEFAULT_MODEL,
  agentConfigCache,
  AGENT_CONFIG_TTL,
  llmModelCache,
  LLM_MODEL_CACHE_TTL,
  frequencyLimitStore,
  getGlobalSystemPrefix,
} from "./llm-state";
import { handleDeepThinkingType1, type DeepThinkingContext } from "./handle-deep-thinking";
import { handleStreamResponse, handleNonStreamResponse, type StreamHandlerContext } from "./handle-stream";
import { checkCreditsBalance, getSelectedModelBillingSnapshot } from "@/lib/llm-billing";
import { resolveChatReplyLimit } from "@/lib/llm-reply-limit";
import { readFileSync as readQuotePinFile } from "node:fs";
import { join as quotePinPath } from "node:path";
import { composeLlmRequestMessages, resolveLinkedModelRuntime, isStoryboardTextOnlyAgent, shouldAutoEnableRuntimeWebSearch, buildLlmChatRequest, readStandardSnapshot, prepareStandardLlmRequest, assertQuoteExpectation, LlmQuotePreparationError, STANDARD_AGENT_FIELDS, STANDARD_MODEL_FIELDS, STANDARD_SETTING_KEYS } from "@/lib/server/llm-standard-request-preparation";
import { authorizeCoverAnalysisWorkflow, coverAnalysisBillingMatches, CoverAnalysisAuthorityError, COVER_ANALYSIS_RUNTIME_FIELDS, type AuthorizedCoverAnalysisWorkflow } from "@/lib/server/cover-analysis-authority";
import { prepareCoverAnalysisMessages } from "@/lib/server/cover-analysis-message-preparation";
import { quoteLlmStreamReservation, reserveLlmStreamCredits, releaseLlmStreamCredits, recoverLlmCreditReservations, LlmCreditReservationError, type LlmStreamReservation } from "@/lib/llm-credit-reservation";
import { getProductionLlmModelById, getProductionLlmModelByName } from "@/lib/production-data-source";
import { findModelByPublicId, toPublicModelId } from "@/lib/public-model-dto";
import { ConversationNotFoundError, ensureConversationOwnership } from "@/lib/conversation-ownership";
import { FREE_CHAT_AGENT_ID, isAllowedVirtualAgentId, MANGA_WORKBENCH_AGENT_ID } from "@/lib/virtual-agent-policy";
import {
  FREE_CHAT_DEEP_THINKING_TYPE,
  FREE_CHAT_DEFAULT_MODEL_KEY,
  resolveWebSearchTransport,
  selectFreeChatDefaultModel,
} from "@/lib/free-chat-runtime-policy";
import {
  shouldRejectOrdinaryChatModelOverride,
  shouldRejectOrdinaryUnpublishedChatModel,
} from "@/lib/chat-model-access-policy";
import { canSelectPublicChatModel, isValidPublicChatModelId } from "@/lib/chat-model-switching-policy";
import { isPublishedTextBillingModel, isTextModelEligible } from "@/lib/text-model-eligibility";
import {
  resolveMangaSkillOrchestration,
  type MangaSkillOrchestration,
} from "@/lib/server/manga-skill-orchestrator";
import {
  ManjuPublishedPromptUnavailableError,
  loadPublishedMangaPrompt,
} from "@/lib/server/manju-published-prompt";
import {
  ManjuPublishedSkillGovernanceUnavailableError,
  loadPublishedMangaSkillGovernance,
} from "@/lib/server/manju-published-skill-governance";
import { hasImageInput, isImageParsingEnabled } from "@/lib/llm-input-capability";
import {
  completeLlmAttemptResponse,
  createLlmAttemptLeaseOwner,
  DatabaseLlmRequestAttemptStore,
  finalizeLlmAttemptFromThrownError,
  fingerprintLlmRequest,
  LlmRequestIdempotencyError,
  responseForLlmAttemptClaim,
  resolveLlmRequestLeaseSeconds,
  type LlmRequestAttemptExecution,
  validateLlmClientRequestId,
  type LlmDispatchProvenance,
} from "@/lib/llm-request-idempotency";
import { handleSkillChat } from "@/lib/skill-chat-handler";
import {
  getAgentNavigationKey,
  normalizeAllowedAgentCategoryIds,
  resolveAllowedAgentNavigationKeys,
} from "@/lib/agent-category-access";
import { readMemberPermissionSnapshot } from "@/lib/server/member-permission-authority";
import { canUseOwnerInternalAgent, isLocalCategoryPreview, readCurrentAgentForDispatch } from "@/lib/server/internal-agent-catalog-access";
import { hasCurrentSelfUseGrant, isUnboundCatalogAgent, isViewOnlyAgentAccess, requiresOwnerAgentAccess, uniqueAgentCategory } from "@/lib/agent-catalog-lifecycle";
import { isLocalBuildChatDrainActive, localBuildChatDrainResponse } from "@/lib/local-build-chat-drain";
import { resolveProviderSecret } from "@/lib/provider-secret";
import { createOperationPerformanceTrace, type OperationPerformanceTrace } from "@/lib/operation-performance-trace";
import { observeLlmPerformanceResponse } from "@/lib/llm-response-performance";
import { recordServerOperationPerformanceEventBestEffort } from "@/lib/operation-flight-recorder";
import { AgentPromptUnavailableError, resolveAuthoritativeAgentPrompt, agentPromptAuditIdentity, clientChatHistory } from "@/lib/server/agent-chat-prompt-authority";
import {
  acquireProviderAdmission,
  holdProviderAdmissionUntilResponseEnds,
  ProviderAdmissionBusyError,
  ProviderAdmissionUnavailableError,
  type ProviderAdmissionLease,
} from "@/lib/provider-admission-control";
import { after, NextRequest } from "next/server";
import { currentTextModelGenerationAdmission, TextModelGenerationAdmissionError } from "@/lib/server/text-model-generation-admission";

// ⚡ 流式路由强制动态渲染 — 防止 Next.js 静态优化缓冲 SSE
export const dynamic = 'force-dynamic';

const llmRequestAttemptStore = new DatabaseLlmRequestAttemptStore();

class LlmModelFrequencyLimitError extends Error {
  readonly code = "LLM_MODEL_FREQUENCY_LIMIT";
  readonly status = 429;

  constructor(readonly limit: number) {
    super(`LLM_MODEL_FREQUENCY_LIMIT: HTTP 429 (${limit}/hour)`);
    this.name = "LlmModelFrequencyLimitError";
  }
}

/**
 * A branch rewrite must name the exact persisted message row.  Keeping this
 * as a typed route error lets the outer cleanup release any attempt/lease
 * before returning a fail-closed response to the browser.
 */
class LlmTruncateContractError extends Error {
  readonly name = "LlmTruncateContractError";

  constructor(
    readonly code: "LLM_TRUNCATE_MESSAGE_ID_REQUIRED" | "LLM_TRUNCATE_TARGET_NOT_FOUND" | "LLM_TRUNCATE_TARGET_UNAVAILABLE" | "LLM_TRUNCATE_FAILED",
    message: string,
    readonly status: 400 | 404 | 503 = 400,
  ) {
    super(message);
  }
}

function promptGuardAssistantResponse(message: string, stream: boolean): Response {
  const commonHeaders = {
    "Cache-Control": "no-store",
    "X-LLM-Guarded": "true",
  };
  if (!stream) {
    return new Response(JSON.stringify({
      id: `guard_${Date.now()}`,
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: message }, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      stream_delivery: "buffered",
      stream_delivery_reason: "server_guard_response",
    }), {
      status: 200,
      headers: { ...commonHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const chunk = JSON.stringify({
    id: `guard_${Date.now()}`,
    object: "chat.completion.chunk",
    choices: [{ index: 0, delta: { role: "assistant", content: message }, finish_reason: null }],
  });
  const delivery = JSON.stringify({
    type: "stream_delivery",
    stream_delivery: "buffered",
    stream_delivery_reason: "server_guard_response",
  });
  const body = `data: ${delivery}\n\ndata: ${chunk}\n\ndata: [DONE]\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      ...commonHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
      "X-Stream-Delivery": "buffered",
      "X-Stream-Delivery-Reason": "server_guard_response",
    },
  });
}

export async function POST(request: Request) {
  let activeLlmAttempt: LlmRequestAttemptExecution | null = null;
  let llmProviderCallStarted = false;
  let streamReservation: LlmStreamReservation | undefined;
  let providerAdmissionLease: ProviderAdmissionLease | null = null;
  let performanceTrace: OperationPerformanceTrace | null = null;
  try {
    // local-build-chat-drain: once the audited builder owns the build lock,
    // reject new local submissions before parsing, persistence, provider calls,
    // or billing. The builder separately refuses to replace the runtime while
    // an already-dispatched LLM attempt still holds a live lease.
    if (isLocalBuildChatDrainActive()) return localBuildChatDrainResponse();
    const body = await request.json();
    const quoteBound = Object.prototype.hasOwnProperty.call(body, "quote_expectation");
    let preparedQuote: Awaited<ReturnType<typeof prepareStandardLlmRequest>> | undefined;
    let authorizedCoverWorkflowPrompt: string | undefined;
    let authorizedCoverWorkflow: AuthorizedCoverAnalysisWorkflow | undefined;
    const { messages, model: requestedModel, modelId: requestedModelId, model_overridden: requestedModelOverridden, persist_user_message: persistUserMessageRequested, truncate_from_message_id: truncateFromMessageIdRequested, truncate_from: legacyTruncateFromRequested, stream = true, userId, agentName: requestAgentName, agent_name: requestAgentName2, agentId, conversationId, proxyUrl, proxy_url, deepThinkingType, deep_thinking_type, deepThinkingOverridden, deep_thinking_overridden, deductDeepThink, deduct_deep_think, maxContextRounds, max_context_rounds, maxContextTokens, max_context_tokens, maxReplyTokens, max_reply_tokens, timeout: reqTimeout, enableWebSearch, enable_web_search, enableWebSearchOverridden, enable_web_search_overridden, temperature: reqTemperature, responseFormat, response_format, internal_workflow, adminSecurityBypass, admin_security_bypass } = body;
    performanceTrace = createOperationPerformanceTrace({
      domain: "chat",
      operation: "llm.chat_request",
      route: "/api/llm",
      requestId: request.headers.get("idempotency-key") || body.client_request_id || request.headers.get("x-client-trace-id"),
      traceId: request.headers.get("x-client-trace-id") || request.headers.get("idempotency-key") || body.client_request_id,
      agentId,
    }, (event) => { void recordServerOperationPerformanceEventBestEffort(event); });
    performanceTrace.checkpoint("request.received", { outcome: "in_progress" });
    const beginPreparationStage = (stage: string) => {
      const trace = createOperationPerformanceTrace({
        domain: "chat", operation: `llm.preparation.${stage}`, route: "/api/llm",
        requestId: performanceTrace!.correlation.request_id,
        traceId: performanceTrace!.correlation.trace_id, agentId,
      }, (event) => { void recordServerOperationPerformanceEventBestEffort(event); });
      return (outcome: "success" | "warning" | "error" = "success") => trace.checkpoint("database.read", { outcome });
    };
    const requestFingerprintPayload = Object.fromEntries(
      Object.entries(body).filter(([key]) => !["client_request_id", "userId"].includes(key)),
    );
    let agentName = requestAgentName || requestAgentName2;
    const headerClientRequestId = request.headers.get("idempotency-key")?.trim() || "";
    const bodyClientRequestId = typeof body.client_request_id === "string" ? body.client_request_id.trim() : "";
    if (headerClientRequestId && bodyClientRequestId && headerClientRequestId !== bodyClientRequestId) {
      return new Response(
        JSON.stringify({ error: "对话请求标识不一致", code: "LLM_IDEMPOTENCY_KEY_MISMATCH" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    const clientRequestId = headerClientRequestId || bodyClientRequestId;
    if (!clientRequestId) {
      return new Response(
        JSON.stringify({
          error: "缺少 client_request_id 或 Idempotency-Key，本次未调用模型",
          code: "LLM_IDEMPOTENCY_KEY_REQUIRED",
          retryable: false,
        }),
        { status: 400, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    {
      try {
        validateLlmClientRequestId(clientRequestId);
      } catch (error) {
        if (error instanceof LlmRequestIdempotencyError) {
          return new Response(
            JSON.stringify({ error: error.message, code: error.code, retryable: false }),
            { status: error.status, headers: { "Content-Type": "application/json" } },
          );
        }
        throw error;
      }
    }
    const isCanvasInternalWorkflow = internal_workflow === "canvas-compiler"
      && agentId === "__canvas_storyboard_compiler__";
    // Client supplied timeout remains bounded at 120s for ordinary requests;
    // only a trusted, active server agent/model configuration may opt into the
    // catalog's 300s contract. A single blanket cap previously made the
    // configured GPT-6.1 story-director timeout unreachable and produced a
    // failed_unknown at exactly 120s.
    const requestRuntimeTimeoutCap = isCanvasInternalWorkflow ? 300 : 120;
    const configuredRuntimeTimeoutCap = 300;
    const clampRequestRuntimeTimeout = (value: unknown, fallback: number) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0
        ? Math.min(numeric, requestRuntimeTimeoutCap)
        : fallback;
    };
    const clampConfiguredRuntimeTimeout = (value: unknown, fallback: number) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0
        ? Math.min(numeric, configuredRuntimeTimeoutCap)
        : fallback;
    };
    const clientProxyUrl = typeof proxy_url === "string" ? proxy_url : typeof proxyUrl === "string" ? proxyUrl : "";
    const adminSecurityBypassRequested = admin_security_bypass === true || adminSecurityBypass === true;
    let model = typeof requestedModel === "string" ? requestedModel : undefined;
    let model_overridden = requestedModelOverridden === true;
    // 重新生成/改写：客户端可要求不重复落用户消息，并按目标消息时间截断旧分支。
    const persistUserMessage = persistUserMessageRequested !== false;
    if (legacyTruncateFromRequested !== undefined) {
      throw new LlmTruncateContractError(
        "LLM_TRUNCATE_MESSAGE_ID_REQUIRED",
        "重新生成或改写必须传递 truncate_from_message_id，不能使用时间戳",
      );
    }
    if (truncateFromMessageIdRequested !== undefined && typeof truncateFromMessageIdRequested !== "string") {
      throw new LlmTruncateContractError(
        "LLM_TRUNCATE_MESSAGE_ID_REQUIRED",
        "truncate_from_message_id 必须是消息标识",
      );
    }
    const truncateFromMessageId = typeof truncateFromMessageIdRequested === "string"
      ? truncateFromMessageIdRequested.trim()
      : "";
    if (truncateFromMessageId.length > 200 || /[\u0000-\u001f]/u.test(truncateFromMessageId)) {
      throw new LlmTruncateContractError(
        "LLM_TRUNCATE_MESSAGE_ID_REQUIRED",
        "truncate_from_message_id 无效",
      );
    }
    let publicModelId = "";
    let agentProxyUrl = "";
    let effectiveApiKey = "";
    // 用户端深度思考手动覆盖标志：true=前端开关已设置，后端不再覆盖
    const isDeepThinkingOverridden = deep_thinking_overridden ?? deepThinkingOverridden ?? false;
    // 用户端联网搜索手动覆盖标志：true=前端开关已设置，后端不再覆盖
    const isWebSearchOverridden = enable_web_search_overridden ?? enableWebSearchOverridden ?? false;
    // 注意：以下参数后续会从 llm_models 预设覆盖（当 agent 有 model_id 时）
    // 先用请求体中的值作为初始值
    let agentDeepThinkingType = deep_thinking_type ?? deepThinkingType ?? 0;
    let agentDeductDeepThink = deduct_deep_think ?? deductDeepThink ?? 1;
    // ★ 上下文不设上限：由模型自身上下文窗口做天然限制
    // 轮次和 token 均不截断，前端发多少历史就送多少，模型装不下会自行处理
    // 0 = 不限制（trimMessagesByRounds/trimMessagesByTokens 中 0 或不传均跳过裁剪）
    let agentMaxContextRounds = max_context_rounds ?? maxContextRounds ?? 0;
    let agentMaxContextTokens = max_context_tokens ?? maxContextTokens ?? 0;
    let agentMaxReplyTokens = max_reply_tokens ?? maxReplyTokens ?? 65536;
    let agentTimeout = clampRequestRuntimeTimeout(reqTimeout, 120);
    let agentEnableWebSearch = enable_web_search ?? enableWebSearch ?? false;
    let agentTemperature = reqTemperature ?? undefined;
    let agentResponseFormat = response_format ?? responseFormat ?? undefined;
    const FAST_CONTEXT_ROUND_LIMIT = 24;
    const FAST_CONTEXT_TOKEN_LIMIT = 32768;
    const FAST_CONTEXT_TOKEN_TRIGGER = 48000;
    const WEB_SEARCH_TIMEOUT_MS = 3500;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "messages array is required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // #5 修复：agentId 存在但格式无效时拒绝（防止用默认模型绕过权限）
    if (agentId !== undefined && agentId !== null && (typeof agentId !== "string" || agentId.trim() === "")) {
      return new Response(
        JSON.stringify({ error: "无效的智能体ID", code: "INVALID_AGENT_ID" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // 上下文轮次由 max_context_rounds 智能体配置控制，管理后台可调
    // 不设字符硬限制，付费用户自由对话

    // 自动上下文截断：按 max_context_rounds 限制对话轮次
    // 0 = 不限制，前端发多少历史就送多少
    if (agentMaxContextRounds > 0) {
      const systemMsgs = messages.filter((m: { role: string }) => m.role === "system");
      const nonSystemMsgs = messages.filter((m: { role: string }) => m.role !== "system");
      const maxMsgCount = agentMaxContextRounds * 2; // 每轮=user+assistant
      if (nonSystemMsgs.length > maxMsgCount) {
        const truncatedNonSystem = nonSystemMsgs.slice(-maxMsgCount);
        messages.splice(0, messages.length, ...systemMsgs, ...truncatedNonSystem);
      }
    }

    // ── 管理员预检：JWT 只提供身份线索，当前数据库身份决定后台能力 ──
    // 管理员普通对话继续走与会员相同的安全守卫；只有显式请求后台代理、
    // 内部模型或安全绕过时，才要求 models.manage + step-up。
    const _preAuthHeader = request.headers.get("authorization");
    let _preIsAdmin = false;
    let _preModelControlsAuthorized = false;
    let _preSecurityBypassAuthorized = false;
    let _preVerifiedUser: { userId?: string; username?: string; displayName?: string } | undefined;
    let _preUserRole: string | undefined;
    let _preToken = "";
    if (_preAuthHeader?.startsWith("Bearer ")) {
      try {
        _preToken = _preAuthHeader.slice(7);
        const _prePayload = await verifyToken(_preToken);
        if (_prePayload) {
          _preVerifiedUser = { userId: _prePayload.userId, username: _prePayload.username, displayName: _prePayload.displayName };
          _preUserRole = _prePayload.role === "admin" ? undefined : _prePayload.role;
          if (_prePayload.role === "admin") {
            const currentAdmin = await authorizeAdminToken(_preToken);
            if (currentAdmin.ok) {
              _preIsAdmin = true;
              _preUserRole = "admin";
            }
          }
        }
      } catch { /* ignore, fall through to normal security check */ }
    }

    const requestedPublicModelId = typeof requestedModelId === "string" && requestedModelId.startsWith("pm_")
      ? requestedModelId
      : typeof requestedModel === "string" && requestedModel.startsWith("pm_")
        ? requestedModel
        : "";
    const adminInternalModelRequested = !isCanvasInternalWorkflow && (
      (typeof requestedModelId === "string" && requestedModelId.trim().length > 0 && !requestedModelId.startsWith("pm_"))
      || (typeof requestedModel === "string" && requestedModel.trim().length > 0 && !requestedModel.startsWith("pm_"))
    );
    if (clientProxyUrl.trim() || adminInternalModelRequested || adminSecurityBypassRequested) {
      const capabilityRequest = request instanceof NextRequest
        ? request
        : new NextRequest(request.url, { method: request.method, headers: request.headers });
      const modelAccess = await authorizeAdminCapability(capabilityRequest, "models.manage", {
        requireStepUp: true,
        operation: adminSecurityBypassRequested
          ? "llm_security_guard_bypass"
          : clientProxyUrl.trim()
            ? "llm_proxy_override"
            : "llm_internal_model_override",
      });
      if (!modelAccess.ok) return modelAccess.response;
      _preIsAdmin = true;
      _preUserRole = "admin";
      _preModelControlsAuthorized = Boolean(clientProxyUrl.trim() || adminInternalModelRequested);
      _preSecurityBypassAuthorized = adminSecurityBypassRequested;
    }

    // 普通用户只能显式选择目录公开的 opaque ID；内部模型与代理仍需管理员能力。
    // 画布编译器是同一路由上的内部协议，仍需携带其受控模型选择。
    const modelAccessInput = {
      authenticated: Boolean(_preVerifiedUser?.userId),
      isAdmin: _preIsAdmin,
      isCanvasInternalWorkflow,
      requestedModelId,
      requestedModel,
      requestedModelOverridden,
    };
    if (shouldRejectOrdinaryChatModelOverride(modelAccessInput)) {
      return new Response(
        JSON.stringify({
          error: "请选择有效的公开对话模型，不能指定内部模型或冲突的模型标识",
          code: "MODEL_SELECTION_INVALID",
          retryable: false,
        }),
        { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }

    // ── 安全防护（v3：传 preVerifiedUser 避免重复JWT解码） ──
    // middleware.ts 已做：限流 + 爬虫检测 + URL注入检测
    // route.ts 仅做：请求体注入检测 + 行为检测 + 滥用检测
    // 安全绕过必须是本次请求显式声明且已通过 models.manage + step-up。
    if (!_preSecurityBypassAuthorized) {
      const securityBlock = await runSecurityChecks(body, request, {
        agentId,
        userId,
        skipFields: ["agentName", "agent_name"],
        preVerifiedUser: _preVerifiedUser,
        scheduleAudit: after,
      });
      if (securityBlock) return securityBlock;
    }


    // ── 提示词注入检测（20260914 审计#P1）：最后一条用户消息统一过守卫（管理员豁免） ──
    // 守卫属于正常业务答复，不是网络或上游故障。返回兼容的助手消息且不进入
    // 模型调用、请求占位或计费链，避免前端把 HTTP 400 误显示为“网络异常”。
    const lastGuardUser = [...messages].reverse().find((m: { role: string }) => m.role === "user");
    const lastGuardText = messageText(lastGuardUser?.content);
    const auditPromptGuard = (guard: GuardResult) => {
      if (!guard.blocked && !_preVerifiedUser?.userId) return;
      after(() => logGuardBlock({
        user_id: _preVerifiedUser?.userId || "unknown",
        user_display_name: _preVerifiedUser?.displayName || _preVerifiedUser?.username,
        user_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "api",
        agent_name: agentName || agentId || "unknown-agent",
        agent_source: "llm",
        message_preview: lastGuardText,
        risk_level: guard.riskLevel === "medium" ? "medium" : "high",
        reason: guard.reason || "提示词注入拦截",
        matched_patterns: guard.matchedPatterns,
        blocked_at: new Date().toISOString(),
        decision: guard.blocked ? "block" : "observe",
        trace_ref: performanceTrace?.correlation.trace_id,
        agent_ref: agentId,
        conversation_ref: conversationId,
        rule_ids: guard.ruleIds,
      }));
    };
    const respondToPromptGuard = (guard: GuardResult) => {
      auditPromptGuard(guard);
      return promptGuardAssistantResponse(getBlockMessage(guard.reason, agentName), stream !== false);
    };

    if (bipStep(agentId) && checkBipInput(messages)) {
      return respondToPromptGuard({
        blocked: true,
        riskLevel: "high",
        reason: "检测到获取商业 IP 智能体内部配置的请求，已拦截",
        matchedPatterns: ["business-ip-internal-config"],
      });
    }
    if (!bipStep(agentId) && !_preSecurityBypassAuthorized && lastGuardText) {
        const guard = await checkPromptInjectionAsync(lastGuardText, { isAdmin: false });
        if (guard.blocked) return respondToPromptGuard(guard);
        if (guard.riskLevel !== "safe") auditPromptGuard(guard);
    }


    // ── [PERF] 计时起点 ──
    const __t0 = Date.now();

    // v4 优化：利用预检已完成的 JWT 验证结果，不再重复 verifyToken
    // 预检阶段已调用 verifyToken，直接复用结果，省去1次JWT解码
    // ⚠️ 安全修复：不再回退到 body 中的 userId（防止冒用他人积分）
    const verifiedUserId = _preVerifiedUser?.userId;
    const userRole = _preUserRole;

    // ── 强制认证检查：无有效 JWT 时拒绝请求 ──
    // 修复漏洞：此前无 JWT 时 verifiedUserId 为 undefined，所有积分/会员检查被跳过
    if (!verifiedUserId) {
      return new Response(
        JSON.stringify({ error: "请先登录", code: "UNAUTHORIZED" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }
    try {
      const coverAuthority = await authorizeCoverAnalysisWorkflow({ body, verifiedUserId, clientRequestId });
      if (coverAuthority) {
        authorizedCoverWorkflow = coverAuthority;
        authorizedCoverWorkflowPrompt = coverAuthority.prompt;
        messages.splice(0, messages.length, ...coverAuthority.messages);
      }
    } catch (error) {
      if (!(error instanceof CoverAnalysisAuthorityError)) throw error;
      return new Response(JSON.stringify({ error: error.message, code: error.code, retryable: false, retry_safe: true }), {
        status: error.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-LLM-Retry-Safe": "true" },
      });
    }
    performanceTrace.enrichIdentity({ userId: verifiedUserId, accountId: verifiedUserId, agentId });
    performanceTrace.checkpoint("auth.permission");

    if (!clientRequestId) {
      return new Response(
        JSON.stringify({
          error: "对话请求必须携带稳定请求标识，以防网络重试造成重复调用和扣费",
          code: "LLM_IDEMPOTENCY_KEY_REQUIRED",
          retryable: false,
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    if (_preIsAdmin) {
      // 当前管理员可以选择公开 opaque ID；代理地址和内部模型还需上方能力门禁。
      const adminPublicId = requestedPublicModelId;
      if (adminPublicId) {
        publicModelId = adminPublicId;
        model = undefined;
        model_overridden = true;
      }
      if (_preModelControlsAuthorized && clientProxyUrl.trim()) agentProxyUrl = clientProxyUrl.trim();
    } else {
      const explicitPublicId = isValidPublicChatModelId(requestedModelId)
        ? requestedModelId
        : isValidPublicChatModelId(requestedModel)
          ? requestedModel
          : "";
      if (requestedModelOverridden === true && !explicitPublicId) {
        return new Response(
          JSON.stringify({ error: "模型不可用", code: "MODEL_NOT_AVAILABLE" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      publicModelId = explicitPublicId;
      model = undefined;
      model_overridden = Boolean(publicModelId);
      agentProxyUrl = "";
    }

    // ── 智能体配置：优先使用内存缓存，避免重复DB查询 ──
    // Only server-supported virtual agents may bypass the database lookup.
    const isVirtualAgent = isAllowedVirtualAgentId(agentId);
    const client = getSupabaseClient();
    const nativeInvocation = await resolveNativeAiConsumer({ db: client, userId: verifiedUserId, consumer: "main_llm", requestKey: clientRequestId, wireRequest: body });

    // ── 漫剧工作台可信 Skill 调度 ──
    // 客户端的 system_prompt / selected_skill_hint 都只是界面提示。服务端从
    // 最后一条真实 user 消息重新解析命令和语义，并装配版本化完整 Skill 指令、
    // 输入/输出契约与工具授权边界，防止客户端伪造 Skill 或越权媒体执行。
    let mangaSkillOrchestration: MangaSkillOrchestration | null = null;
    if (agentId === MANGA_WORKBENCH_AGENT_ID) {
      // 用户于 2026-08-29 明确授权修复漫剧后台映射：运行提示词只从
      // 服务端权威存储状态读取。native 异常必须在模型调用和计费前失败。
      let publishedPrompt: Awaited<ReturnType<typeof loadPublishedMangaPrompt>>;
      try {
        publishedPrompt = await loadPublishedMangaPrompt();
      } catch (error) {
        if (error instanceof ManjuPublishedPromptUnavailableError) {
          return new Response(
            JSON.stringify({
              error: "漫剧运行提示词暂时不可用，请稍后重试",
              code: error.code,
              retryable: true,
            }),
            { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
          );
        }
        throw error;
      }
      let publishedSkillGovernance: Awaited<ReturnType<typeof loadPublishedMangaSkillGovernance>>;
      try {
        publishedSkillGovernance = await loadPublishedMangaSkillGovernance();
      } catch (error) {
        if (error instanceof ManjuPublishedSkillGovernanceUnavailableError) {
          return new Response(
            JSON.stringify({
              error: "漫剧 Skill 治理配置暂时不可用，请稍后重试",
              code: error.code,
              retryable: true,
            }),
            { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
          );
        }
        throw error;
      }
      const resolution = resolveMangaSkillOrchestration(
        messages as ChatMessage[],
        publishedPrompt.content,
        publishedSkillGovernance,
      );
      if (!resolution.ok) {
        return new Response(
          JSON.stringify({
            error: resolution.message,
            code: resolution.code,
            command: resolution.commandName ? `/${resolution.commandName}` : undefined,
            retryable: false,
          }),
          { status: resolution.status, headers: { "Content-Type": "application/json" } },
        );
      }
      mangaSkillOrchestration = resolution.orchestration;
      agentName = "漫剧工作台创作 Agent";
      agentResponseFormat = "markdown";
    }

    if (conversationId !== undefined && conversationId !== null) {
      if (typeof conversationId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(conversationId)) {
        return new Response(
          JSON.stringify({ error: "资源不存在", code: "RESOURCE_NOT_FOUND" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      try {
        await ensureConversationOwnership({
          async getOwner(id) {
            const { data, error } = await client
              .from("conversations")
              .select("user_id")
              .eq("id", id)
              .maybeSingle();
            if (error) throw error;
            return data?.user_id ? String(data.user_id) : null;
          },
          async create(id, ownerId) {
            const { error } = await client.from("conversations").insert({
              id,
              user_id: ownerId,
              agent_id: agentId || "llm",
              title: "新对话",
              source: "llm",
              updated_at: new Date().toISOString(),
            });
            if (!error) return "created";
            if (error.code === "23505") return "conflict";
            throw error;
          },
        }, conversationId, verifiedUserId);
      } catch (error) {
        if (error instanceof ConversationNotFoundError) {
          return new Response(
            JSON.stringify({ error: "资源不存在", code: "RESOURCE_NOT_FOUND" }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        console.error("[LLM] Conversation ownership store unavailable");
        return new Response(
          JSON.stringify({ error: "会话服务暂不可用", code: "CONVERSATION_STORE_UNAVAILABLE" }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }
    }
    if (quoteBound) {
      // Successful owner-bound receipts precede mutable quote configuration. This
      // SELECT never creates an attempt; nonterminal lease semantics stay in claim below.
      try {
        const replay = await llmRequestAttemptStore.readSucceededReplay({
          userId: verifiedUserId, clientRequestId,
          payloadFingerprint: fingerprintLlmRequest(requestFingerprintPayload),
        });
        if (replay) return responseForLlmAttemptClaim(replay);
      } catch (error) {
        if (error instanceof LlmRequestIdempotencyError) return new Response(
          JSON.stringify({ error: error.message, code: error.code, retryable: false }),
          { status: error.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
        );
        throw error;
      }
      if (!verifiedUserId || !agentId || isVirtualAgent || isCanvasInternalWorkflow || mangaSkillOrchestration) throw new LlmQuotePreparationError("LLM_QUOTE_SELECTION_UNSUPPORTED");
      const rows = async (query: PromiseLike<{data: any; error: any}>) => { const result = await query; if (result.error || !Array.isArray(result.data)) throw new LlmQuotePreparationError("LLM_QUOTE_READ_UNKNOWN"); return result.data; };
      let ownerSelfUseQuote = false;
      const snapshot = await readStandardSnapshot({
        readAgent: async id => {
          const agents = await rows(client.from("agents").select(STANDARD_AGENT_FIELDS.join(",")).eq("id",id));
          if (agents.length !== 1) return agents;
          const categories = await rows(client.from("categories").select("name,visibility,is_active").eq("name",agents[0].category));
          if (categories.length !== 1 || categories[0].is_active !== true) throw new LlmQuotePreparationError("LLM_QUOTE_SELECTION_UNSUPPORTED");
          const needsOwner = requiresOwnerAgentAccess(agents[0],categories[0]);
          const localOwnerPreview = isLocalCategoryPreview(request, agents[0], categories[0]);
          const ownerVerified = (needsOwner || localOwnerPreview) && await canUseOwnerInternalAgent(request);
          if (needsOwner && !ownerVerified) throw new LlmQuotePreparationError("LLM_QUOTE_SELECTION_UNSUPPORTED");
          if (agents[0].category === "自用") {
            ownerSelfUseQuote = hasCurrentSelfUseGrant(await readMemberPermissionSnapshot(verifiedUserId, {knownRole:userRole}));
            if (!ownerSelfUseQuote) throw new LlmQuotePreparationError("LLM_QUOTE_SELECTION_UNSUPPORTED");
          }
          if (!isUnboundCatalogAgent(agents[0]) && isViewOnlyAgentAccess(agents[0],categories[0],ownerSelfUseQuote)
            && !(localOwnerPreview && ownerVerified)) {
            throw new LlmQuotePreparationError("LLM_QUOTE_SELECTION_UNSUPPORTED");
          }
          return agents;
        },
        readModel: id => rows(client.from("llm_models").select(STANDARD_MODEL_FIELDS.join(",")).eq("id",id)),
        readSettings: () => rows(client.from("platform_settings").select("setting_key,setting_value").in("setting_key",[...STANDARD_SETTING_KEYS])),
        readActor: id => rows(client.from("users").select("id,role,status,is_active").eq("id",id)),
        readSkills: id => rows(client.from("agent_skills").select("skills!inner(id,is_active)").eq("agent_id",id).eq("is_enabled",true).eq("skills.is_active",true)),
      }, verifiedUserId, agentId);
      snapshot.ownerSelfUseQuote = ownerSelfUseQuote;
      let pins;
      try { pins = {sourceVersion:JSON.parse(readQuotePinFile(quotePinPath(process.cwd(),"public/version.json"),"utf8")).sourceVersion,
        buildId:readQuotePinFile(quotePinPath(process.cwd(),".next/BUILD_ID"),"utf8").trim()}; }
      catch { throw new LlmQuotePreparationError("LLM_QUOTE_RUNTIME_UNKNOWN"); }
      preparedQuote = await prepareStandardLlmRequest(body,snapshot,verifiedUserId,toPublicModelId("chat",String(snapshot.model.id)),pins);
      assertQuoteExpectation(body.quote_expectation,preparedQuote.expectation);
    }

    let agentQueryPromise: Promise<{ data: Record<string, unknown> | null; error?: unknown }>;
    if (agentId && !isVirtualAgent) {
      const cached = agentConfigCache.get(agentId);
      const reusable = !quoteBound && cached && cached.expiry > Date.now() && Object.hasOwn(cached.data, "output_style") ? cached.data : null;
      agentQueryPromise = readCurrentAgentForDispatch(
        reusable,
        () => client.from("agents").select("id,category,user_access,is_active,deleted_at,config_revision,source,model_id,model").eq("id", agentId).maybeSingle(),
        async () => {
          const result = await client.from("agents").select("id, name, source, is_active, deleted_at, coze_coding_api_token, proxy_url, model, model_id, frequency_limit, image_parsing, file_parsing, system_prompt, output_style, config_revision, deep_thinking_type, deduct_deep_think, max_context_rounds, max_context_tokens, max_reply_tokens, timeout, enable_web_search, temperature, response_format, user_access, category, token_billing_enabled, input_cost_per_million, output_cost_per_million, cached_cost_per_million, profit_margin, token_rounding_unit").eq("id", agentId).maybeSingle();
          if (!result.error && result.data && result.data.deleted_at == null) {
            agentConfigCache.set(agentId, { data: result.data, expiry: Date.now() + AGENT_CONFIG_TTL });
          }
          return result;
        },
      );
    } else {
      agentQueryPromise = Promise.resolve({ data: null });
    }

    // ── llm_models配置：优先使用内存缓存 ──
    let llmModelQueryPromise: Promise<{ data: Record<string, unknown> | null }>;
    if (publicModelId) {
      const cacheKey = `public:${publicModelId}`;
      const cached = llmModelCache.get(cacheKey);
      if (!quoteBound && cached && cached.expiry > Date.now()) {
        llmModelQueryPromise = Promise.resolve({ data: cached.data });
      } else {
        llmModelQueryPromise = client.from("llm_models")
          .select("*")
          .eq("is_active", true)
          .neq("is_hidden", true)
          .neq("user_access", "hidden")
          .then((result: { data: Record<string, unknown>[] | null }) => {
            const rows = result.data || [];
            const selected = findModelByPublicId("chat", rows, publicModelId)
              || findModelByPublicId("llm", rows, publicModelId);
            llmModelCache.set(cacheKey, { data: selected, expiry: Date.now() + LLM_MODEL_CACHE_TTL });
            return { data: selected } as { data: Record<string, unknown> | null };
          });
      }
    } else if (_preModelControlsAuthorized && typeof requestedModelId === "string" && requestedModelId.trim() && !requestedModelId.startsWith("pm_")) {
      // Administrators and controlled canaries may provide the internal model
      // id. Prefer that exact row over a name lookup: duplicate model_name
      // rows can legitimately contain an older pending activation record and
      // must never shadow the explicitly selected available model.
      const internalModelId = requestedModelId.trim();
      const cacheKey = `id:${internalModelId}`;
      const cached = llmModelCache.get(cacheKey);
      if (!quoteBound && cached && cached.expiry > Date.now()) {
        llmModelQueryPromise = Promise.resolve({ data: cached.data });
      } else {
        llmModelQueryPromise = client.from("llm_models")
          .select("*")
          .eq("id", internalModelId)
          .eq("is_active", true)
          .limit(1)
          .then((result: { data: Record<string, unknown>[] | null }) => {
            const selected = result.data?.[0] || null;
            llmModelCache.set(cacheKey, { data: selected, expiry: Date.now() + LLM_MODEL_CACHE_TTL });
            return { data: selected } as { data: Record<string, unknown> | null };
          });
      }
    } else if (_preModelControlsAuthorized && model) {
      const cacheKey = `name:${model}`;
      const cached = llmModelCache.get(cacheKey);
      if (!quoteBound && cached && cached.expiry > Date.now()) {
        llmModelQueryPromise = Promise.resolve({ data: cached.data });
      } else {
        llmModelQueryPromise = client.from("llm_models").select("*").eq("model_name", model).eq("is_active", true).order("sort_order", { ascending: true }).limit(1).then((result: { data: Record<string, unknown>[] | null }) => {
          const singleData = result.data?.[0] || null;
          llmModelCache.set(cacheKey, { data: singleData as Record<string, unknown> | null, expiry: Date.now() + LLM_MODEL_CACHE_TTL });
          return { data: singleData } as { data: Record<string, unknown> | null };
        });
      }
    } else {
      llmModelQueryPromise = Promise.resolve({ data: null });
    }

    // ── v4 优化：大并行 — 积分预检 + 智能体配置 + 模型配置 + 全局前缀 + 分类权限 ──
    // 将原来串行/分批的查询全部并行化，一次 await 拿齐所有数据
    const __t1 = Date.now();
    const finishConfigurationStage = beginPreparationStage("configuration");
    const [creditsResult, agentResult, llmModelResult, globalPrefix, allCategoriesResult] = await Promise.all([
      // 1. 用户积分+会员状态（async IIFE 包装，防止 .single() 返回的 PromiseLike 无 .catch() 方法）
      (verifiedUserId && userRole !== "admin")
        ? (async () => { try { return await client.from("users").select("credits, member_status, member_expires_at, allowed_categories").eq("id", verifiedUserId).single(); } catch { return { data: null }; } })()
        : Promise.resolve({ data: null }),
      // 2. 智能体配置
      agentQueryPromise,
      // 3. 模型名称匹配配置
      llmModelQueryPromise,
      // 4. 全局系统前缀（v4：并入并行，省去第二次 Promise.all）
      isCanvasInternalWorkflow ? Promise.resolve("") : getGlobalSystemPrefix(client),
      // 5. 用户分类权限（async IIFE 包装，防止 .single() 返回的 PromiseLike 无 .catch() 方法）
      // 6. 全部分类列表（v4：并入并行，省去串行等待）
      client.from("categories").select("id, name, visibility, is_active,independent_member_access"),
    ]);

    const __t2 = Date.now();
    finishConfigurationStage();
    console.log(`[PERF] 大并行Promise.all(积分+智能体+模型+前缀+分类权限): ${__t2 - __t1}ms`);

    // ── 优先检查智能体用户权限（403 优先于 402） ──
    const agentRow = agentResult?.data as Record<string, unknown> | null;
    if (agentResult?.error) {
      return new Response(JSON.stringify({ error: "当前智能体访问权限暂时无法核实", code: "AGENT_ACCESS_AUTHORITY_UNAVAILABLE", retryable: true }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    // #5 修复：agentId 存在但数据库中找不到对应智能体时拒绝（防止用默认模型绕过权限）
    // 虚拟智能体（如 __free_chat__）豁免此检查——它们不存在于数据库，但属于合法的直通对话通道
    if (agentId && !isVirtualAgent && (!agentRow || agentRow.deleted_at != null)) {
      return new Response(
        JSON.stringify({ error: "智能体不存在或已被删除", code: "AGENT_NOT_FOUND" }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }
    // Source and bound-model authority come from the loaded row, never the request.
    // Preserve the controlled canvas protocol and administrator internal-model authority.
    if (publicModelId && !isCanvasInternalWorkflow && !authorizedCoverWorkflowPrompt && !canSelectPublicChatModel(agentId, agentRow)) {
      return new Response(
        JSON.stringify({ error: "当前智能体使用固定模型，不支持切换对话模型", code: "AGENT_MODEL_SELECTION_UNSUPPORTED", retryable: false }),
        { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    const dispatchCategory = uniqueAgentCategory(allCategoriesResult?.data as {id:string;name:string;visibility?:string;is_active?:boolean;independent_member_access?:boolean}[] | null,agentRow?.category);
    if (agentRow && (allCategoriesResult?.error || !dispatchCategory)) {
      return new Response(JSON.stringify({ error: "无法核实智能体所属分类", code: "AGENT_CATEGORY_AUTHORITY_UNAVAILABLE", retryable: true }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    const ownerScopeRequired = requiresOwnerAgentAccess(agentRow, dispatchCategory);
    const localOwnerPreview = isLocalCategoryPreview(request, agentRow, dispatchCategory);
    const ownerScopeVerified = (ownerScopeRequired || localOwnerPreview) && await canUseOwnerInternalAgent(request);
    if (ownerScopeRequired && !ownerScopeVerified) {
      return new Response(
        JSON.stringify({ error: "该智能体仅限所有者使用", code: "OWNER_INTERNAL_AGENT_REQUIRED", retryable: false }),
        { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    if (isUnboundCatalogAgent(agentRow)) {
      return new Response(JSON.stringify({ error: "该智能体尚未配置可用模型", code: "AGENT_MODEL_NOT_CONFIGURED", retryable: false }),
        { status: 409, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (isViewOnlyAgentAccess(agentRow, dispatchCategory, ownerScopeVerified) && !(localOwnerPreview && ownerScopeVerified)) {
      return new Response(JSON.stringify({ error: "该智能体仅供展示", code: "AGENT_VIEW_ONLY", retryable: false }),
        { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (agentRow && verifiedUserId) {
      // Administrator status authorizes the management console, not automatic
      // use of every product Agent.  Enforce the same durable account snapshot
      // before reading credentials, creating an attempt or reserving credits.
      const permission = await readMemberPermissionSnapshot(verifiedUserId, { knownRole: userRole });
      if (permission.authorityStatus !== "ready" || !permission.integrityValid) {
        return new Response(
          JSON.stringify({
            error: "会员权限校验暂不可用，本次未调用模型",
            code: permission.authorityStatus === "invalid"
              ? "MEMBER_PERMISSION_INTEGRITY_INVALID"
              : "MEMBER_PERMISSION_AUTHORITY_UNAVAILABLE",
            retryable: true,
          }),
          { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
        );
      }
      const navigationKey = getAgentNavigationKey({
        id: String(agentId || ""),
        name: String(agentRow.name || ""),
        category: agentRow.category == null ? null : String(agentRow.category),
      }, dispatchCategory);
      if (!navigationKey || !permission.agentNavigationKeys.includes(navigationKey) || (agentRow.category === "自用" && !hasCurrentSelfUseGrant(permission))) {
        return new Response(
          JSON.stringify({
            error: "当前账号未开通该智能体分类",
            code: "CATEGORY_ACCESS_DENIED",
            retryable: false,
          }),
          { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
        );
      }
    }
    if (agentRow && userRole !== "admin") {
      // ── 1. 检查智能体是否已下架（is_active=false，最高优先级） ──
      const agentActive = agentRow.is_active as boolean | undefined;
      if (agentActive === false) {
        return new Response(
          JSON.stringify({ error: "该智能体已下架，暂不可使用", code: "AGENT_INACTIVE" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      // ── 2. 检查智能体用户权限（hidden） ──
      const ua = agentRow.user_access as string | undefined;
      if (ua === "hidden") {
        return new Response(
          JSON.stringify({ error: "该智能体当前不可使用", code: "AGENT_ACCESS_DENIED" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      // ── 3. 检查分类状态和智能体导航栏权限 ──
      const agentCategory = agentRow.category as string | undefined;
      if (!agentCategory) {
        return new Response(
          JSON.stringify({ error: "该智能体尚未配置可用导航栏", code: "AGENT_ACCESS_DENIED" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      if (agentCategory) {
        const allCats = (allCategoriesResult?.data as { id: string; name: string; visibility?: string; is_active?: boolean; independent_member_access?: boolean }[] | null) || [];
        const agentCat = allCats.find((c: { name: string }) => c.name === agentCategory);
        if (!agentCat || agentCat.is_active === false || agentCat.visibility === "private") {
          return new Response(
            JSON.stringify({ error: "该智能体当前不可使用", code: "AGENT_ACCESS_DENIED" }),
            { status: 403, headers: { "Content-Type": "application/json" } }
          );
        }
        const allowedCategories = normalizeAllowedAgentCategoryIds(
          (creditsResult?.data as { allowed_categories?: string[] | null } | null)?.allowed_categories,
        );
        const allowedNavigationKeys = resolveAllowedAgentNavigationKeys(
          allowedCategories,
          allCats,
          [{ id: String(agentId || ""), name: String(agentRow.name || ""), category: agentCategory }],
        );
        const navigationKey = getAgentNavigationKey({
          id: String(agentId || ""),
          name: String(agentRow.name || ""),
          category: agentCategory,
        }, agentCat);
        if (!navigationKey || !allowedNavigationKeys.includes(navigationKey)) {
          return new Response(
            JSON.stringify({ error: "您暂无该智能体导航栏的使用权限，请联系管理员开通", code: "CATEGORY_ACCESS_DENIED" }),
            { status: 403, headers: { "Content-Type": "application/json" } }
          );
        }
      }
    }

    // ── 权限通过后，再检查会员状态和积分 ──
    // 检查会员状态（inactive/expired 用户禁止使用智能体）
    if (verifiedUserId && userRole !== "admin") {
      const user = creditsResult?.data as { credits: number; member_status?: string; member_expires_at?: string } | null;
      let ms = user?.member_status;
      // 会员过期自动检测：active + 过期时间已过 → expired
      if (ms === "active" && user?.member_expires_at && new Date(user.member_expires_at) < new Date()) {
        ms = "expired";
      }
      if (ms === "inactive" || ms === "expired") {
        return new Response(
          JSON.stringify({ error: ms === "inactive" ? "您的会员尚未激活，请联系管理员或使用卡密兑换激活" : "您的会员已过期，请联系管理员续费或使用卡密兑换", code: "MEMBERSHIP_REQUIRED" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // ── 读取智能体级配置 ──
    let agentApiKey = "";
    let modelPresetConfig: Record<string, unknown> | null = null;
    const creatorTurn = (!quoteBound && agentRow?.id === agentId && agentRow?.source === "llm" && typeof agentId==="string" && creatorCard(agentId) && !authorizedCoverWorkflow && !mangaSkillOrchestration && !isCanvasInternalWorkflow)
      ? await prepareCreatorTurn(client,agentId,verifiedUserId,conversationId,messages) : undefined;
    if (creatorTurn===null) return Response.json({ error:"选中的回答已失效或不在本对话。请重新选择，或直接粘贴文案。",code:"CREATOR_SOURCE_UNAVAILABLE",retryable:false },{status:422});
    let agentFrequencyLimit: number | null = null;
    let modelIdFetchPromise: Promise<Record<string, unknown> | null> | null = null;

    if (agentRow) {
      if (agentRow.coze_coding_api_token) agentApiKey = agentRow.coze_coding_api_token as string;
      if (agentRow.proxy_url) agentProxyUrl = agentRow.proxy_url as string;
      if (!isDeepThinkingOverridden && agentRow.deep_thinking_type != null) agentDeepThinkingType = agentRow.deep_thinking_type as number;
      if (agentRow.deduct_deep_think != null) agentDeductDeepThink = agentRow.deduct_deep_think as number;
      if (agentRow.max_context_rounds != null) agentMaxContextRounds = agentRow.max_context_rounds as number;
      if (agentRow.max_context_tokens != null) agentMaxContextTokens = agentRow.max_context_tokens as number;
      // 0 = 不单独设限（后台"0=不限"语义），保留请求预算 16384/65536
      if (agentRow.max_reply_tokens != null && (agentRow.max_reply_tokens as number) > 0) agentMaxReplyTokens = agentRow.max_reply_tokens as number;
      if (agentRow.timeout != null && (agentRow.timeout as number) > 0) agentTimeout = clampConfiguredRuntimeTimeout(agentRow.timeout, agentTimeout);
      if (!isWebSearchOverridden && agentRow.enable_web_search != null) agentEnableWebSearch = agentRow.enable_web_search as boolean;
      if (agentRow.temperature != null) agentTemperature = agentRow.temperature as number;
      if (agentRow.response_format != null) agentResponseFormat = agentRow.response_format as string;
      if (agentRow.frequency_limit != null) agentFrequencyLimit = agentRow.frequency_limit as number;
      if (agentRow.model_id) {
        const mid = agentRow.model_id as string;
        const cacheKey = `id:${mid}`;
        const cached = llmModelCache.get(cacheKey);
        if (!quoteBound && cached && cached.expiry > Date.now()) {
          if (cached.data) {
            modelPresetConfig = cached.data;
            // model_id is the runtime source of truth. Agent-level fields are
            // retained only for legacy agents that have no linked model.
            if (cached.data.api_key) agentApiKey = cached.data.api_key as string;
            if (cached.data.api_endpoint) agentProxyUrl = cached.data.api_endpoint as string;
            else if (cached.data.proxy_url) agentProxyUrl = cached.data.proxy_url as string;
          }
        } else {
          modelIdFetchPromise = client.from("llm_models").select("*").eq("id", mid).single().then(async (result: { data: Record<string, unknown> | null }) => {
            const data = quoteBound ? result.data : result.data || await getProductionLlmModelById(mid);
            llmModelCache.set(cacheKey, { data: data as Record<string, unknown> | null, expiry: Date.now() + LLM_MODEL_CACHE_TTL });
            return data as Record<string, unknown> | null;
          });
        }
      }
    }

    // ── 从 llm_models 预设表查找模型覆盖的代理地址、API密钥和思考模式 ──
    let llmModelByNameConfig: Record<string, unknown> | null = null;
    let llmModelRow = llmModelResult?.data as Record<string, unknown> | null;
    if (publicModelId && !llmModelRow) {
      return new Response(
        JSON.stringify({ error: "模型不可用", code: "MODEL_NOT_AVAILABLE" }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    }
    // Public model IDs must resolve to the selected runtime model for every
    // role. Previously administrators received the selected endpoint/key but
    // kept the global fallback model name, so the UI could show GPT/GLM while
    // the request was actually sent as deepseek-v4-flash.
    if (llmModelRow) {
      model = typeof llmModelRow.model_name === "string" ? llmModelRow.model_name : undefined;
    }
    const isRetiredYunwuModel = (row: Record<string, unknown> | null) => {
      if (!row) return false;
      const endpoint = String(row.api_endpoint || row.proxy_url || "").toLowerCase();
      const provider = String(row.provider || "").toLowerCase();
      return endpoint.includes("yunwu.ai") || provider === "yunwu";
    };
    if (!publicModelId && model && (!llmModelRow || isRetiredYunwuModel(llmModelRow))) {
      llmModelRow = await getProductionLlmModelByName(model);
    }
    if (llmModelRow) {
      llmModelByNameConfig = llmModelRow;
      if (llmModelRow.api_endpoint) agentProxyUrl = llmModelRow.api_endpoint as string;
      else if (llmModelRow.proxy_url) agentProxyUrl = llmModelRow.proxy_url as string;
      if (llmModelRow.api_key) effectiveApiKey = llmModelRow.api_key as string;
    }

    // The official Agent always selects a published model through its public
    // pm_* ID. Enforce the same image capability on the server before any
    // frequency counter, credit precheck, context preparation, persistence, or
    // upstream request. Front-end checks are usability only and are bypassable.
    if (publicModelId && hasImageInput(messages) && !isImageParsingEnabled(llmModelRow?.image_parsing)) {
      return Response.json({
        error: "当前模型不支持图片解析，本次未调用模型也未扣费",
        code: "MODEL_IMAGE_INPUT_UNSUPPORTED",
        retryable: false,
      }, { status: 422 });
    }

    // ── 同模型配置补查（只按 agent.model 查配置，不切换模型） ──
    // 当前端未传 model 参数时，使用 agentRow.model 查找 llm_models 预设
    // 修复场景：前端 model=undefined → llmModelQueryPromise=null → llmModelByNameConfig=null
    // 导致 useModel fallback 到 LLM_DEFAULT_MODEL，可能不被 API 端点支持
    const agentModel = agentRow?.model as string | undefined;
    let sameModelLookupPromise: Promise<Record<string, unknown> | null> | null = null;
    if (!llmModelByNameConfig && agentModel) {
      const cacheKey = `name:${agentModel}`;
      const cached = llmModelCache.get(cacheKey);
      if (!quoteBound && cached && cached.expiry > Date.now()) {
        if (cached.data) {
          llmModelByNameConfig = cached.data;
          if (cached.data.api_endpoint) agentProxyUrl = cached.data.api_endpoint as string;
          else if (cached.data.proxy_url) agentProxyUrl = cached.data.proxy_url as string;
          if (cached.data.api_key) effectiveApiKey = cached.data.api_key as string;
        }
      } else {
        // v5：不 await，创建 Promise 后与积分预检并行
        sameModelLookupPromise = client.from("llm_models").select("*").eq("model_name", agentModel).eq("is_active", true).order("sort_order", { ascending: true }).limit(1).then((result: { data: Record<string, unknown>[] | null }) => {
          const sameModelRow = result.data?.[0] || null;
          llmModelCache.set(cacheKey, { data: sameModelRow as Record<string, unknown> | null, expiry: Date.now() + LLM_MODEL_CACHE_TTL });
          return sameModelRow as Record<string, unknown> | null;
        }).catch((e: unknown) => {
          console.warn("[LLM] 补充查询 llm_models 失败:", e);
          return null;
        });
      }
    }

    // ── model_id 预取结果已移至下方 Promise.all 并行处理 ──

    // ── 自动检测推理模型（已关闭：用户要求不自动开启深度思考，需手动配置） ──
    // 如需为特定模型启用深度思考，请在智能体配置或 llm_models 预设中手动设置 deep_thinking_type
    // if (agentDeepThinkingType === 0 && !modelPresetConfig && !llmModelByNameConfig) {
    //   const isReasoningModel =
    //     /deepseek.*(r1|v4-pro|v3-0324|pro)/i.test(useModel) ||
    //     /o1[-_]|o3[-_]|o4[-_]/i.test(useModel) ||
    //     /qwq/i.test(useModel) ||
    //     /glm-5/i.test(useModel) ||
    //     /doubao-seed-2-0-pro/i.test(useModel) ||
    //     /kimi-k2/i.test(useModel) ||
    //     /minimax-m2/i.test(useModel);
    //   if (isReasoningModel) {
    //     agentDeepThinkingType = 2;
    //     console.log(`[LLM] Auto-detected reasoning model: ${useModel}, enabling deep_thinking_type=2`);
    //   }
    // }

    // ── 从 llm_models 预设覆盖运行时参数 ──
    // 关键：当用户主动切换模型（model_overridden=true）时，跳过原模型预设（modelPresetConfig），
    // 只使用新模型的 llmModelByNameConfig，防止旧模型参数（如 deep_thinking_type=2、旧代理地址）残留
    // 智能体显式配置的温度应优先于其绑定模型的通用预设；用户主动切换模型时除外。
    const hasAgentTemperatureOverride = !model_overridden && agentRow?.temperature != null;
    const hasAgentMaxReplyOverride = !model_overridden && agentRow?.max_reply_tokens != null;
    let modelFrequencyLimit = 0;
    if (!model_overridden && modelPresetConfig) {
      if (!isDeepThinkingOverridden && modelPresetConfig.deep_thinking_type != null) agentDeepThinkingType = modelPresetConfig.deep_thinking_type as number;
      if (modelPresetConfig.deduct_deep_think != null) agentDeductDeepThink = modelPresetConfig.deduct_deep_think as number;
      // ★ 0 = 不限制，模型预设不覆盖（尊重智能体"不设上限"的意图）
      if (modelPresetConfig.max_context_rounds != null && agentMaxContextRounds !== 0) agentMaxContextRounds = modelPresetConfig.max_context_rounds as number;
      if (modelPresetConfig.max_context_tokens != null && agentMaxContextTokens !== 0) agentMaxContextTokens = modelPresetConfig.max_context_tokens as number;
      if (!hasAgentMaxReplyOverride && (modelPresetConfig.max_reply_tokens as number) > 0) agentMaxReplyTokens = modelPresetConfig.max_reply_tokens as number;
      if (modelPresetConfig.timeout != null && (modelPresetConfig.timeout as number) > 0) agentTimeout = clampConfiguredRuntimeTimeout(modelPresetConfig.timeout, agentTimeout);
      if (!isWebSearchOverridden && modelPresetConfig.enable_web_search != null) agentEnableWebSearch = modelPresetConfig.enable_web_search as boolean;
      if (!hasAgentTemperatureOverride && modelPresetConfig.temperature != null) agentTemperature = modelPresetConfig.temperature as number;
      if (modelPresetConfig.response_format != null) agentResponseFormat = modelPresetConfig.response_format as string;
      if (modelPresetConfig.frequency_limit != null) modelFrequencyLimit = modelPresetConfig.frequency_limit as number;
    }
    // 当用户主动切换模型时，使用新模型配置（llmModelByNameConfig）覆盖全部参数
    // 当未切换模型时，仅在没有 model_id 预设时才使用模型名匹配的配置
    if (llmModelByNameConfig && (model_overridden || !modelPresetConfig)) {
      // 用户切换模型时，强制覆盖所有参数（包括0值），防止旧模型参数残留
      const shouldForceOverride = !!model_overridden;
      if (!isDeepThinkingOverridden && (shouldForceOverride || llmModelByNameConfig.deep_thinking_type != null)) agentDeepThinkingType = llmModelByNameConfig.deep_thinking_type as number;
      if (shouldForceOverride || llmModelByNameConfig.deduct_deep_think != null) agentDeductDeepThink = llmModelByNameConfig.deduct_deep_think as number;
      // ★ 0 = 不限制，非用户主动切换模型时不覆盖（尊重智能体"不设上限"的意图）
      if ((shouldForceOverride || llmModelByNameConfig.max_context_rounds != null) && (shouldForceOverride || agentMaxContextRounds !== 0)) agentMaxContextRounds = llmModelByNameConfig.max_context_rounds as number;
      if ((shouldForceOverride || llmModelByNameConfig.max_context_tokens != null) && (shouldForceOverride || agentMaxContextTokens !== 0)) agentMaxContextTokens = llmModelByNameConfig.max_context_tokens as number;
      // 仅当模型行配置了正数回复上限时才收窄预算；0/空 = 跟随请求预算，防止 4096 兜底造成长输出截断
      if ((llmModelByNameConfig.max_reply_tokens as number) > 0) agentMaxReplyTokens = llmModelByNameConfig.max_reply_tokens as number;
      if (shouldForceOverride || (llmModelByNameConfig.timeout != null && (llmModelByNameConfig.timeout as number) > 0)) agentTimeout = clampConfiguredRuntimeTimeout(llmModelByNameConfig.timeout, agentTimeout);
      if (!isWebSearchOverridden && (shouldForceOverride || llmModelByNameConfig.enable_web_search != null)) agentEnableWebSearch = llmModelByNameConfig.enable_web_search as boolean;
      if (shouldForceOverride || llmModelByNameConfig.temperature != null) agentTemperature = llmModelByNameConfig.temperature as number;
      if (shouldForceOverride || llmModelByNameConfig.response_format != null) agentResponseFormat = llmModelByNameConfig.response_format as string;
      if (shouldForceOverride || llmModelByNameConfig.frequency_limit != null) modelFrequencyLimit = llmModelByNameConfig.frequency_limit as number;
      // 用户切换模型时，使用新模型的代理地址和API密钥
      if (model_overridden) {
        if (llmModelByNameConfig.api_endpoint) agentProxyUrl = llmModelByNameConfig.api_endpoint as string;
        else if (llmModelByNameConfig.proxy_url) agentProxyUrl = llmModelByNameConfig.proxy_url as string;
        if (llmModelByNameConfig.api_key) effectiveApiKey = llmModelByNameConfig.api_key as string;
      }
    }
    // 用户切换模型但新模型在 llm_models 中无记录时，仍使用 agent 级参数（不含旧 modelPresetConfig）
    if (!modelPresetConfig && !llmModelByNameConfig) {
      if (agentFrequencyLimit != null) modelFrequencyLimit = agentFrequencyLimit;
    }
    // 用户切换模型但新模型在 llm_models 中无记录：重置代理地址为全局默认值，避免使用旧智能体代理
    if (model_overridden && !llmModelByNameConfig) {
      agentProxyUrl = LLM_API_BASE;
      effectiveApiKey = LLM_API_KEY;
    }
    // 用户切换模型但新模型在 llm_models 中无记录：重置思考模式为0（安全默认值），但尊重用户手动覆盖
    if (!isDeepThinkingOverridden && model_overridden && !llmModelByNameConfig) {
      agentDeepThinkingType = 0;
      agentDeductDeepThink = 1;
    }

    // Resolve every possible selected-model source before quoting or calling upstream.
    const [_modelIdData, _sameModelLookupData] = await Promise.all([
      modelIdFetchPromise || null,
      sameModelLookupPromise || null,
    ]);
    const modelIdData = _modelIdData as Record<string, unknown> | null;

    // 处理同模型配置补查结果；这里只补齐端点与密钥，不会改成其他模型。
    if (_sameModelLookupData && !llmModelByNameConfig) {
      llmModelByNameConfig = _sameModelLookupData;
      if (_sameModelLookupData.api_endpoint) agentProxyUrl = _sameModelLookupData.api_endpoint as string;
      else if (_sameModelLookupData.proxy_url) agentProxyUrl = _sameModelLookupData.proxy_url as string;
      if (_sameModelLookupData.api_key) effectiveApiKey = _sameModelLookupData.api_key as string;
    }
    
    // 处理 model_id 预设结果（缓存未命中时的异步查询结果）
    // 注意：当用户主动切换模型（model_overridden=true）时，不再使用原 model_id 预设的运行时参数
    // 因为新模型的配置已通过 llmModelByNameConfig 在上方覆盖
    if (modelIdData && !modelPresetConfig && !model_overridden) {
      modelPresetConfig = modelIdData;
      if (modelIdData.api_key) agentApiKey = modelIdData.api_key as string;
      if (modelIdData.api_endpoint) agentProxyUrl = modelIdData.api_endpoint as string;
      else if (modelIdData.proxy_url) agentProxyUrl = modelIdData.proxy_url as string;
      // 修复竞态条件：缓存未命中时 modelPresetConfig 在上方覆盖逻辑执行时仍为 null，
      // 导致预设运行时参数（max_reply_tokens、deep_thinking_type 等）未被覆盖
      if (!isDeepThinkingOverridden && modelIdData.deep_thinking_type != null) agentDeepThinkingType = modelIdData.deep_thinking_type as number;
      if (modelIdData.deduct_deep_think != null) agentDeductDeepThink = modelIdData.deduct_deep_think as number;
      // ★ 0 = 不限制，模型预设不覆盖
      if (modelIdData.max_context_rounds != null && agentMaxContextRounds !== 0) agentMaxContextRounds = modelIdData.max_context_rounds as number;
      if (modelIdData.max_context_tokens != null && agentMaxContextTokens !== 0) agentMaxContextTokens = modelIdData.max_context_tokens as number;
      if (!hasAgentMaxReplyOverride && (modelIdData.max_reply_tokens as number) > 0) agentMaxReplyTokens = modelIdData.max_reply_tokens as number;
      if (modelIdData.timeout != null && (modelIdData.timeout as number) > 0) agentTimeout = clampConfiguredRuntimeTimeout(modelIdData.timeout, agentTimeout);
      if (!isWebSearchOverridden && modelIdData.enable_web_search != null) agentEnableWebSearch = modelIdData.enable_web_search as boolean;
      if (!hasAgentTemperatureOverride && modelIdData.temperature != null) agentTemperature = modelIdData.temperature as number;
      if (modelIdData.response_format != null) agentResponseFormat = modelIdData.response_format as string;
      if (modelIdData.frequency_limit != null) modelFrequencyLimit = modelIdData.frequency_limit as number;
    }

    // Resolve these values only after the asynchronous model_id lookup has
    // completed. Computing them earlier made a cold process use stale legacy
    // agent credentials until the in-memory cache happened to be warm.
    if (
      !publicModelId
      && !modelPresetConfig
      && !llmModelByNameConfig
      && !modelIdData
      && !requestedModelOverridden
      && (agentId === FREE_CHAT_AGENT_ID || agentId === MANGA_WORKBENCH_AGENT_ID)
    ) {
      const cacheKey = agentId === FREE_CHAT_AGENT_ID
        ? `default:free-chat:${FREE_CHAT_DEFAULT_MODEL_KEY}`
        : "default:published-text";
      const cached = llmModelCache.get(cacheKey);
      let defaultTextModelRow = cached && cached.expiry > Date.now()
        ? cached.data
        : null;
      if (!defaultTextModelRow) {
        let defaultTextModelsQuery = client.from("llm_models")
          .select("*")
          .eq("is_active", true)
          .neq("is_hidden", true)
          .neq("user_access", "hidden")
          .order("sort_order", { ascending: true });
        if (agentId === FREE_CHAT_AGENT_ID) {
          defaultTextModelsQuery = defaultTextModelsQuery.eq("model_name", FREE_CHAT_DEFAULT_MODEL_KEY);
        }
        const defaultTextModels = await defaultTextModelsQuery.limit(agentId === FREE_CHAT_AGENT_ID ? 8 : 24);
        const publishedRows = ((defaultTextModels.data || []) as Record<string, unknown>[])
          .filter(isPublishedTextBillingModel);
        defaultTextModelRow = agentId === FREE_CHAT_AGENT_ID
          ? selectFreeChatDefaultModel(publishedRows)
          : publishedRows[0] || null;
        llmModelCache.set(cacheKey, {
          data: defaultTextModelRow,
          expiry: Date.now() + LLM_MODEL_CACHE_TTL,
        });
      }
      if (agentId === FREE_CHAT_AGENT_ID && !defaultTextModelRow) {
        return new Response(
          JSON.stringify({
            error: "自由对话默认模型暂不可用，本次未调用模型",
            code: "FREE_CHAT_DEFAULT_MODEL_UNAVAILABLE",
            retryable: false,
          }),
          { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
        );
      }
      if (defaultTextModelRow && isPublishedTextBillingModel(defaultTextModelRow)) {
        llmModelByNameConfig = defaultTextModelRow;
        const defaultInternalId = String(defaultTextModelRow.id || "").trim();
        publicModelId = toPublicModelId("chat", defaultInternalId);
        model = typeof defaultTextModelRow.model_name === "string" ? defaultTextModelRow.model_name : model;
        if (defaultTextModelRow.api_endpoint) agentProxyUrl = defaultTextModelRow.api_endpoint as string;
        else if (defaultTextModelRow.proxy_url) agentProxyUrl = defaultTextModelRow.proxy_url as string;
        if (defaultTextModelRow.api_key) effectiveApiKey = defaultTextModelRow.api_key as string;
        console.log(`[LLM] Default public text model selected for ${agentId}: ${defaultInternalId}`);
      }
    }

    const configuredApiKey = effectiveApiKey || agentApiKey || LLM_API_KEY;
    let useApiKey = "";
    try {
      useApiKey = resolveProviderSecret(configuredApiKey).trim();
    } catch {
      console.error(`[LLM] Provider credential unavailable for model=${model || agentModel || "unknown"}`);
    }
    if (!useApiKey) {
      return new Response(
        JSON.stringify({
          error: "当前模型的服务端凭据未就绪，本次未调用模型",
          code: "MODEL_RUNTIME_CREDENTIAL_UNAVAILABLE",
          retryable: false,
        }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    const useModel = model_overridden
      ? (model || agentModel || LLM_DEFAULT_MODEL)
      : ((modelPresetConfig?.model_name as string) || model || agentModel || LLM_DEFAULT_MODEL);

    // Free chat retains its reasoning contract for the default and public
    // selections. Browser flags and stale conversation data cannot downgrade it.
    if (agentId === FREE_CHAT_AGENT_ID) {
      agentDeepThinkingType = FREE_CHAT_DEEP_THINKING_TYPE;
    }

    let anthropic_thinking_profile: import("@/lib/llm-proxy/types").AnthropicThinkingProfile | undefined;
    let trustedTextOnly: boolean | undefined;
    if (agentRow?.model_id && !model_overridden && !isVirtualAgent) {
      const linkedRow = modelPresetConfig || modelIdData;
      if (!linkedRow || String(linkedRow.id) !== String(agentRow.model_id)) throw new LlmQuotePreparationError("LLM_LINKED_MODEL_UNAVAILABLE");
      ({ agentDeepThinkingType, agentDeductDeepThink, agentMaxContextRounds, agentMaxContextTokens,
        agentMaxReplyTokens, agentTimeout, agentEnableWebSearch, agentTemperature, agentResponseFormat, anthropic_thinking_profile, trustedTextOnly } = resolveLinkedModelRuntime(body,agentRow,linkedRow));
    }
    // Apply the saved agent capability after every model selection path,
    // including explicit overrides which bypass resolveLinkedModelRuntime.
    trustedTextOnly = isStoryboardTextOnlyAgent(agentId, agentRow);
    if (trustedTextOnly) {
      agentEnableWebSearch = false;
      if (agentDeepThinkingType === 1) agentDeepThinkingType = 0;
    }

    const lastUserInput = [...messages]
      .reverse()
      .find((entry: { role?: string }) => entry.role === "user");
    const semanticWebSearchRequested = shouldAutoEnableRuntimeWebSearch(messageText(lastUserInput?.content), anthropic_thinking_profile, trustedTextOnly || Boolean(authorizedCoverWorkflowPrompt));
    if (semanticWebSearchRequested) {
      agentEnableWebSearch = true;
    }
    if (authorizedCoverWorkflowPrompt) {
      // The authorized analysis profile has no search/tools or extra thinking
      // phase. Ordinary chat and persisted agents retain their own settings.
      agentEnableWebSearch = false;
      agentDeepThinkingType = 0;
      agentResponseFormat = COVER_ANALYSIS_RUNTIME_FIELDS.response_format;
      agentTemperature = COVER_ANALYSIS_RUNTIME_FIELDS.temperature;
      agentMaxReplyTokens = Math.min(Number(agentMaxReplyTokens) || COVER_ANALYSIS_RUNTIME_FIELDS.max_reply_tokens, COVER_ANALYSIS_RUNTIME_FIELDS.max_reply_tokens);
      agentTimeout = COVER_ANALYSIS_RUNTIME_FIELDS.timeout;
    }

    let billingModelRow = (model_overridden
      ? (llmModelRow || llmModelByNameConfig)
      : (modelPresetConfig || llmModelRow || llmModelByNameConfig || modelIdData)) as Record<string, unknown> | null;
    if (trustedTextOnly && (!agentRow?.model_id || String(billingModelRow?.id || "") !== String(agentRow.model_id))) {
      return new Response(JSON.stringify({ error: "本次选择与故事导演当前配置的对话模型不一致，请刷新后重试。", code: "STORY_DIRECTOR_BOUND_MODEL_REQUIRED", retryable: false }),
        { status: 422, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (trustedTextOnly && (!billingModelRow || !isTextModelEligible(billingModelRow)
      || Boolean(billingModelRow.model_type && !["text", "chat", "llm"].includes(String(billingModelRow.model_type))))) {
      return new Response(JSON.stringify({ error: "故事导演当前配置的模型不支持文字对话，本次未调用模型。", code: "STORY_DIRECTOR_TEXT_MODEL_REQUIRED", retryable: false }),
        { status: 422, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    try {
      billingModelRow = await currentTextModelGenerationAdmission(billingModelRow, id =>
        client.from("llm_models").select("id,is_active,is_hidden,user_access").eq("id", id).maybeSingle());
    } catch (error) {
      if (!(error instanceof TextModelGenerationAdmissionError)) throw error;
      console.warn("[LLM] text-model generation admission blocked", {
        code: error.code,
        requestedModel: model || null,
        requestedModelId: requestedModelId || null,
        modelOverridden: model_overridden,
        selectedModelId: billingModelRow?.id ? String(billingModelRow.id) : null,
        selectedModelName: billingModelRow?.model_name ? String(billingModelRow.model_name) : null,
        selectedUserAccess: billingModelRow?.user_access ? String(billingModelRow.user_access) : null,
        selectedActive: billingModelRow?.is_active === true,
      });
      return new Response(JSON.stringify({ error: error.message, code: error.code, retryable: false }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    let llmProviderBinding;
    try {
      llmProviderBinding = resolveLlmProviderBinding(billingModelRow || {});
    } catch (error) {
      if (!(error instanceof LlmProviderBindingError)) throw error;
      return new Response(
        JSON.stringify({
          error: "当前模型没有绑定明确的渠道和接口协议，本次未调用模型",
          code: error.code,
          retryable: false,
        }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    if (shouldRejectOrdinaryUnpublishedChatModel({
      isAdmin: userRole === "admin",
      modelRow: billingModelRow,
    })) {
      return new Response(
        JSON.stringify({
          error: "当前智能体绑定的模型未发布或计费未就绪，已阻止上游调用",
          code: "MODEL_NOT_PUBLISHED",
          retryable: false,
        }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    const billingInternalModelId = String(billingModelRow?.id || "").trim();
    const effectivePublicModelId = publicModelId || (billingInternalModelId
      ? toPublicModelId("chat", billingInternalModelId)
      : "");
    agentMaxReplyTokens = resolveChatReplyLimit(agentRow?.max_reply_tokens, agentMaxReplyTokens);
    const selectedModelBillingSnapshot = await getSelectedModelBillingSnapshot(
      effectivePublicModelId,
      billingModelRow,
    );
    if (!selectedModelBillingSnapshot) {
      return new Response(
        JSON.stringify({
          error: "当前模型的 Token 计费配置未就绪，已阻止上游调用",
          code: "MODEL_TOKEN_PRICING_NOT_READY",
          retryable: false,
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }
    if (authorizedCoverWorkflow && !coverAnalysisBillingMatches(authorizedCoverWorkflow, selectedModelBillingSnapshot.priceSnapshot)) {
      return new Response(JSON.stringify({
        error: "拆解计价已更新，请重新准备并确认费用；本次未调用模型或扣费",
        code: "COVER_PREPARATION_STALE",
        retryable: false,
        retry_safe: true,
      }), { status: 409, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-LLM-Retry-Safe": "true" } });
    }
    publicModelId = selectedModelBillingSnapshot.publicModelId;
    if (userRole !== "admin") {
      await recoverLlmCreditReservations(verifiedUserId!);
      const availableBalance = await client.from("users").select("credits, credits_reserved").eq("id", verifiedUserId!).single();
      const user = availableBalance.error ? null : availableBalance.data;
      const creditsCheck = await checkCreditsBalance(
        user ? Number(user.credits) - Number(user.credits_reserved) : undefined,
        false,
        isVirtualAgent ? undefined : (agentId || undefined),
        selectedModelBillingSnapshot.config,
      );
      if (creditsCheck) return creditsCheck;
    }

    console.log(`[LLM] Model selection: model_overridden=${!!model_overridden}, requestModel=${model}, agentModel=${agentModel || "none"}, presetModelName=${modelPresetConfig?.model_name || "none"}, useModel=${useModel}, agentId=${agentId || "none"}`);
    
    const boundedMetadata = (value: unknown, maximumLength: number): string | null =>
      typeof value === "string" && value.trim() && Array.from(value).length <= maximumLength
        ? value
        : null;
    const cardId = agentRow?.source === "llm" && !authorizedCoverWorkflow
      && !mangaSkillOrchestration && !isCanvasInternalWorkflow
      ? boundedMetadata(agentRow.id, 128)
      : null;
    const revision = Number(agentRow?.config_revision);
    const dispatchProvenance: LlmDispatchProvenance = {
      cardId,
      cardName: cardId ? boundedMetadata(agentRow?.name, 128) : null,
      cardRevision: cardId && Number.isSafeInteger(revision) && revision > 0 ? revision : null,
      promptSha256: null,
      modelPublicId: toPublicModelId("chat", selectedModelBillingSnapshot.internalModelId),
      modelName: boundedMetadata(useModel, 200),
    };
    let composed;
    try {
      if (authorizedCoverWorkflow) {
        composed = prepareCoverAnalysisMessages(authorizedCoverWorkflow, { maxContextTokens: Number(agentMaxContextTokens), maxReplyTokens: Number(agentMaxReplyTokens) });
        agentMaxReplyTokens = composed.agentMaxReplyTokens;
      } else composed = await composeLlmRequestMessages({
      agentId, agentName, agentRow, mangaSkillOrchestration, isCanvasInternalWorkflow, verifiedUserId,
      body, globalPrefix, messages:creatorTurn?.history ?? messages, useModel, agentDeepThinkingType, agentDeductDeepThink,
      agentMaxContextRounds, agentMaxContextTokens, agentMaxReplyTokens, agentTimeout,
      agentEnableWebSearch, agentTemperature, agentResponseFormat, beginPreparationStage, logger: console,
      loadProfileContext: async () => {
        const profile=await buildBusinessIpConsultationProfileContext({ client, userId: verifiedUserId, agentId, conversationId });
        return [profile,creatorTurn?.advice].filter(Boolean).join("\n\n");
      },
      loadSkills: async () => (await import("@/lib/skill-registry")).injectSkillsForAgent(agentId),
      onBasePrompt: (prompt: string, revision: unknown) => {
        const identity = agentPromptAuditIdentity(prompt, revision);
        if (cardId && prompt.trim()) dispatchProvenance.promptSha256 = identity.promptDigest;
        console.info("[LLM_PROMPT_AUTHORITY]", JSON.stringify({
          requestId: performanceTrace!.correlation.request_id,
          traceId: performanceTrace!.correlation.trace_id,
          agentId: performanceTrace!.correlation.agent_id,
          ...identity,
        }));
      },
    });
    } catch (error) {
      if (error instanceof CoverAnalysisAuthorityError) return new Response(JSON.stringify({ error: error.message, code: error.code, retryable: false, retry_safe: true }), {
        status: error.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-LLM-Retry-Safe": "true" },
      });
      if (!(error instanceof AgentPromptUnavailableError)) throw error;
      return new Response(JSON.stringify({error:error.message,code:error.code,retryable:true}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
    }
    const { effectiveSystemPrompt, skillInjection, finalMessages } = composed;
    agentDeepThinkingType = composed.agentDeepThinkingType;
    agentMaxContextRounds = composed.agentMaxContextRounds;
    agentMaxContextTokens = composed.agentMaxContextTokens;

    // ── 多智能体协作上下文隔离 ──
    // 2026-08-03：先关闭自动协作提示，避免普通写文案对话被“协同”逻辑误导。
    // 后续如果重新设计协同，应改成后台显式开关，而不是根据历史消息自动触发。
    const enableAgentCollaborationPrompt = false;
    if (enableAgentCollaborationPrompt && finalMessages.length > 2 && agentRow?.name) {
      const currentAgentId = agentId || body.agent_id;
      let hasCollabMessages = false; // 是否存在其他智能体的回复

      for (let i = 0; i < finalMessages.length; i++) {
        const msg = finalMessages[i];
        if (msg.role !== "assistant") continue;

        const msgName = ('name' in msg ? (msg as {name?: string}).name : undefined) as string | undefined;

        if (msgName && currentAgentId && msgName !== currentAgentId) {
          // 来自其他智能体的回复
          hasCollabMessages = true;
          const content = typeof msg.content === 'string' ? msg.content : '';

          // 前端已标注的（包含 [来自「] 前缀）→ 保留原样
          if (content.startsWith('[来自「')) continue;

          // 旧格式：name=UUID → 兜底标注
          // 尝试从name解析智能体名（如果name是可读名称就直接用，否则用"其他智能体"）
          const agentLabel = (msgName.length < 40 && !msgName.includes('-')) ? msgName : '其他智能体';
          finalMessages[i] = {
            role: "assistant",
            content: `[来自「${agentLabel}」的回复]\n${content}`,
          };
        }
      }

      // 追加协作提示到system prompt
      if (hasCollabMessages) {
        const collabNotice = `\n\n【多智能体协作提示】本对话中有其他智能体的参与。其他智能体的回复会以[来自「名称」的回复]格式标注。请参考其意见和结论来完成用户的要求。你现在是「${agentRow.name}」，请以你的角色来回复。`;
        if (finalMessages[0]?.role === "system" && typeof finalMessages[0].content === "string") {
          finalMessages[0].content += collabNotice;
        }
      }
    }
    // ── 数据库 durable exactly-once 门禁 ──
    // 原子 claim + fencing lease 协调所有实例。已成功结果直接回放；正在
    // 执行或终态不明的请求 fail closed；只有明确 failed 才可开启新 attempt。
    try {
      const claim = await llmRequestAttemptStore.claim({
        userId: verifiedUserId,
        clientRequestId,
        payloadFingerprint: fingerprintLlmRequest(requestFingerprintPayload),
        leaseOwner: createLlmAttemptLeaseOwner(),
        leaseSeconds: resolveLlmRequestLeaseSeconds(agentRow),
        conversationId: typeof conversationId === "string" ? conversationId : undefined,
      });
      if (claim.action !== "execute") return responseForLlmAttemptClaim(claim);
      activeLlmAttempt = claim.execution;
      performanceTrace.enrichIdentity({ taskId: activeLlmAttempt.record.recordId });
      performanceTrace.checkpoint("database.read");

      // Only a newly claimed logical request consumes the model-frequency budget.
      // Authentication identity is authoritative; body.userId is untrusted input.
      if (modelFrequencyLimit > 0 && userRole !== "admin") {
        const rateKey = `llm_freq_${verifiedUserId}_${useModel || "default"}`;
        const now = Date.now();
        let rateInfo = frequencyLimitStore.get(rateKey);
        if (!rateInfo || now - rateInfo.windowStart > 3_600_000) {
          rateInfo = { count: 0, windowStart: now };
        }
        rateInfo.count += 1;
        frequencyLimitStore.set(rateKey, rateInfo);
        if (rateInfo.count > modelFrequencyLimit) throw new LlmModelFrequencyLimitError(modelFrequencyLimit);
      }
    } catch (error) {
      if (error instanceof LlmModelFrequencyLimitError) throw error;
      if (error instanceof LlmRequestIdempotencyError) {
        return new Response(
          JSON.stringify({ error: error.message, code: error.code, retryable: false }),
          { status: error.status, headers: { "Content-Type": "application/json" } },
        );
      }
      console.error("[LLM] Durable idempotency claim failed; upstream submission blocked");
      return new Response(
        JSON.stringify({
          error: "无法确认对话请求是否已提交。为避免重复扣费，本次未调用模型。",
          code: "LLM_IDEMPOTENCY_STORE_UNAVAILABLE",
          retryable: false,
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    if (nativeInvocation && (stream !== true || agentEnableWebSearch || agentDeepThinkingType === 1 || skillInjection)) throw new NativeAiAdmissionError("NATIVE_AI_TEXT_UNBOUNDED", "本次原生任务尚未开放联网、工具、多阶段或非流式调用");
    if (preparedQuote && (agentEnableWebSearch || agentDeepThinkingType === 1 || skillInjection)) throw new LlmQuotePreparationError("LLM_QUOTE_CAPABILITY_DRIFT");

    // ── 前置搜索注入：联网搜索开启时，为不支持原生 web_search 的模型注入搜索结果 ──
    const selectedModelName = useModel || model || "";
    const webSearchTransport = resolveWebSearchTransport(selectedModelName, {
      apiKey: process.env.COZE_WORKLOAD_IDENTITY_API_KEY,
      baseUrl: process.env.COZE_INTEGRATION_BASE_URL,
    });
    const modelSupportsNativeSearch = webSearchTransport === "native";
    let searchInjectedMessages = finalMessages;

    if (agentEnableWebSearch && webSearchTransport === "unavailable") {
      throw new Error("WEB_SEARCH_REQUIRED_FAILED:SEARCH_PROVIDER_NOT_CONFIGURED");
    }

    if (agentEnableWebSearch && webSearchTransport === "presearch" && finalMessages.length > 0) {
      const finishSearchStage = beginPreparationStage("presearch");
      let searchStageOutcome: "success" | "error" = "success";
      try {
        // 提取用户最后一条消息作为搜索查询
        const lastUserMsg = [...finalMessages].reverse().find(m => m.role === "user");
        const searchQuery = typeof lastUserMsg?.content === "string"
          ? lastUserMsg.content.slice(0, 200)
          : "";

        if (searchQuery) {
          console.log(`[WEB-SEARCH] 执行前置搜索: queryChars=${searchQuery.length}`);
          const __searchStart = Date.now();

          const searchConfig = new SearchConfig({
            apiKey: process.env.COZE_WORKLOAD_IDENTITY_API_KEY,
            baseUrl: process.env.COZE_INTEGRATION_BASE_URL,
            retryTimes: 0,
            retryDelay: 0,
            timeout: WEB_SEARCH_TIMEOUT_MS,
          });
          const searchClient = new SearchClient(searchConfig);
          const searchResponse = await Promise.race([
            searchClient.webSearch(searchQuery, 5, true),
            new Promise<never>((_, reject) => {
              setTimeout(() => reject(new Error(`WEB_SEARCH_TIMEOUT_${WEB_SEARCH_TIMEOUT_MS}ms`)), WEB_SEARCH_TIMEOUT_MS);
            }),
          ]);

          const searchTime = Date.now() - __searchStart;
          console.log(`[WEB-SEARCH] 搜索完成，耗时 ${searchTime}ms，结果数: ${searchResponse.web_items?.length || 0}`);

          if (searchResponse.web_items && searchResponse.web_items.length > 0) {
            // 格式化搜索结果
            const searchResults = searchResponse.web_items
              .slice(0, 5)
              .map((item, i) => `${i + 1}. 【${item.title}】${item.snippet || ""}${item.url ? ` (来源: ${item.url})` : ""}`)
              .join("\n");

            const aiSummary = searchResponse.summary ? `\n\nAI 摘要：${searchResponse.summary}` : "";

            const searchContextMessage = `[联网搜索参考信息]\n以下是关于用户问题的网络搜索结果，请参考这些信息回答，但不要直接复制：\n\n${searchResults}${aiSummary}\n\n请基于以上搜索结果和你的知识，给出准确、全面的回答。`;

            // 注入到最后一条 user 消息之前（作为 assistant 参考信息）
            // 或追加到 system prompt
            searchInjectedMessages = finalMessages.map((msg, idx) => {
              if (idx === 0 && msg.role === "system") {
                return {
                  ...msg,
                  content: msg.content + "\n\n" + searchContextMessage,
                };
              }
              return msg;
            });

            // 如果没有 system 消息，在开头插入
            if (searchInjectedMessages[0]?.role !== "system") {
              searchInjectedMessages = [
                { role: "system", content: searchContextMessage },
                ...searchInjectedMessages,
              ];
            }
          } else {
            throw new Error("WEB_SEARCH_REQUIRED_FAILED:EMPTY_RESULTS");
          }
        } else {
          throw new Error("WEB_SEARCH_REQUIRED_FAILED:EMPTY_QUERY");
        }
      } catch (searchError) {
        searchStageOutcome = "error";
        const detail = searchError instanceof Error ? searchError.message : String(searchError);
        console.error("[WEB-SEARCH] 前置搜索失败，已阻止模型调用:", detail);
        if (detail.startsWith("WEB_SEARCH_REQUIRED_FAILED:")) throw searchError;
        throw new Error(`WEB_SEARCH_REQUIRED_FAILED:${detail}`);
      } finally {
        finishSearchStage(searchStageOutcome);
      }
    } else if (agentEnableWebSearch && modelSupportsNativeSearch) {
      console.log(`[WEB-SEARCH] 模型 ${useModel || model} 支持原生联网搜索，使用 tools 注入`);
    }


    // ── 决定 API Base URL ──
    const apiBase = agentProxyUrl || LLM_API_BASE;

    // ═══════════════════════════════════════════════════════════
    // ── 使用独立 LLM Proxy 模块发起请求 ──
    // ═══════════════════════════════════════════════════════════
    // 智谱AI使用独立的代理模块（支持 /v4/chat/completions 路径）
    const isZhipuAI = apiBase.includes("bigmodel.cn");

    const __t3 = Date.now();
    console.log(`[PERF] 后端预处理总耗时(→开始调用LLM Proxy): ${__t3 - __t0}ms`);

    // ── 用户消息保存状态（对象引用，跨函数共享）──
    const userMessageSaved = { value: false };

    // Commit the provider-start marker immediately before each LLM handler is
    // allowed to run. Pre-provider preparation failures therefore remain safe
    // to retry, while every ambiguous post-dispatch terminal fails closed.
    const markLlmProviderStarted = async () => {
      if (!activeLlmAttempt) throw new Error("LLM_ATTEMPT_NOT_CLAIMED");
      if (!llmProviderCallStarted) {
        activeLlmAttempt = await llmRequestAttemptStore.markProviderCallStarted(activeLlmAttempt, dispatchProvenance);
        llmProviderCallStarted = true;
      }
      return activeLlmAttempt;
    };

    const acquireLlmProviderAdmission = async () => {
      if (providerAdmissionLease) return;
      let channel = apiBase || "unknown";
      try { channel = new URL(apiBase).origin; } catch { /* The binding validator owns URL errors. */ }
      providerAdmissionLease = await acquireProviderAdmission({
        provider: llmProviderBinding.provider,
        memberId: verifiedUserId,
        signal: request.signal,
        waitMs: 25000,
        channel,
        model: useModel || LLM_DEFAULT_MODEL,
      });
    };
    const handoffLlmProviderAdmission = async (response: Response) => {
      const lease = providerAdmissionLease;
      providerAdmissionLease = null;
      if (!lease) return response;
      try {
        return await holdProviderAdmissionUntilResponseEnds(response, lease);
      } catch (error) {
        await lease.release().catch(() => undefined);
        throw error;
      }
    };

    // ── 深度思考：全局思考模式（type=1）= 推理模型先思考，再交给对话模型回答 ──
    if (agentDeepThinkingType === 1) {
      const thinkCtx: DeepThinkingContext = {
        verifiedUserId: verifiedUserId!, userRole: userRole || "user", agentId, agentName, conversationId,
        useModel: useModel || LLM_DEFAULT_MODEL, useApiKey: useApiKey || LLM_API_KEY, apiBase: apiBase || LLM_API_BASE, isZhipuAI, agentTimeout, agentMaxReplyTokens,
        llmProviderBinding,
        agentDeductDeepThink, agentDeepThinkingType, agentEnableWebSearch, modelSupportsNativeSearch,
        clientRequestId,
        selectedModelBillingSnapshot,
        searchInjectedMessages, messages: searchInjectedMessages,
        userMessageSaved,
      };
      await acquireLlmProviderAdmission();
      await markLlmProviderStarted();
      const thinkResult = await handleDeepThinkingType1(thinkCtx);
      if (thinkResult) {
        const completedThinkResponse = await completeLlmAttemptResponse(llmRequestAttemptStore, activeLlmAttempt, thinkResult, agentRow);
        return await handoffLlmProviderAdmission(observeLlmPerformanceResponse(completedThinkResponse, performanceTrace));
      }
      // 非 type=1 才会返回 null；初始化失败会返回明确错误，禁止自动付费降级。
    }

    // ═══════════════════════════════════════════════════════════
    // ── 普通流式/非流式调用（通过独立 LLM Proxy 模块） ──
    // ═══════════════════════════════════════════════════════════
    // 为非智谱AI模型创建 proxy 实例（智谱AI使用独立的 zhipuChatStream/zhipuChat）
    const proxy = isZhipuAI ? null : getLLMProxy({
      apiBase,
      apiKey: useApiKey,
      defaultModel: useModel,
      timeout: Math.min(agentTimeout, 300),
      ...llmProxyBindingConfig(llmProviderBinding),
      longDirectorOpening: stream === true && shouldExtendHighEnergyStreamWait(agentRow, messages),
      retryCount: 0,
    });
    
    // 支持 web_search tools 的模型使用原生联网，不支持的前置搜索已注入
    const effectiveEnableWebSearch = agentEnableWebSearch && modelSupportsNativeSearch;

    // The configured reply limit also bounds native reasoning plus output.
    const effectiveMaxTokens = agentMaxReplyTokens;

    const runtimeParameters = { agentDeepThinkingType, agentDeductDeepThink, agentMaxContextRounds, agentMaxContextTokens,
      agentMaxReplyTokens: effectiveMaxTokens, agentTimeout, agentEnableWebSearch, agentTemperature, agentResponseFormat, trustedTextOnly,
      ...(anthropic_thinking_profile ? { anthropic_thinking_profile } : {}) };
    const builtChatRequest = buildLlmChatRequest(useModel, searchInjectedMessages, runtimeParameters, stream,
      [...(effectiveEnableWebSearch ? [{ type: "web_search", web_search: {} }] : []), ...(skillInjection?.tools || [])]);
    if (preparedQuote) {
      // Do not execute stale/cached/fallback preparation. A read or configuration drift is a refusal, never an automatic refresh.
      if (JSON.stringify(builtChatRequest) !== JSON.stringify(preparedQuote.chatRequest)
        || JSON.stringify(selectedModelBillingSnapshot.priceSnapshot) !== JSON.stringify(preparedQuote.billing.priceSnapshot)) throw new LlmQuotePreparationError("LLM_QUOTE_EXECUTION_DRIFT");
    }
    const chatRequest: ChatRequest = preparedQuote?.chatRequest || builtChatRequest;

    const streamQuote = quoteLlmStreamReservation(chatRequest, selectedModelBillingSnapshot.config,
      agentDeepThinkingType === 2 ? agentDeductDeepThink : 1);

    if (preparedQuote && (!streamQuote || streamQuote.amount !== preparedQuote.reservation.amount)) throw new LlmQuotePreparationError("LLM_QUOTE_RESERVATION_DRIFT");


    // ── 重新生成 / 改写：按稳定消息 ID 截断旧分支，再决定是否落新用户消息 ──
    // A branch anchor selects request context, never authorizes deletion.
    // Verify its owner/conversation before invoking the provider, and append
    // the new attempt so admission, generation or persistence failures cannot
    // destroy a previously delivered reply.
    if (typeof nativeInvocation !== "undefined" && nativeInvocation && !streamQuote) throw new NativeAiAdmissionError("NATIVE_AI_TEXT_UNBOUNDED", "本次原生文字调用没有可确认的预留上限");
    if (truncateFromMessageId) {
      if (!conversationId || !verifiedUserId) {
        throw new LlmTruncateContractError(
          "LLM_TRUNCATE_TARGET_NOT_FOUND",
          "截断目标消息不存在或无权限",
          404,
        );
      }
      const targetResult = await client
        .from("conversation_messages")
        .select("id, conversation_id, user_id, created_at")
        .eq("id", truncateFromMessageId)
        .eq("conversation_id", conversationId)
        .eq("user_id", verifiedUserId)
        .maybeSingle();
      if (targetResult.error) {
        console.error("[LLM] Truncate target lookup failed:", targetResult.error);
        throw new LlmTruncateContractError(
          "LLM_TRUNCATE_TARGET_UNAVAILABLE",
          "截断目标消息暂时无法确认，本次未调用模型",
          503,
        );
      }
      const target = targetResult.data as { id?: unknown; conversation_id?: unknown; user_id?: unknown; created_at?: unknown } | null;
      if (!target
        || String(target.id || "") !== truncateFromMessageId
        || String(target.conversation_id || "") !== String(conversationId)
        || String(target.user_id || "") !== String(verifiedUserId)
        || typeof target.created_at !== "string"
        || !target.created_at) {
        throw new LlmTruncateContractError(
          "LLM_TRUNCATE_TARGET_NOT_FOUND",
          "截断目标消息不存在或无权限",
          404,
        );
      }
    }

    // ── 提前保存用户消息 + 创建会话记录（流开始前，fire-and-forget） ──
    // 对标 AIWeb：用户消息立即持久化，不等流结束
    // 这样即使流中断，用户消息也不会丢失
    // userMessageSaved 已在上方声明（对象引用，跨函数共享）
    if (conversationId && verifiedUserId && persistUserMessage) {
      const lastUserMsg = [...messages].reverse().find((m: { role: string }) => m.role === "user");
      if (lastUserMsg) {
        const saveClient = getSupabaseClient();
        const now = new Date().toISOString();
        const userContent = typeof lastUserMsg.content === "string" ? lastUserMsg.content : JSON.stringify(lastUserMsg.content);
        // 同时创建会话记录 + 保存用户消息（并行执行）
        Promise.all([
          saveClient.from("conversations").update({
            agent_id: agentId || "llm",
            title: userContent.slice(0, 50),
            source: "llm", updated_at: now,
          }).eq("id", conversationId).eq("user_id", verifiedUserId),
          saveClient.from("conversation_messages").insert({
            id: crypto.randomUUID(), conversation_id: conversationId, user_id: verifiedUserId,
            agent_id: agentId || "llm", role: "user",
            content: userContent,
            created_at: now,
          }),
        ]).then(([conversationResult, messageResult]) => {
          if (conversationResult.error || messageResult.error) {
            throw conversationResult.error || messageResult.error;
          }
          userMessageSaved.value = true;
        })
          .catch((err) => { console.warn("[LLM] Early save user message failed:", err); });
      }
    }

    if (stream) {
      // ── 技能调度路径：有技能时走 skill-chat-handler（独立模块，Function Calling 循环） ──
      if (skillInjection && proxy) {
        try {
          const skillCtx = {
            agentId: agentId || "",
            agentName,
            conversationId,
            verifiedUserId: verifiedUserId!,
            userRole: userRole || "user",
            proxy,
            apiBase: apiBase || LLM_API_BASE,
            apiKey: useApiKey || LLM_API_KEY,
            model: useModel || LLM_DEFAULT_MODEL,
            timeout: agentTimeout,
            clientRequestId,
            selectedModelBillingSnapshot,
          };
          await acquireLlmProviderAdmission();
          await markLlmProviderStarted();
          const skillResponse = await handleSkillChat(skillCtx, chatRequest);
          const completedSkillResponse = await completeLlmAttemptResponse(llmRequestAttemptStore, activeLlmAttempt, skillResponse, agentRow);
          return await handoffLlmProviderAdmission(observeLlmPerformanceResponse(completedSkillResponse, performanceTrace));
        } catch (err) {
          if (!llmProviderCallStarted) throw err;
          console.error("[LLM Route] 技能调度失败:", err);
          // 不降级：配置了技能就必须走技能路径，失败直接返回错误
          const errorJson = JSON.stringify({
            error: "技能调度失败，请检查技能配置或稍后重试",
            detail: String(err),
            stream_delivery: "buffered",
            stream_delivery_reason: "skill_multi_stage_atomic_budget_unavailable",
          });
          const skillFailure = new Response(`data: ${errorJson}\n\n`, {
            status: 500,
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-cache",
              "X-Stream-Delivery": "buffered",
              "X-Stream-Delivery-Reason": "skill_multi_stage_atomic_budget_unavailable",
            },
          });
          const completedSkillFailure = await completeLlmAttemptResponse(llmRequestAttemptStore, activeLlmAttempt, skillFailure, agentRow);
          return await handoffLlmProviderAdmission(observeLlmPerformanceResponse(completedSkillFailure, performanceTrace));
        }
      }
      // ── 流式模式：委托给 handle-stream 模块 ──
      if (nativeInvocation) await admitNativeAiConsumer({
        db: client, userId: verifiedUserId, invocation: nativeInvocation,
        modelPublicId: selectedModelBillingSnapshot.publicModelId, surface: "native-agent-text",
        priceHash: await buildNativeAiPriceHash({ consumer: "main_llm", modelPublicId: selectedModelBillingSnapshot.publicModelId, surface: "native-agent-text", pricing: selectedModelBillingSnapshot.priceSnapshot }),
        reservationAmount: toNativeAiReservationAmount(streamQuote!.amount), unit: "credits",
      });
      // Some native Claude routes bill injected upstream context by input alone.
      // Use the existing measured-usage settlement path when that input cannot
      // be bounded by our payload. An explicit prepared budget remains binding.
      const settleMeasuredInput = !nativeInvocation && !preparedQuote &&
        llmProviderBinding.protocol === "anthropic_messages" &&
        selectedModelBillingSnapshot.config.inputCostPerMillion > 0 &&
        selectedModelBillingSnapshot.config.outputCostPerMillion === 0;
      if (streamQuote && streamQuote.amount > 0 && !settleMeasuredInput) {
        streamReservation = await reserveLlmStreamCredits(activeLlmAttempt!, streamQuote.amount,
          { ...selectedModelBillingSnapshot.priceSnapshot, reservation_budget: streamQuote });
      }
      // A successful atomic reservation authorizes this bounded response, so
      // paid text can reach the client while the provider is still generating.
      // Unbounded/tool requests without a hold remain settlement-gated.
      const allowLiveStreamDelivery = streamQuote?.amount === 0 || Boolean(streamReservation);
      const streamDeliveryReason = streamReservation ? "reservation_authorized_live_delivery"
        : streamQuote?.amount === 0 ? "zero_charge_quote" : "buffer_until_atomic_settlement";
      const streamCtx: StreamHandlerContext = {
        verifiedUserId: verifiedUserId!, userRole: userRole || "user", agentId, agentName, conversationId,
        useModel: useModel || LLM_DEFAULT_MODEL, useApiKey: useApiKey || LLM_API_KEY, apiBase: apiBase || LLM_API_BASE, isZhipuAI, agentTimeout,
        agentDeepThinkingType, agentDeductDeepThink, agentMaxReplyTokens,
        clientRequestId,
        selectedModelBillingSnapshot,
        allowLiveStreamDelivery,
        streamDeliveryReason,
        retainMeasuredDirectorReply: settleMeasuredInput && Boolean(conversationId)
          && shouldExtendHighEnergyStreamWait(agentRow, messages),
        reservation: streamReservation,
        messages: searchInjectedMessages,
        userMessageSaved,
      };
      await acquireLlmProviderAdmission();
      await markLlmProviderStarted();
      const completedStreamResponse = await completeLlmAttemptResponse(
        llmRequestAttemptStore,
        activeLlmAttempt,
        handleStreamResponse(streamCtx, chatRequest, proxy),
        agentRow,
      );
      return await handoffLlmProviderAdmission(observeLlmPerformanceResponse(completedStreamResponse, performanceTrace));
    } else {
      // ── 非流式模式：委托给 handle-stream 模块 ──
      const streamCtx: StreamHandlerContext = {
        verifiedUserId: verifiedUserId!, userRole: userRole || "user", agentId, agentName, conversationId,
        useModel: useModel || LLM_DEFAULT_MODEL, useApiKey: useApiKey || LLM_API_KEY, apiBase: apiBase || LLM_API_BASE, isZhipuAI, agentTimeout,
        agentDeepThinkingType, agentDeductDeepThink, agentMaxReplyTokens,
        clientRequestId,
        selectedModelBillingSnapshot,
        messages: searchInjectedMessages,
        userMessageSaved,
      };
      await acquireLlmProviderAdmission();
      await markLlmProviderStarted();
      const nonStreamResponse = await handleNonStreamResponse(streamCtx, chatRequest, proxy);
      const completedNonStreamResponse = await completeLlmAttemptResponse(llmRequestAttemptStore, activeLlmAttempt, nonStreamResponse, agentRow);
      return await handoffLlmProviderAdmission(observeLlmPerformanceResponse(completedNonStreamResponse, performanceTrace));
    }
  } catch (error: unknown) {
    performanceTrace?.checkpoint("response.terminal", {
      outcome: "error",
      errorCode: "LLM_ROUTE_FAILED",
    });
    const danglingProviderAdmissionLease = providerAdmissionLease as ProviderAdmissionLease | null;
    if (danglingProviderAdmissionLease) {
      await danglingProviderAdmissionLease.release().catch(() => undefined);
      providerAdmissionLease = null;
    }
    if (streamReservation) await releaseLlmStreamCredits(streamReservation, "request_failed_before_stream").catch(() => undefined);
    if (activeLlmAttempt) {
      try {
        await finalizeLlmAttemptFromThrownError(
          llmRequestAttemptStore,
          activeLlmAttempt,
          llmProviderCallStarted,
          error,
        );
      } catch {
        return new Response(JSON.stringify({
          error: "模型连接中断，未收到完整回复。",
          code: "LLM_ATTEMPT_RECONCILIATION_REQUIRED",
          retryable: false,
          retry_safe: false,
          attempt_id: activeLlmAttempt.record.recordId,
        }), {
          status: 503,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
    }
    const nativeFailure = nativeAiAdmissionFailure(error);
    if (nativeFailure) return new Response(JSON.stringify(nativeFailure.body), { status: nativeFailure.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (error instanceof LlmTruncateContractError) {
      return new Response(JSON.stringify({
        error: error.message,
        code: error.code,
        retryable: false,
        retry_safe: true,
        provider_call_started: false,
        charged: false,
      }), {
        status: error.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (error instanceof LlmModelFrequencyLimitError) {
      return new Response(JSON.stringify({
        error: `该模型调用频率已达上限（${error.limit}次/小时），请稍后再试`,
        code: error.code,
        retryable: true,
        retry_safe: true,
      }), {
        status: error.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "60" },
      });
    }
    if (error instanceof ProviderAdmissionBusyError || error instanceof ProviderAdmissionUnavailableError) {
      return new Response(JSON.stringify({
        error: error.message,
        code: error.code,
        retryable: true,
        retry_safe: !llmProviderCallStarted,
        task_submitted: false,
      }), {
        status: error.status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ...(error instanceof ProviderAdmissionBusyError
            ? { "Retry-After": String(error.retryAfterSeconds) }
            : {}),
        },
      });
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.startsWith("WEB_SEARCH_REQUIRED_FAILED:")) {
      return new Response(JSON.stringify({
        error: "联网搜索暂时不可用，本次未调用模型，请稍后重试",
        code: "WEB_SEARCH_UNAVAILABLE",
        retryable: true,
        retry_safe: !llmProviderCallStarted,
      }), {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (error instanceof LlmQuotePreparationError) {
      return new Response(JSON.stringify({error:"本次预留计划已失效或不支持，未继续调用模型",code:error.code,retryable:false,retry_safe:false}),
        {status:409,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
    }
    if (error instanceof LlmCreditReservationError) {
      return new Response(JSON.stringify({ error: error.message, code: error.code, retryable: !llmProviderCallStarted }),
        { status: error.status, headers: { "Content-Type": "application/json" } });
    }
    const isRetryable = /ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|fetch failed|abort/i.test(message);
    const isAuthError = /401|403|invalid api key|authentication/i.test(message);
    const isRateLimit = /429|rate limit|too many requests/i.test(message);
    const isUpstreamError = /502|503|504|upstream|bad gateway|service unavailable/i.test(message);

    let status = 500;
    let errorCode = "INTERNAL_ERROR";
    if (isAuthError) { status = 401; errorCode = "AUTH_ERROR"; }
    else if (isRateLimit) { status = 429; errorCode = "RATE_LIMITED"; }
    else if (isUpstreamError) { status = 502; errorCode = "UPSTREAM_ERROR"; }
    else if (isRetryable) { status = 503; errorCode = "RETRYABLE_ERROR"; }

    console.error(`[LLM Route] 异常: ${errorCode}, msg=${message.substring(0, 200)}`);
    return new Response(
      JSON.stringify({ error: message, code: errorCode, retryable: isRetryable || isUpstreamError || isRateLimit }),
      { status, headers: { "Content-Type": "application/json" } }
    );
  }
}
