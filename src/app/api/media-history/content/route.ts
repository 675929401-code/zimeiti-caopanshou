import { NextRequest, NextResponse } from "next/server";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { storageManager, type StorageProviderType } from "@/storage/object";
import { confirmedImageSourceExpiry, markImageProviderSourceExpired, readProviderImage } from "@/lib/image-provider-delivery";
import { parseMediaHistoryGallery } from "@/lib/media-history-gallery";
import { storageReadFailure } from "@/lib/media-storage-read-status";

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

/** Unconfirmed read failures must never decode as a successful original image. */
function unavailableSourceResponse() {
  return NextResponse.json({ error: "媒体暂不可用，任务与费用收据仍保留；请稍后重试读取", code: "IMAGE_SOURCE_UNAVAILABLE" }, {
    status: 503,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Media-Fallback": "source-unavailable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
const ASSET_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

interface GalleryAssetReference {
  assetId: string;
  storageKey: string;
}

interface OwnedImageRow {
  id: string;
  storage_key: string;
  storage_provider: StorageProviderType;
  file_name: string;
  file_size: number;
  content_type: string;
}

function imageAssetFromGallery(content: unknown, index: number): GalleryAssetReference | null {
  const image = parseMediaHistoryGallery(content)?.images[index];
  const assetId = String(image?.assetId || "").trim();
  const storageKey = String(image?.storageKey || "").trim();
  return assetId && storageKey ? { assetId, storageKey } : null;
}

function safeFileName(value: unknown, index: number): string {
  const cleaned = String(value || `image-${index + 1}.png`)
    .replace(/[\r\n]/g, " ")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();
  return cleaned.slice(0, 160) || `image-${index + 1}.png`;
}

// A listing reads only a small derivative after the same ownership check as
// the original. Never replace a full download or a publishing input with it.
async function imageTile(request: NextRequest, bytes: Uint8Array) {
  if (request.nextUrl.searchParams.get("thumbnail") !== "studio" ||
      request.nextUrl.searchParams.get("download") === "1") return null;
  try {
    const { default: sharp } = await import("sharp");
    const tile = await sharp(bytes, { limitInputPixels: 48_000_000 })
      .rotate().resize(480, 360, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer();
    return new NextResponse(new Uint8Array(tile), { headers: {
      "Content-Type": "image/webp", "Content-Length": String(tile.byteLength),
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    } });
  } catch {
    return unavailableSourceResponse();
  }
}

async function deliverOwnedImage(request: NextRequest, file: OwnedImageRow, index: number, admin: boolean) {
  const contentType = String(file.content_type || "").split(";")[0].trim().toLowerCase();
  const declaredSize = Number(file.file_size) || 0;
  if (!contentType.startsWith("image/")) return NextResponse.json({ error: "永久资产不是图片" }, { status: 415 });
  if (declaredSize > MAX_IMAGE_BYTES) return NextResponse.json({ error: "图片超过在线读取上限" }, { status: 413 });

  try {
    // key/provider 只来自当前用户归属校验后的服务端记录，绝不读取历史里的远程临时 URL。
    const bytes = await storageManager.read(file.storage_key, file.storage_provider);
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "图片超过在线读取上限" }, { status: 413 });
    }
    const tile = await imageTile(request, bytes);
    if (tile) return tile;
    const download = request.nextUrl.searchParams.get("download") === "1";
    const fileName = safeFileName(file.file_name, index);
    const asciiFileName = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    const encodedFileName = encodeURIComponent(fileName);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox",
        "X-Content-Type-Options": "nosniff",
        ...(download ? { "Content-Disposition": `attachment; filename="${asciiFileName}"; filename*=UTF-8''${encodedFileName}` } : {}),
      },
    });
  } catch (error) {
    const failure = storageReadFailure(error, admin);
    if (failure) return NextResponse.json(failure, { status: 503, headers: {
      "Cache-Control": "private, no-store", "X-Media-Fallback": "storage-paused",
    } });
    return unavailableSourceResponse();
  }
}

export async function GET(request: NextRequest) {
  const authorization = await authorizeCurrentApiUser(request);
  if (!authorization.ok) return authorization.response;
  const user = authorization.user;
  const recordId = request.nextUrl.searchParams.get("recordId");
  if (recordId) {
    if (!/^[A-Za-z0-9_.:-]{1,256}$/u.test(recordId)) return NextResponse.json({ error: "媒体参数无效" }, { status: 400 });
    const lookup = await getSupabaseClient().from("image_generation_requests").select("response,delivery_asset_id,request_surface:request_snapshot->>surface")
      .eq("record_id", recordId).eq("user_id", user.userId).eq("state", "completed").eq("delivery_state", "delivered").maybeSingle();
    if (lookup.error) return NextResponse.json({ error: "图片交付归属暂时无法确认" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    const delivery = lookup.data?.response as Record<string, unknown> | undefined;
    if (delivery?.storyboardArchive === "original.v1" && lookup.data?.request_surface === "storyboard-workbench"
      && lookup.data.delivery_asset_id && delivery.storageProvider === "tencent_cos" && typeof delivery.storageKey === "string"
      && delivery.storageKey.startsWith("generated-images/storyboard/")) {
      const original = await getSupabaseClient().from("user_files")
        .select("id, storage_key, storage_provider, file_name, file_size, content_type")
        .eq("user_id", user.userId).eq("id", lookup.data.delivery_asset_id).eq("file_category", "image")
        .eq("storage_key", delivery.storageKey).eq("storage_provider", "tencent_cos").maybeSingle();
      if (original.error) return unavailableSourceResponse();
      if (!original.data) return NextResponse.json({ error: "图片资产不存在或无权访问" }, { status: 404 });
      return deliverOwnedImage(request, original.data as OwnedImageRow, 0, user.role === "admin");
    }
    if (!delivery || delivery.deliveryMode !== "provider_url") return NextResponse.json({ error: "图片记录不存在或无权访问" }, { status: 404 });
    if (delivery.sourceExpiredAt) return NextResponse.json({ error: "上游图片已确认失效，任务与账务凭据仍保留" }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
    try {
      const result = await readProviderImage(delivery, false, { recordId, userId: user.userId });
      if (!result) throw new Error("IMAGE_SOURCE_EMPTY");
      const tile = await imageTile(request, result.buffer);
      if (tile) return tile;
      return new NextResponse(result.buffer, { headers: {
        "Content-Type": result.contentType, "Content-Length": String(result.buffer.length),
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
        ...(request.nextUrl.searchParams.get("download") === "1" ? { "Content-Disposition": 'attachment; filename="generated-image"' } : {}),
      } });
    } catch (error) {
      if (lookup.data?.request_surface === "storyboard-workbench" && !confirmedImageSourceExpiry(error)) {
        console.warn("[StoryboardDelivery] original_source_unavailable", recordId);
      }
      if (request.nextUrl.searchParams.get("thumbnail") === "studio") return unavailableSourceResponse();
      if (confirmedImageSourceExpiry(error)) {
        try { await markImageProviderSourceExpired(recordId, user.userId, String(delivery.providerUrl)); }
        catch { return unavailableSourceResponse(); }
        return NextResponse.json({ error: "上游图片已确认失效，任务与账务凭据仍保留" }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
      }
      return unavailableSourceResponse();
    }
  }

  const assetId = String(request.nextUrl.searchParams.get("assetId") || "").trim();
  const id = request.nextUrl.searchParams.get("id") || "";
  const index = Number(request.nextUrl.searchParams.get("index"));
  const directAssetRequest = Boolean(assetId);
  if (directAssetRequest && !ASSET_UUID.test(assetId)) {
    return NextResponse.json({ error: "媒体参数无效" }, { status: 400 });
  }
  if (!directAssetRequest && (!/^[a-zA-Z0-9_.-]+$/.test(id) || !Number.isSafeInteger(index) || index < 0)) {
    return NextResponse.json({ error: "媒体参数无效" }, { status: 400 });
  }

  const db = getSupabaseClient();
  if (directAssetRequest) {
    const lookup = await db
      .from("user_files")
      .select("id, storage_key, storage_provider, file_name, file_size, content_type")
      .eq("id", assetId)
      .eq("user_id", user.userId)
      .maybeSingle();
    if (lookup.error) return NextResponse.json({ error: "图片资产归属校验失败" }, { status: 500 });
    if (!lookup.data) return NextResponse.json({ error: "图片资产不存在或无权访问" }, { status: 404 });
    return deliverOwnedImage(request, lookup.data as OwnedImageRow, 0, user.role === "admin");
  }

  const history = await db
    .from("conversation_messages")
    .select("content")
    .eq("id", id)
    .eq("user_id", user.userId)
    .eq("role", "assistant")
    .maybeSingle();
  if (history.error || !history.data) {
    return NextResponse.json({ error: "图片记录不存在" }, { status: 404 });
  }

  const reference = imageAssetFromGallery(history.data.content, index);
  if (!reference) {
    return NextResponse.json({
      error: "图片历史缺少永久资产标识，暂不可预览或下载",
    }, { status: 410 });
  }

  const lookup = await db
    .from("user_files")
    .select("id, storage_key, storage_provider, file_name, file_size, content_type")
    .eq("id", reference.assetId)
    .eq("user_id", user.userId)
    .eq("storage_key", reference.storageKey)
    .maybeSingle();
  if (lookup.error) return NextResponse.json({ error: "图片资产归属校验失败" }, { status: 500 });
  if (!lookup.data) return NextResponse.json({ error: "图片资产不存在或无权访问" }, { status: 404 });
  return deliverOwnedImage(request, lookup.data as OwnedImageRow, index, user.role === "admin");
}
