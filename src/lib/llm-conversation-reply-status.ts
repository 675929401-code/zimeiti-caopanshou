import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

type PendingReplyStatus = "running" | "needs_confirmation";
export type LlmConversationReplyStatus = PendingReplyStatus | "unavailable";
export const CLAIM_LLM_CONVERSATION_ATTEMPT_RPC = "claim_llm_conversation_attempt_atomic";
const READ_LLM_CONVERSATION_REPLY_STATUSES_RPC = "read_llm_conversation_reply_statuses";

export function isLlmConversationRpcNotInstalled(error: { code?: string; message?: string } | null, rpc: string): boolean {
  return Boolean(error
    && (error.code === "PGRST202" || error.code === "42883")
    && error.message?.includes(`public.${rpc}(`));
}

/** The database validates ownership and returns only the member-facing states. */
export async function readLlmConversationReplyStatuses(
  userId: string,
  conversationIds: string[],
  retentionCutoff: string,
): Promise<ReadonlyMap<string, PendingReplyStatus> | "unavailable"> {
  const statuses = new Map<string, PendingReplyStatus>();
  if (!conversationIds.length) return statuses;
  try {
    const { data, error } = await getSupabaseAdminClient().rpc(READ_LLM_CONVERSATION_REPLY_STATUSES_RPC, {
      p_user_id: userId,
      p_conversation_ids: conversationIds,
      p_retention_cutoff: retentionCutoff,
    });
    if (error) {
      return isLlmConversationRpcNotInstalled(error, READ_LLM_CONVERSATION_REPLY_STATUSES_RPC) ? statuses : "unavailable";
    }
    if (!Array.isArray(data)) return "unavailable";

    const requested = new Set(conversationIds);
    for (const row of data) {
      if (!row || !requested.has(row.conversation_id) || statuses.has(row.conversation_id)
        || (row.reply_status !== "running" && row.reply_status !== "needs_confirmation")) return "unavailable";
      statuses.set(row.conversation_id, row.reply_status);
    }
    return statuses;
  } catch {
    return "unavailable";
  }
}

export async function readLlmConversationReplyStatus(
  userId: string,
  conversationId: string,
  retentionCutoff: string,
): Promise<LlmConversationReplyStatus | null> {
  const statuses = await readLlmConversationReplyStatuses(userId, [conversationId], retentionCutoff);
  return statuses === "unavailable" ? statuses : (statuses.get(conversationId) ?? null);
}
