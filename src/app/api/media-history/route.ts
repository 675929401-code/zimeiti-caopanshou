import { videoWaitNotice } from "@/lib/video-task-progress";
import { DIGITAL_HUMAN_TASK_FILTER, isCurrentDigitalHumanTask } from '@/lib/digital-human-task';
import { NextRequest, NextResponse } from "next/server";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { getSupabaseClient } from "@/storage/database/supabase-client";
import { publicVariantLabel } from "@/lib/public-model-dto";
import { classifyVideoProviderError } from "@/lib/video-error-policy";
import { canRetryVideoHistoryTask, videoTokenBillingMessage } from "@/lib/video-history-presentation";
import { correctVideoModelBindingDisplayName, stripVideoModelOperationalAnnotation } from "@/lib/video-model-display-name";
import { videoTaskHistoryCategory } from "@/lib/server/video-workspace-source";
import { isVideoHistoryExplicitlyHidden } from "@/lib/video-history-policy";
import { isStoryboardVideoTask, storyboardVideoRetainedUntil, usableStoryboardArchive, STORYBOARD_VIDEO_TASK_LABEL_PREFIX } from "@/lib/storyboard-video-archive-policy";

import {
  type MediaHistoryCommerceRole,
  type MediaHistoryCommercePreview,
} from "@/lib/media-history-commerce";
import { hideMediaHistoryItem, visibleGalleryIndex } from "@/lib/media-history-visibility";
import { parseMediaHistoryGallery } from "@/lib/media-history-gallery";
import { loadMediaImageProvenance } from "@/lib/media-image-provenance";
import { parseImageFailureRequestSnapshot } from "@/lib/image-failure-history";
import {
  MEDIA_HISTORY_CATEGORY_KEYS,
  MEDIA_HISTORY_FALLBACK_DAYS,
  mediaHistoryCategoryFromImageSurface,
  mediaHistoryProjectUuid,
  resolveMediaHistoryRetention,
  upstreamMediaExpiry,
  type MediaHistoryCategoryKey,
  type MediaHistoryRetentionSource,
} from "@/lib/media-history-contract";

type MediaKind = "image" | "video";
type CategoryKey = MediaHistoryCategoryKey;
type MediaStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";

interface PublicMediaHistoryItem {
  id: string;
  kind: MediaKind;
  title: string;
  project: string;
  segment: string;
  source: string;
  sourcePath: string;
  retryPath: string;
  categoryKey: CategoryKey;
  removable: boolean;
  status: MediaStatus;
  createdAt: string;
  completedAt: string | null;
  publicModelName: string;
  cost: number | null;
  costNote: string;
  previewPath: string;
  thumbnailPath: string;
  downloadPath: string;
  preview: MediaHistoryCommercePreview;
  errorMessage: string;
  attentionLabel?: string;
  aspectRatio: string;
  durationSeconds: number | null;
  expiresAt: string | null;
  retentionSource: MediaHistoryRetentionSource;
}

function safeStatus(value: unknown): MediaStatus {
  const status = String(value || "").toLowerCase();
  if (["queued", "pending"].includes(status)) return "queued";
  if (["processing", "running", "in_progress", "generating", "finalizing", "billing_pending", "submitting", "image_downloading", "video_generating"].includes(status)) return "processing";
  if (status === "completed") return "completed";
  if (["cancelled", "canceled"].includes(status)) return "cancelled";
  return "failed";
}

function relationModel(value: unknown): Record<string, unknown> {
  const model = Array.isArray(value) ? value[0] : value;
  return model && typeof model === "object" && !Array.isArray(model) ? model as Record<string, unknown> : {};
}

function publicModelBaseName(value: string, fallback: string): string {
  const cleaned = value
    .replace(/(?:\s*[·|/\-]?\s*)(?:渠道|通道|线路|channel)\s*[A-Za-z0-9一二三四五六七八九十_-]*/gi, "")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/^[\s·|/\-]+|[\s·|/\-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

function publicSourceName(value: string): string {
  const source = value.trim().toLowerCase();
  if (["llm", "chat", "agent"].includes(source)) return "智能体应用";
  if (source === "image" || source === "drawing") return "图片生成";
  return value.trim() || "智能体应用";
}

type MediaDb = ReturnType<typeof getSupabaseClient>;
type ImageMessageEntry = {
  message: Record<string, unknown>;
  gallery: NonNullable<ReturnType<typeof parseMediaHistoryGallery>>;
};

type DeliveredImageEntry = {
  response: unknown;
  record_id: unknown;
  delivery_asset_id: unknown;
  request_snapshot: unknown;
  created_at: unknown;
  updated_at: unknown;
};

function pageInteger(value: string | null, fallback: number, minimum: number, maximum: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

async function loadVideoRows(db: MediaDb, userId: string) {
  const rows: Record<string, unknown>[] = [];
  let cursor = 0;
  let failed = false;
  const chunkSize = 200;
  while (true) {
    const result = await db
      .from("video_tasks")
      .select("id, client_request_id, model_id, task_label, aspect_ratio, duration_seconds, status, video_url, error_message, submission_error_code, billing_state, provider_result_url, task_id_external, provider_poll_failures, provider_dispatch_receipt, provider_submission_receipt, history_hidden_at, source_expired_at, price_charged, created_at, completed_at, storyboard_archive_expires_at, storage_url, batch_id, batch_topic, card_index, video_models(name,model_name,protocol_type)")
      .eq("user_id", userId)
      // A provider expiry can coexist with an owned 72-hour archive.
      // Validate the archive key, TTL and explicit removal before projecting any row.
      .or(`and(history_hidden_at.is.null,source_expired_at.is.null),and(task_label.like.${STORYBOARD_VIDEO_TASK_LABEL_PREFIX}%,status.eq.completed,source_expired_at.not.is.null,storage_url.not.is.null)`)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(cursor, cursor + chunkSize - 1);
    if (result.error) {
      failed = true;
      break;
    }
    const batch = (result.data || []) as Record<string, unknown>[];
    rows.push(...batch.filter((row) => {
      if (isVideoHistoryExplicitlyHidden(row)) return false;
      if (row.source_expired_at) return usableStoryboardArchive(row);
      return !String(row.task_label || "").startsWith("digital-human:") || isCurrentDigitalHumanTask(row);
    }));
    cursor += batch.length;
    if (batch.length < chunkSize) break;
  }
  return { rows, failed };
}

async function loadExpiredVideoCount(db: MediaDb, userId: string) {
  const result = await db
    .from("video_tasks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .not("source_expired_at", "is", null)
    .or(`task_label.is.null,task_label.not.like.digital-human:%,${DIGITAL_HUMAN_TASK_FILTER}`);
  return {
    count: result.error ? 0 : result.count ?? 0,
    failed: Boolean(result.error),
  };
}

async function loadImageMessages(db: MediaDb, userId: string) {
  const entries: ImageMessageEntry[] = [];
  let cursor = 0;
  let failed = false;
  const chunkSize = 200;
  while (true) {
    const result = await db
      .from("conversation_messages")
      .select("id, agent_id, conversation_id, content, created_at, media_hidden_indices")
      .eq("user_id", userId)
      .eq("role", "assistant")
      .ilike("content", "%image_gallery%")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(cursor, cursor + chunkSize - 1);
    if (result.error) {
      failed = true;
      break;
    }
    const batch = (result.data || []) as Record<string, unknown>[];
    for (const message of batch) {
      const gallery = parseMediaHistoryGallery(message.content);
      if (!gallery) continue;
      entries.push({ message, gallery });
    }
    cursor += batch.length;
    if (batch.length < chunkSize) break;
  }
  return { entries, failed };
}

async function loadDeliveredImageRows(db: MediaDb, userId: string) {
  const rows: DeliveredImageEntry[] = [];
  let cursor = 0;
  let failed = false;
  const chunkSize = 200;
  while (true) {
    const result = await db
      .from("image_generation_requests")
      .select("record_id, delivery_asset_id, request_snapshot, response, created_at, updated_at")
      .eq("user_id", userId)
      .eq("state", "completed")
      .eq("delivery_state", "delivered")
      .order("created_at", { ascending: false })
      .order("record_id", { ascending: false })
      .range(cursor, cursor + chunkSize - 1);
    if (result.error) {
      failed = true;
      break;
    }
    const batch = (result.data || []) as DeliveredImageEntry[];
    rows.push(...batch);
    cursor += batch.length;
    if (batch.length < chunkSize) break;
  }
  return { rows, failed };
}

const CATEGORY_KEYS = new Set<CategoryKey>(MEDIA_HISTORY_CATEGORY_KEYS);
const KIND_KEYS = new Set<MediaKind>(["image", "video"]);

type SourcePages = {
  videoPage: Awaited<ReturnType<typeof loadVideoRows>>;
  videoExcludedPage: Awaited<ReturnType<typeof loadExpiredVideoCount>>;
  imagePage: Awaited<ReturnType<typeof loadImageMessages>>;
  deliveredImagePage: Awaited<ReturnType<typeof loadDeliveredImageRows>>;
};

type IndexedMediaHistoryItem = {
  item: PublicMediaHistoryItem;
  searchText: string;
};

type MediaHistoryAccountSnapshot = {
  rows: readonly IndexedMediaHistoryItem[];
  facets: ReturnType<typeof exactFacets> | ReturnType<typeof unavailableFacets>;
  sourceFailures: readonly string[];
  countFailures: readonly string[];
  enumerationFailed: boolean;
  allSourcesFailed: boolean;
  expiredCount: number | null;
};

type MediaHistorySnapshotCacheEntry = {
  state: "pending" | "settled";
  expiresAt: number;
  lastAccessAt: number;
  promise: Promise<MediaHistoryAccountSnapshot>;
};

class MediaHistoryBusyError extends Error {
  constructor() {
    super("MEDIA_HISTORY_BUSY");
    this.name = "MediaHistoryBusyError";
  }
}

const MEDIA_HISTORY_SNAPSHOT_SUCCESS_TTL_MS = 5_000;
const MEDIA_HISTORY_SNAPSHOT_FAILURE_TTL_MS = 1_000;
const MEDIA_HISTORY_SNAPSHOT_MAX_SETTLED_ACCOUNTS = 32;
const MEDIA_HISTORY_SNAPSHOT_MAX_ACTIVE_BUILDS = 4;
const MEDIA_HISTORY_SNAPSHOT_MAX_WAITING_BUILDS = 32;
const mediaHistorySnapshotCache = new Map<string, MediaHistorySnapshotCacheEntry>();
const mediaHistorySnapshotWaiters: Array<(release: () => void) => void> = [];
let activeMediaHistorySnapshotBuilds = 0;

function mediaHistorySnapshotCacheKey(userId: string, role: MediaHistoryCommerceRole): string {
  return `${role}\0${userId}`;
}

function snapshotPermitRelease(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = mediaHistorySnapshotWaiters.shift();
    if (next) {
      // Transfer the permit directly so a new request cannot race ahead of the queue.
      next(snapshotPermitRelease());
    } else {
      activeMediaHistorySnapshotBuilds = Math.max(0, activeMediaHistorySnapshotBuilds - 1);
    }
  };
}

function acquireMediaHistorySnapshotPermit(): Promise<() => void> {
  if (activeMediaHistorySnapshotBuilds < MEDIA_HISTORY_SNAPSHOT_MAX_ACTIVE_BUILDS) {
    activeMediaHistorySnapshotBuilds += 1;
    return Promise.resolve(snapshotPermitRelease());
  }
  if (mediaHistorySnapshotWaiters.length >= MEDIA_HISTORY_SNAPSHOT_MAX_WAITING_BUILDS) {
    return Promise.reject(new MediaHistoryBusyError());
  }
  return new Promise(resolve => mediaHistorySnapshotWaiters.push(resolve));
}

async function withMediaHistorySnapshotPermit<T>(build: () => Promise<T>): Promise<T> {
  const release = await acquireMediaHistorySnapshotPermit();
  try {
    return await build();
  } finally {
    release();
  }
}

async function loadShortDramaImageStorageKeys(
  db: MediaDb,
  userId: string,
  ownedImageStorageKeys: readonly string[],
): Promise<{ keys: Set<string>; failed: boolean }> {
  const wanted = new Set(ownedImageStorageKeys);
  const keys = new Set<string>();
  if (wanted.size === 0) return { keys, failed: false };

  const chunkSize = 200;
  let cursor = 0;
  while (true) {
    const result = await db
      .from("short_drama_assets")
      .select("id, object_key")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(cursor, cursor + chunkSize - 1);
    if (result.error) return { keys: new Set(), failed: true };
    const batch = result.data || [];
    for (const row of batch) {
      const storageKey = String(row.object_key || "");
      if (wanted.has(storageKey)) keys.add(storageKey);
    }
    if (batch.length < chunkSize || keys.size === wanted.size) break;
    cursor += batch.length;
  }
  return { keys, failed: false };
}

function evictSettledMediaHistorySnapshots(): void {
  const settled = [...mediaHistorySnapshotCache.entries()]
    .filter((entry): entry is [string, MediaHistorySnapshotCacheEntry] => entry[1].state === "settled")
    .sort((left, right) => left[1].lastAccessAt - right[1].lastAccessAt);
  while (settled.length > MEDIA_HISTORY_SNAPSHOT_MAX_SETTLED_ACCOUNTS) {
    const [cacheKey, entry] = settled.shift()!;
    if (mediaHistorySnapshotCache.get(cacheKey) === entry) mediaHistorySnapshotCache.delete(cacheKey);
  }
}

function loadCachedMediaHistorySnapshot(
  cacheKey: string,
  build: () => Promise<MediaHistoryAccountSnapshot>,
): Promise<MediaHistoryAccountSnapshot> {
  const now = Date.now();
  const cached = mediaHistorySnapshotCache.get(cacheKey);
  if (cached?.state === "pending") return cached.promise;
  if (cached?.state === "settled" && cached.expiresAt > now) {
    cached.lastAccessAt = now;
    return cached.promise;
  }
  if (cached && mediaHistorySnapshotCache.get(cacheKey) === cached) {
    mediaHistorySnapshotCache.delete(cacheKey);
  }

  const entry: MediaHistorySnapshotCacheEntry = {
    state: "pending",
    expiresAt: Number.POSITIVE_INFINITY,
    lastAccessAt: now,
    promise: undefined as unknown as Promise<MediaHistoryAccountSnapshot>,
  };
  entry.promise = withMediaHistorySnapshotPermit(build).then(
    snapshot => {
      if (mediaHistorySnapshotCache.get(cacheKey) === entry) {
        const settledAt = Date.now();
        entry.state = "settled";
        entry.expiresAt = settledAt + (snapshot.enumerationFailed
          ? MEDIA_HISTORY_SNAPSHOT_FAILURE_TTL_MS
          : MEDIA_HISTORY_SNAPSHOT_SUCCESS_TTL_MS);
        entry.lastAccessAt = settledAt;
        evictSettledMediaHistorySnapshots();
      }
      return snapshot;
    },
    error => {
      if (mediaHistorySnapshotCache.get(cacheKey) === entry) {
        mediaHistorySnapshotCache.delete(cacheKey);
      }
      throw error;
    },
  );
  mediaHistorySnapshotCache.set(cacheKey, entry);
  evictSettledMediaHistorySnapshots();
  return entry.promise;
}

function invalidateMediaHistorySnapshot(userId: string, role: MediaHistoryCommerceRole): void {
  mediaHistorySnapshotCache.delete(mediaHistorySnapshotCacheKey(userId, role));
}

function mediaHistoryBusyResponse(): NextResponse {
  return NextResponse.json({ error: "作品历史请求较多，请稍后重试" }, {
    status: 503,
    headers: {
      "Cache-Control": "private, no-store",
      "Retry-After": "1",
    },
  });
}

function previewContract(
  kind: MediaKind,
  path: string,
  thumbnailPath: string,
): MediaHistoryCommercePreview {
  const available = Boolean(path);
  return {
    available,
    kind,
    path,
    thumbnailPath,
    delivery: available ? (kind === "video" ? "ticket" : "bearer") : "none",
  };
}

function retainedMediaHistoryItem(
  item: Omit<PublicMediaHistoryItem, "expiresAt" | "retentionSource">,
  explicitUpstreamExpiry?: string | null,
  policyExpiry?: string | null,
): { item: PublicMediaHistoryItem; expired: boolean } {
  const retention = resolveMediaHistoryRetention({
    kind: item.kind,
    status: item.status,
    createdAt: item.createdAt,
    completedAt: item.completedAt,
    upstreamExpiresAt: explicitUpstreamExpiry,
    policyExpiresAt: policyExpiry,
  });
  return {
    item: {
      ...item,
      expiresAt: retention.expiresAt,
      retentionSource: retention.retentionSource,
    },
    expired: retention.expired,
  };
}

function imageHistoryPresentation(
  categoryKey: CategoryKey,
  conversation: { title: string; source: string } | undefined,
): { project: string; source: string; sourcePath: string } {
  if (categoryKey === "cover-studio") return { project: "封面制作", source: "封面制作", sourcePath: "/cover" };
  if (categoryKey === "storyboard-workbench") return { project: "分镜工作台", source: "分镜工作台", sourcePath: "/storyboard-workbench" };
  if (categoryKey === "short-drama") return { project: "影视工坊", source: "影视工坊", sourcePath: "/short-drama" };
  if (categoryKey === "publish-center") return { project: "发布中心", source: "发布中心", sourcePath: "/publish-center" };
  if (categoryKey === "free-canvas") return { project: "自由画布", source: "自由画布", sourcePath: "/youcai/free-canvas" };
  if (categoryKey === "image-workbench") {
    return { project: conversation?.title || "AI 生图", source: "AI 生图工作台", sourcePath: "/image-workbench" };
  }
  return {
    project: conversation?.title || "智能体图片",
    source: publicSourceName(conversation?.source || "智能体应用"),
    sourcePath: "/",
  };
}

function stableTimestamp(value: string): number {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function stableDedupe(items: PublicMediaHistoryItem[]): PublicMediaHistoryItem[] {
  const byId = new Map<string, PublicMediaHistoryItem>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()].sort((left, right) => (
    stableTimestamp(right.createdAt) - stableTimestamp(left.createdAt)
    || right.id.localeCompare(left.id)
  ));
}

function searchableText(item: PublicMediaHistoryItem): string {
  return [
    item.id,
    item.title,
    item.project,
    item.segment,
    item.source,
    item.publicModelName,
    item.status,
    item.categoryKey,
  ].join("\n").toLocaleLowerCase("zh-CN");
}

function exactFacets(items: PublicMediaHistoryItem[]) {
  const categories = Object.fromEntries([
    ["all", items.length],
    ...MEDIA_HISTORY_CATEGORY_KEYS.map(key => [key, 0] as const),
  ]) as Record<"all" | CategoryKey, number>;
  const kinds: Record<"all" | MediaKind, number> = { all: items.length, image: 0, video: 0 };
  for (const item of items) {
    categories[item.categoryKey] += 1;
    kinds[item.kind] += 1;
  }
  return {
    all: items.length,
    image: kinds.image,
    video: kinds.video,
    kinds,
    categories,
  };
}

function unavailableFacets() {
  return {
    all: null,
    image: null,
    video: null,
    kinds: { all: null, image: null, video: null },
    categories: Object.fromEntries([
      ["all", null],
      ...MEDIA_HISTORY_CATEGORY_KEYS.map(key => [key, null] as const),
    ]) as Record<"all" | CategoryKey, null>,
  };
}

// Keep the snapshot-build permit until every started lookup has settled. If
// one provider rejects, its siblings may still be performing database reads;
// releasing early lets retries multiply those reads without the concurrency cap.
async function settleHistoryLookups<const T extends readonly unknown[]>(lookups: { [K in keyof T]: Promise<T[K]> }): Promise<{ -readonly [K in keyof T]: T[K] }> {
  const settled = await Promise.allSettled(lookups);
  const failure = settled.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
  return settled.map(result => (result as PromiseFulfilledResult<unknown>).value) as unknown as { -readonly [K in keyof T]: T[K] };
}

async function buildMediaHistoryAccountSnapshot(
  db: MediaDb,
  userId: string,
): Promise<MediaHistoryAccountSnapshot> {
  const [videoPage, videoExcludedPage, imagePage, deliveredImagePage]: [
    SourcePages["videoPage"],
    SourcePages["videoExcludedPage"],
    SourcePages["imagePage"],
    SourcePages["deliveredImagePage"],
  ] = await settleHistoryLookups([
    loadVideoRows(db, userId),
    loadExpiredVideoCount(db, userId),
    loadImageMessages(db, userId),
    loadDeliveredImageRows(db, userId),
  ]);
  const sourceEnumerationFailed = videoPage.failed || imagePage.failed || deliveredImagePage.failed;
  const allSourcesFailed = videoPage.failed && imagePage.failed && deliveredImagePage.failed;
  if (allSourcesFailed) {
    return {
      rows: [],
      facets: unavailableFacets(),
      sourceFailures: ["视频任务", "聊天图片记录", "生图交付记录"],
      countFailures: ["视频任务", "聊天图片记录", "生图交付记录"],
      enumerationFailed: true,
      allSourcesFailed: true,
      expiredCount: null,
    };
  }

  const imageMessages = imagePage.entries;
  const conversationIds = Array.from(new Set(imageMessages.map((entry) => String(entry.message.conversation_id || "")).filter(Boolean)));
  const galleryAssetIds = new Set(imageMessages.flatMap(({ gallery }) => (
    gallery.images.map((image) => String(image.assetId || "").trim()).filter(Boolean)
  )));
  const deliveredImageAssetIds = deliveredImagePage.rows
    .map(row => String(row.delivery_asset_id || "").trim())
    .filter(Boolean);
  const referencedAssetIds = Array.from(new Set([...galleryAssetIds, ...deliveredImageAssetIds]));
  const shortDramaBatchIds = Array.from(new Set(videoPage.rows
    .map(row => mediaHistoryProjectUuid(row.batch_id))
    .filter((batchId): batchId is string => Boolean(batchId))));
  // These three lookups depend only on the initial source pages. Keep the
  // sequential batch/failure semantics within each lookup, but do not make an
  // unrelated conversation or project query wait for the asset scan.
  const [conversationMap, ownedImages, shortDramaVideoLookup] = await settleHistoryLookups([
    (async () => {
      const conversationsById = new Map<string, { title: string; source: string }>();
      if (conversationIds.length) {
        const conversations = await db.from("conversations").select("id, title, source")
          .eq("user_id", userId).in("id", conversationIds);
        for (const row of conversations.data || []) {
          conversationsById.set(String(row.id), { title: String(row.title || "图片生成"), source: String(row.source || "智能体对话") });
        }
      }
      return conversationsById;
    })(),
    (async () => {
      const assets = new Map<string, { storageKey: string; contentType: string; meta: unknown }>();
      let failed = false;
      for (let offset = 0; offset < referencedAssetIds.length; offset += 100) {
        const ownedAssets = await db.from("user_files").select("id, storage_key, content_type, meta")
          .eq("user_id", userId).in("id", referencedAssetIds.slice(offset, offset + 100));
        if (ownedAssets.error) { failed = true; break; }
        for (const asset of ownedAssets.data || []) {
          assets.set(String(asset.id), { storageKey: String(asset.storage_key || ""), contentType: String(asset.content_type || ""), meta: asset.meta });
        }
      }
      return { assets, failed };
    })(),
    (async () => {
      const projects = new Map<string, string>();
      let failed = false;
      for (let offset = 0; offset < shortDramaBatchIds.length; offset += 100) {
        const result = await db.from("short_drama_projects").select("id,title")
          .eq("user_id", userId).in("id", shortDramaBatchIds.slice(offset, offset + 100));
        if (result.error) { failed = true; break; }
        for (const row of result.data || []) projects.set(String(row.id), String(row.title || "影视工坊"));
      }
      return { projects, failed };
    })(),
  ]);
  const ownedImageAssetMap = ownedImages.assets;
  const imageAssetLookupFailed = ownedImages.failed;
  const shortDramaProjects = shortDramaVideoLookup.projects;
  const shortDramaLookupFailed = shortDramaVideoLookup.failed;
  const ownedImageStorageKeys = Array.from(new Set([...ownedImageAssetMap.values()]
    .map(asset => asset.storageKey).filter(Boolean)));
  const [imageProvenance, shortDramaImageLookup] = await settleHistoryLookups([
    loadMediaImageProvenance(userId, [...ownedImageAssetMap.keys()]),
    loadShortDramaImageStorageKeys(db, userId, ownedImageStorageKeys),
  ]);
  const shortDramaImageStorageKeys = shortDramaImageLookup.keys;
  const shortDramaImageLookupFailed = shortDramaImageLookup.failed;

  // 已下线功能的历史任务不再暴露到媒体库，避免出现失效入口。
  const videoRows = shortDramaLookupFailed ? videoPage.rows.filter(row => {
    const projectId = mediaHistoryProjectUuid(row.batch_id);
    return !projectId || shortDramaProjects.has(projectId.toLowerCase());
  }) : videoPage.rows;
  const retainedVideos = videoRows.map((row) => {
    const recordId = String(row.id || "");
    const categoryKey = videoTaskHistoryCategory(row, shortDramaProjects);
    const human = categoryKey === "digital-human";
    const storyboard = categoryKey === "storyboard-workbench";
    const shortDrama = categoryKey === "short-drama";
    const shortDramaTitle = shortDramaProjects.get(mediaHistoryProjectUuid(row.batch_id)?.toLowerCase() || "");
    const freeCanvas = categoryKey === "free-canvas";
    const publishing = categoryKey === "publish-center";
    const humanTitle = row.task_label === "digital-human:video" ? "视频改口型" : "照片说话";
    const cardIndex = typeof row.card_index === "number" && Number.isSafeInteger(row.card_index) && row.card_index > 0 ? row.card_index : 0;
    const configuredModel = relationModel(row.video_models);
    const configuredModelName = String(configuredModel.name || "");
    const sourceExpiredAt = String(row.source_expired_at || "");
    const modelName = stripVideoModelOperationalAnnotation(publicModelBaseName(
      correctVideoModelBindingDisplayName(configuredModelName, { ...configuredModel, id: row.model_id }), "视频模型",
    )) || "视频模型";
    const variant = publicVariantLabel({ name: configuredModelName }, 0);
    const rawError = String(row.error_message || "");
    const chargedRaw = row.price_charged;
    const charged = chargedRaw === null || chargedRaw === undefined || chargedRaw === "" ? null : Number(chargedRaw);
    const rawStatus = safeStatus(row.status);
    const attention = videoWaitNotice({ status: row.status, startedAt: row.created_at, errorCode: row.submission_error_code,
      taskIdExternal: row.task_id_external || undefined, providerPollFailures: row.provider_poll_failures, billingState: row.billing_state });
    const archiveExpiry = rawStatus === "completed" && isStoryboardVideoTask(row) ? storyboardVideoRetainedUntil(row) : null;
    const hasAuthenticatedDeliverySource = Boolean(
      String(row.storage_url || "").trim()
      || String(row.provider_result_url || "").trim()
      || String(row.video_url || "").trim(),
    );
    const deliveryReady = rawStatus === "completed" && hasAuthenticatedDeliverySource && (!sourceExpiredAt || usableStoryboardArchive(row));
    const previewPath = deliveryReady ? `/api/video/storage/${encodeURIComponent(recordId)}` : "";
    const thumbnailPath = deliveryReady ? `/api/video/thumbnail/${encodeURIComponent(recordId)}` : "";
    const status = !storyboard && rawStatus === "completed" && !deliveryReady ? "failed" : rawStatus;
    return retainedMediaHistoryItem({
      id: `video:${recordId}`,
      kind: "video",
      title: human ? humanTitle : String(row.task_label || (cardIndex ? `分镜 ${String(cardIndex).padStart(2, "0")}` : "视频任务")),
      project: publishing ? "发布中心" : human ? "AI 数字人" : shortDrama ? shortDramaTitle! : freeCanvas ? "自由画布" : String(row.batch_topic || (storyboard ? "分镜工作台" : "视频制作")),
      segment: human ? humanTitle : cardIndex ? `分镜 ${String(cardIndex).padStart(2, "0")}` : String(row.task_label || "未标注分镜"),
      source: publishing ? "发布中心" : human ? "AI 数字人" : shortDrama ? "影视工坊" : storyboard ? "分镜工作台" : freeCanvas ? "自由画布" : "视频制作",
      sourcePath: publishing ? "/publish-center" : human ? "/digital-human" : shortDrama ? "/short-drama" : storyboard ? "/storyboard-workbench" : freeCanvas ? "/youcai/free-canvas" : "/video",
      retryPath: categoryKey === "video-production" && canRetryVideoHistoryTask(row)
        ? `/video?retryTask=${encodeURIComponent(recordId)}`
        : "",
      categoryKey,
      removable: true,
      status,
      createdAt: String(row.created_at || ""),
      completedAt: row.completed_at ? String(row.completed_at) : null,
      publicModelName: `${modelName} · ${variant}`,
      cost: charged !== null && Number.isFinite(charged) ? charged : null,
      costNote: charged !== null && Number.isFinite(charged) ? "任务实际费用" : "账单未关联",
      previewPath,
      thumbnailPath,
      downloadPath: previewPath,
      preview: previewContract("video", previewPath, thumbnailPath),
      errorMessage: rawStatus === "completed" && !hasAuthenticatedDeliverySource
        ? "任务已标记完成，但没有可验证的交付地址，暂不可预览或下载。"
        : rawStatus === "failed" && rawError ? classifyVideoProviderError(rawError, modelName).publicMessage
        : videoTokenBillingMessage(row.billing_state) || attention?.detail || "",
      aspectRatio: String(row.aspect_ratio || ""),
      attentionLabel: attention?.label,
      durationSeconds: Number.isFinite(Number(row.duration_seconds)) ? Number(row.duration_seconds) : null,
    }, sourceExpiredAt || upstreamMediaExpiry(row.provider_submission_receipt) || upstreamMediaExpiry(row.provider_dispatch_receipt), archiveExpiry);
  });
  const videos = retainedVideos.filter(entry => !entry.expired).map(entry => entry.item);

  const retainedImages = imageMessages.flatMap(({ message, gallery }) => {
    const conversationId = String(message.conversation_id || "");
    const conversation = conversationMap.get(conversationId);
    return gallery.images.flatMap((image, index) => {
      if (!visibleGalleryIndex(message, index)) return [];
      const recordId = String(message.id || "");
      const query = new URLSearchParams({ id: recordId, index: String(index) });
      const assetId = String(image.assetId || "").trim();
      const storageKey = String(image.storageKey || "").trim();
      const ownedAsset = assetId ? ownedImageAssetMap.get(assetId) : undefined;
      const cover = imageProvenance.covers.get(assetId);
      const receipt = imageProvenance.receipts.get(cover?.backgroundAssetId || assetId);
      const fromImageWorkbench = String(message.agent_id || "") === "image-workbench";
      const imageSurface = imageProvenance.origins.get(cover?.backgroundAssetId || assetId)?.surface;
      const categoryKey = shortDramaImageStorageKeys.has(ownedAsset?.storageKey || "")
        ? "short-drama" as const
        : mediaHistoryCategoryFromImageSurface({
          surface: imageSurface,
          cover: Boolean(cover),
          agentId: fromImageWorkbench ? "image-workbench" : String(message.agent_id || ""),
        });
      const presentation = imageHistoryPresentation(categoryKey, conversation);
      const deliveryReady = Boolean(
        assetId
        && storageKey
        && ownedAsset
        && ownedAsset.storageKey === storageKey
        && ownedAsset.contentType.startsWith("image/"),
      );
      const previewPath = deliveryReady ? `/api/media-history/content?${query.toString()}` : "";
      return [retainedMediaHistoryItem({
        id: `image:${recordId}:${index}`,
        kind: "image" as const,
        title: cover?.title || String(image.title || image.label || `图片 ${String(index + 1).padStart(2, "0")}`),
        project: presentation.project,
        segment: `图片 ${String(index + 1).padStart(2, "0")}`,
        source: presentation.source,
        sourcePath: presentation.sourcePath,
        retryPath: "",
        categoryKey,
        removable: true,
        status: deliveryReady ? "completed" as const : "failed" as const,
        createdAt: String(message.created_at || ""),
        completedAt: deliveryReady ? String(message.created_at || "") : null,
        publicModelName: receipt ? publicModelBaseName(receipt.modelName, "图片生成模型") : cover ? "封面文字排版" : "图片生成模型",
        cost: cover ? 0 : receipt?.cost ?? null,
        costNote: cover ? `文字排版不额外收费${receipt ? `；底图生成费 ¥${receipt.cost.toFixed(2)} 已计入原任务` : "；底图费用以原生成任务账单为准"}`
          : receipt ? "原生成任务实际扣费" : "原记录未建立图片与账单的一对一关联",
        previewPath,
        thumbnailPath: previewPath,
        downloadPath: deliveryReady ? `/api/media-history/content?${query.toString()}&download=1` : "",
        preview: previewContract("image", previewPath, previewPath),
        errorMessage: deliveryReady
          ? ""
          : "图片历史缺少与当前用户匹配的永久资产记录，暂不可交付。",
        aspectRatio: cover?.ratio || (image.width && image.height ? `${image.width}:${image.height}` : ""),
        durationSeconds: null,
      }, upstreamMediaExpiry(ownedAsset?.meta))];
    });
  });

  const retainedDeliveredImages = deliveredImagePage.rows.flatMap((row) => {
    const recordId = String(row.record_id || "").trim();
    const assetId = String(row.delivery_asset_id || "").trim();
    const delivery = row.response && typeof row.response === "object" ? row.response as Record<string, unknown> : {};
    const direct = delivery.deliveryMode === "provider_url" && typeof delivery.providerUrl === "string";
    if (!recordId || delivery.sourceExpiredAt || (!direct && (!assetId || galleryAssetIds.has(assetId)))) return [];

    const ownedAsset = ownedImageAssetMap.get(assetId);
    const snapshot = parseImageFailureRequestSnapshot(row.request_snapshot);
    const receipt = imageProvenance.receipts.get(assetId);
    const surface = snapshot?.surface || imageProvenance.origins.get(assetId)?.surface || "other";
    const categoryKey = shortDramaImageStorageKeys.has(ownedAsset?.storageKey || "")
      ? "short-drama" as const
      : mediaHistoryCategoryFromImageSurface({ surface });
    const presentation = imageHistoryPresentation(categoryKey, undefined);
    const deliveryReady = direct || Boolean(
      ownedAsset
      && ownedAsset.storageKey
      && ownedAsset.contentType.startsWith("image/"),
    );
    const query = new URLSearchParams(direct ? { recordId } : { assetId });
    const previewPath = deliveryReady ? `/api/media-history/content?${query.toString()}` : "";
    const title = categoryKey === "storyboard-workbench"
      ? "分镜故事板"
      : categoryKey === "cover-studio"
        ? "封面底图"
        : categoryKey === "image-workbench"
          ? "AI 生图"
          : "生成图片";
    const createdAt = String(row.created_at || row.updated_at || "");
    const completedAt = String(row.updated_at || row.created_at || "") || null;

    return [retainedMediaHistoryItem({
      id: `image-attempt:${recordId}`,
      kind: "image" as const,
      title,
      project: presentation.project,
      segment: snapshot ? `${snapshot.aspectRatio} · ${snapshot.resolution}` : "生成图片",
      source: presentation.source,
      sourcePath: presentation.sourcePath,
      retryPath: "",
      categoryKey,
      removable: false,
      status: deliveryReady ? "completed" as const : "failed" as const,
      createdAt,
      completedAt: deliveryReady ? completedAt : null,
      publicModelName: publicModelBaseName(receipt?.modelName || snapshot?.modelName || "图片生成模型", "图片生成模型"),
      cost: direct ? snapshot?.quotedPriceYuan ?? null : receipt?.cost ?? null,
      costNote: direct ? "原请求交付时核验的账务金额" : receipt ? "原生成任务实际扣费" : "原记录未建立图片与账单的一对一关联",
      previewPath,
      thumbnailPath: previewPath,
      downloadPath: deliveryReady ? `/api/media-history/content?${query.toString()}&download=1` : "",
      preview: previewContract("image", previewPath, previewPath),
      errorMessage: deliveryReady ? "" : "生图记录已完成，但永久资产不存在或不属于当前账号。",
      aspectRatio: snapshot?.aspectRatio || "",
      durationSeconds: null,
    }, upstreamMediaExpiry(ownedAsset?.meta))];
  });

  const images = [...retainedImages, ...retainedDeliveredImages]
    .filter(entry => !entry.expired)
    .map(entry => entry.item);

  const retainedExpiredCount = [...retainedVideos, ...retainedImages, ...retainedDeliveredImages]
    .filter(entry => entry.expired).length;
  // Count source-expired rows only once. Those admitted by loadVideoRows
  // still have a platform archive and follow its retention deadline instead.
  const archivedSourceCount = videoPage.rows.filter(row => row.source_expired_at).length;
  const expiredCount = sourceEnumerationFailed || videoExcludedPage.failed
    ? null
    : Math.max(0, videoExcludedPage.count - archivedSourceCount) + retainedExpiredCount;
  const merged = stableDedupe([...videos, ...images]);
  const sourceFailures = [
    ...(videoPage.failed ? ["视频任务"] : []),
    ...(imagePage.failed ? ["聊天图片记录"] : []),
    ...(deliveredImagePage.failed ? ["生图交付记录"] : []),
    ...(imageAssetLookupFailed ? ["图片资产归属"] : []),
    ...(imageProvenance.failed ? ["图片来源与费用"] : []),
    ...(shortDramaLookupFailed ? ["影视工坊视频来源"] : []),
    ...(shortDramaImageLookupFailed ? ["影视工坊图片来源"] : []),
    ...(videoExcludedPage.failed ? ["视频已确认过期统计"] : []),
  ];
  const countFailures = [
    ...(videoPage.failed ? ["视频任务"] : []),
    ...(imagePage.failed ? ["聊天图片记录"] : []),
    ...(deliveredImagePage.failed ? ["生图交付记录"] : []),
    ...(videoExcludedPage.failed ? ["视频已确认过期统计"] : []),
  ];
  const facets = sourceEnumerationFailed ? unavailableFacets() : exactFacets(merged);
  return {
    rows: merged.map(item => ({ item, searchText: searchableText(item) })),
    facets,
    sourceFailures,
    countFailures,
    enumerationFailed: sourceEnumerationFailed,
    allSourcesFailed: false,
    expiredCount,
  };
}

function loadMediaHistoryAccountSnapshot(
  db: MediaDb,
  userId: string,
  role: MediaHistoryCommerceRole,
): Promise<MediaHistoryAccountSnapshot> {
  return loadCachedMediaHistorySnapshot(
    mediaHistorySnapshotCacheKey(userId, role),
    () => buildMediaHistoryAccountSnapshot(db, userId),
  );
}

type MediaHistoryCacheTestHook = {
  load: (cacheKey: string, build: () => Promise<unknown>) => Promise<unknown>;
  invalidate: (cacheKey: string) => void;
  expireSettled: (cacheKey: string) => void;
  clear: () => void;
  stats: () => {
    active: number;
    waiting: number;
    pending: number;
    settled: number;
    keys: string[];
  };
  busyResponse: () => NextResponse;
  loadExpiredVideoCount: (db: MediaDb, userId: string) => Promise<{ count: number; failed: boolean }>;
  limits: { active: number; waiting: number; settled: number };
};

if (process.env.MEDIA_HISTORY_CACHE_TEST_HOOK === "1") {
  const testGlobal = globalThis as typeof globalThis & {
    __MEDIA_HISTORY_CACHE_TEST_HOOK__?: MediaHistoryCacheTestHook;
  };
  testGlobal.__MEDIA_HISTORY_CACHE_TEST_HOOK__ = {
    load: (cacheKey, build) => loadCachedMediaHistorySnapshot(
      cacheKey,
      build as () => Promise<MediaHistoryAccountSnapshot>,
    ),
    invalidate: cacheKey => mediaHistorySnapshotCache.delete(cacheKey),
    expireSettled: cacheKey => {
      const entry = mediaHistorySnapshotCache.get(cacheKey);
      if (entry?.state === "settled") entry.expiresAt = 0;
    },
    clear: () => {
      if (activeMediaHistorySnapshotBuilds || mediaHistorySnapshotWaiters.length) {
        throw new Error("MEDIA_HISTORY_CACHE_TEST_RESET_WHILE_BUSY");
      }
      mediaHistorySnapshotCache.clear();
    },
    stats: () => {
      const entries = [...mediaHistorySnapshotCache.entries()];
      return {
        active: activeMediaHistorySnapshotBuilds,
        waiting: mediaHistorySnapshotWaiters.length,
        pending: entries.filter(([, entry]) => entry.state === "pending").length,
        settled: entries.filter(([, entry]) => entry.state === "settled").length,
        keys: entries.map(([cacheKey]) => cacheKey),
      };
    },
    busyResponse: mediaHistoryBusyResponse,
    loadExpiredVideoCount,
    limits: {
      active: MEDIA_HISTORY_SNAPSHOT_MAX_ACTIVE_BUILDS,
      waiting: MEDIA_HISTORY_SNAPSHOT_MAX_WAITING_BUILDS,
      settled: MEDIA_HISTORY_SNAPSHOT_MAX_SETTLED_ACCOUNTS,
    },
  };
}

export async function GET(request: NextRequest) {
  const authorization = await authorizeCurrentApiUser(request);
  if (!authorization.ok) return authorization.response;
  const user = authorization.user;

  const limit = pageInteger(request.nextUrl.searchParams.get("limit"), 100, 1, 100);
  const offset = pageInteger(
    request.nextUrl.searchParams.get("offset"),
    0,
    0,
    Number.MAX_SAFE_INTEGER - 100,
  );
  const requestedScope = request.nextUrl.searchParams.get("scope");
  if (requestedScope !== null && !CATEGORY_KEYS.has(requestedScope as CategoryKey)) return NextResponse.json({ error: "历史来源无效" }, { status: 400 });
  const scope = requestedScope as CategoryKey | null;
  const rawCategory = String(request.nextUrl.searchParams.get("category") || scope || "all").trim();
  if (scope && rawCategory !== scope) return NextResponse.json({ error: "当前页面只能读取所属历史" }, { status: 400 });
  const rawKind = String(request.nextUrl.searchParams.get("kind") || "all").trim();
  const queryText = String(request.nextUrl.searchParams.get("q") || "").trim();
  if (rawCategory !== "all" && !CATEGORY_KEYS.has(rawCategory as CategoryKey)) {
    return NextResponse.json({ error: "媒体分类无效" }, { status: 400 });
  }
  if (rawKind !== "all" && !KIND_KEYS.has(rawKind as MediaKind)) {
    return NextResponse.json({ error: "媒体类型无效" }, { status: 400 });
  }
  if (queryText.length > 160) {
    return NextResponse.json({ error: "搜索关键词不能超过 160 个字符" }, { status: 400 });
  }
  const userId = user.userId;
  const db = getSupabaseClient();
  let snapshot: MediaHistoryAccountSnapshot;
  try {
    snapshot = await loadMediaHistoryAccountSnapshot(db, userId, user.role);
  } catch (error) {
    if (error instanceof MediaHistoryBusyError) return mediaHistoryBusyResponse();
    throw error;
  }

  if (snapshot.allSourcesFailed) {
    return NextResponse.json({ error: "媒体历史暂时不可用" }, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const normalizedQuery = queryText.toLocaleLowerCase("zh-CN");
  const scopedRows = scope ? snapshot.rows.filter(row => row.item.categoryKey === scope) : snapshot.rows;
  const filtered = scopedRows.filter(row => (
    (rawCategory === "all" || row.item.categoryKey === rawCategory)
    && (rawKind === "all" || row.item.kind === rawKind)
    && (!normalizedQuery || row.searchText.includes(normalizedQuery))
  ));
  const items = filtered.slice(offset, offset + limit).map(({ item }) => {
    const videoSurface = scope === "video-production" ? "video-page" : scope === "storyboard-workbench" ? scope : null;
    if (!videoSurface || item.kind !== "video") return item;
    const scopedPath = (path: string) => path ? `${path}?surface=${videoSurface}` : "";
    const previewPath = scopedPath(item.previewPath);
    const thumbnailPath = scopedPath(item.thumbnailPath);
    return { ...item, previewPath, thumbnailPath, downloadPath: scopedPath(item.downloadPath), preview: previewContract("video", previewPath, thumbnailPath) };
  });
  const hasVideo = scope === "video-production" || scope === "digital-human" || scope === "storyboard-workbench" || scope === "short-drama" || scope === "free-canvas" || scope === "publish-center";
  const hasImage = scope !== "video-production" && scope !== "digital-human";
  const relevantFailure = (failure: string) => {
    if (!scope) return true;
    if (failure === "视频任务") return hasVideo;
    if (failure === "视频已确认过期统计") return false;
    if (failure === "影视工坊视频来源") return hasVideo;
    if (failure === "影视工坊图片来源") return hasImage;
    return hasImage;
  };
  const sourceFailures = snapshot.sourceFailures.filter(relevantFailure);
  const countFailures = snapshot.countFailures.filter(relevantFailure);
  const totalUnavailable = scope ? sourceFailures.length > 0 : snapshot.enumerationFailed;
  const hasMore = totalUnavailable ? null : filtered.length > offset + limit;
  const totalCount = totalUnavailable ? null : filtered.length;
  const facets = scope ? (totalUnavailable ? unavailableFacets() : exactFacets(scopedRows.map(row => row.item))) : snapshot.facets;

  return NextResponse.json({
    items,
    facets: {
      categories: facets.categories,
      kinds: facets.kinds,
      all: facets.all,
      image: facets.image,
      video: facets.video,
    },
    total: totalCount,
    totalCount,
    totalCountSource: totalCount === null ? "unavailable" : "exact-aggregate",
    pagination: {
      offset,
      limit,
      total: totalCount,
      returned: items.length,
      currentCount: items.length,
      hasMore,
      nextOffset: hasMore === true ? offset + items.length : null,
      totalKnown: totalCount !== null,
    },
    sourceFailures,
    countFailures,
    expiredCount: scope ? null : snapshot.expiredCount,
    retention: {
      imageFallbackDays: MEDIA_HISTORY_FALLBACK_DAYS.image,
      videoFallbackDays: MEDIA_HISTORY_FALLBACK_DAYS.video,
      strategy: "image-fallback-video-upstream-lifetime",
    },
  }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function DELETE(request: NextRequest) {
  const authorization = await authorizeCurrentApiUser(request);
  if (!authorization.ok) return authorization.response;
  const user = authorization.user;
  const body = await request.json().catch(() => null) as { id?: string; confirmation?: string; scope?: string } | null;
  if (typeof body?.id !== "string" || !body.id || !["REMOVE_HISTORY", "DELETE_SERVER_RECORD"].includes(body.confirmation || "")) {
    return NextResponse.json({ error: "请确认移除这条历史记录" }, { status: 400 });
  }

  const [kind, rawId, rawIndex, extra] = body.id.split(":");
  if (extra !== undefined) return NextResponse.json({ error: "历史记录无效" }, { status: 400 });
  if (body.scope !== undefined) {
    if (!CATEGORY_KEYS.has(body.scope as CategoryKey)) return NextResponse.json({ error: "历史来源无效" }, { status: 400 });
    let snapshot: MediaHistoryAccountSnapshot;
    try {
      snapshot = await loadMediaHistoryAccountSnapshot(getSupabaseClient(), user.userId, user.role);
    } catch (error) {
      if (error instanceof MediaHistoryBusyError) return mediaHistoryBusyResponse();
      throw error;
    }
    if (snapshot.allSourcesFailed) return NextResponse.json({ error: "历史来源暂不可核验" }, { status: 503 });
    if (!snapshot.rows.some(row => row.item.id === body.id && row.item.categoryKey === body.scope && row.item.removable)) {
      return NextResponse.json({ error: "记录不存在或不属于当前页面" }, { status: 404 });
    }
  }
  let response: Response;
  if (kind === "video" && rawId && rawIndex === undefined) {
    response = await hideMediaHistoryItem(user.userId, "video", rawId);
  } else if (kind === "image" && rawId && rawIndex !== undefined && /^\d+$/.test(rawIndex)) {
    response = await hideMediaHistoryItem(user.userId, "image", rawId, Number(rawIndex));
  } else {
    return NextResponse.json({ error: "历史记录无效" }, { status: 400 });
  }
  if (response.ok) invalidateMediaHistorySnapshot(user.userId, user.role);
  return response;
}
