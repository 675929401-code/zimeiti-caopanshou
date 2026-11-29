import { createHmac } from "node:crypto";
import { FORMATTER_OPERATION_ID, readFormatterRecord } from "@/app/formatter/history-save-receipt";
import { getJwtSecretString } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import {
  getFormatterHistoryStats,
  TEXT_HISTORY_LIMITS,
  validateHistoryRules,
  validateHistoryTitle,
  validateRequiredHistoryText,
} from "@/lib/text-history-validation";

export const dynamic = "force-dynamic";
const privateNoStore = <T extends Response>(response: T): T => {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};
const storageUnavailable = () => privateNoStore(NextResponse.json({
  error: "排版历史服务暂时不可用",
  code: "FORMATTER_HISTORY_STORAGE_UNAVAILABLE",
}, { status: 503 }));
const invalidPayload = (result: { code: string; message: string }) => privateNoStore(NextResponse.json({
  error: result.message,
  code: result.code,
}, { status: result.code.endsWith("TOO_LARGE") ? 413 : 400 }));

const invalidOperation = () => privateNoStore(NextResponse.json({
  error: "保存编号格式不正确",
  code: "FORMATTER_OPERATION_ID_INVALID",
}, { status: 400 }));

type FormatterSavePayload = {
  title: string | null;
  original_text: string;
  result_text: string;
  rules: Record<string, unknown>;
  char_count: number;
  line_count: number;
};

function canonicalJson(input: unknown) {
  return JSON.stringify(input, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

// A renewed login can sign the same draft differently. Only the owner's retained
// draft can establish equivalence. Recovery never writes a receipt or a draft.
async function checkRetainedDraft(userId: string, operationId: string, payload: FormatterSavePayload) {
  const db = getSupabaseAdminClient();
  const readReceipt = () => db.rpc("formatter_save_operation", { p_user_id: userId, p_operation_id: operationId });
  const first = await readReceipt();
  if (first.error || first.data?.operation_id !== operationId) return null;
  if (first.data.state === "deleted" || first.data.state === "expired") return first.data;
  const record = first.data.state === "saved" && readFormatterRecord(first.data.record);
  if (!record) return null;

  const { data: draft, error } = await db.from("formatter_history")
    .select("title, original_text, result_text, rules")
    .eq("user_id", userId).eq("id", record.id).maybeSingle();
  if (error) return null;

  // Deletion or expiry during the comparison must win over a retry.
  const last = await readReceipt();
  if (last.error || last.data?.operation_id !== operationId) return null;
  if (last.data.state === "deleted" || last.data.state === "expired") return last.data;
  if (!draft || last.data.state !== "saved" || last.data.record?.id !== record.id) return null;
  if (draft.title === payload.title && draft.original_text === payload.original_text
    && draft.result_text === payload.result_text && canonicalJson(draft.rules) === canonicalJson(payload.rules)) {
    return last.data;
  }
  return { state: "conflict", operation_id: operationId };
}

async function resolveSaveOperation(userId: string, operationId: string, payload?: FormatterSavePayload) {
  const identity = payload && createHmac("sha256", getJwtSecretString())
    .update(canonicalJson(["formatter-history:v1", userId, operationId, payload.title,
      payload.original_text, payload.result_text, payload.rules]))
    .digest("hex");
  const { data, error } = await getSupabaseAdminClient().rpc("formatter_save_operation", {
    p_user_id: userId,
    p_operation_id: operationId,
    ...(payload ? {
      p_request_identity: identity,
      p_title: payload.title,
      p_original_text: payload.original_text,
      p_result_text: payload.result_text,
      p_rules: payload.rules,
      p_char_count: payload.char_count,
      p_line_count: payload.line_count,
    } : {}),
  });

  if (error?.code === "PGRST202" && error.message.includes("formatter_save_operation")) {
    // PostgREST confirmed the RPC was never executed. A new client may use the old save once.
    return privateNoStore(NextResponse.json({ operation_id: operationId, state: "legacy_only" }, { status: 501 }));
  }
  if (error || !data || data.operation_id !== operationId) {
    console.error("[formatter-history] save operation unavailable", error?.code ?? "INVALID_RECEIPT");
    return storageUnavailable();
  }
  const receipt = data.state === "conflict" && payload ? await checkRetainedDraft(userId, operationId, payload) : data;
  if (!receipt) return storageUnavailable();
  const state = receipt.state;
  if (state === "saved" && !readFormatterRecord(receipt.record)) return storageUnavailable();
  const statuses: Record<string, number> = {
    saved: 200,
    not_written: 200,
    deleted: 410,
    expired: 410,
    clock_skew: 422,
    conflict: 409,
  };
  if (!Object.hasOwn(statuses, state)) return storageUnavailable();
  return privateNoStore(NextResponse.json(receipt, { status: statuses[state] }));
}

/* GET /api/formatter/history — 获取当前用户的历史记录 */
export async function GET(req: NextRequest) {
  const authorization = await authorizeCurrentApiUser(req);
  if (!authorization.ok) return privateNoStore(authorization.response);
  const auth = authorization.user;
  const userId = auth.userId as string;
  const operationId = req.nextUrl.searchParams.get("operation_id");
  if (operationId !== null) {
    return FORMATTER_OPERATION_ID.test(operationId) ? resolveSaveOperation(userId, operationId) : invalidOperation();
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("formatter_history")
    .select("id, title, char_count, line_count, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[formatter-history] list failed", error.message);
    return storageUnavailable();
  }
  return privateNoStore(NextResponse.json({ records: data, history: data }));
}

/* POST /api/formatter/history — 保存一条记录 */
export async function POST(req: NextRequest) {
  const authorization = await authorizeCurrentApiUser(req);
  if (!authorization.ok) return privateNoStore(authorization.response);
  const auth = authorization.user;

  let body: unknown;
  try { body = await req.json(); } catch {
    return privateNoStore(NextResponse.json({ error: "无效请求体", code: "INVALID_JSON_BODY" }, { status: 400 }));
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return privateNoStore(NextResponse.json({ error: "无效请求体", code: "INVALID_JSON_BODY" }, { status: 400 }));
  }
  const payload = body as Record<string, unknown>;
  const title = validateHistoryTitle(payload.title);
  if (!title.ok) return invalidPayload(title);
  const originalText = validateRequiredHistoryText(payload.original_text, "原文", TEXT_HISTORY_LIMITS.originalTextChars);
  if (!originalText.ok) return invalidPayload(originalText);
  const resultText = validateRequiredHistoryText(payload.result_text, "排版结果", TEXT_HISTORY_LIMITS.resultTextChars);
  if (!resultText.ok) return invalidPayload(resultText);
  const rules = validateHistoryRules(payload.rules);
  if (!rules.ok) return invalidPayload(rules);
  const stats = getFormatterHistoryStats(resultText.value);

  const userId = auth.userId as string;
  const record: FormatterSavePayload = {
    title: title.value,
    original_text: originalText.value,
    result_text: resultText.value,
    rules: rules.value,
    char_count: stats.charCount,
    line_count: stats.lineCount,
  };
  if (payload.operation_id !== undefined) {
    if (typeof payload.operation_id !== "string" || !FORMATTER_OPERATION_ID.test(payload.operation_id)) return invalidOperation();
    return resolveSaveOperation(userId, payload.operation_id, record);
  }

  // Older callers omit the request identifier and keep their existing response contract.
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("formatter_history")
    .insert({ user_id: userId, ...record })
    .select("id, title, rules, char_count, line_count, created_at")
    .single();

  if (error) {
    console.error("[formatter-history] create failed", error.message);
    return storageUnavailable();
  }
  return privateNoStore(NextResponse.json({ record: data }));
}

/* DELETE /api/formatter/history?id=xxx — 删除当前用户的记录 */
export async function DELETE(req: NextRequest) {
  const authorization = await authorizeCurrentApiUser(req);
  if (!authorization.ok) return privateNoStore(authorization.response);
  const auth = authorization.user;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return privateNoStore(NextResponse.json({ error: "缺少 id", code: "HISTORY_ID_REQUIRED" }, { status: 400 }));

  const supabase = getSupabaseAdminClient();
  // 只能删除自己的记录
  const { error } = await supabase.from("formatter_history").delete().eq("id", id).eq("user_id", auth.userId as string);
  if (error) {
    console.error("[formatter-history] delete failed", error.message);
    return storageUnavailable();
  }
  return privateNoStore(NextResponse.json({ success: true }));
}
