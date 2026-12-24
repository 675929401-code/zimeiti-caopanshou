import { NextRequest, NextResponse } from "next/server";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { isOwnedVideoPageTask } from "@/lib/server/video-workspace-source";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { videoMemberReceipt } from "@/lib/video-member-receipt";

export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

// Only the member's internal video-page task id is accepted. No provider lookup or settlement.
export async function GET(request: NextRequest) {
  const auth = await authorizeCurrentApiUser(request);
  if (!auth.ok) return auth.response;
  const owner = auth.user.userId;
  const taskId = request.nextUrl.searchParams.get("taskId") || "";
  if (!/^[a-zA-Z0-9_-]{8,128}$/u.test(taskId)) return reply({ error: "任务编号无效" }, 400);
  try {
    const db = getSupabaseClient();
    const { data: task, error } = await db.from("video_tasks")
      .select("id,user_id,task_label,batch_id,client_request_id,status,billing_state,price_charged,billing_operation_id,billing_idempotency_key,explicitly_free,billing_exempt")
      .eq("user_id", owner).eq("id", taskId).is("history_hidden_at", null).maybeSingle();
    if (error) throw error;
    if (!task || task.user_id !== owner || task.id !== taskId || !await isOwnedVideoPageTask(owner, task)) {
      return reply({ error: "当前账号没有这条视频记录" }, 404);
    }
    const key = task.billing_idempotency_key;
    if (!key || !["completed", "failed", "cancelled"].includes(task.status)) return reply(videoMemberReceipt(task));
    const [op, entry] = await Promise.all([
      db.from("wallet_operations")
        .select("id,user_id,wallet,operation_kind,status,idempotency_key,amount,delta,legacy_transaction_id,metadata")
        .eq("user_id", owner).eq("idempotency_key", key).maybeSingle(),
      db.from("cash_transactions")
        .select("id,user_id,type,amount,reference_id,metadata,created_at,balance_after")
        .eq("user_id", owner).eq("reference_id", key).maybeSingle(),
    ]);
    if (op.error || entry.error) throw new Error("receipt_unavailable");
    return reply(videoMemberReceipt(task, op.data, entry.data));
  } catch {
    return reply({ error: "暂时无法读取原单，请稍后重试" }, 503);
  }
}
