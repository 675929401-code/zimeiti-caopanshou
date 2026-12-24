import { createHash } from "node:crypto";
import { storageManager } from "@/storage/object";
import type { ImageProviderResult } from "@/lib/image-exactly-once";
import { resolveOwnedStoryboardImageUrl } from "@/lib/storyboard-image-read";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

const extensions = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
const prefix = "generated-images/storyboard/";
type StoredImage = {
  storyboardArchive: "original.v1"; storageProvider: "tencent_cos"; storageKey: string;
  imageStorageUri: string; fileName: string; fileSize: number; contentType: string;
  originalSha256: string; width: number; height: number; source: string;
  selectedModelId: string; selectedCostPrice: number;
};

export function isStoryboardOriginal(value: unknown, recordId: string): value is StoredImage {
  const r = value as Partial<StoredImage> | null;
  if (r?.storyboardArchive !== "original.v1" || r.storageProvider !== "tencent_cos"
    || !/^[a-f0-9]{64}$/u.test(recordId) || !/^[a-f0-9]{64}$/u.test(r.originalSha256 || "")
    || !r.contentType || !extensions.has(r.contentType) || !Number.isSafeInteger(r.fileSize) || !r.fileSize || r.fileSize < 1
    || r.fileSize > 30 * 1024 * 1024 || typeof r.storageKey !== "string" || !r.storageKey.startsWith(prefix)) return false;
  const name = `${recordId}-${r.originalSha256}.${extensions.get(r.contentType)}`;
  return r.fileName === name && /^\d{4}\/\d{2}\/\d{2}\//u.test(r.storageKey.slice(prefix.length))
    && r.storageKey.slice(prefix.length + 11) === name
    && r.imageStorageUri === "object://tencent_cos/" + encodeURIComponent(r.storageKey);
}

// One private object per original. No user_files binding until the original charge is verified.
export async function storeStoryboardOriginal(recordId: string,
  result: Pick<ImageProviderResult, "selectedModelId" | "selectedCostPrice" | "source">,
  prepared: { buffer: Buffer; dimensions: { width: number; height: number } }, contentType: string,
  storage: Pick<typeof storageManager, "upload" | "head"> = storageManager): Promise<StoredImage> {
  if (!extensions.has(contentType) || !/^[a-f0-9]{64}$/u.test(recordId) || !prepared.buffer.length) throw Error("BOARD_ORIGINAL_INVALID");
  const originalSha256 = createHash("sha256").update(prepared.buffer).digest("hex");
  const fileName = `${recordId}-${originalSha256}.${extensions.get(contentType)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const stored = await storage.upload(prepared.buffer, fileName, contentType, {
        category: "image", prefix, providerType: "tencent_cos", strictProvider: true, publicRead: false,
      });
      const receipt: StoredImage = {
        storyboardArchive: "original.v1", originalSha256, storageKey: stored.key, storageProvider: "tencent_cos",
        imageStorageUri: "object://tencent_cos/" + encodeURIComponent(stored.key), fileName, contentType,
        fileSize: stored.size, width: prepared.dimensions.width, height: prepared.dimensions.height,
        source: result.source, selectedModelId: result.selectedModelId, selectedCostPrice: result.selectedCostPrice,
      };
      if (stored.provider !== "tencent_cos" || stored.size !== prepared.buffer.length || !isStoryboardOriginal(receipt, recordId)) break;
      const head = await storage.head(stored.key, "tencent_cos");
      if (head?.size === stored.size && head.contentType.split(";")[0].trim() === contentType) return receipt;
    } catch { /* Retry only these bytes, never the generation. */ }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
  console.warn("[StoryboardDelivery] image_upload_unconfirmed", recordId);
  throw Error("BOARD_ORIGINAL_SAVE_UNCONFIRMED");
}

// Only materialize a short-lived URL after checking both the receipt and the current owner.
// Do not persist the URL, or use the original provider link as an authorization fallback.
export async function resolveStoredStoryboardReceipt<T extends { response: unknown; state: unknown; delivery_state: unknown; delivery_asset_id?: unknown }>(
  row: T | null, recordId: string, userId: string, db = getSupabaseAdminClient(),
) {
  if (!row || !isStoryboardOriginal(row.response, recordId)) return row;
  if (row.state !== "completed" || row.delivery_state !== "delivered" || typeof row.delivery_asset_id !== "string" || !row.delivery_asset_id) return null;
  const owned = await resolveOwnedStoryboardImageUrl({ db, userId, storageKey: row.response.storageKey, assetId: row.delivery_asset_id });
  return { ...row, response: { ...row.response, deliveryMode: "provider_url", providerUrl: owned.url } };
}
