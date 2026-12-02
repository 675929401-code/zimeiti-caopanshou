import { NextRequest, NextResponse } from "next/server";
import { authorizeToken, getTokenFromHeaders } from "@/lib/auth";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { feedbackPath, feedbackReference, feedbackStatuses, feedbackUuid } from "@/lib/member-feedback";

import { readMemberFeedbackRecord } from "./member-feedback-record";

const columns = "id,summary,status,page_path,reference_id,revision,created_at,updated_at";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (error: string, status: number) => json({ error }, status);

export async function memberFeedback(request: NextRequest, admin: boolean) {
  const write = request.method === "POST";
  let actor: string;
  let adminPermissions: string[] = [];
  if (admin) {
    const access = await authorizeAdminCapability(request, write ? "members.manage" : "members.view", {
      operation: write ? "member_feedback_reply" : "member_feedback_read", requireStepUp: write,
    });
    if (!access.ok) return access.response;
    actor = access.actor.userId;
    adminPermissions = access.access.permissionKeys;
  } else {
    const token = getTokenFromHeaders(request.headers);
    if (!token) return fail("请先登录", 401);
    const identity = await authorizeToken(token);
    if (!identity.ok) return fail(identity.error, identity.status);
    actor = identity.actor.userId;
  }
  const db = getSupabaseAdminClient();
  if (write) {
    const body = await request.json().catch(() => null);
    if (!body || !feedbackUuid.test(String(body.ticket || "")) || !feedbackUuid.test(String(body.event || ""))) return fail("反馈编号无效", 400);
    const action = body.action;
    if (!(admin ? action === "reply" : ["create","resolve","reopen"].includes(action))) return fail("操作无效", 400);
    const message = action === "resolve" ? "" : typeof body.message === "string" ? body.message.trim() : "";
    const path = action === "create" ? feedbackPath(body.path) : null;
    if (message.length > 2000 || (action !== "resolve" && !message) || (action === "create" && !path)
      || (action !== "create" && (!Number.isSafeInteger(body.revision) || body.revision < 1))) return fail("请检查反馈内容和页面信息", 400);
    const { error } = await db.rpc("apply_member_feedback", { p_actor: actor, p_action: action, p_ticket: body.ticket,
      p_event: body.event, p_body: message, p_revision: action === "create" ? 0 : body.revision, p_path: path,
      p_reference: action === "create" ? feedbackReference(body.reference) : null });
    if (error?.message.includes("FEEDBACK_NOT_FOUND")) return fail("反馈不存在或无权查看", 404);
    if (error?.message.includes("FEEDBACK_CONFLICT")) return fail("记录已更新，请刷新后查看", 409);
    if (error) return fail("反馈暂时未能确认保存，请重试", 503);
    return json({ id: body.ticket });
  }
  const params = request.nextUrl.searchParams;
  if (params.get("view") === "record") {
    if (!admin || !adminPermissions.includes("member_content.view")) return fail("当前账号无权查看会员业务原单", 403);
    const ticket = params.get("id") || "";
    const page = Number(params.get("page") || 0);
    if (!feedbackUuid.test(ticket) || !Number.isSafeInteger(page) || page < 0 || page > 100000) {
      return fail("反馈编号或页码无效", 400);
    }
    const result = await db.from("member_feedback").select("member_id,page_path,reference_id").eq("id", ticket).maybeSingle();
    if (result.error) return fail("反馈关联暂时无法读取", 503);
    if (!result.data) return fail("反馈不存在或无权查看", 404);
    try {
      const { member_id, page_path, reference_id } = result.data;
      return json(await readMemberFeedbackRecord(db, member_id, page_path, reference_id, page, adminPermissions.includes("billing.view")));
    } catch {
      return fail("关联原单暂时无法读取，请重试", 503);
    }
  }
  let query = db.from("member_feedback").select(admin ? columns + ",member_id,users(display_name,username)" : columns);
  if (!admin) query = query.eq("member_id", actor);
  const id = params.get("id");
  if (id !== null) {
    if (!feedbackUuid.test(id)) return fail("反馈编号无效", 400);
    const { data, error } = await query.eq("id", id).maybeSingle();
    if (error) return fail("反馈暂时无法读取", 503);
    if (!data) return fail("反馈不存在或无权查看", 404);
    const events = [];
    const pageSize = 200;
    for (let start = 1; start <= data.revision; start += pageSize) {
      const end = Math.min(start + pageSize - 1, data.revision);
      const history = await db.from("member_feedback_events").select("id,revision,action,body,created_at")
        .eq("ticket_id", id).gte("revision", start).lte("revision", end).order("revision");
      if (history.error || history.data?.length !== end - start + 1) return fail("反馈记录暂时无法完整读取，请刷新", 503);
      events.push(...history.data);
    }
    return json({ ticket: publicTicket(data, admin), events });
  }
  const status = params.get("status");
  if (status && Object.hasOwn(feedbackStatuses, status)) query = query.eq("status", status);
  const page = Number(params.get("page") || 0);
  const limit = Number(params.get("limit") || 20);
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 20) return fail("分页参数无效", 400);
  const offset = page * limit;
  const { data, error } = await query.order("updated_at", { ascending: false }).order("id").range(offset, offset + limit);
  if (error) return fail("反馈列表暂时无法读取", 503);
  return json({ tickets: (data || []).slice(0, limit).map((row: Record<string, unknown>) => publicTicket(row)), hasMore: (data || []).length > limit });
}

function publicTicket(row: Record<string, unknown>, includeMember = false) {
  const { users, member_id, ...ticket } = row;
  if (includeMember && member_id) ticket.member_id = member_id;
  const member = users as { display_name?: string; username?: string } | undefined;
  return member ? { ...ticket, member_name: member.display_name || member.username } : ticket;
}
