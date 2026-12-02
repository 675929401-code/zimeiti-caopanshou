import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export async function GET(request: NextRequest) {
  const authorization = await authorizeAdminCapability(request, "invitations.manage", {
    requireStepUp: true, operation: "invitation_network_evidence", auditAllowed: true,
  });
  if (!authorization.ok) return authorization.response;
  const headers = { "Cache-Control": "private, no-store" };
  const recordId = request.nextUrl.searchParams.get("record") || "";
  if (!/^[0-9a-f-]{36}$/iu.test(recordId)) return NextResponse.json({ error: "邀请记录无效" }, { status: 400, headers });

  const { data, error } = await getSupabaseAdminClient().from("invitation_risk_network_evidence")
    .select("observed_ip").eq("invitation_record_id", recordId).maybeSingle();
  if (error) return NextResponse.json({ error: "异常 IP 暂时无法读取" }, { status: 503, headers });
  const ip = typeof data?.observed_ip === "string" ? data.observed_ip.split("/")[0] : null;
  return NextResponse.json({ ip }, { headers });
}
