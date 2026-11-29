import { safeFaultMetadata, safeFaultRoute } from "@/lib/operation-fault-policy";
import { redactOperationText } from "@/lib/operation-flight-recorder";

export const diagnosticSummaryColumns = "id,problem_type,severity,status,description,display_name,username,agent_name,created_at,resolved_at";
export const diagnosticDetailColumns = diagnosticSummaryColumns + ",context,page_url,conversation_id,admin_notes";

const safeId = /^[a-zA-Z0-9_-]{1,128}$/u;

export function diagnosticSummary(row: Record<string, unknown>) {
  return {
    id: row.id,
    problem_type: row.problem_type,
    severity: row.severity,
    status: row.status,
    description: redactOperationText(row.description, 240),
    display_name: row.display_name,
    username: row.username,
    agent_name: row.agent_name,
    created_at: row.created_at,
    resolved_at: row.resolved_at,
  };
}

export function diagnosticDetail(row: Record<string, unknown>) {
  const storedContext = row.context && typeof row.context === "object" && !Array.isArray(row.context)
    ? row.context as Record<string, unknown>
    : {};
  const context = safeFaultMetadata(storedContext);
  if (row.problem_type === "manual_report" && storedContext.source === "chat_reply") {
    context.source = "chat_reply";
    if (storedContext.outcome === "failed" || storedContext.outcome === "unknown") context.outcome = storedContext.outcome;
    if (typeof storedContext.message_id === "string" && safeId.test(storedContext.message_id)) context.message_id = storedContext.message_id;
  }
  return {
    ...diagnosticSummary(row),
    context,
    page_url: safeFaultRoute(row.page_url) || null,
    conversation_id: typeof row.conversation_id === "string" && safeId.test(row.conversation_id) ? row.conversation_id : null,
    admin_notes: redactOperationText(row.admin_notes, 500),
  };
}

export function diagnosticExport(row: Record<string, unknown>) {
  const detail = diagnosticDetail(row);
  return {
    id: detail.id,
    problem_type: detail.problem_type,
    severity: detail.severity,
    status: detail.status,
    context: detail.context,
    page_url: detail.page_url,
    created_at: detail.created_at,
    resolved_at: detail.resolved_at,
  };
}
