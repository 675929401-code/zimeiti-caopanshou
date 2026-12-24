import { NextRequest, NextResponse } from "next/server";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";
import { readStoryboardDeliveryReport } from "@/lib/server/storyboard-delivery-monitor";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const auth = await authorizeAdminCapability(request, "logs.view", { operation: "storyboard_delivery_read" });
  if (!auth.ok) return auth.response;
  const headers = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };
  try {
    return NextResponse.json(await readStoryboardDeliveryReport(), { headers });
  } catch {
    return NextResponse.json({ error: "未收到近期巡检结果，请检查媒体工作进程。" }, { status: 503, headers });
  }
}
