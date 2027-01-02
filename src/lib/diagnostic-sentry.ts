/**
 * 前端健康哨兵 — 自动检测异常和故障上报
 *
 * 覆盖模块：对话 / 充值 / 视频 / 封面 / 认证 / 通用
 * 设计原则：
 * - 有界开销：健康记录只发送故障，白名单产品事件由独立限流链异步上报
 * - 自动检测：监听 fetch 错误、超时、流式中断、JS 运行时错误
 * - 按模块节流：同类型问题10秒内不重复上报
 * - 数据脱敏：不上报对话内容正文，只记录时序、状态、错误信息
 */

import { toast } from "sonner";
import { browserFaultAction, faultPage, safeFaultMetadata, safeFaultRoute } from "@/lib/operation-fault-policy";
import { recordProductUsageEvent } from "@/lib/product-usage-client";
import type { ProductUsageFeatureKey } from "@/lib/product-usage-contract";

// ── 类型定义 ──

interface ChatReplyFeedbackReport {
  problem_type: "manual_report";
  description: string;
  context: { message_id: string; outcome: "failed" | "unknown" };
  conversation_id?: string;
}

// ── 问题类型清单 ──
// 对话类
// chat_timeout / send_failed / stream_interrupted / api_error
// 充值类
// payment_create_failed / payment_callback_missing / balance_not_updated / payment_timeout
// 视频类
// video_submit_failed / video_poll_timeout / video_billing_error / video_all_channels_down
// 封面类
// cover_generate_failed / cover_workflow_timeout / cover_billing_error
// 认证类
// auth_login_failed / auth_token_expired / auth_register_code_failed
// 通用类
// network_error / page_crash / slow_response / render_error / manual_report

// ── 自动监测 ──

let monitoringActive = false;
let pageLifecycleEnding = false;

type OperationDomain = "chat" | "image" | "video" | "voice" | "extract" | "payment" | "auth" | "storage" | "admin" | "system" | "other";

interface OperationDescriptor {
  domain: OperationDomain;
  operation: string;
}

const TRACE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/u;
const FLIGHT_ENDPOINT = "/api/operation-events";

function normalizePath(value: string): string {
  try {
    return new URL(value, window.location.origin).pathname.replace(/\/{2,}/gu, "/");
  } catch {
    return value.split(/[?#]/u, 1)[0] || "/";
  }
}

function operationDescriptor(path: string): OperationDescriptor | null {
  if (path === FLIGHT_ENDPOINT || path.startsWith("/api/admin/operation-events") || path === "/api/diagnostic-logs") return null;
  if (path.startsWith("/api/llm") || path.startsWith("/api/chat") || path.startsWith("/api/conversations")) return { domain: "chat", operation: "chat.request" };
  if (path.startsWith("/api/image") || path.startsWith("/api/cover")) return { domain: "image", operation: "image.request" };
  if (path.startsWith("/api/video")) return { domain: "video", operation: "video.request" };
  if (path.startsWith("/api/voice")) return { domain: "voice", operation: "voice.request" };
  if (path.startsWith("/api/extract") || path.startsWith("/api/segmenter")) return { domain: "extract", operation: "extract.request" };
  if (path.startsWith("/api/payment") || path.startsWith("/api/credits") || path.startsWith("/api/cash") || path.startsWith("/api/cami")) return { domain: "payment", operation: "payment.request" };
  if (path.startsWith("/api/auth")) return { domain: "auth", operation: "auth.request" };
  if (path.startsWith("/api/storage") || path.startsWith("/api/media-history")) return { domain: "storage", operation: "storage.request" };
  if (path.startsWith("/api/admin")) return { domain: "admin", operation: "admin.request" };
  if (/^\/api\/(commerce|storyboard|youcai|publishing|digital-human|publish-center)(?:\/|$)/u.test(path)) return { domain: "other", operation: "workspace.request" };
  if (safeFaultRoute(path)) return { domain: "other", operation: "workspace.request" };
  return null;
}

function productUsageFeatureForApi(path: string): ProductUsageFeatureKey | null {
  if (path.startsWith("/api/llm") || path.startsWith("/api/chat") || path.startsWith("/api/conversations")) return "agent_chat";
  return null;
}

function productUsageJourneyId(): string | null {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  const method = init?.method || (input instanceof Request ? input.method : "GET");
  return method.toUpperCase();
}

function requestSignal(input: RequestInfo | URL, init?: RequestInit): AbortSignal | null {
  return init?.signal || (input instanceof Request ? input.signal : null);
}

function isPageRequestObsolete(signal: AbortSignal | null, startedPageUrl: string): boolean {
  return signal?.aborted === true
    || pageLifecycleEnding
    || window.location.href !== startedPageUrl;
}

function isObsoleteNavigationRequest(
  error: unknown,
  signal: AbortSignal | null,
  startedPageUrl: string,
): boolean {
  const errorName = error && typeof error === "object" && "name" in error
    ? String(error.name)
    : "";
  return errorName === "AbortError" || isPageRequestObsolete(signal, startedPageUrl);
}

function traceFromBody(body: BodyInit | null | undefined): string | null {
  if (typeof body !== "string" || body.length > 1_000_000) return null;
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    for (const key of ["client_request_id", "client_trace_id", "client_idempotency_key", "request_id"]) {
      const candidate = parsed[key];
      if (typeof candidate === "string" && TRACE_PATTERN.test(candidate)) return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

function makeTraceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function prepareTrace(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): { traceId: string; args: [RequestInfo | URL, RequestInit?] } {
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const existing = headers.get("x-client-trace-id") || headers.get("idempotency-key") || traceFromBody(init?.body);
  const traceId = existing && TRACE_PATTERN.test(existing) ? existing : makeTraceId();
  if (!headers.has("x-client-trace-id")) headers.set("x-client-trace-id", traceId);
  return { traceId, args: [input, { ...init, headers }] };
}

function responseKind(response: Response): "json" | "stream" | "media" | "empty" | "unknown" {
  if (response.status === 204 || response.status === 304) return "empty";
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) return "stream";
  if (contentType.includes("json")) return "json";
  if (/^(?:image|video|audio)\//u.test(contentType)) return "media";
  return "unknown";
}

let lastNotice = 0;
function showFaultNumber(id: string, recorded: boolean) {
  if (Date.now() - lastNotice < 10000) return;
  lastNotice = Date.now();
  toast.error(recorded ? "操作出现异常" : "操作异常，故障记录尚未确认", {
    description: "故障号 " + id + "。涉及扣费时，请先核对原单。",
    duration: 15000, closeButton: true,
    action: {label: "复制编号", onClick: () => {
      void navigator.clipboard?.writeText(id).then(() => toast.success("已复制故障号")).catch(() => toast.info("请手动复制 " + id));
    }},
  });
}

function submitFlightEvent(payload: Record<string, unknown>): void {
  try {
    const token = localStorage.getItem("auth_token");
    const id = String(payload.id);
    const metadata = (payload.metadata || {}) as Record<string, unknown>;
    const requestId = typeof metadata.request_id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(metadata.request_id) ? metadata.request_id : id;
    const page = faultPage(window.location.pathname);
    const path = String(payload.route);
    const method = typeof metadata.method === "string" ? metadata.method : undefined;
    const action = browserFaultAction(path, method);
    const fixedPath = action.split(".").slice(0,-1).join("/");
    const safe = { ...payload, route: "/api/" + fixedPath, operation: action,
      metadata: { ...safeFaultMetadata(metadata), page_path: "/" + page, request_id: requestId } };
    if (!token) { showFaultNumber(requestId, requestId !== id); return; }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", FLIGHT_ENDPOINT);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 5_000;
    xhr.onloadend = () => {
      if (localStorage.getItem("auth_token") === token) showFaultNumber(requestId, xhr.status === 201 || xhr.status === 200);
    };
    xhr.send(JSON.stringify(safe));
  } catch {
    // The recorder is best-effort and can never block a user operation.
  }
}

/** 启动健康哨兵（全局调用一次） */
export function startDiagnosticMonitoring() {
  if (monitoringActive || typeof window === "undefined") return;
  monitoringActive = true;
  window.addEventListener("beforeunload", () => { pageLifecycleEnding = true; });
  window.addEventListener("pagehide", () => { pageLifecycleEnding = true; });
  window.addEventListener("pageshow", () => { pageLifecycleEnding = false; });

  // 1. 监听 JS 运行时错误
  window.addEventListener("error", (event) => {
    // 页面崩溃级别错误自动上报（忽略 ResizeObserver 等无害错误）
    if (event.message && !event.message.includes("ResizeObserver") && !event.message.includes("Non-Error promise rejection")) {
      autoReport("page_crash", "high", `JS运行时错误: ${event.message}`);
    }
  });

  // 2. 拦截 fetch 请求，监测关键 API 调用。每个请求独立跟踪；不使用全局
  // in-flight 锁，否则任意一个长流式请求都会让同期请求绕过监控。
  const originalFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>) {
    const url = typeof args[0] === "string" ? args[0] : args[0] instanceof Request ? args[0].url : String(args[0]);
    try {
      if (new URL(url, window.location.origin).origin !== window.location.origin) return originalFetch.apply(this, args);
    } catch {
      return originalFetch.apply(this, args);
    }
    const path = normalizePath(url);
    const descriptor = operationDescriptor(path);
    if (!descriptor) return originalFetch.apply(this, args);
    const method = requestMethod(args[0], args[1]);
    const signal = requestSignal(args[0], args[1]);
    const prepared = prepareTrace(args[0], args[1]);
    const params = new URL(url, window.location.origin).searchParams;
    // Never send an upstream identifier or a query string. Only internal video IDs are eligible.
    const task = path.startsWith("/api/video/") ? params.get("taskId") || params.get("task_id") : null;
    const taskId = task && /^vt_[a-f0-9]{40}$/iu.test(task) ? task : undefined;
    const startTime = Date.now();
    const startedPageUrl = window.location.href;
    const productFeature = method !== "GET" && method !== "HEAD" ? productUsageFeatureForApi(path) : null;
    const productJourney = productFeature ? productUsageJourneyId() : null;
    if (productFeature && productJourney) {
      void recordProductUsageEvent({
        eventType: "workflow_started",
        featureKey: productFeature,
        journeyId: productJourney,
        entryPoint: "direct",
      });
    }

    try {
      const response = await originalFetch.apply(this, prepared.args as Parameters<typeof fetch>);
      if (isPageRequestObsolete(signal, startedPageUrl)) return response;
      const duration = Date.now() - startTime;


      if (!response.ok && response.status >= 500) {
        submitFlightEvent({
          id: makeTraceId(),
          trace_id: prepared.traceId,
          domain: descriptor.domain,
          operation: descriptor.operation,
          phase: method === "GET" || method === "HEAD" ? "read_response" : "response",
          outcome: "error",
          duration_ms: duration,
          http_status: response.status,
          route: path,
          error_code: `HTTP_${response.status}`,
          summary: "关键业务请求返回错误状态",
          metadata: {
            request_id: response.headers.get("x-fault-id"),
            task_id: response.headers.get("x-task-id") || taskId,
            method,
            transport: "fetch",
            response_kind: responseKind(response),
            page_path: window.location.pathname,
            client_started_at: new Date(startTime).toISOString(),
          },
          occurred_at: new Date().toISOString(),
        });
      }

      if (productFeature && productJourney && !response.ok) {
        void recordProductUsageEvent({
          eventType: "workflow_failed",
          featureKey: productFeature,
          journeyId: productJourney,
          outcomeReasonCode: `HTTP_${response.status}`,
          durationMs: duration,
          entryPoint: "direct",
        });
      } else if (productFeature && productJourney && response.ok && response.status !== 202 && responseKind(response) !== "stream") {
        void recordProductUsageEvent({
          eventType: "workflow_completed",
          featureKey: productFeature,
          journeyId: productJourney,
          durationMs: duration,
          entryPoint: "direct",
        });
      }

      return response;
    } catch (err) {
      // Route changes routinely cancel obsolete reads. They are neither an
      // outage nor a failed user operation, so keep them out of durable
      // diagnostics while preserving the original fetch rejection.
      if (isObsoleteNavigationRequest(err, signal, startedPageUrl)) throw err;
      const duration = Date.now() - startTime;

      submitFlightEvent({
        id: makeTraceId(),
        trace_id: prepared.traceId,
        domain: descriptor.domain,
        operation: descriptor.operation,
        phase: "transport_error",
        outcome: "error",
        duration_ms: duration,
        route: path,
        error_code: "FETCH_NETWORK_ERROR",
        summary: "浏览器未收到关键业务请求响应",
        metadata: {
          task_id: taskId,
          method,
          transport: "fetch",
          response_kind: "unknown",
          page_path: window.location.pathname,
          client_started_at: new Date(startTime).toISOString(),
        },
        occurred_at: new Date().toISOString(),
      });

      if (productFeature && productJourney) {
        void recordProductUsageEvent({
          eventType: "workflow_failed",
          featureKey: productFeature,
          journeyId: productJourney,
          outcomeReasonCode: "NETWORK_UNAVAILABLE",
          durationMs: duration,
          entryPoint: "direct",
        });
      }

      throw err;
    }
  };

}

// ── 对话超时检测 ──

const chatTimers = new Map<string, ReturnType<typeof setTimeout>>();

const CHAT_TIMEOUT_MS = 30000;

export function startChatTimeoutWatch(
  messageId: string,
  agentId?: string,
  agentName?: string,
  conversationId?: string
) {
  const timer = setTimeout(() => {
    autoReport(
      "chat_timeout",
      "high",
      `对话超时(30s无响应): ${agentName || agentId || "未知智能体"}`,
      { agent_id: agentId, agent_name: agentName, conversation_id: conversationId, timeout_ms: CHAT_TIMEOUT_MS }
    );
    chatTimers.delete(messageId);
  }, CHAT_TIMEOUT_MS);

  chatTimers.set(messageId, timer);
}

export function clearChatTimeoutWatch(messageId: string) {
  const entry = chatTimers.get(messageId);
  if (entry) {
    clearTimeout(entry);
    chatTimers.delete(messageId);
  }
}

export function reportStreamInterrupted(
  messageId: string,
  agentId?: string,
  agentName?: string,
  conversationId?: string
) {
  clearChatTimeoutWatch(messageId);
  autoReport(
    "stream_interrupted",
    "medium",
    `流式中断: ${agentName || agentId || "未知智能体"}`,
    { agent_id: agentId, agent_name: agentName, conversation_id: conversationId }
  );
}

// ── 充值链路监测 ──

/**
 * 支付创建失败上报
 */
export function reportPaymentCreateFailed(orderType: string, error: string) {
  autoReport(
    "payment_create_failed",
    "high",
    `支付创建失败(${orderType}): ${error}`,
    { order_type: orderType, error }
  );
}

/**
 * 支付回调未到账上报（前端轮询超时）
 */
export function reportPaymentCallbackMissing(orderId: string, orderType: string) {
  autoReport(
    "payment_callback_missing",
    "high",
    `支付回调未到账(${orderType}): 订单${orderId}，前端轮询60次未检测到支付成功`,
    { order_id: orderId, order_type: orderType }
  );
}

/**
 * 余额未刷新上报
 */
export function reportBalanceNotUpdated(target: "credits" | "cash", expected: number, actual: number) {
  autoReport(
    "balance_not_updated",
    "medium",
    `余额未刷新(${target}): 期望${expected}, 实际${actual}`,
    { target, expected, actual }
  );
}

/**
 * 支付二维码超时
 */
export function reportPaymentTimeout(orderId: string, orderType: string) {
  autoReport(
    "payment_timeout",
    "medium",
    `支付二维码超时(${orderType}): 订单${orderId}`,
    { order_id: orderId, order_type: orderType }
  );
}

// ── 视频链路监测 ──

/**
 * 视频提交失败
 */
export function reportVideoSubmitFailed(model: string, error: string) {
  autoReport(
    "video_submit_failed",
    "high",
    `视频提交失败(${model}): ${error}`,
    { model, error }
  );
}

/**
 * 视频轮询超时
 */
export function reportVideoPollTimeout(taskId: string, model: string) {
  autoReport(
    "video_poll_timeout",
    "medium",
    `视频轮询超时(${model}): 任务${taskId}`,
    { task_id: taskId, model }
  );
}

/**
 * 视频扣费异常
 */
export function reportVideoBillingError(taskId: string, error: string) {
  autoReport(
    "video_billing_error",
    "high",
    `视频扣费异常: 任务${taskId}, ${error}`,
    { task_id: taskId, error }
  );
}

/**
 * 所有视频通道不可用
 */
export function reportVideoAllChannelsDown(model: string) {
  autoReport(
    "video_all_channels_down",
    "critical",
    `视频全部通道不可用(${model})`,
    { model }
  );
}

// ── 封面链路监测 ──

/**
 * 封面生成失败
 */
export function reportCoverGenerateFailed(mode: string, error: string) {
  autoReport(
    "cover_generate_failed",
    "high",
    `封面生成失败(${mode}): ${error}`,
    { mode, error }
  );
}

/**
 * 封面工作流超时
 */
export function reportCoverWorkflowTimeout(workflowId: string) {
  autoReport(
    "cover_workflow_timeout",
    "medium",
    `封面工作流超时: ${workflowId}`,
    { workflow_id: workflowId }
  );
}

/**
 * 封面扣费异常
 */
export function reportCoverBillingError(error: string) {
  autoReport(
    "cover_billing_error",
    "high",
    `封面扣费异常: ${error}`,
    { error }
  );
}

// ── 认证链路监测 ──

/**
 * 登录失败
 */
export function reportAuthLoginFailed(method: string, error: string) {
  autoReport(
    "auth_login_failed",
    "medium",
    `登录失败(${method}): ${error}`,
    { method, error }
  );
}

/**
 * Token 过期
 */
export function reportAuthTokenExpired() {
  autoReport(
    "auth_token_expired",
    "low",
    "Token过期，需要重新登录",
    {}
  );
}

/**
 * 注册验证码发送失败
 */
export function reportAuthRegisterCodeFailed(email: string, error: string) {
  autoReport(
    "auth_register_code_failed",
    "medium",
    `注册验证码发送失败(${email}): ${error}`,
    { email_hint: email.replace(/(.{2}).+(@.+)/, "$1***$2"), error }
  );
}

// ── 用户手动反馈 ──

export function reportChatReplyIssue(input: {
  messageId: string;
  conversationId?: string;
  outcome: "failed" | "unknown";
}): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(input.messageId)) return Promise.resolve(null);
  const conversationId = input.conversationId && /^[A-Za-z0-9_-]{1,100}$/u.test(input.conversationId)
    ? input.conversationId : undefined;
  return submitReport({
    problem_type: "manual_report",
    description: "会员反馈聊天回复故障",
    context: { message_id: input.messageId, outcome: input.outcome },
    conversation_id: conversationId,
  });
}

// ── 自动上报（内部，按类型节流） ──

const throttleMap = new Map<string, number>();
const THROTTLE_MS = 10000; // 同类型10秒内不重复上报

async function autoReport(
  problemType: string,
  _severity: string,
  _description: string,
  extraContext?: Record<string, unknown>
) {
  if (["auth_login_failed", "auth_token_expired", "payment_timeout"].includes(problemType)) return;
  // 按问题类型节流（不同类型互不影响）
  const now = Date.now();
  const lastReport = throttleMap.get(problemType) || 0;
  if (now - lastReport < THROTTLE_MS) return;
  throttleMap.set(problemType, now);

  const moduleName = problemType.split("_")[0];
  const route = typeof extraContext?.api_url === "string" ? normalizePath(extraContext.api_url)
    : ["chat","payment","video","cover","auth"].includes(moduleName) ? "/api/" + moduleName : "/api/system";
  const descriptor = operationDescriptor(route) || { domain: "system", operation: "system.request" };
  const trace = extraContext?.trace_id;
  submitFlightEvent({
    id: makeTraceId(),
    trace_id: typeof trace === "string" && TRACE_PATTERN.test(trace) ? trace : makeTraceId(),
    domain: descriptor.domain,
    operation: descriptor.operation,
    phase: "response",
    outcome: "error",
    route,
    metadata: safeFaultMetadata(extraContext),
    error_code: problemType.toUpperCase(),
  });
}

async function submitReport(report: ChatReplyFeedbackReport): Promise<string | null> {
  try {
    const token = localStorage.getItem("auth_token");
    if (!token) return null;

    // 使用 XMLHttpRequest 发送诊断日志，绕过 fetch 拦截器，彻底避免递归风险
    return await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/diagnostic-logs");
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.onload = () => {
        try {
          if (xhr.status !== 201 || localStorage.getItem("auth_token") !== token) {
            resolve(null);
            return;
          }
          const data = JSON.parse(xhr.responseText);
          resolve(data.success === true && typeof data.id === "string"
            && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(data.id) ? data.id : null);
        } catch {
          resolve(null);
        }
      };
      xhr.onerror = xhr.ontimeout = xhr.onabort = () => resolve(null);
      xhr.timeout = 5000;
      xhr.send(JSON.stringify(report));
    });
  } catch {
    return null;
  }
}
