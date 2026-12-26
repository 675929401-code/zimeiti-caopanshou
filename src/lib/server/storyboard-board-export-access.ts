import "server-only";

import { createHash } from "node:crypto";
import { readGeneratedImageMaterial } from "@/lib/server/generated-image-reference";
import { z } from "zod";
import { isImageEphemeralReceipt } from "@/lib/image-ephemeral-delivery";
import { StoryboardProjectId } from "@/lib/storyboard-project-contract";
import { STORYBOARD_WORKSPACE_SURFACE } from "@/lib/storyboard-workspace-access";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

export const StoryboardBoardExportBinding = z.object({
  projectId: StoryboardProjectId,
  cardId: z.string().min(1).max(160),
  recordId: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();

export class StoryboardBoardExportError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
  }
}

export async function verifyStoryboardInlineBoardExport(input: {
  userId: string;
  binding: z.infer<typeof StoryboardBoardExportBinding>;
  bytes: Buffer;
  mimeType: string;
}): Promise<string> {
  const { binding, userId } = input;
  const db = getSupabaseAdminClient();
  const [project, record] = await Promise.all([
    db.from("storyboard_projects").select("document").eq("owner_id", userId).eq("id", binding.projectId).eq("deleted", false).maybeSingle(),
    db.from("image_generation_requests").select("request_snapshot,response,state,delivery_state")
      .eq("user_id", userId).eq("record_id", binding.recordId).maybeSingle(),
  ]);
  if (project.error || record.error) {
    throw new StoryboardBoardExportError("STORYBOARD_BOARD_READ_UNAVAILABLE", "暂时无法核对分镜原图，当前图片仍保留。", 503);
  }
  const document = project.data?.document as { cards?: Array<{ id?: string; imageRecordId?: string }> } | undefined;
  const card = Array.isArray(document?.cards) ? document.cards.find(item => item?.id === binding.cardId) : null;
  const snapshot = record.data?.request_snapshot as { surface?: string } | undefined;
  if (card?.imageRecordId !== binding.recordId || snapshot?.surface !== STORYBOARD_WORKSPACE_SURFACE) {
    throw new StoryboardBoardExportError("STORYBOARD_BOARD_NOT_FOUND", "找不到当前分镜的原图。", 404);
  }
  const receipt = record.data?.response;
  const checksum = createHash("sha256").update(input.bytes).digest("hex");
  if (record.data?.state === "completed" && record.data.delivery_state === "delivered"
    && receipt?.deliveryMode === "provider_url") {
    // A history preview is only a locator. Compare the bytes to the current owner's
    // original, without accepting a client-provided URL or preview transform.
    const original = await readGeneratedImageMaterial({
      userId, reference: { schema: "generated_image_ref.v1", recordId: binding.recordId }, maxBytes: 20 * 1024 * 1024,
    }).catch(() => null);
    if (!original) throw new StoryboardBoardExportError("STORYBOARD_BOARD_READ_UNAVAILABLE", "上一段原图暂不可用，本次未提交。", 503);
    if (original.contentType.split(";", 1)[0] !== input.mimeType || !original.buffer.equals(input.bytes))
      throw new StoryboardBoardExportError("STORYBOARD_BOARD_BYTES_MISMATCH", "所选图片与分镜原图不一致，未保存。", 409);
    return checksum;
  }
  if (record.data?.state !== "completed" || record.data?.delivery_state !== "delivered" || !isImageEphemeralReceipt(receipt)
    || receipt.recordId !== binding.recordId || receipt.sha256 !== checksum || receipt.byteLength !== input.bytes.length
    || receipt.contentType !== input.mimeType) {
    throw new StoryboardBoardExportError("STORYBOARD_BOARD_BYTES_MISMATCH", "图片与分镜原图回执不一致，未保存。", 409);
  }
  return checksum;
}
