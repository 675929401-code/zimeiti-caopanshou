const routeFamilies = [
  "llm", "chat", "conversations", "image", "cover", "video", "voice", "voice-studio",
  "extract", "segmenter", "payment", "credits", "cash", "cami", "auth", "storage",
  "media-history", "admin", "commerce", "storyboard", "storyboard-workbench", "publishing",
  "youcai", "digital-human", "publish-center", "system",
] as const;

// Only fixed route segments may become searchable actions. Never include dynamic path pieces.
const actions = new Set([
  "admin/operating-dashboard","admin/operating-review","admin/incident-review","admin/cami",
  "admin/users","admin/models","admin/agents","admin/credits","admin/payment","admin/settings",
  "admin/access-control","admin/member-feedback","admin/invitations","admin/benefit-packages",
  "admin/announcements","admin/white-label","admin/storyboard-delivery","admin/billing-audit",
  "payment/create","payment/notify","payment/status","payment/refund","payment/methods",
  "video/generate","video/poll","video/request-status","video/status","video/tasks","image/generate","voice/tts","llm/chat",
  "storyboard/projects","storyboard-workbench/projects","auth/login","auth/register",
]);
export function browserFaultAction(path: string, method?: string) {
  const parts = path.split("/").slice(2,4).join("/");
  const base = actions.has(parts) ? parts.replace("/", ".") : safeFaultRoute(path)?.slice(5) || "system";
  return base + "." + (method && /^(GET|POST|PATCH|PUT|DELETE)$/.test(method) ? method.toLowerCase() : "request");
}
export function faultPage(path: string) {
  const segment = path.split("/")[1];
  return ["admin","profile","video","image","storyboard","storyboard-workbench","commerce","cover","voice","media-history","tools","payment","chat","publish-center","login","home"].includes(segment) ? segment : path === "/" ? "home" : "other";
}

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
