import { NextRequest, NextResponse } from "next/server";

import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const orderPattern = /^[a-zA-Z0-9_-]{1,128}$/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const dispositions = new Set(["keep", "follow_up", "handled"]);
const providerStates = new Set(["pending", "refunded", "rejected", "chargeback"]);

function result(payload: object, status = 200) {
  return NextResponse.json(payload, { status, headers });
}

async function readReviewInput(request: NextRequest): Promise<Record<string, unknown> | null> {
  const stream = request.body?.getReader();
  if (!stream) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) {
        await stream.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  } finally {
    stream.releaseLock();
  }
}

export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "billing.view", { operation: "membership_refund_review_read" });
  if (!auth.ok) return auth.response;
  const id = request.nextUrl.searchParams.get("order")?.trim() || "";
  if (!orderPattern.test(id)) return result({ error: "请输入有效的会员订单号。" }, 400);
  const { data, error } = await getSupabaseAdminClient().rpc("read_membership_refund_review", { p_trade_order_id: id });
  if (error) return result({ error: "会员退款复核资料暂不可读，请重试。" }, 503);
  return data ? result({ review: data }) : result({ error: "找不到该会员订单。" }, 404);
}

export async function POST(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "wallet.adjust", {
    requireStepUp: true, operation: "membership_refund_review_record",
  });
  if (!auth.ok) return auth.response;
  const input = await readReviewInput(request);
  const orderId = String(input?.orderId ?? "").trim();
  const requestKey = request.headers.get("idempotency-key")?.trim() || "";
  const previousId = input?.previousId;
  const field = (name: string) => typeof input?.[name] === "string" ? input[name].trim() : "";
  const decision = {
    channel: field("channel"),
    reference: field("reference"),
    amount: field("amount") || null,
    rights: field("rights"),
    wallet: field("wallet"),
    invitation: field("invitation"),
    note: field("note"),
  };
  const withAmount = decision.channel === "refunded" || decision.channel === "chargeback";
  if (!input || !orderPattern.test(orderId) || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(requestKey)
    || !(previousId === null || (typeof previousId === "string" && uuidPattern.test(previousId)))
    || !providerStates.has(decision.channel) || !dispositions.has(decision.rights)
    || !dispositions.has(decision.wallet) || !dispositions.has(decision.invitation)
    || decision.note.length < 4 || decision.note.length > 500 || decision.reference.length > 120
    || (decision.channel !== "pending" && !decision.reference)
    || (withAmount ? !decision.amount || !/^\d{1,8}(\.\d{1,2})?$/u.test(decision.amount) : decision.amount !== null)) {
    return result({ error: "请核对渠道回执、金额和复核说明。" }, 400);
  }
  const { data, error } = await getSupabaseAdminClient().rpc("record_membership_refund_review", {
    p_trade_order_id: orderId, p_actor_id: auth.actor.userId, p_request_key: requestKey,
    p_previous_id: previousId, p_decision: decision,
  });
  if (!error && data?.id) return result({ success: true, receipt: data });
  const message = String(error?.message || "");
  if (message.includes("_STALE") || message.includes("_CONFLICT")) {
    return result({ error: "复核记录已更新或操作编号冲突，请重新读取原单。", code: "REVIEW_CONFLICT" }, 409);
  }
  if (message.includes("_NOT_FOUND")) return result({ error: "找不到该会员订单。" }, 404);
  if (message.includes("_PAYMENT_REQUIRED")) return result({ error: "原单缺少已确认的支付凭证，请先核对收款。" }, 409);
  if (message.includes("_AMOUNT")) return result({ error: "退款或拒付金额须大于零，并且不能超过原单实付金额。" }, 422);
  return result({ error: "复核回执未取到，请使用同一份资料重试。" }, 503);
}
