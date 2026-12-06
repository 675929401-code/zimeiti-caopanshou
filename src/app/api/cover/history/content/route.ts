import { NextRequest, NextResponse } from "next/server";
import { GET as deliverOwnedImage } from "@/app/api/media-history/content/route";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { getSupabaseClient } from "@/storage/database/supabase-client";

import { coverHistoryCutoff, isCoverRenderTrace } from "@/lib/cover-history-retention";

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

  const db = getSupabaseClient();
  const userId = authorization.user.userId;
  const [saved, file] = await Promise.all([
    db.from("cover_generation_history").select("asset_id").eq("asset_id", assetId).eq("user_id", userId)
      .is("hidden_at", null).gt("created_at", coverHistoryCutoff()).maybeSingle(),
    db.from("user_files").select("meta").eq("id", assetId).eq("user_id", userId)
      .eq("source", "image-workbench").eq("file_category", "image").maybeSingle(),
  ]);
  if (saved.error || file.error) {
    return NextResponse.json({ error: "封面原件暂不可读取", code: "COVER_ORIGINAL_UNAVAILABLE" }, { status: 503, headers });
  }
  if (!saved.data || !isCoverRenderTrace(file.data?.meta?.clientTraceId)) {
    return NextResponse.json({ error: "封面原件不存在或无权访问" }, { status: 404, headers });
  }

  const original = await deliverOwnedImage(request);
  if (!original.ok || query.get("view") !== "thumbnail") return original;
  try {
    const { default: sharp } = await import("sharp");
    const bytes = await sharp(Buffer.from(await original.arrayBuffer()), { limitInputPixels: 64_000_000 })
      .rotate().resize({ width: 400, height: 400, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 }).toBuffer();
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "封面缩略图暂不可读取" }, { status: 503, headers });
  }
}
