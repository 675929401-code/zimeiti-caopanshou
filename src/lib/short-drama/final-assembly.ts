import type { ProductionShot } from "./production-repository";
import { compileCaptionTrack, timelineDurationMs } from "./timeline-captions";

export interface AssemblyFrameSize {
  width: number;
  height: number;
}

const FRAME_SIZES: Record<string, AssemblyFrameSize> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 1080, height: 1080 },
  "4:3": { width: 1280, height: 960 },
  "3:4": { width: 960, height: 1280 },
  "21:9": { width: 1680, height: 720 },
};

export function resolveAssemblyFrameSize(aspectRatio: string): AssemblyFrameSize {
  return FRAME_SIZES[aspectRatio] || FRAME_SIZES["16:9"];
}

export function buildShortDramaSrt(
  shots: Array<Pick<ProductionShot, "sequence" | "narration" | "title" | "durationSeconds"> & { captionText?: string; aspectRatio?: string }>,
): string {
  const ordered = [...shots].sort((left, right) => left.sequence - right.sequence);
  const track = compileCaptionTrack(ordered, ordered[0]?.aspectRatio);
  if (track.blocked) throw new RangeError("字幕显示时间不足一帧，请精简字幕或延长片段");
  return track.srt;
}

export function totalShotDuration(
  shots: Array<Pick<ProductionShot, "durationSeconds">>,
): number {
  return timelineDurationMs(shots) / 1_000;
}
