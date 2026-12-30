import type { ProductionTimelineClip } from "@/lib/short-drama/production-contracts";
import {
  compileCaptionTrack, isUsableClipRange, MAX_CLIP_SECONDS, TIMELINE_CLIP_LIMIT,
} from "@/lib/short-drama/timeline-captions";
import {
  FINAL_ASSEMBLY_MAX_SHOTS, FINAL_ASSEMBLY_MAX_SOURCE_BYTES, MAX_SUBTITLE_BYTES,
} from "@/lib/short-drama/film-delivery-limits";
import type { CaptionEntry } from "./film-caption-editor";

export interface FilmTimelineDraft {
  clips: ProductionTimelineClip[];
  revision: number;
  editingCaptions: boolean;
  selectedClipId?: string;
}

export interface FilmTimelineReceipt {
  timeline: ProductionTimelineClip[];
  projectRevision: number;
  timelineUpdatedAt: string;
  updatedAt: string;
}

interface Shot {
  id: string;
  title: string;
  sequence: number;
  narration: string;
  aspectRatio: string;
  durationSeconds: number;
}

interface Take {
  id: string;
  shotId: string | null;
  assetRole: string;
  previewUrl: string;
  stableUri: string;
  metadata: Record<string, unknown>;
  byteSize: number | null;
}

export function takeDuration(asset: Take, shot: Shot) {
  const declared = Number(asset.metadata.durationSeconds);
  return Math.max(0.1, Math.min(MAX_CLIP_SECONDS, (Number.isFinite(declared) && declared) || shot.durationSeconds || 5));
}

export function inspectFilmTimeline(clips: ProductionTimelineClip[], shots: Shot[], assets: Take[]) {
  const shotById = new Map(shots.map((item) => [item.id, item]));
  const assetById = new Map(assets.map((item) => [item.id, item]));
  const ids = new Set<string>();
  let issue = clips.length > TIMELINE_CLIP_LIMIT ? "单条时间线最多保留 240 个片段" : "";
  let totalBytes = 0;
  const resolved = [];
  for (const clip of clips) {
    if (ids.has(clip.id)) issue ||= "时间线片段编号重复";
    ids.add(clip.id);
    const shot = shotById.get(clip.shotId);
    const asset = assetById.get(clip.assetId);
    if (!shot || !asset || asset.assetRole !== "video" || asset.shotId !== shot.id || !asset.stableUri) {
      issue ||= "有片段引用的视频已移除或不可用，请移除该片段后再保存";
      continue;
    }
    if (!isUsableClipRange(clip.startSeconds, clip.endSeconds) || clip.endSeconds > takeDuration(asset, shot) + 0.05) {
      issue ||= "请检查镜头 " + shot.sequence + " 的入点和出点，至少保留 0.1 秒且不能超出视频时长";
      continue;
    }
    if (!clip.enabled) continue;
    totalBytes += Math.max(0, Number(asset.byteSize) || 0);
    resolved.push({ clip, shot, asset });
  }
  const track = compileCaptionTrack(resolved.map(({ clip, shot }) => ({
    durationSeconds: clip.endSeconds - clip.startSeconds,
    narration: shot.narration,
    captionText: clip.captionText,
  })), resolved[0]?.shot.aspectRatio);
  const entries: CaptionEntry[] = resolved.map((entry, index) => ({ ...entry, row: track.rows[index] }));
  const warnings = entries.filter(({ row }) => row.tooFast || row.tooShort).length;
  const includedShots = new Set(resolved.map(({ shot }) => shot.id));
  const omittedShots = shots.filter((shot) => !includedShots.has(shot.id));
  const assemblyIssue = issue || (!entries.length ? "请至少启用一个视频片段"
    : track.blocked ? "有字幕不足一帧，请先在字幕校对里精简文字或延长片段"
    : new TextEncoder().encode(track.srt).length > MAX_SUBTITLE_BYTES ? "字幕超过 1 MB，请分段合成"
    : shots.length > FINAL_ASSEMBLY_MAX_SHOTS ? "单次合成最多支持 120 个镜头"
    : totalBytes > FINAL_ASSEMBLY_MAX_SOURCE_BYTES ? "视频素材超过 512 MB，请分段合成" : "");
  return { issue, assemblyIssue, entries, warnings, track, omittedShots };
}

export async function captionDigest(srt: string) {
  const bytes = new TextEncoder().encode(srt);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

export function matchesTimelineReceipt(value: unknown, clips: ProductionTimelineClip[], revision: number): value is FilmTimelineReceipt {
  if (!value || typeof value !== "object") return false;
  const payload = value as Partial<FilmTimelineReceipt>;
  const saved = payload.timeline;
  return Number.isSafeInteger(payload.projectRevision) && Number(payload.projectRevision) > revision
    && typeof payload.updatedAt === "string" && typeof payload.timelineUpdatedAt === "string"
    && Array.isArray(saved) && saved.length === clips.length && clips.every((clip, index) => {
      const item = saved[index];
      return item?.id === clip.id && item.shotId === clip.shotId && item.assetId === clip.assetId
        && item.enabled === clip.enabled && item.startSeconds === clip.startSeconds && item.endSeconds === clip.endSeconds
        && item.captionText === clip.captionText;
    });
}
