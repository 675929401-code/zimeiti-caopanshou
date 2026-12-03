type ChatFailurePayload = {
  code?: unknown;
  error?: unknown;
  retry_safe?: unknown;
  provider_call_started?: unknown;
  charged?: unknown;
  diagnostics?: { phase?: unknown; transportStatus?: unknown } | null;
};

/**
 * Maps stable server error codes to their account or channel owner.
 * Only LOCAL_BUILD_DRAINING with explicit evidence makes a no-charge claim.
 * Ambiguous transport errors must continue through classifyError so the UI
 * blocks duplicate submission instead of pretending the message was unsent.
 */
export function knownChatFailureMessage(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as ChatFailurePayload;
  // Stable server codes identify whose account needs attention. Never infer
  // site credits, provider acceptance, or charges from an HTTP status alone.
  const code = typeof payload.code === "string" ? payload.code : "";
  const detail = typeof payload.error === "string" ? payload.error
    : payload.error && typeof payload.error === "object" && "code" in payload.error && typeof payload.error.code === "string" ? payload.error.code : "";
  if (code === "LLM_UPSTREAM_RESULT_UNKNOWN" && payload.diagnostics?.phase === "response_headers" && payload.diagnostics.transportStatus === 503) {
    return "模型服务暂不可用（上游返回 503），本次未收到完整回复。";
  }
  if (/RESULT_UNKNOWN|RECONCILIATION_REQUIRED|最终结果暂未确认/u.test(`${code} ${detail}`)) {
    return "模型连接中断，未收到完整回复。";
  }
  const messages: Record<string, string> = {
    LLM_BILLING_FAILED: "模型已响应，但站内积分结算失败。",
    LLM_ASSISTANT_PERSISTENCE_FAILED: "模型已响应，但回复保存到会话时失败。",
    LLM_UPSTREAM_MODEL_UNAVAILABLE: "当前通道未提供所选模型，请管理员核对型号和通道权限。",
    MODEL_PENDING_ACTIVATION: "平台未能向这个智能体绑定的模型发送消息。请联系管理员检查模型配置，修复后可重新发送。",
    MODEL_ADMISSION_READ_FAILED: "平台暂时读不到这个模型的配置，请稍后再试。",
    INSUFFICIENT_CREDITS: "站内积分不足，当前无法发起这次回复。请补充站内积分后再试。",
    LLM_UPSTREAM_BALANCE: "模型中转账户余额或额度不足，请管理员补充额度后再发起新请求。",
    LLM_UPSTREAM_BILLING: "模型中转账户的额度或计费状态暂不可用，请管理员核对后再发起新请求。",
    LLM_UPSTREAM_AUTH: "模型中转通道授权失效，请管理员检查通道配置。",
    LLM_UPSTREAM_BUSY: "模型通道当前繁忙，本次未自动重试，请稍后再试。",
    LLM_UPSTREAM_CONCURRENCY_LIMIT: "模型通道当前排队已满，本次未自动重试，请稍后再试。",
  };
  if (Object.hasOwn(messages, code)) return messages[code];
  if (
    payload.code === "LOCAL_BUILD_DRAINING"
    && payload.retry_safe === true
    && payload.provider_call_started === false
    && payload.charged === false
  ) {
    return "本地版本正在更新，本次未调用模型或扣费。更新完成后可安全重新发送。";
  }
  return null;
}
