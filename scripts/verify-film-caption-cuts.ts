// Deterministic, offline cutting matrix. No upload, business data or paid calls.
// node --import tsx scripts/verify-film-caption-cuts.ts
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createMediaTempDir, runFfmpeg } from "../src/lib/video-postprocess";
import { renderFilmTimeline } from "../src/lib/short-drama/render-timeline";
import { resolveAssemblyFrameSize } from "../src/lib/short-drama/final-assembly";
import { compileCaptionTrack, TIMELINE_FPS } from "../src/lib/short-drama/timeline-captions";

const profiles = [
  { fps: "24000/1001", geometry: "320x180", sound: "0.23" },
  { fps: "25", geometry: "180x320", sound: "" },
  { fps: "30000/1001", geometry: "240x240", sound: "2.6" },
  { fps: "50", geometry: "320x240", sound: "" },
  { fps: "60000/1001", geometry: "240x320", sound: "1.19" },
  { fps: "30", geometry: "420x180", sound: "0.77" },
];
const ratios = ["9:16", "16:9", "3:4", "4:3", "1:1", "21:9"];
const colors = ["0xb52a42", "0x208244", "0x2140aa"];
const seed = Number(process.env.FILM_CAPTION_SEED || 20261230);
const output = process.env.FILM_CAPTION_EVIDENCE || ".codex-evidence/film-cuts";
const label = process.env.FILM_CUT_RUN || "混合剪辑";
const count = Number(process.env.FILM_CUT_CASES || 6);
const until = process.env.FILM_CUT_UNTIL ? Date.parse(process.env.FILM_CUT_UNTIL) : null;
const gap = Number(process.env.FILM_CUT_DELAY || 120000);
const started = Date.now();
assert.ok(Number.isSafeInteger(seed) && Number.isSafeInteger(count) && count > 0 && count <= 2000);
assert.ok(until === null || (Number.isFinite(until) && until > started && until < started + 12 * 3600000));
assert.ok(Number.isSafeInteger(gap) && gap >= 1000);
assert.match(label, /^[\p{L}\d_-]+$/u);
const rounds: Record<string, string | number | boolean>[] = [];
let decodedFrames = 0, segments = 0, worstDriftMs = 0;
const report = async (status: string, failure = "") => {
  const value = { status, seed, started: new Date(started), finished: new Date(), target: until ? new Date(until) : null,
    elapsedSeconds: Math.round((Date.now() - started) / 1000), segments, decodedFrames, worstDriftMs,
    externalRequests: 0, businessWrites: 0, failure, rounds };
  await fs.writeFile(path.join(output, label + "-合成逐帧验证.json"), JSON.stringify(value, null, 2));
};

async function main() {
  await fs.mkdir(output, { recursive: true });
  const directory = await createMediaTempDir("film-cuts-");
  const files = new Map<string, Buffer>();
  let current = seed;
  const next = (size: number) => {
    current = (Math.imul(current, 1664525) + 1013904223) >>> 0;
    return Math.floor(current * size / 4294967296);
  };
  try {
    for (const [i, p] of profiles.entries()) {
      const file = path.join(directory, i + ".mp4");
      await runFfmpeg(["-nostdin", "-v", "error", "-f", "lavfi", "-i",
        "color=c=" + colors[i % 3] + ":s=" + p.geometry + ":d=2.6:r=" + p.fps,
        ...(p.sound ? ["-f", "lavfi", "-i", "sine=frequency=701:sample_rate=44100:duration=" + p.sound, "-c:a", "aac"] : ["-an"]),
        ...(i === 3 ? ["-vf", "select='not(eq(mod(n,4),1))'", "-fps_mode", "vfr"] : []),
        "-threads", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
      files.set(String(i), await fs.readFile(file));
    }
    for (let round = 0; until ? Date.now() < until : round < count; round++) {
      const ratio = ratios[round % ratios.length];
      const size = resolveAssemblyFrameSize(ratio);
      const frame = { width: size.width / 2, height: size.height / 2 };
      const editCount = 5 + next(7);
      const expected: number[] = [];
      let elapsedMs = 0;
      let priorColor = -1;
      const clips = Array.from({ length: editCount }, (_, index) => {
        let color = next(3);
        if (color === priorColor) color = (color + 1) % 3;
        priorColor = color;
        const id = color + 3 * next(2);
        const duration = index === 0 ? 100 : index === 1 ? 350 : 100 + next(1100);
        const start = next(2501 - duration);
        elapsedMs += duration;
        const boundary = Math.round(elapsedMs * TIMELINE_FPS / 1000);
        while (expected.length < boundary) expected.push(color);
        return { assetId: String(id), startSeconds: start / 1000, endSeconds: (start + duration) / 1000,
          durationSeconds: duration / 1000, narration: index % 3 === 1 ? "海面渐渐亮了。" : "" };
      });
      const caption = compileCaptionTrack(clips, ratio);
      assert.equal(caption.durationMs, elapsedMs);
      const burn = round % 4 < 2;
      let reads = 0;
      const master = await renderFilmTimeline({
        frame, clips, burnText: burn ? caption.srt : undefined,
        async readSource(id) { reads++; return files.get(id)!; },
      });
      assert.equal(reads, new Set(clips.map((clip) => clip.assetId)).size);
      assert.equal(master.frameCount, expected.length);
      const film = path.join(directory, "movie.mp4");
      const raw = path.join(directory, "frames.rgb");
      await fs.writeFile(film, master.bytes);
      await runFfmpeg(["-v", "error", "-nostdin", "-y", "-xerror", "-i", film,
        "-map", "0:v:0", "-vf", "crop=8:8", "-pix_fmt", "rgb24", "-f", "rawvideo", raw,
        "-map", "0:a:0", "-f", "null", "-"]);
      const pixels = await fs.readFile(raw);
      assert.equal(pixels.length, expected.length * 8 * 8 * 3);
      for (const [i, color] of expected.entries()) {
        const rgb = pixels.subarray(i * 192, i * 192 + 3);
        assert.equal(rgb.indexOf(Math.max(...rgb)), color, JSON.stringify({ round, frame: i, rgb: [...rgb], color }));
      }
      const driftMs = Math.round(Math.abs(master.audioDuration - master.videoDuration) * 1e6) / 1000;
      assert.ok(driftMs < 34);
      worstDriftMs = Math.max(worstDriftMs, driftMs);
      decodedFrames += expected.length;
      segments += clips.length;
      rounds.push({ round, at: new Date().toISOString(), ratio, burn, reads, segments: clips.length, elapsedMs, driftMs,
        frames: master.frameCount, video: master.videoDuration, audio: master.audioDuration });
      await report("running");
      if (until) {
        const remaining = until - Date.now();
        if (remaining < 12000) break;
        await sleep(Math.min(gap, remaining - 6500));
      }
    }
    await report("passed");
    console.log(JSON.stringify({ passed: true, rounds: rounds.length, decodedFrames, segments, worstDriftMs }));
  } catch (error) {
    await report("failed", String(error).slice(0, 360));
    throw error;
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
