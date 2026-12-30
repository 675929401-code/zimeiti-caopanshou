import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { ffprobeExecutable } from "@/lib/media-probe-executable";
import { createMediaTempDir, runFfmpeg } from "@/lib/video-postprocess";
import { burnSrtSubtitles } from "@/lib/local-media-processor";
import type { AssemblyFrameSize } from "./final-assembly";
import { FINAL_ASSEMBLY_MAX_SOURCE_BYTES, MAX_DOWNLOAD_BYTES } from "./film-delivery-limits";
import { isUsableClipRange, TIMELINE_FPS } from "./timeline-captions";

const execute = promisify(execFile);
const AUDIO_RATE = 48_000;

export class TimelineMediaError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

interface Stream {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  nb_frames?: string;
  duration?: string;
}

async function probeMovie(file: string) {
  const { stdout } = await execute(ffprobeExecutable(), [
    "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
    "-show_entries", "stream=codec_type,codec_name,duration,width,height,nb_frames",
    "-of", "json", file,
  ], { windowsHide: true, timeout: 30_000, maxBuffer: 256 * 1024 });
  const streams: Stream[] = JSON.parse(stdout).streams;
  return {
    video: streams.find((stream) => stream.codec_type === "video"),
    audio: streams.find((stream) => stream.codec_type === "audio"),
  };
}

interface RenderClip {
  assetId: string;
  startSeconds: number;
  endSeconds: number;
}

export async function renderFilmTimeline(input: {
  clips: readonly RenderClip[];
  frame: AssemblyFrameSize;
  readSource: (assetId: string, remainingBytes: number) => Promise<Buffer>;
  burnText?: string;
}) {
  const directory = await createMediaTempDir("film-timeline-");
  const { width, height } = input.frame;
  const sources = new Map<string, { file: string; duration: number; audio: boolean; bytes: number }>();
  let sourceBytes = 0;
  let elapsed = 0;
  let totalFrames = 0;
  let manifestEndUs = 0;
  let temporaryBytes = 0;
  const list: string[] = [];
  try {
    for (const [index, clip] of input.clips.entries()) {
      if (!isUsableClipRange(clip.startSeconds, clip.endSeconds)) {
        throw new TimelineMediaError("TIMELINE_INVALID_RANGE", "请检查片段的入点和出点");
      }
      let source = sources.get(clip.assetId);
      if (!source) {
        const bytes = await input.readSource(clip.assetId, FINAL_ASSEMBLY_MAX_SOURCE_BYTES - sourceBytes);
        if (!bytes.length) throw new TimelineMediaError("FINAL_ASSEMBLY_SOURCE_EMPTY", "源视频为空，请重新选择");
        if (sourceBytes + bytes.length > FINAL_ASSEMBLY_MAX_SOURCE_BYTES) {
          throw new TimelineMediaError("FINAL_ASSEMBLY_SOURCE_TOO_LARGE", "源视频超过单次处理上限");
        }
        const file = path.join(directory, "source-" + index + ".mp4");
        await fs.writeFile(file, bytes);
        const { video, audio } = await probeMovie(file).catch(() => {
          throw new TimelineMediaError("FINAL_ASSEMBLY_NO_VIDEO", "无法读取第 " + (index + 1) + " 个启用片段，请更换视频");
        });
        const duration = Number(video?.duration);
        if (!video || !Number.isFinite(duration) || duration <= 0) {
          throw new TimelineMediaError("FINAL_ASSEMBLY_NO_VIDEO", "无法核实源视频的画面时长");
        }
        source = { file, duration, audio: Boolean(audio), bytes: bytes.length };
        sources.set(clip.assetId, source);
      }
      sourceBytes += source.bytes;
      if (sourceBytes > FINAL_ASSEMBLY_MAX_SOURCE_BYTES) {
        throw new TimelineMediaError("FINAL_ASSEMBLY_SOURCE_TOO_LARGE", "源视频超过单次处理上限");
      }
      if (clip.endSeconds > source.duration + 0.05 || clip.startSeconds >= source.duration) {
        throw new TimelineMediaError("TIMELINE_SOURCE_SHORT", "第 " + (index + 1) + " 个启用片段超出原视频的实际时长，请缩短出点");
      }

      // Round the cumulative boundary, never each duration. PCM avoids a fresh
      // AAC encoder delay at every cut, and short audio never truncates video.
      elapsed += clip.endSeconds - clip.startSeconds;
      // Normalize to the SRT clock before rounding half-frame cuts such as 9.05 s.
      const boundary = Math.round(Math.round(elapsed * 1_000) * TIMELINE_FPS / 1_000);
      const frames = boundary - totalFrames;
      totalFrames = boundary;
      const samples = frames * AUDIO_RATE / TIMELINE_FPS;
      const name = "segment-" + index + ".mov";
      const file = path.join(directory, name);
      const videoFilter = [
        "setpts=PTS-STARTPTS", "fps=" + TIMELINE_FPS,
        "scale=" + width + ":" + height + ":force_original_aspect_ratio=decrease:force_divisible_by=2",
        "pad=" + width + ":" + height + ":(ow-iw)/2:(oh-ih)/2", "setsar=1", "format=yuv420p",
        "tpad=stop_mode=clone:stop_duration=0.1", "trim=end_frame=" + frames,
      ].join(",");
      const audioFilter = [
        // -ss shifts stream timestamps to the edit origin. Retain intentional
        // silence before a late voice instead of moving its first packet to 0.
        "aresample=" + AUDIO_RATE + ":async=1:first_pts=0", "apad", "atrim=end_sample=" + samples,
      ].join(",");
      await runFfmpeg([
        "-nostdin", "-v", "error", "-xerror", "-y", "-protocol_whitelist", "file",
        "-ss", String(clip.startSeconds), "-t", String(clip.endSeconds - clip.startSeconds), "-f", "mov", "-i", source.file,
        ...(source.audio ? [] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]),
        "-map", "0:v:0", "-map", source.audio ? "0:a:0" : "1:a:0",
        "-vf", videoFilter, "-af", audioFilter, "-map_metadata", "-1",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-threads", "4", "-bf", "0",
        "-c:a", "pcm_s16le", "-ac", "2", "-video_track_timescale", "30000", "-movie_timescale", "30000",
        "-fs", String(FINAL_ASSEMBLY_MAX_SOURCE_BYTES), file,
      ]);
      temporaryBytes += (await fs.stat(file)).size;
      if (temporaryBytes > 2 * FINAL_ASSEMBLY_MAX_SOURCE_BYTES) {
        throw new TimelineMediaError("TIMELINE_WORKING_SIZE", "合成需要的中间文件过大，请分段导出");
      }
      // The concat demuxer stores durations in integer microseconds. Quantize
      // cumulative boundaries so a long edit cannot put a frame just before
      // its SRT timestamp and show the previous caption on a blank frame.
      const endUs = Math.round(totalFrames * 1_000_000 / TIMELINE_FPS);
      list.push("file '" + name + "'", "duration " + ((endUs - manifestEndUs) / 1_000_000).toFixed(6));
      manifestEndUs = endUs;
    }

    const manifest = path.join(directory, "clips.txt");
    await fs.writeFile(manifest, list.join("\n"), "utf8");
    const output = path.join(directory, "master.mp4");
    await runFfmpeg([
      "-nostdin", "-v", "error", "-xerror", "-y", "-protocol_whitelist", "file",
      "-f", "concat", "-safe", "1", "-i", manifest,
      "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
      "-movflags", "+faststart", "-fs", String(MAX_DOWNLOAD_BYTES + 1024 * 1024), output,
    ]);
    if ((await fs.stat(output)).size > MAX_DOWNLOAD_BYTES) {
      throw new TimelineMediaError("FILM_EXPORT_TOO_LARGE", "整片超过 128 MB 下载上限，请分段导出");
    }
    let bytes: Buffer = await fs.readFile(output);
    if (input.burnText) {
      const burned = await burnSrtSubtitles({ bytes, extension: ".mp4" }, input.burnText, input.frame);
      if (burned.bytes.length > MAX_DOWNLOAD_BYTES) {
        throw new TimelineMediaError("FILM_EXPORT_TOO_LARGE", "带字幕的整片超过 128 MB，请分段导出");
      }
      bytes = burned.bytes;
      await fs.writeFile(output, bytes);
    }
    const { video, audio } = await probeMovie(output);
    if (video?.codec_name !== "h264" || audio?.codec_name !== "aac"
        || video.width !== width || video.height !== height || Number(video.nb_frames) !== totalFrames
        || ![video.duration, audio.duration].every((value) => Math.abs(Number(value) - elapsed) <= 1 / TIMELINE_FPS + 0.001)) {
      throw new TimelineMediaError("FILM_EXPORT_SYNC_FAILED", "成片画面或声音与时间线不一致，已停止交付");
    }
    return { bytes, frameCount: totalFrames, videoDuration: Number(video.duration), audioDuration: Number(audio.duration) };
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
