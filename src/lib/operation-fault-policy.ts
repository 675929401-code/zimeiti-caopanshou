const routeFamilies = [
  "llm", "chat", "conversations", "image", "cover", "video", "voice", "voice-studio",
  "extract", "segmenter", "payment", "credits", "cash", "cami", "auth", "storage",
  "media-history", "admin", "commerce", "storyboard", "storyboard-workbench", "publishing",
  "youcai", "digital-human", "publish-center", "system",
] as const;

const SAFE_OPERATION = /^[a-z][a-z0-9_.:-]{1,79}$/u;
const SAFE_FAULT_CODE = /^[A-Z][A-Z0-9_]{1,79}$/u;
const SAFE_RECORD_ID = /^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|[a-f0-9]{64})$/iu;
const SAFE_VIDEO_TASK_ID = /^vt_[a-f0-9]{40}$/iu;
const faultCodesAtClientErrors = new Set([
  "UPSTREAM_TIMEOUT", "GATEWAY_TIMEOUT", "UPSTREAM_UNAVAILABLE", "UPSTREAM_BALANCE_UNAVAILABLE",
  "PROVIDER_AUTH_FAILED", "MODEL_PROVIDER_UNAVAILABLE", "PAYMENT_GATEWAY_UNAVAILABLE", "STORAGE_UNAVAILABLE",
]);

export function isOperationFault(outcome: string, status?: number | null, code?: string | null) {
  if (outcome !== "error") return false;
  return status == null || status >= 500 || (code != null && faultCodesAtClientErrors.has(code));
}

export function safeFaultCode(code: unknown) {
  return typeof code === "string" && SAFE_FAULT_CODE.test(code) ? code : "OPERATION_FAILED";
}

export function safeFaultOperation(value: unknown, fallback: string) {
  return typeof value === "string" && SAFE_OPERATION.test(value) ? value : fallback;
}

/** Retain only registered API families. Identifiers, query values and user-controlled path segments are excluded. */
export function safeFaultRoute(path: unknown) {
  if (typeof path !== "string") return null;
  const family = routeFamilies.find(value => path === "/api/" + value || path.startsWith("/api/" + value + "/"));
  return family ? "/api/" + family : null;
}

export function safeFaultMetadata(metadata: unknown): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  const row = metadata as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of ["record_id", "request_id", "task_id"] as const) {
    const value = row[key];
    if (typeof value === "string" && (SAFE_RECORD_ID.test(value) || (key === "task_id" && SAFE_VIDEO_TASK_ID.test(value)))) {
      result[key] = value;
    }
  }
  for (const key of ["elapsed_ms", "retry_count", "attempt_no"] as const) {
    if (typeof row[key] === "number" && Number.isInteger(row[key]) && row[key] >= 0 && row[key] <= 86_400_000) result[key] = row[key];
  }
  for (const [key, values] of [
    ["method", ["GET", "POST", "PUT", "PATCH", "DELETE"]],
    ["billing_state", ["charged", "failed", "refunded", "pending", "exempt", "charge_pending", "refund_pending", "reconciliation_required"]],
    ["delivery_state", ["pending", "delivered", "failed", "save_failed", "recovery_required"]],
  ] as const) {
    const value = row[key];
    if (typeof value === "string" && (values as readonly string[]).includes(value)) result[key] = value;
  }
  return result;
}
