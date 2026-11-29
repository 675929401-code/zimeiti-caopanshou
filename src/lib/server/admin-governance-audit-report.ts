import "server-only";

import { NextRequest, NextResponse } from "next/server";
import { isAdminPermissionKey } from "@/lib/admin-governance";
import { redactSecurityListText } from "@/lib/security-event-display";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const noStore = { "Cache-Control": "private, no-store" };
const outcomes = new Set(["allowed", "denied", "success", "failure"]);
const safeIdentifier = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u;
const eventColumns = "id,actor_id,actor_level,target_user_id,permission_key,action,result,reason_code,resource,request_path,request_method,request_ip,created_at";
const pageSize = 20;

function invalidFilters() {
  return NextResponse.json({ code: "ADMIN_AUDIT_FILTER_INVALID", error: "审计筛选条件无效，请核对操作编号或操作者" }, { status: 400, headers: noStore });
}

function csvCell(value: unknown) {
  let text = value == null ? "" : String(value);
  if (/^[\t\r\n]|^[\s\uFEFF]*[=+\-@]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export async function readAdminGovernanceAudit(request: NextRequest, exportCsv: boolean) {
  const filters = request.nextUrl.searchParams;
  const action = filters.get("action")?.trim() || "";
  const actor = filters.get("actorId")?.trim() || "";
  const target = filters.get("targetId")?.trim() || "";
  const result = filters.get("result") || "";
  const pageInput = filters.get("page") || "1";
  const requestedSnapshot = filters.get("snapshotAt") || "";
  const snapshotAt = requestedSnapshot || new Date().toISOString();
  const timestamp = Date.parse(snapshotAt);
  if (
    (action && !safeIdentifier.test(action)) || (actor && !safeIdentifier.test(actor)) || (target && !safeIdentifier.test(target))
    || (result && !outcomes.has(result)) || !/^[1-9]\d{0,4}$/u.test(pageInput)
    || !Number.isFinite(timestamp) || timestamp > Date.now()
    || new Date(timestamp).toISOString() !== snapshotAt
  ) return invalidFilters();

  const page = Number(pageInput);
  const from = (page - 1) * pageSize;
  let query = getSupabaseAdminClient().from("admin_governance_audit")
    .select(exportCsv ? eventColumns : eventColumns + ",metadata", { count: "exact" }).lte("created_at", snapshotAt);
  if (action) query = query.eq("action", action);
  if (actor) query = query.eq("actor_id", actor);
  if (target) query = query.eq("target_user_id", target);
  if (result) query = query.eq("result", result);
  const response = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize - 1);

  if (response.error) {
    return NextResponse.json({ code: "ADMIN_AUDIT_READ_FAILED", error: "审计记录暂时不可读取，请重新查询" }, { status: 503, headers: noStore });
  }
  const rows: Record<string, unknown>[] = response.data || [];
  if (!exportCsv) {
    const projected = rows.map(({ metadata, ...row }) => {
      if (!["admin_permissions_update", "admin_infrastructure_grants_restricted"].includes(String(row.action)) || !metadata || typeof metadata !== "object") return row;
      const change = metadata as Record<string, unknown>;
      const keys = (value: unknown) => Array.isArray(value) ? value.filter(isAdminPermissionKey).slice(0, 40) : [];
      const before = keys(change.old_permission_keys);
      const after = keys(change.permission_keys ?? change.new_permission_keys);
      const hasBefore = Array.isArray(change.old_permission_keys);
      return { ...row, grantChange: {
        added: hasBefore ? after.filter((key) => !before.includes(key)) : [],
        removed: hasBefore ? before.filter((key) => !after.includes(key)) : [],
        reason: redactSecurityListText(change.reason, { fallback: "", maxLength: 300 }),
      } };
    });
    return NextResponse.json({ rows: projected, page, pageSize, snapshotAt, total: response.count || 0 }, { headers: noStore });
  }

  const columns = ["事件号", "时间", "操作者", "角色", "对象", "权限", "操作", "结果", "原因", "来源", "请求方式"];
  const csvRows = rows.map(row => [
    row.id, row.created_at, row.actor_id, row.actor_level, row.target_user_id, row.permission_key,
    row.action, row.result, row.reason_code, row.resource, row.request_method,
  ]);
  const body = "\uFEFF" + [columns, ...csvRows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new NextResponse(body, { headers: {
    ...noStore,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="admin-audit-page-' + page + '.csv"',
  } });
}
