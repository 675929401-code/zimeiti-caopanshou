import { NextRequest, NextResponse } from "next/server";
import { requireCommerceAdmin } from "@/lib/commerce-admin-auth";
import { parseRemovalTarget, readModelRemoval, removeSingleModel, RemovalConflict } from "@/lib/server/model-pool-removal";

const headers = { "Cache-Control": "private, no-store" };

async function handle(request: NextRequest, mutation: boolean) {
  const auth = await requireCommerceAdmin(request, { mutation, requiredPermissions: ["models.manage"],
    stepUpPermissions: ["models.manage"], operation: mutation ? "model_pool_publish" : "model_pool_removal_readback" });
  if ("response" in auth) return auth.response;
  try {
    const target = parseRemovalTarget(request.nextUrl.searchParams);
    const result = mutation ? await removeSingleModel(auth.actor.userId, target) : await readModelRemoval(target);
    return NextResponse.json(result, { headers });
  } catch (error) {
    const known = error instanceof RemovalConflict;
    return NextResponse.json({ error: known ? error.message : "暂时无法确认模型状态，请稍后核对。" },
      { headers, status: known ? 409 : 503 });
  }
}

export function GET(request: NextRequest) { return handle(request, false); }
export function DELETE(request: NextRequest) { return handle(request, true); }
