import { NextRequest } from "next/server";
import { appendAdminGovernanceAudit, authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { diagnosticDetail, diagnosticDetailColumns, diagnosticExport } from "@/lib/admin-diagnostic-dto";
import { redactOperationText } from "@/lib/operation-flight-recorder";
import { getSupabaseClient } from "@/storage/database/supabase-client";

const noStore = { "Cache-Control": "private, no-store" };
const statuses = new Set(["pending", "processing", "resolved", "ignored"]);
const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const exporting = request.nextUrl.searchParams.get("format") === "json";
  const authorization = await authorizeAdminCapability(request, exporting ? "logs.export" : "logs.view", {
    requireStepUp: exporting,
    operation: exporting ? "diagnostic_log_export" : "diagnostic_log_detail",
  });
  if (!authorization.ok) return authorization.response;

  const { id } = await params;
  if (!validId.test(id)) return Response.json({ error: "日志 ID 无效" }, { status: 400, headers: noStore });
  const { data, error } = await getSupabaseClient().from("diagnostic_logs").select(diagnosticDetailColumns).eq("id", id).maybeSingle();
  if (error) return Response.json({ error: "诊断日志暂不可读取" }, { status: 503, headers: noStore });
  if (!data) return Response.json({ error: "未找到诊断日志" }, { status: 404, headers: noStore });

  if (exporting) {
    await appendAdminGovernanceAudit({
      actorId: authorization.actor.userId, actorLevel: authorization.access.adminLevel,
      permissionKey: "logs.export", action: "diagnostic_log_export", result: "success",
      reasonCode: "DIAGNOSTIC_EXPORT_PREPARED", resource: "diagnostic_log", request,
      metadata: { diagnosticLogId: id },
    });
  }
  return Response.json(exporting ? diagnosticExport(data) : diagnosticDetail(data), { headers: noStore });
}

export async function PUT(request: NextRequest, { params }: Context) {
  const authorization = await authorizeAdminCapability(request, "logs.view", {
    requireStepUp: true, operation: "diagnostic_log_followup",
  });
  if (!authorization.ok) return authorization.response;
  const { id } = await params;
  if (!validId.test(id)) return Response.json({ error: "日志 ID 无效" }, { status: 400, headers: noStore });
  const body = await request.json().catch(() => ({}));
  const status = body?.status;
  const notes = body?.admin_notes;
  if (status !== undefined && (typeof status !== "string" || !statuses.has(status))) {
    return Response.json({ error: "诊断处理状态无效" }, { status: 400, headers: noStore });
  }
  if (notes !== undefined && (typeof notes !== "string" || notes.length > 2000)) {
    return Response.json({ error: "管理员备注最多 2000 字" }, { status: 400, headers: noStore });
  }
  if (status === undefined && notes === undefined) {
    return Response.json({ error: "无更新内容" }, { status: 400, headers: noStore });
  }

  const client = getSupabaseClient();
  const found = await client.from("diagnostic_logs").select(diagnosticDetailColumns + ",user_id").eq("id", id).maybeSingle();
  if (found.error) return Response.json({ error: "诊断日志暂不可读取" }, { status: 503, headers: noStore });
  const previous = found.data;
  if (!previous) return Response.json({ error: "未找到诊断日志" }, { status: 404, headers: noStore });

  const updateData: Record<string, unknown> = {};
  if (status !== undefined && status !== previous.status) {
    updateData.status = status;
    updateData.resolved_at = status === "resolved" ? new Date().toISOString() : null;
  }
  if (notes !== undefined) {
    const safeNotes = redactOperationText(notes, 2000);
    if (safeNotes !== previous.admin_notes) updateData.admin_notes = safeNotes;
  }
  if (Object.keys(updateData).length === 0) {
    return Response.json({ success: true, data: diagnosticDetail(previous) }, { headers: noStore });
  }

  let mutation = client.from("diagnostic_logs").update(updateData).eq("id", id).eq("status", previous.status);
  mutation = previous.admin_notes == null
    ? mutation.is("admin_notes", null)
    : mutation.eq("admin_notes", previous.admin_notes);
  const { data, error } = await mutation.select(diagnosticDetailColumns).maybeSingle();
  if (error) return Response.json({ error: "诊断状态暂未保存" }, { status: 503, headers: noStore });
  if (!data) return Response.json({ error: "诊断状态已更新，请刷新后再处理" }, { status: 409, headers: noStore });

  await appendAdminGovernanceAudit({
    actorId: authorization.actor.userId, actorLevel: authorization.access.adminLevel,
    targetUserId: previous.user_id, permissionKey: "logs.view", action: "diagnostic_log_followup",
    result: "success", reasonCode: "DIAGNOSTIC_FOLLOWUP_SAVED", resource: "diagnostic_log", request,
    metadata: { diagnosticLogId: id, previousStatus: previous.status, currentStatus: data.status, notesChanged: "admin_notes" in updateData },
  });
  return Response.json({ success: true, data: diagnosticDetail(data) }, { headers: noStore });
}
