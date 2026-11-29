import { NextRequest, NextResponse } from "next/server";
import { GET as deliverOwnedImage } from "@/app/api/media-history/content/route";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { getSupabaseClient } from "@/storage/database/supabase-client";

const ASSET_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const authorization = await authorizeCurrentApiUser(request);
  if (!authorization.ok) return authorization.response;

  const query = request.nextUrl.searchParams;
  const assetId = query.get("assetId") || "";
  if (!ASSET_ID.test(assetId) || query.has("recordId")) {
    return NextResponse.json({ error: "封面原件参数无效" }, { status: 400, headers });
  }

  const saved = await getSupabaseClient().from("cover_generation_history").select("asset_id")
    .eq("asset_id", assetId).eq("user_id", authorization.user.userId).is("hidden_at", null).maybeSingle();
  if (saved.error) {
    return NextResponse.json({ error: "封面原件暂不可读取", code: "COVER_ORIGINAL_UNAVAILABLE" }, { status: 503, headers });
  }
  if (!saved.data) {
    return NextResponse.json({ error: "封面原件不存在或无权访问" }, { status: 404, headers });
  }

  return deliverOwnedImage(request);
}
