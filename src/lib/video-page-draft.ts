import { parseGeneratedImageReferenceUri } from "@/lib/generated-image-reference";
import { storyboardVideoSource, type StoryboardVideoSource } from "./storyboard-video-source";

const DRAFT_VERSION = 1;
export const VIDEO_PAGE_DRAFT_MAX_CARDS = 40;
const MAX_TEXT = 20_000;
const MAX_URLS = 12;

export interface VideoPageDraftCard {
  localId: number;
  storyboardSource?: StoryboardVideoSource;
  prompt?: string;
  negativePrompt?: string;
  durationSeconds?: number | null;
  aspectRatio?: string;
  resolution?: string;
  referenceImageUrl?: string;
  referenceImageUrls?: string[];
  referenceAudioUrls?: string[];
  sourceVideoUrl?: string;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  audioUrl?: string;
  fps?: number;
  seed?: string;
  generateAudio?: boolean;
  followsSourceDuration?: boolean;
  modelId?: string;
  modelName?: string;
  taskLabel?: string;
  theme?: string;
  batchTopic?: string;
  batchId?: string;
  status?: "failed";
  clientRequestId?: string;
  clientRequestFingerprint?: string;
}

const text = (value: unknown, max = MAX_TEXT) => typeof value === "string" ? value.slice(0, max) : undefined;
const url = (value: unknown) => {
  const valueText = text(value, 4_000);
  return valueText && /^(?:https?:\/\/|\/)/u.test(valueText) ? valueText : undefined;
};
const imageUrl = (value: unknown) => typeof value === "string" && parseGeneratedImageReferenceUri(value) ? value : url(value);
const urls = (value: unknown, normalizeUrl = url) => Array.isArray(value)
  ? value.map(normalizeUrl).filter((item): item is string => Boolean(item)).slice(0, MAX_URLS) : undefined;

function normalize(value: unknown): VideoPageDraftCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  // Durable originals are restored from the account's task records, including
  // v1 documents which serialized the full card before projecting its draft.
  if (String(row.taskId || "").trim() || String(row.businessTaskId || "").trim()) return null;
  const clientRequestId = typeof row.clientRequestId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(row.clientRequestId)
    ? row.clientRequestId : "";
  const clientRequestFingerprint = typeof row.clientRequestFingerprint === "string" && /^(?:[a-f0-9]{17,24}|[a-f0-9]{64})$/u.test(row.clientRequestFingerprint)
    ? row.clientRequestFingerprint : "";
  if ((row.clientRequestId && (!clientRequestId || !clientRequestFingerprint))
    || (!clientRequestId && ["pending", "queued", "processing", "generating", "finalizing", "billing_pending", "completed"].includes(String(row.status)))) return null;
  const localId = Number(row.localId);
  if (!Number.isSafeInteger(localId) || localId < 1) return null;
  const source = storyboardVideoSource(row.storyboardSource);
  return {
    localId,
    ...(source ? { storyboardSource: source } : {}),
    ...(clientRequestId && clientRequestFingerprint ? {
      status: "failed" as const,
      clientRequestId,
      clientRequestFingerprint,
      ...(text(row.batchId, 200) ? { batchId: text(row.batchId, 200) } : {}),
    } : {}),
    ...(text(row.prompt) !== undefined ? { prompt: text(row.prompt) } : {}),
    ...(text(row.negativePrompt) !== undefined ? { negativePrompt: text(row.negativePrompt) } : {}),
    ...(typeof row.durationSeconds === "number" && Number.isFinite(row.durationSeconds) ? { durationSeconds: row.durationSeconds } : {}),
    ...(text(row.aspectRatio, 32) ? { aspectRatio: text(row.aspectRatio, 32) } : {}),
    ...(text(row.resolution, 32) ? { resolution: text(row.resolution, 32) } : {}),
    ...(imageUrl(row.referenceImageUrl) ? { referenceImageUrl: imageUrl(row.referenceImageUrl) } : {}),
    ...(urls(row.referenceImageUrls, imageUrl)?.length ? { referenceImageUrls: urls(row.referenceImageUrls, imageUrl) } : {}),
    ...(urls(row.referenceAudioUrls)?.length ? { referenceAudioUrls: urls(row.referenceAudioUrls) } : {}),
    ...(url(row.sourceVideoUrl) ? { sourceVideoUrl: url(row.sourceVideoUrl) } : {}),
    ...(imageUrl(row.firstFrameUrl) ? { firstFrameUrl: imageUrl(row.firstFrameUrl) } : {}),
    ...(imageUrl(row.lastFrameUrl) ? { lastFrameUrl: imageUrl(row.lastFrameUrl) } : {}),
    ...(url(row.audioUrl) ? { audioUrl: url(row.audioUrl) } : {}),
    ...(typeof row.fps === "number" && Number.isFinite(row.fps) ? { fps: row.fps } : {}),
    ...(text(row.seed, 256) ? { seed: text(row.seed, 256) } : {}),
    ...(typeof row.generateAudio === "boolean" ? { generateAudio: row.generateAudio } : {}),
    ...(typeof row.followsSourceDuration === "boolean" ? { followsSourceDuration: row.followsSourceDuration } : {}),
    ...(text(row.modelId, 200) ? { modelId: text(row.modelId, 200) } : {}),
    ...(text(row.modelName, 300) ? { modelName: text(row.modelName, 300) } : {}),
    ...(text(row.taskLabel, 300) ? { taskLabel: text(row.taskLabel, 300) } : {}),
    ...(text(row.theme, 300) ? { theme: text(row.theme, 300) } : {}),
    ...(text(row.batchTopic, 500) ? { batchTopic: text(row.batchTopic, 500) } : {}),
  };
}

type VideoDraftStorage = Pick<Storage, "getItem" | "setItem">;

function readDraft(storage: VideoDraftStorage, key: string) {
  const parsed = JSON.parse(storage.getItem(key) || "null") as { version?: unknown; cards?: unknown; storyboardHandoffIds?: unknown } | null;
  if (parsed?.version !== DRAFT_VERSION || !Array.isArray(parsed.cards)) return null;
  const storyboardHandoffIds = Array.isArray(parsed.storyboardHandoffIds)
    ? parsed.storyboardHandoffIds.filter((id): id is string => typeof id === "string" && id.length === 36).slice(-VIDEO_PAGE_DRAFT_MAX_CARDS)
    : [];
  return { cards: parsed.cards, storyboardHandoffIds };
}

export function readVideoPageDraft(storage: VideoDraftStorage | null, key: string): VideoPageDraftCard[] {
  if (!storage) return [];
  try {
    return (readDraft(storage, key)?.cards ?? []).slice(0, VIDEO_PAGE_DRAFT_MAX_CARDS)
      .map(normalize).filter((item): item is VideoPageDraftCard => Boolean(item));
  } catch {
    return [];
  }
}

export function readVideoPageDraftHandoffs(storage: VideoDraftStorage, key: string): string[] {
  try { return readDraft(storage, key)?.storyboardHandoffIds || []; }
  catch { return []; }
}

export function writeVideoPageDraft(
  storage: VideoDraftStorage | null,
  key: string,
  cards: readonly (Omit<VideoPageDraftCard, "status"> & { status?: string })[],
  handoff?: { expectedLatestId: string | null; applyId?: string },
): "saved" | "already-saved" | "changed" | "failed" {
  if (!storage) return "failed";
  try {
    let storyboardHandoffIds = readDraft(storage, key)?.storyboardHandoffIds || [];
    if (handoff?.applyId && storyboardHandoffIds.includes(handoff.applyId)) return "already-saved";
    if (handoff && (storyboardHandoffIds.at(-1) || null) !== handoff.expectedLatestId) return "changed";
    if (handoff?.applyId) {
      if (cards.length > VIDEO_PAGE_DRAFT_MAX_CARDS) return "failed";
      storyboardHandoffIds = [...storyboardHandoffIds, handoff.applyId].slice(-VIDEO_PAGE_DRAFT_MAX_CARDS);
    }
    const serialized = JSON.stringify({ version: DRAFT_VERSION, savedAt: Date.now(),
      cards: cards.map(normalize).filter((card): card is VideoPageDraftCard => Boolean(card)).slice(0, VIDEO_PAGE_DRAFT_MAX_CARDS),
      ...(storyboardHandoffIds.length ? { storyboardHandoffIds } : {}) });
    storage.setItem(key, serialized);
    return !handoff?.applyId || storage.getItem(key) === serialized ? "saved" : "failed";
  } catch {
    return "failed";
  }
}
