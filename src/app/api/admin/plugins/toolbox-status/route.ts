import { NextRequest, NextResponse } from "next/server";
import { GET as readToolRuntime } from "@/app/api/tools/runtime-catalog/route";
import { authorizeAdminCapability } from "@/lib/server/admin-governance-authority";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const keys = ["text", "video", "formatter", "segmenter"] as const;

export async function GET(request: NextRequest) {
  const access = await authorizeAdminCapability(request, "integrations.manage", {
    operation: "toolbox_runtime_status_read", requireStepUp: true,
  });
  if (!access.ok) return access.response;

  // Share the member runtime calculation. This operator view is authorized
  // by the plugin management grant and projects only public status/pricing.
  const response = await readToolRuntime(request);
  if (!response.ok) return response;
  const { items } = await response.json();
  if (!items || !keys.every(key => typeof items[key]?.available === "boolean")) {
    return NextResponse.json({ error: "工具状态暂不可读取" }, { status: 503, headers });
  }
  return NextResponse.json({ items: Object.fromEntries(keys.map(key => {
    const item = items[key];
    return [key, { available: item.available, unitPrice: typeof item.unitPrice === "number" ? item.unitPrice : null,
      unit: item.unit, processingMode: item.processingMode === "local_rules" ? "local_rules" : undefined }];
  })) }, { headers });
}
