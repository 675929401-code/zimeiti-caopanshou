const EXPLICIT_IMAGE_REJECTION = /^IMAGE_PROVIDER_HTTP_(400|401|402|403|404|413|422|429)(?::|$)/u;
const EXPLICIT_GATEWAY_REJECTION = /^模型桥接返回 HTTP (400|401|402|403|404|413|422|429)$/u;
const EXPLICIT_PUBLIC_GATEWAY_REJECTION = /^MODEL_GATEWAY_HTTP_(400|401|402|403|404|413|422|429)$/u;
const EXPLICIT_BALANCE_REJECTION = /^(?:PROVIDER_RESULT_UNCONFIRMED:\s*)?UPSTREAM_BALANCE_EXHAUSTED(?::|$)/u;
// LLMProxy.chat includes a private response body after the HTTP status.
const TEXT_HTTP = /^LLM API ([45]\d{2}):/u;
const TEXT_REJECTED = /^TEXT_PROVIDER_HTTP_(400|401|402|403|404|413|422|429)$/u;
const EXPLICIT_TEXT_REJECTION = /^TEXT_STREAM_(INTERRUPTED|INCOMPLETE)$/u;
const SAFE_PUBLIC_ERROR = /^[A-Z][A-Z0-9_: -]{2,90}$/u;

export type ProviderFailureDisposition = {
  status: 'failed' | 'unknown';
  error: string;
};

function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : '';
}

/**
 * Convert a provider exception into a stable public receipt result. Only
 * explicit, pre-dispatch-style rejections are terminal. Ambiguous transport,
 * timeout and 5xx failures remain unknown so the caller never replays them.
 */
export function classifyProviderFailure(error: unknown): ProviderFailureDisposition {
  const message = failureMessage(error);
  if (EXPLICIT_BALANCE_REJECTION.test(message)) {
    return { status: 'failed', error: 'UPSTREAM_BALANCE_EXHAUSTED' };
  }
  const textStatus = message.match(TEXT_HTTP)?.[1];
  // Only the provider's dedicated error fields count. A quoted input or an
  // arbitrary 5xx body mentioning quota does not confirm a rejected order.
  if (textStatus && ['402','403','429'].includes(textStatus)) {
    let body: unknown;
    try { body = JSON.parse(message.slice(message.indexOf(':')+1)); } catch { body = null; }
    if (body && typeof body === 'object') {
      const root = body as Record<string, unknown>;
      const detail = root.error && typeof root.error === 'object' ? root.error as Record<string, unknown> : root;
      if ([detail.code,detail.type,detail.message].some(s => typeof s === 'string' &&
        /^(?:insufficient[ _-](?:user[ _-])?(?:balance|quota)|quota_exhausted|余额不足|预扣费额度失败)[.!。]?$/iu.test(s.trim()))) {
        return { status:'failed', error:'UPSTREAM_BALANCE_EXHAUSTED' };
      }
    }
  }
  if (textStatus || TEXT_REJECTED.test(message)) {
    const code = textStatus ? 'TEXT_PROVIDER_HTTP_' + textStatus : message;
    return { status: TEXT_REJECTED.test(code) ? 'failed' : 'unknown', error: code };
  }
  if (error instanceof Error && message === 'fetch failed') {
    const reason = (error.cause as {code?: unknown}|undefined)?.code;
    const known = typeof reason === 'string' && /^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_(?:BODY_TIMEOUT|HEADERS_TIMEOUT|CONNECT_TIMEOUT|SOCKET))$/u.test(reason);
    return { status: 'unknown', error: known ? 'PROVIDER_TRANSPORT_' + reason : 'PROVIDER_TRANSPORT_FAILURE' };
  }
  if (error instanceof Error && ['AbortError','TimeoutError'].includes(error.name)) {
    return { status: 'unknown', error: 'PROVIDER_WAIT_INTERRUPTED' };
  }
  if (error instanceof SyntaxError) return {status:'unknown',error:'PROVIDER_RESPONSE_UNREADABLE'};
  const image = message.match(EXPLICIT_IMAGE_REJECTION);
  if (image) {
    return { status: 'failed', error: `IMAGE_PROVIDER_HTTP_${image[1]}` };
  }
  const gateway = message.match(EXPLICIT_GATEWAY_REJECTION);
  if (gateway) {
    return { status: 'failed', error: `MODEL_GATEWAY_HTTP_${gateway[1]}` };
  }
  if (EXPLICIT_PUBLIC_GATEWAY_REJECTION.test(message) || EXPLICIT_TEXT_REJECTION.test(message)) {
    return { status: 'failed', error: message };
  }
  return {
    status: 'unknown',
    error: SAFE_PUBLIC_ERROR.test(message) ? message : 'PROVIDER_RESULT_UNCONFIRMED',
  };
}

export function isExplicitImageProviderRejection(error: unknown) {
  return typeof error === 'string' && EXPLICIT_IMAGE_REJECTION.test(error);
}

export function isExplicitProviderRejection(error: unknown) {
  const message = failureMessage(error);
  return EXPLICIT_IMAGE_REJECTION.test(message)
    || EXPLICIT_GATEWAY_REJECTION.test(message)
    || EXPLICIT_PUBLIC_GATEWAY_REJECTION.test(message)
    || TEXT_REJECTED.test(message)
    || EXPLICIT_BALANCE_REJECTION.test(message);
}

/** Never interpolate provider response bodies or network addresses into conversation history. */
export function directorProviderNotice(code?: string) {
  if (code === 'UPSTREAM_BALANCE_EXHAUSTED') return '编导服务的渠道额度不足，请联系平台管理员。你的素材和原文已保留。';
  if (code === 'TEXT_PROVIDER_HTTP_429') return '编导服务当前限流，请稍后再试。';
  if (code === 'TEXT_PROVIDER_HTTP_413') return '素材和正文合计过大，请缩小图片或精简内容。';
  if (code === 'TEXT_PROVIDER_HTTP_400' || code === 'TEXT_PROVIDER_HTTP_422') return '模型未接受这组输入，请检查素材格式和脚本要求。';
  if (code && TEXT_REJECTED.test(code)) return '编导服务未接受本次请求，请联系管理员检查模型配置。';
  if (code?.startsWith('PROVIDER_TRANSPORT_') || code === 'PROVIDER_WAIT_INTERRUPTED') return '与编导服务的连接中断，结果待核对。';
  if (code === 'EMPTY_TEXT_RESULT' || code === 'PROVIDER_RESPONSE_UNREADABLE') return '没有读到有效的编导正文，结果待核对。';
  if (code && /^TEXT_PROVIDER_HTTP_[45]\d{2}$/u.test(code)) return '编导服务响应异常，结果待核对。';
}

export function confirmedFailureProviderCost(error: unknown, configuredCost: number) {
  if (error === 'PROVIDER_VERIFIED_ZERO_CHARGE' || error === 'VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH') return 0;
  return isExplicitProviderRejection(error) ? 0 : configuredCost;
}
