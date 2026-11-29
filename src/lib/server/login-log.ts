import { getSupabaseClient } from "@/storage/database/supabase-client";
import { readAuthNetwork } from "@/lib/server/auth-request-network";

export async function writeLoginLog(request: Request, entry: {
  userId?:string; username?:string; displayName?:string; method:"password"|"email_code"; status:"success"|"failed"; failReason?:string;
}) {
  const network = readAuthNetwork(request);
  try {
    const {error} = await getSupabaseClient().from("login_logs").insert({
      user_id:entry.userId || "unknown", username:entry.username || null, display_name:entry.displayName || null,
      ip_address:network?.address ?? null, network_source:network?.source ?? "unverified",
      user_agent:request.headers.get("user-agent")?.slice(0,1000) || "unknown",
      login_method:entry.method, status:entry.status, fail_reason:entry.failReason || null,
    });
    if (error) console.error("[login-log] write failed",error.code);
  } catch { console.error("[login-log] audit storage unavailable"); }
}
