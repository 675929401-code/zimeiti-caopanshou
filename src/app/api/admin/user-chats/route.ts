import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { CONVERSATION_CONTENT_RETENTION_DAYS } from "@/lib/media-retention-policy";
import { appendAdminGovernanceAudit, authorizeAdminCapability } from "@/lib/server/admin-governance-authority";

const ADMIN_USER_SEARCH_COLUMNS = ["display_name", "username", "phone", "email"] as const;
const ADMIN_CONVERSATION_BATCH_SIZE = 150;
const ADMIN_MESSAGE_COUNT_CONVERSATION_BATCH_SIZE = 100;
const MEMBER_CONTENT_PERMISSION = "member_content.view";
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

function memberChatAccounts(db: ReturnType<typeof getSupabaseClient>, columns = "id") {
  return db.from("users").select(columns).neq("role", "admin");
}

/**
 * Escape a literal value for a PostgreSQL ILIKE pattern embedded in a
 * PostgREST logical filter. Backslash is both PostgreSQL's default LIKE escape
 * character and PostgREST's quoted-value escape character, so it must be
 * escaped first.
 */
function escapeAdminUserSearchLiteral(value: string): string {
  return value
    .replace(/\\/gu, "\\\\\\\\")
    .replace(/"/gu, '\\"')
    .replace(/[%_]/gu, "\\\\$&");
}

/**
 * PostgREST treats commas and parentheses as logical-filter grammar unless the
 * value is quoted. Keep the outer % signs as contains wildcards while escaping
 * user-supplied % and _ so the search itself remains literal.
 */
function buildAdminUserSearchFilter(value: string): string {
  const pattern = `"%${escapeAdminUserSearchLiteral(value)}%"`;
  return ADMIN_USER_SEARCH_COLUMNS
    .map((column) => `${column}.ilike.${pattern}`)
    .join(",");
}

type AdminConversationScopeQuery = {
  eq: (column: string, value: string) => AdminConversationScopeQuery;
  gt: (column: string, value: string) => AdminConversationScopeQuery;
};

function adminChatRetentionCutoff(now = Date.now()) {
  return new Date(now - CONVERSATION_CONTENT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** Apply retention and the agent filter before resolving member ownership. */
function applyAdminConversationScope<T extends AdminConversationScopeQuery>(
  query: T,
  agentId: string,
  retentionCutoff: string,
): T {
  let scopedQuery = query.gt("updated_at", retentionCutoff) as T;
  if (agentId) {
    scopedQuery = scopedQuery.eq("agent_id", agentId) as T;
  }
  return scopedQuery;
}

type AdminConversationUsageRow = {
  id: string;
  agent_id: string | null;
  updated_at: string | null;
};

type AdminConversationListRow = AdminConversationUsageRow & {
  user_id: string | null;
  source: string | null;
  created_at: string | null;
};

type AdminAgentUsageBucket = {
  agentId: string;
  agentName: string;
  conversationCount: number;
  messageCount: number;
  lastUsed: string;
  conversationIds: string[];
};

type AdminAgentUsageDto = Omit<AdminAgentUsageBucket, "conversationIds">;

function createAdminAgentUsageBuckets(
  conversations: readonly AdminConversationUsageRow[],
  agentNameMap: Readonly<Record<string, string>>,
): Record<string, AdminAgentUsageBucket> {
  const buckets: Record<string, AdminAgentUsageBucket> = {};
  conversations.forEach((conversation) => {
    const agentId = conversation.agent_id;
    if (!agentId) return;

    const updatedAt = conversation.updated_at || "";
    const bucket = buckets[agentId] || {
      agentId,
      agentName: agentNameMap[agentId] || "未知智能体",
      conversationCount: 0,
      messageCount: 0,
      lastUsed: updatedAt,
      conversationIds: [],
    };
    bucket.conversationCount += 1;
    bucket.conversationIds.push(conversation.id);
    if (updatedAt > bucket.lastUsed) {
      bucket.lastUsed = updatedAt;
    }
    buckets[agentId] = bucket;
  });
  return buckets;
}

function finalizeAdminAgentUsage(
  buckets: Readonly<Record<string, AdminAgentUsageBucket>>,
  messageCountMap: Readonly<Record<string, number>>,
): AdminAgentUsageDto[] {
  return Object.values(buckets)
    .map((bucket) => ({
      agentId: bucket.agentId,
      agentName: bucket.agentName,
      conversationCount: bucket.conversationCount,
      messageCount: messageCountMap[bucket.agentId] || 0,
      lastUsed: bucket.lastUsed,
    }))
    .sort((left, right) =>
      right.conversationCount - left.conversationCount
      || right.messageCount - left.messageCount
      || left.agentName.localeCompare(right.agentName, "zh-CN"),
    );
}

/** 管理员查看学员聊天记录
 * GET /api/admin/user-chats?user_id=xxx&agent_id=xxx&conversation_id=xxx&page=1&pageSize=20
 */
export async function GET(req: NextRequest) {
  try {
    const authorization = await authorizeAdminCapability(req, MEMBER_CONTENT_PERMISSION, {
      operation: "member_content",
    });
    if (!authorization.ok) {
      authorization.response.headers.set("Cache-Control", PRIVATE_HEADERS["Cache-Control"]);
      return authorization.response;
    }

    const supabase = getSupabaseClient();
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("user_id");
    const agentId = searchParams.get("agent_id");
    const conversationId = searchParams.get("conversation_id");
    const page = Number(searchParams.get("page") ?? 1);
    const pageSize = Number(searchParams.get("pageSize") ?? 20);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize)
      || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(page * pageSize)) {
      return NextResponse.json({ error: "分页参数无效" }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const retentionCutoff = adminChatRetentionCutoff();
    const notFound = () => NextResponse.json(
      { error: "记录不存在或无权限", code: "MEMBER_CHAT_NOT_FOUND" },
      { status: 404, headers: PRIVATE_HEADERS },
    );

    // 模式0：列出所有学员的会话（管理员全局视图）
    if (!userId && !conversationId) {
      const userName = searchParams.get("user_name") || "";
      const agentFilter = searchParams.get("agent_id") || "";

      const ownerLabels = new Map<string, string | null>();
      const convData: Array<AdminConversationListRow & { user_id: string }> = [];
      const allAgentStats: AdminConversationUsageRow[] = [];
      const firstOnPage = (page - 1) * pageSize;
      let convCount = 0;

      // Scan retained conversations in display order and resolve only their owners.
      // Bounded batches keep both result sizes and the owner filter URL small.
      for (let offset = 0; ; offset += ADMIN_CONVERSATION_BATCH_SIZE) {
        const { data, error } = await applyAdminConversationScope(
          supabase.from("conversations").select("id, user_id, agent_id, source, created_at, updated_at"),
          agentFilter,
          retentionCutoff,
        )
          .order("updated_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + ADMIN_CONVERSATION_BATCH_SIZE - 1);
        if (error) throw error;

        const batch = (data || []) as AdminConversationListRow[];
        const ownerIds = [...new Set(batch.flatMap(({ user_id }) =>
          user_id && !ownerLabels.has(user_id) ? [user_id] : []))];
        if (ownerIds.length) {
          let accounts = memberChatAccounts(supabase, "id, display_name, username, phone, email").in("id", ownerIds);
          if (userName) accounts = accounts.or(buildAdminUserSearchFilter(userName));
          const owners = await accounts;
          if (owners.error) throw owners.error;
          // A failed search, missing user or administrator must never appear in the member list.
          for (const id of ownerIds) ownerLabels.set(id, null);
          for (const owner of owners.data || []) {
            ownerLabels.set(owner.id, owner.display_name || owner.username || owner.phone || owner.email || "未知");
          }
        }

        for (const conversation of batch) {
          if (!conversation.user_id || !ownerLabels.get(conversation.user_id)) continue;
          if (convCount >= firstOnPage && convData.length < pageSize) {
            convData.push({ ...conversation, user_id: conversation.user_id });
          }
          convCount += 1;
          if (conversation.agent_id) {
            allAgentStats.push({
              id: conversation.id,
              agent_id: conversation.agent_id,
              updated_at: conversation.updated_at,
            });
          }
        }
        if (batch.length < ADMIN_CONVERSATION_BATCH_SIZE) break;
      }

      // 名称映射同时覆盖当前页和统计范围内的全部智能体。
      const agentIds = [...new Set([
        ...convData.map((conversation) => conversation.agent_id),
        ...allAgentStats.map((conversation) => conversation.agent_id),
      ].filter((agentId): agentId is string => typeof agentId === "string" && agentId.length > 0))];
      const agentNameMap: Record<string, string> = {};
      if (agentIds.length > 0) {
        const { data: agents, error: agentsError } = await supabase
          .from("agents")
          .select("id, name")
          .in("id", agentIds);
        if (agentsError) {
          return NextResponse.json({ error: agentsError.message }, { status: 500 });
        }
        (agents || []).forEach((a: any) => { agentNameMap[a.id] = a.name; });
      }

      // 批量获取消息数和最后消息（通过单次查询优化）
      const conversationOwners = new Map<string, string>(
        convData.map((conversation) => [conversation.id, conversation.user_id] as const),
      );
      const convIds = [...conversationOwners.keys()];
      const msgCountMap: Record<string, number> = {};
      const lastMsgMap: Record<string, string> = {};

      if (convIds.length > 0) {
        // 消息计数
        const { data: msgCounts } = await supabase
          .from("conversation_messages")
          .select("conversation_id, user_id")
          .in("conversation_id", convIds)
          .gt("created_at", retentionCutoff);
        (msgCounts || []).forEach((m: any) => {
          if (conversationOwners.get(m.conversation_id) !== m.user_id) return;
          msgCountMap[m.conversation_id] = (msgCountMap[m.conversation_id] || 0) + 1;
        });

        // 每个会话最后一条用户消息
        const { data: lastMsgs } = await supabase
          .from("conversation_messages")
          .select("conversation_id, user_id, content")
          .in("conversation_id", convIds)
          .eq("role", "user")
          .gt("created_at", retentionCutoff)
          .order("created_at", { ascending: false });
        (lastMsgs || []).forEach((m: any) => {
          if (conversationOwners.get(m.conversation_id) !== m.user_id) return;
          if (!lastMsgMap[m.conversation_id] && m.content) {
            lastMsgMap[m.conversation_id] = typeof m.content === "string" ? m.content.slice(0, 60) : "";
          }
        });
      }

      const conversations = convData.map((conv) => ({
        id: conv.id,
        userId: conv.user_id,
        userName: ownerLabels.get(conv.user_id) || "未知",
        agentName: (conv.agent_id && agentNameMap[conv.agent_id]) || "未知智能体",
        agentId: conv.agent_id || "",
        source: conv.source || "llm",
        createdAt: conv.created_at,
        updatedAt: conv.updated_at,
        messageCount: msgCountMap[conv.id] || 0,
        lastMessage: lastMsgMap[conv.id] || "",
      }));

      // 智能体使用统计（与列表同范围，但不受分页影响）
      const agentUsageBuckets = createAdminAgentUsageBuckets(allAgentStats, agentNameMap);
      const messageCountResults = await Promise.all(
        Object.values(agentUsageBuckets).map(async (bucket) => {
          let messageCount = 0;
          for (
            let offset = 0;
            offset < bucket.conversationIds.length;
            offset += ADMIN_MESSAGE_COUNT_CONVERSATION_BATCH_SIZE
          ) {
            const conversationIdBatch = bucket.conversationIds.slice(
              offset,
              offset + ADMIN_MESSAGE_COUNT_CONVERSATION_BATCH_SIZE,
            );
            const { count, error } = await supabase
              .from("conversation_messages")
              .select("id", { count: "exact", head: true })
              .in("conversation_id", conversationIdBatch)
              .gt("created_at", retentionCutoff);
            if (error) {
              return { agentId: bucket.agentId, messageCount: 0, error };
            }
            messageCount += count || 0;
          }
          return { agentId: bucket.agentId, messageCount, error: null };
        }),
      );
      const messageCountError = messageCountResults.find((result) => result.error)?.error;
      if (messageCountError) {
        return NextResponse.json({ error: messageCountError.message }, { status: 500 });
      }
      const agentMessageCountMap = Object.fromEntries(
        messageCountResults.map((result) => [result.agentId, result.messageCount]),
      );
      const agentUsage = finalizeAdminAgentUsage(agentUsageBuckets, agentMessageCountMap);

      return NextResponse.json({
        conversations,
        total: convCount,
        page,
        pageSize,
        agentUsage,
      }, { headers: PRIVATE_HEADERS });
    }

    // 模式1：查看学员的会话列表
    if (userId && !conversationId) {
      const account = await memberChatAccounts(supabase).eq("id", userId).maybeSingle();
      if (account.error) throw account.error;
      if (!account.data) return notFound();

      let query = supabase
        .from("conversations")
        .select("id, agent_id, source, created_at, updated_at", { count: "exact" })
        .eq("user_id", userId)
        .gt("updated_at", retentionCutoff)
        .order("updated_at", { ascending: false })
        .range((page - 1) * pageSize, page * pageSize - 1);

      if (agentId) {
        query = query.eq("agent_id", agentId);
      }

      const { data, count, error } = await query;
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Get agent names and message info for each conversation
      const conversations = await Promise.all((data || []).map(async (conv: any) => {
        // Get agent name
        let agentName = "";
        if (conv.agent_id) {
          const { data: agent } = await supabase
            .from("agents")
            .select("name")
            .eq("id", conv.agent_id)
            .single();
          agentName = agent?.name || "";
        }

        // Get message count
        const { count: msgCount } = await supabase
          .from("conversation_messages")
          .select("id", { count: "exact", head: true })
          .eq("conversation_id", conv.id)
          .eq("user_id", userId)
          .gt("created_at", retentionCutoff);

        // Get last user message
        const { data: lastMsg } = await supabase
          .from("conversation_messages")
          .select("content")
          .eq("conversation_id", conv.id)
          .eq("user_id", userId)
          .eq("role", "user")
          .gt("created_at", retentionCutoff)
          .order("created_at", { ascending: false })
          .limit(1);

        const lastContent = lastMsg?.[0]?.content || "";
        const truncatedLast = typeof lastContent === "string" ? lastContent.slice(0, 60) : "";

        return {
          id: conv.id,
          agentName,
          agentId: conv.agent_id || "",
          source: conv.source || "llm",
          createdAt: conv.created_at,
          updatedAt: conv.updated_at,
          messageCount: msgCount || 0,
          lastMessage: truncatedLast,
        };
      }));

      return NextResponse.json({
        conversations,
        total: count || 0,
        page,
        pageSize,
      });
    }

    // 模式2：查看某个会话的消息内容
    if (conversationId) {
      let scopedConversation = supabase
        .from("conversations")
        .select("user_id")
        .eq("id", conversationId)
        .gt("updated_at", retentionCutoff);
      if (userId) scopedConversation = scopedConversation.eq("user_id", userId);
      if (agentId) scopedConversation = scopedConversation.eq("agent_id", agentId);
      const conversation = await scopedConversation.maybeSingle();
      if (conversation.error) throw conversation.error;
      const ownerId: string | undefined = conversation.data?.user_id;
      if (!ownerId) return notFound();
      const account = await memberChatAccounts(supabase).eq("id", ownerId).maybeSingle();
      if (account.error) throw account.error;
      if (!account.data) return notFound();

      const { data: messages, error } = await supabase
        .from("conversation_messages")
        .select("id, role, content, created_at")
        .eq("conversation_id", conversationId)
        .eq("user_id", ownerId)
        .gt("created_at", retentionCutoff)
        .order("created_at", { ascending: true });

      if (error) throw error;
      const logged = await appendAdminGovernanceAudit({
        actorId: authorization.actor.userId,
        actorLevel: authorization.access.adminLevel,
        targetUserId: ownerId,
        permissionKey: MEMBER_CONTENT_PERMISSION,
        action: "member_chat_detail_read",
        resource: "member_chat",
        result: "success",
        request: req,
        metadata: { conversationId },
      });
      if (!logged) {
        return NextResponse.json(
          { error: "聊天查阅记录暂无法保存，请稍后再试", code: "MEMBER_CHAT_AUDIT_UNAVAILABLE" },
          { status: 503, headers: PRIVATE_HEADERS },
        );
      }
      return NextResponse.json({
        messages: messages || [],
      }, { headers: PRIVATE_HEADERS });
    }

    return NextResponse.json({ error: "缺少参数" }, { status: 400 });
  } catch (err) {
    console.error("[admin/user-chats] Error:", err);
    return NextResponse.json({ error: "服务器错误" }, { status: 500 });
  }
}
