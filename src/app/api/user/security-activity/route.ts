import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { analyzeUserAgent } from "@/lib/server/security-event-investigation";
import { getSupabaseClient } from "@/storage/database/supabase-client";

const HISTORY_LIMIT = 4;
const responseHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const access = await authorizeCurrentApiUser(request);
  if (!access.ok) return access.response;

  try {
    const { data, error } = await getSupabaseClient()
      .from("login_logs")
      .select("id,created_at,login_method,status,user_agent")
      .eq("user_id", access.user.userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(HISTORY_LIMIT);

    if (error || !data) throw new Error("LOGIN_ACTIVITY_UNAVAILABLE");

    const records = data.map((row: Record<string, unknown>) => {
      const { os, browser } = analyzeUserAgent(row.user_agent);
      return {
        id: String(row.id),
        createdAt: typeof row.created_at === "string" ? row.created_at : "",
        method: row.login_method === "password" || row.login_method === "email_code" ? row.login_method : "unknown",
        status: row.status === "success" || row.status === "failed" ? row.status : "unknown",
        device: [os.name, browser.name].filter(name => name !== "未知").join(" / ") || "设备未识别",
      };
    });
    return Response.json({ records }, { headers: responseHeaders });
  } catch {
    return Response.json({ error: "登录记录暂时无法读取" }, { status: 503, headers: responseHeaders });
  }
}
