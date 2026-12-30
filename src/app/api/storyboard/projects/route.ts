import { projectImageOutcomes } from "@/lib/server/storyboard-image-history-status";
import { inferStoryboardNarration } from "@/lib/storyboard-single-frame-video-prompt";
import { hasHistoryContent, pairedPromptIds } from "@/lib/storyboard-history-export";
import { isStoryboardOriginal } from "@/lib/server/storyboard-image-archive";
import { resolveOwnedStoryboardImageUrl } from "@/lib/storyboard-image-read";
import { resolveStoryboardChainSavedOriginal } from "@/lib/server/storyboard-chain-reference";
import { isStoryboardVideoTask, storyboardVideoRetainedUntil } from "@/lib/storyboard-video-archive-policy";
import { createHash } from "node:crypto";
import { z } from "zod";
import { withAuth } from "@/lib/api-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import { StoryboardProjectDocument, StoryboardProjectId, deriveStoryboardSubmittedAt, sortStoryboardProjectsBySubmission } from "@/lib/storyboard-project-contract";
import {
  collectStoryboardVideoTaskIds,
  collectMissingStoryboardReceipts,
  findStoryboardVideoTask,
  normalizeStoryboardVideoTaskStatus,
  reconcileStoryboardProjectVideoTasks,
  shouldRetainStoryboardProject,
  videoPlaybackIssue,
  type StoryboardVideoTaskSnapshot,
} from "@/lib/storyboard-project-video-state";
import { storageManager, type StorageProviderType } from "@/storage/object";
import { createVideoAccessUrl } from "@/lib/video-access-ticket";
import { createStoryboardPersistenceSnapshot } from "@/lib/storyboard-local-persistence";
import { generatedImagePreviewUrl } from "@/lib/generated-image-reference";
import { validateOwnedGeneratedImageReceipt } from "@/lib/server/generated-image-reference";
import { storyboardImageReceiptMatchesCard, storyboardImageUnavailablePatch } from "@/lib/storyboard-image-result-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 2 * 1024 * 1024;
const PROJECT_LIST_BATCH_SIZE = 100;
const MAX_PROJECT_LIST_ROWS = 500;
const VIDEO_TASK_BATCH_SIZE = 100;
const VIDEO_TASK_FIELDS = "id,created_at,provider_poll_failures,task_id_external,client_request_id,task_label,batch_id,card_index,storage_url,video_url,storyboard_archive_expires_at,model_id,status,error_message,submission_error_code,billing_state,price_charged,provider_result_url,completed_at,source_expired_at,history_hidden_at";
type Database = SupabaseClient;
type Document = z.infer<typeof StoryboardProjectDocument>;
type Asset = { id: string; storage_key: string; storage_provider: StorageProviderType };
type OwnedStoryboardVideoTask = StoryboardVideoTaskSnapshot & {
  source_expired_at?: unknown;
  history_hidden_at?: unknown;
};
type HydratedDocument = {
  document: Document;
  playbackUnavailableCardIds: ReadonlySet<string>;
  videoDeadlines: ReadonlyMap<string, string>;
};
const mediaFields = ["imageUrl", "videoSourceImageUrl", "videoUrl", "videoContentUrl"] as const;
const saveSchema = z.object({ document: StoryboardProjectDocument, expectedRevision: z.number().int().nonnegative() }).strict();
const deleteSchema = z.object({ id: StoryboardProjectId, expectedRevision: z.number().int().positive() }).strict();
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function failure(error: unknown) {
  const record = error as { code?: string; message?: string };
  const message = String(record?.message || "");
  if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ code: "INVALID_PROJECT", error: "任务数据不完整，请检查后重试" }, 400);
  if (message === "BODY_TOO_LARGE") return json({ code: message, error: "任务内容过大，请减少镜头或提示词长度" }, 413);
  if (message === "EMBEDDED_MEDIA") return json({ code: message, error: "请等待参考素材上传完成后再保存" }, 400);
  if (message === "ASSET_NOT_OWNED") return json({ code: message, error: "任务引用的图片不属于当前账号或已被移除" }, 403);
  if (/STORYBOARD_REVISION_CONFLICT/u.test(message)) return json({ code: "REVISION_CONFLICT", error: "任务已在其他窗口更新，本地编辑已保留；请从最近任务打开最新版本后再编辑" }, 409);
  if (/STORYBOARD_NOT_FOUND/u.test(message)) return json({ code: "PROJECT_NOT_FOUND", error: "任务不存在或已删除" }, 404);
  if (message === "PROJECT_LIST_LIMIT") return json({ code: message, error: "任务数量超过安全读取上限，请先整理旧任务后重试" }, 503);
  if (/42P01|42883|PGRST202|PGRST205/u.test(String(record?.code))) return json({ code: "MIGRATION_NOT_READY", error: "任务保存服务尚未启用，当前页面内容不会清空" }, 503);
  console.error("[storyboard/projects]", record?.code || "UNKNOWN");
  return json({ code: "PROJECT_STORAGE_FAILED", error: "任务暂时无法保存或读取，当前页面内容不会清空，请稍后重试" }, 503);
}

async function body(request: Request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES) throw Error("BODY_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("empty body");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw Error("BODY_TOO_LARGE"); }
      parts.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
}

function stableJson(value: unknown, depth = 0): unknown {
  if (depth > 20) throw new SyntaxError("too deep");
  if (Array.isArray(value)) return value.map((item) => stableJson(item, depth + 1));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stableJson(item, depth + 1)]));
}

function possibleKey(value: unknown) {
  if (typeof value !== "string") return "";
  try { return decodeURIComponent(new URL(value).pathname).replace(/^\/+/, ""); } catch { return ""; }
}

/** Repair only a uniquely identified owned object on this card, never an opaque/manual URL. */
function sameOwnedReferenceObject(marker: string, currentUrl: string, storageKey: string): boolean {
  try {
    const previous = new URL(marker), current = new URL(currentUrl);
    return [previous, current].every(url => (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password)
      && previous.origin === current.origin && previous.pathname === current.pathname
      && possibleKey(marker) === storageKey && possibleKey(currentUrl) === storageKey;
  } catch { return false; }
}

function mapCurrentReferenceMarkers(card: Document["cards"][number], resolve: (marker: string) => string): void {
  for (const ref of card.visualAssetRefs || []) {
    // Empty ownedReferenceUrl explicitly belongs to a manual/shared input.
    if (typeof ref.ownedReferenceUrl === "string" && ref.ownedReferenceUrl) ref.ownedReferenceUrl = resolve(ref.ownedReferenceUrl);
    if (typeof ref.boundReferenceUrl === "string" && ref.boundReferenceUrl) ref.boundReferenceUrl = resolve(ref.boundReferenceUrl);
  }
}

async function stabilize(db: Database, owner: string, input: Document): Promise<Document> {
  const document = createStoryboardPersistenceSnapshot(structuredClone(input));
  const keys = new Set<string>();
  for (const card of document.cards) {
    if (card.imageRequestSnapshot?.chainContext && card.imageAssetId && card.imageStorageKey && card.imageRecordId) {
      card.imageUrl=await resolveStoryboardChainSavedOriginal({userId:owner,projectId:document.id,card});
      delete card.imageRef; delete card.imageDeliveryMode; delete card.imageMediaState;
      card.imageStatus="done"; card.imageRecoveryReady=false;card.imageRetryBlocked=false;
    } else if (card.imageRef) {
      const receipt = await validateOwnedGeneratedImageReceipt({ userId: owner, reference: card.imageRef });
      if (receipt.sourceExpiredAt) {
        Object.assign(card, storyboardImageUnavailablePatch("expired"));
      } else if (card.imageMediaState === "unavailable") {
        Object.assign(card, storyboardImageUnavailablePatch("unavailable"));
      } else {
        delete card.imageMediaState;
        card.imageUrl = generatedImagePreviewUrl(card.imageRef);
      }
      card.imageRecordId = card.imageRef.recordId;
      card.imageDeliveryMode = "provider_url";
      delete card.imageStorageKey;
      delete card.imageAssetId;
    }
    if (typeof card.imageStorageKey === "string" && card.imageStorageKey) keys.add(card.imageStorageKey);
    for (const url of [...card.referenceImageUrls, ...mediaFields.map((field) => card[field])]) {
      if (typeof url === "string" && /^(?:blob|data):/iu.test(url)) throw Error("EMBEDDED_MEDIA");
      const key = possibleKey(url);
      if (key) keys.add(key);
    }
  }
  const assets: Asset[] = [];
  const wanted = [...keys];
  for (let offset = 0; offset < wanted.length; offset += 100) {
    const result = await db.from("user_files").select("id,storage_key,storage_provider").eq("user_id", owner).in("storage_key", wanted.slice(offset, offset + 100));
    if (result.error) throw result.error;
    assets.push(...(result.data || []) as Asset[]);
  }
  const byKey = new Map(assets.map((asset) => [asset.storage_key, asset]));
  const stableUrl = (url: unknown) => {
    const asset = byKey.get(possibleKey(url));
    return asset ? `asset://${asset.id}` : url;
  };
  for (const card of document.cards) {
    for (const field of mediaFields) if (card[field]) card[field] = stableUrl(card[field]);
    const referenceUrls = card.referenceImageUrls;
    mapCurrentReferenceMarkers(card, marker => {
      const matches = referenceUrls.flatMap(url => {
        const asset = byKey.get(possibleKey(url));
        return asset && sameOwnedReferenceObject(marker, url, asset.storage_key) ? [asset.id] : [];
      });
      const ids = [...new Set(matches)];
      return ids.length === 1 ? `asset://${ids[0]}` : marker;
    });
    card.referenceImageUrls = card.referenceImageUrls.map((url) => String(stableUrl(url)));
    if (card.imageStorageKey) {
      const asset = byKey.get(String(card.imageStorageKey));
      if (!asset) throw Error("ASSET_NOT_OWNED");
      card.imageUrl = `asset://${asset.id}`;
    }
    delete card.imageValidatedAt;
    if (card.videoTaskId) { delete card.videoUrl; delete card.videoContentUrl; }
  }
  return document;
}

async function loadOwnedVideoTasks(db: Database, owner: string, taskIds: readonly string[], receipts: readonly string[] = []) {
  const tasks: OwnedStoryboardVideoTask[] = [];
  for (let offset = 0; offset < receipts.length; offset += VIDEO_TASK_BATCH_SIZE) {
    const batch = receipts.slice(offset, offset + VIDEO_TASK_BATCH_SIZE);
    const result = await db.from("video_tasks").select(VIDEO_TASK_FIELDS).eq("user_id", owner).in("client_request_id", batch);
    if (!result.error) tasks.push(...(result.data || []) as OwnedStoryboardVideoTask[]);
  }
  for (let offset = 0; offset < taskIds.length; offset += VIDEO_TASK_BATCH_SIZE) {
    const batch = taskIds.slice(offset, offset + VIDEO_TASK_BATCH_SIZE);
    const results = await Promise.allSettled([
      db.from("video_tasks").select(VIDEO_TASK_FIELDS).eq("user_id", owner).in("id", batch),
      db.from("video_tasks").select(VIDEO_TASK_FIELDS).eq("user_id", owner).in("task_id_external", batch),
    ]);
    for (const result of results) {
      if (result.status === "fulfilled" && !result.value.error) {
        tasks.push(...(result.value.data || []) as OwnedStoryboardVideoTask[]);
      }
    }
  }
  const unique = new Map<string, OwnedStoryboardVideoTask>();
  for (const task of tasks) {
    const key = `${String(task.id || "")}\u0000${String(task.task_id_external || "")}\u0000${String(task.model_id || "")}`;
    unique.set(key, task);
  }
  return [...unique.values()];
}

function markPlaybackUnavailable(card: Document["cards"][number], message: string) {
  // Media availability must not rewrite a successful generation or its bill.
  card.videoStatus = "done";
  card.videoRetryable = false;
  card.videoError = message;
  card.videoStatusDetail = message;
  card.videoPollFailures = 0;
  delete card.videoUrl;
  delete card.videoContentUrl;
  delete card.videoThumbnailUrl;
  delete card.videoProgress;
  delete card.videoLifecycle;
  delete card.videoLifecycleError;
  delete card.videoMonitoringPaused;
}

async function hydrate(db: Database, owner: string, ownerRole: string, input: Document): Promise<HydratedDocument> {
  let document = createStoryboardPersistenceSnapshot(structuredClone(input));
  const verifiedChainOriginals=new Set<string>();
  const unavailableChainOriginals=new Set<string>();
  for (const card of document.cards) if(card.imageRequestSnapshot?.chainContext && card.imageAssetId && card.imageStorageKey && card.imageRecordId) {
    try {
      card.imageUrl=await resolveStoryboardChainSavedOriginal({userId:owner,projectId:document.id,card});
      delete card.imageRef;delete card.imageDeliveryMode;delete card.imageMediaState;delete card.imageError;delete card.imageValidatedAt;
      card.imageStatus="done";card.imageRecoveryReady=false;card.imageRetryBlocked=false;
      verifiedChainOriginals.add(card.id);
    } catch {
      delete card.imageUrl;delete card.videoSourceImageUrl;delete card.imageValidatedAt;
      unavailableChainOriginals.add(card.id);
      card.imageRetryBlocked=true;card.imageError="保存原图的归属或字节暂时无法核验；原记录保留";
    }
  }
  for (const card of document.cards) if (!verifiedChainOriginals.has(card.id) && !unavailableChainOriginals.has(card.id) && card.imageRef) {
    try {
      const receipt = await validateOwnedGeneratedImageReceipt({ userId: owner, reference: card.imageRef });
      card.imageRecordId = card.imageRef.recordId;
      card.imageDeliveryMode = "provider_url";
      if (receipt.sourceExpiredAt) Object.assign(card, storyboardImageUnavailablePatch("expired"));
      else {
        // Ownership and generation are confirmed. A fresh strict media read
        // determines availability; a stale client marker cannot assert expiry.
        card.imageStatus = "done";
        delete card.imageMediaState;
        delete card.imageValidatedAt;
        delete card.imageError;
        card.imageRecoveryReady = false;
        card.imageRetryBlocked = false;
        card.imageUrl = generatedImagePreviewUrl(card.imageRef);
      }
    } catch {
      delete card.imageUrl;
      delete card.videoSourceImageUrl;
      delete card.imageValidatedAt;
      delete card.imageMediaState;
      card.imageError = "生成图片归属或可用性暂时无法确认；原任务及费用收据保留";
      card.imageRetryBlocked = true;
    }
  }
  const playbackUnavailableCardIds = new Set<string>();
  const videoDeadlines = new Map<string, string>();
  const ids = new Set<string>();
  for (const card of document.cards) for (const url of [...card.referenceImageUrls, ...mediaFields.map((field) => card[field])]) {
    if (typeof url === "string" && url.startsWith("asset://")) ids.add(url.slice(8));
  }
  const urls = new Map<string, string>();
  const ownedAssets = new Map<string, Asset>();
  const wanted = [...ids];
  for (let offset = 0; offset < wanted.length; offset += 100) {
    const result = await db.from("user_files").select("id,storage_key,storage_provider").eq("user_id", owner).in("id", wanted.slice(offset, offset + 100));
    if (result.error) throw result.error;
    const assets = (result.data || []) as Asset[];
    for (const asset of assets) ownedAssets.set(asset.id, asset);
    const signed = await Promise.allSettled(assets.map(async (asset) => ({
      id: asset.id,
      url: await storageManager.getSignedUrl(asset.storage_key, { expireTime: 3600 }, asset.storage_provider),
    })));
    for (const item of signed) {
      if (item.status === "fulfilled" && item.value.url) urls.set(item.value.id, item.value.url);
    }
  }
  const restore = (url: unknown) => typeof url === "string" && url.startsWith("asset://") ? urls.get(url.slice(8)) || "" : url;
  for (const card of document.cards) {
    if(unavailableChainOriginals.has(card.id)) { delete card.imageUrl;delete card.videoSourceImageUrl;continue; }
    for (const field of mediaFields) if (card[field]) card[field] = restore(card[field]);
    const referenceUrls = card.referenceImageUrls;
    mapCurrentReferenceMarkers(card, marker => {
      if (marker.startsWith("asset://")) return referenceUrls.includes(marker) ? urls.get(marker.slice(8)) || marker : marker;
      const matches = referenceUrls.flatMap(url => {
        if (!url.startsWith("asset://")) return [];
        const id = url.slice(8), asset = ownedAssets.get(id), signedUrl = urls.get(id);
        return asset && signedUrl && sameOwnedReferenceObject(marker, signedUrl, asset.storage_key) ? [id] : [];
      });
      const ids = [...new Set(matches)];
      return ids.length === 1 ? urls.get(ids[0])! : marker;
    });
    card.referenceImageUrls = card.referenceImageUrls.map((url) => String(restore(url))).filter(Boolean);
  }
  const imageRequestKeys = document.cards.filter(card => !verifiedChainOriginals.has(card.id) && !unavailableChainOriginals.has(card.id))
    .map(card => String(card.imageClientRequestId || "").trim()).filter(Boolean);
  let legacyImageAccess: Promise<boolean> | undefined;
  for (let offset = 0; offset < imageRequestKeys.length; offset += 32) {
    const attempts = await db.from("image_generation_requests").select("record_id,client_idempotency_key,client_trace_id,request_surface:request_snapshot->>surface,delivery_asset_id,response,state,delivery_state,payload_fingerprint")
      .eq("user_id", owner)
      .in("client_idempotency_key", imageRequestKeys.slice(offset, offset + 32));
    if (attempts.error) continue; // Unknown read failures must not erase media.
    if (attempts.data) await projectImageOutcomes(db, owner, document.id, document.cards,
      imageRequestKeys.slice(offset, offset + 32), attempts.data);
    for (const row of attempts.data || []) {
      if (row.state !== "completed" || row.delivery_state !== "delivered") continue;
      const matchingCards = document.cards.filter(card => storyboardImageReceiptMatchesCard(card, row));
      if (matchingCards.length !== 1) continue;
      const [card] = matchingCards;
      if (verifiedChainOriginals.has(card.id) || unavailableChainOriginals.has(card.id)) continue;
      const surface = row.request_surface;
      if (surface === undefined || surface === null) {
        // Keep legacy untagged records subject to the same permission as the original status route.
        legacyImageAccess ??= import("@/lib/server/member-permission-authority")
          .then(({ readMemberPermissionSnapshot }) => readMemberPermissionSnapshot(owner, { knownRole: ownerRole }))
          .then(permission => permission.featureNavigationKeys.includes("image_workbench"));
        if (!await legacyImageAccess) continue;
      } else if (surface !== "storyboard-workbench") {
        continue;
      }

      if (isStoryboardOriginal(row.response, row.record_id) && row.delivery_asset_id && surface === "storyboard-workbench") {
        // Recover an interrupted browser after the server finished delivery, without replacing a later user edit.
        if (card.imageAssetId && card.imageAssetId !== row.delivery_asset_id) continue;
        if (card.imageRecordId && card.imageRecordId !== row.record_id) continue;
        if (card.imageAssetId === row.delivery_asset_id && card.imageStorageKey === row.response.storageKey && typeof card.imageUrl === "string" && card.imageUrl.startsWith("https://")) continue;
        try {
          const original = await resolveOwnedStoryboardImageUrl({ db, userId: owner, assetId: row.delivery_asset_id, storageKey: row.response.storageKey });
          card.imageUrl = original.url;
          card.imageRecordId = row.record_id;
          card.imageAssetId = original.assetId;
          card.imageStorageKey = original.storageKey;
          card.imageWidth = row.response.width;
          card.imageHeight = row.response.height;
          card.imageStatus = "done";
          card.imageRecoveryReady = false;
          card.imageRetryBlocked = false;
          delete card.imageRef;
          delete card.imageDeliveryMode;
          delete card.imageMediaState;
          delete card.imageValidatedAt;
          delete card.imageError;
        } catch {
          card.imageRetryBlocked = true;
          card.imageError = "原图暂时无法读取，请稍后刷新。系统不会重复生成或扣费。";
        }
      } else if (row.response?.deliveryMode === "provider_url" && /^[a-f0-9]{64}$/u.test(String(row.record_id))) {
        card.imageRef = { schema: "generated_image_ref.v1", recordId: String(row.record_id) };
        card.imageRecordId = card.imageRef.recordId;
        card.imageDeliveryMode = "provider_url";
        if (row.response.sourceExpiredAt) {
          Object.assign(card, storyboardImageUnavailablePatch("expired"));
          continue;
        }
        card.imageStatus = "done";
        delete card.imageMediaState;
        delete card.imageValidatedAt;
        delete card.videoSourceImageUrl;
        delete card.imageError;
        card.imageRetryBlocked = false;
        card.imageRecoveryReady = false;
        card.imageUrl = generatedImagePreviewUrl(card.imageRef);
      } else if (row.response?.deliveryMode === "inline_ephemeral") {
        delete card.imageMediaState;
        card.imageRecordId = String(row.record_id);
        card.imageDeliveryMode = "inline_ephemeral";
        card.imageStatus = "done";
        card.imageError = "图片已成功生成且费用收据已保留；临时图片仅原页面可用，刷新后无法恢复";
        card.imageRetryBlocked = true;
        card.imageRecoveryReady = false;
        delete card.imageUrl;
        delete card.imageValidatedAt;
      }
    }
  }
  const taskIds = collectStoryboardVideoTaskIds([document]);
  const receipts = collectMissingStoryboardReceipts([document]);
  if (taskIds.length || receipts.length) {
    // Resolve the exact owned task, including older projects outside recent-history pagination.
    const tasks = await loadOwnedVideoTasks(db, owner, taskIds, receipts);
    document = reconcileStoryboardProjectVideoTasks(document, tasks);
    const playableCards = document.cards.map(async (card) => {
      if (!card.videoTaskId) return;
      const task = findStoryboardVideoTask(card, tasks) as OwnedStoryboardVideoTask | undefined;
      if (!task) return;
      const taskId = String(task.id || "").trim();
      if (isStoryboardVideoTask(task) && normalizeStoryboardVideoTaskStatus(task.status) === "done") {
        const deadline = storyboardVideoRetainedUntil(task);
        if (deadline) videoDeadlines.set(card.id, deadline);
      }
      const unavailableMessage = normalizeStoryboardVideoTaskStatus(task.status) === "done" ? videoPlaybackIssue(task)?.message : undefined;
      if (unavailableMessage) {
        if (taskId) card.videoTaskId = taskId;
        markPlaybackUnavailable(card, unavailableMessage);
        playbackUnavailableCardIds.add(card.id);
        return;
      }
      if (normalizeStoryboardVideoTaskStatus(task.status) === "done") {
        if (!taskId) return;
        // The stored document may contain an older provider task id. Response
        // snapshots always expose our owned local id so the client can mint a
        // fresh playback ticket whenever the user opens the completed video.
        card.videoTaskId = taskId;
        const access = await Promise.allSettled([
          createVideoAccessUrl({ taskId, userId: owner, role: "student", scope: "playback" }),
          createVideoAccessUrl({ taskId, userId: owner, role: "student", scope: "thumbnail" }),
        ]);
        if (access[0].status === "fulfilled") {
          card.videoUrl = access[0].value;
          card.videoStatusDetail = "生成成功，播放地址已同步";
        }
        if (access[1].status === "fulfilled") card.videoThumbnailUrl = access[1].value;
      }
    });
    await Promise.allSettled(playableCards);
  }
  return { document, playbackUnavailableCardIds, videoDeadlines };
}

function summaryWithDocument(row: Record<string, unknown>, hydrated?: HydratedDocument) {
  const pairedIds = pairedPromptIds(hydrated?.document.cards || []);
  const createdAt = String(row.created_at || row.updated_at || "");
  const updatedAt = String(row.updated_at || row.created_at || "");
  return {
    id: String(row.id),
    title: String(row.title),
    revision: Number(row.revision),
    createdAt,
    updatedAt,
    submittedAt: deriveStoryboardSubmittedAt(row.document),
    cardCount: Number(row.card_count),
    ...(hydrated ? {
      videoModelId: hydrated.document.videoModelId,
      cards: [...hydrated.document.cards]
        .sort((left, right) => left.order - right.order)
        .map((card) => ({
          id: card.id,
          order: card.order,
          hasContent: hasHistoryContent(card),
          samePromptCardId: pairedIds.get(card.id),
          narration: String(card.narration || "").trim() || inferStoryboardNarration(String(card.label || "")),
          hasImagePrompt: Boolean(String(card.imagePrompt || "").trim()),
          hasVideoPrompt: Boolean(String(card.videoPrompt || "").trim()),
          imageRecoveryReady: card.imageRecoveryReady === true,
          imageRecordId: typeof card.imageRecordId === "string" ? card.imageRecordId : undefined,
          imageRetryBlocked: card.imageRetryBlocked === true,
          imageWaitStopped: typeof card.imageWaitStopped === "boolean" ? card.imageWaitStopped : undefined,
          imageBillingState: typeof card.imageBillingState === "string" ? card.imageBillingState : undefined,
          imagePriceCharged: typeof card.imagePriceCharged === "number" && card.imagePriceCharged >= 0 ? card.imagePriceCharged : undefined,
          imageStatus: card.imageStatus,
          imageSubmittedAt: card.imageSubmittedAt,
          imageError: String(card.imageError || ""),
          videoStartedAt: card.videoStartedAt,
          imageMediaState: card.imageMediaState,
          imageAssetId: typeof card.imageAssetId === "string" ? card.imageAssetId : undefined,
          videoExpiresAt: hydrated.videoDeadlines.get(card.id),
          videoStatus: card.videoStatus,
          imageUrl: String(card.imageUrl || ""),
          videoTaskId: String(card.videoTaskId || ""),
          videoUrl: String(card.videoUrl || ""),
          videoThumbnailUrl: String(card.videoThumbnailUrl || ""),
          videoError: String(card.videoError || ""),
          videoStatusDetail: String(card.videoStatusDetail || ""),
          videoRetryable: card.videoRetryable === true,
          videoMonitoringPaused: card.videoMonitoringPaused === true,
          videoSameRequestKeyRequired: card.videoSameRequestKeyRequired === true,
          videoPriceCharged: typeof card.videoPriceCharged === "number" && card.videoPriceCharged >= 0 ? card.videoPriceCharged : undefined,
          videoBillingState: typeof card.videoBillingState === "string" ? card.videoBillingState : undefined,
        }))
        .map((card) => hydrated.playbackUnavailableCardIds.has(card.id)
          ? { ...card, videoTaskId: "", videoUrl: "", videoThumbnailUrl: "" }
          : card),
    } : {}),
  };
}

function summary(row: Record<string, unknown>) {
  return summaryWithDocument(row);
}

async function listOwnedProjectRows(db: Database, ownerId: string) {
  let rows: Record<string, unknown>[] = [];
  for (let cursor = 0; cursor < MAX_PROJECT_LIST_ROWS; cursor += PROJECT_LIST_BATCH_SIZE) {
    const result = await db
      .from("storyboard_projects")
      .select("id,title,revision,updated_at,created_at,card_count,document")
      .eq("owner_id", ownerId)
      .eq("deleted", false)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(cursor, cursor + PROJECT_LIST_BATCH_SIZE);
    if (result.error) throw result.error;
    const page = (result.data || []) as Record<string, unknown>[];
    const hasMore = page.length > PROJECT_LIST_BATCH_SIZE;
    const batch = page.slice(0, PROJECT_LIST_BATCH_SIZE);
    rows.push(...batch);
    if (!hasMore) {
      const taskIds = collectStoryboardVideoTaskIds(rows.map((row) => row.document), { onlyActive: true });
      const tasks = await loadOwnedVideoTasks(db, ownerId, taskIds, collectMissingStoryboardReceipts(rows.map(row => row.document)));
      rows = rows.map((row): Record<string, unknown> => ({
        ...row,
        document: reconcileStoryboardProjectVideoTasks(row.document, tasks),
      }));
      const byId = new Map(rows.map((row) => [String(row.id), row]));
      return sortStoryboardProjectsBySubmission(rows.map(summary))
        .filter((project) => shouldRetainStoryboardProject(
          byId.get(project.id)?.document,
          project.submittedAt,
        ))
        .map((project) => byId.get(project.id))
        .filter((row): row is Record<string, unknown> => Boolean(row));
    }
  }
  throw Error("PROJECT_LIST_LIMIT");
}

export async function GET(request: Request) {
  return withAuth(request, async (user, authenticatedDb) => {
    const db: Database = authenticatedDb;
    try {
      const url = new URL(request.url);
      const id = url.searchParams.get("id");
      if (id) {
        StoryboardProjectId.parse(id);
        const result = await db.from("storyboard_projects").select("*").eq("owner_id", user.id).eq("id", id).eq("deleted", false).maybeSingle();
        if (result.error) throw result.error;
        if (!result.data) return json({ code: "PROJECT_NOT_FOUND", error: "任务不存在或无权访问" }, 404);
        const hydrated = await hydrate(db, user.id, user.role, result.data.document as Document);
        if (url.searchParams.get("summary") === "1") return json({ project: summaryWithDocument(result.data, hydrated) });
        return json({ project: { ...summary(result.data), document: hydrated.document } });
      }
      const offset = z.coerce.number().int().nonnegative().max(100000).parse(url.searchParams.get("offset") || 0);
      const projects = await listOwnedProjectRows(db, user.id);
      const page = projects.slice(offset, offset + 50);
      const hydrated = await Promise.allSettled(page.map((row) => hydrate(
        db,
        user.id,
        user.role,
        row.document as Document,
      )));
      const projectSummaries = page.map((row, index) => summaryWithDocument(
        row,
        hydrated[index]?.status === "fulfilled" ? hydrated[index].value : undefined,
      ));
      return json({ projects: projectSummaries, nextOffset: projects.length > offset + 50 ? offset + 50 : null });
    } catch (error) { return failure(error); }
  });
}

export async function POST(request: Request) {
  return withAuth(request, async (user, authenticatedDb) => {
    const db: Database = authenticatedDb;
    try {
      const parsed = saveSchema.parse(await body(request));
      const document = await stabilize(db, user.id, parsed.document);
      const contentHash = createHash("sha256").update(JSON.stringify(stableJson(document))).digest("hex");
      const result = await db.rpc("save_storyboard_project", { p_owner_id: user.id, p_id: document.id, p_expected_revision: parsed.expectedRevision, p_title: document.title, p_document: document, p_content_hash: contentHash });
      if (result.error) throw result.error;
      const row = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!row?.id) throw Error("EMPTY_SAVE");
      return json({ project: summary(row) });
    } catch (error) { return failure(error); }
  });
}

export async function DELETE(request: Request) {
  return withAuth(request, async (user, authenticatedDb) => {
    const db: Database = authenticatedDb;
    try {
      const parsed = deleteSchema.parse(await body(request));
      const result = await db.rpc("delete_storyboard_project", { p_owner_id: user.id, p_id: parsed.id, p_expected_revision: parsed.expectedRevision });
      if (result.error) throw result.error;
      return json({ deleted: true, id: parsed.id });
    } catch (error) { return failure(error); }
  });
}
