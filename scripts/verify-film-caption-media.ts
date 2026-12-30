import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createMediaTempDir, runFfmpeg } from "../src/lib/video-postprocess";
import { renderFilmTimeline, TimelineMediaError } from "../src/lib/short-drama/render-timeline";
import { compileCaptionTrack } from "../src/lib/short-drama/timeline-captions";
import { resolveAssemblyFrameSize } from "../src/lib/short-drama/final-assembly";

async function main() {
  const directory = await createMediaTempDir("film-caption-proof-");
  try {
    const inputs = new Map<string, Buffer>();
    for (const [id, color, rate, audio] of [
      ["red", "0x962a39", "24", "0.16"], ["blue", "0x143975", "24", ""],
      ["green", "0x17604d", "30000/1001", "1.8"],
    ] as const) {
      const file = path.join(directory, id + ".mp4");
      await runFfmpeg(["-y", "-f", "lavfi", "-i", "color=c=" + color + ":s=320x180:d=1.8:r=" + rate,
        ...(audio ? ["-f", "lavfi", "-i", "sine=frequency=442:duration=" + audio, "-c:a", "aac"] : ["-an"]),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
      inputs.set(id, await fs.readFile(file));
    }
    const clips = [
      { assetId: "red", startSeconds: 0, endSeconds: 0.8 },
      { assetId: "blue", startSeconds: 0.1, endSeconds: 0.9 },
      { assetId: "green", startSeconds: 0.3, endSeconds: 1.4 },
    ];
    const inspect = async (bytes: Buffer, width: number, height: number) => {
      const file = path.join(directory, "master.mp4");
      const raw = path.join(directory, "frames.rgb");
      await fs.writeFile(file, bytes);
      await runFfmpeg(["-v", "error", "-xerror", "-y", "-i", file, "-map", "0:v:0", "-pix_fmt", "rgb24", "-f", "rawvideo", raw,
        "-map", "0:a:0", "-f", "null", "-"]);
      const pixels = await fs.readFile(raw);
      const stride = width * height * 3;
      assert.equal(pixels.length % stride, 0);
      return {
        frames: pixels.length / stride,
        dominant(frame: number) {
          const i = stride * frame + 3 * (width * Math.floor(height / 2) + Math.floor(width / 2));
          const rgb = pixels.subarray(i, i + 3);
          return rgb.indexOf(Math.max(...rgb));
        },
        subtitle(frame: number) {
          let count = 0;
          for (let i = frame * stride + Math.floor(height * 0.65) * width * 3; i < (frame + 1) * stride; i += 3) {
            if (pixels[i] > 185 && pixels[i + 1] > 185 && pixels[i + 2] > 185) count++;
          }
          return count;
        },
      };
    };
    const results = [];
    const frame = { width: 320, height: 240 };
    let reads = 0;
    const readSource = async (id: string) => { reads++; return inputs.get(id)!; };
    // A short isolated test tone begins 600 ms after the picture. A trim must
    // preserve its offset and must not bring sound from beyond the out point.
    const delayed = path.join(directory, "delayed.mp4");
    await runFfmpeg(["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=navy:s=320x180:r=25:d=2",
      "-itsoffset", "0.6", "-f", "lavfi", "-i", "sine=frequency=907:sample_rate=48000:duration=0.45",
      "-c:v", "libx264", "-c:a", "aac", delayed]);
    inputs.set("delayed", await fs.readFile(delayed));
    for (const [startSeconds, endSeconds, expectedTone] of [[0, 1.4, 0.6], [0.24, 1.5, 0.36], [0.72, 1.6, 0], [0, 0.4, -1]]) {
      const result = await renderFilmTimeline({ clips: [{ assetId: "delayed", startSeconds, endSeconds }], frame, readSource });
      const master = path.join(directory, "sync.mp4");
      const pcm = path.join(directory, "sync.pcm");
      await fs.writeFile(master, result.bytes);
      await runFfmpeg(["-v", "error", "-y", "-i", master, "-map", "0:a:0", "-ar", "48000", "-ac", "1", "-f", "s16le", pcm]);
      const samples = await fs.readFile(pcm);
      let audible = -1;
      for (let i = 0; i < samples.length; i += 2) {
        if (Math.abs(samples.readInt16LE(i)) > 500) { audible = i / 96_000; break; }
      }
      assert.ok(Math.abs(audible - expectedTone) < 0.035, JSON.stringify({ startSeconds, endSeconds, audible, expectedTone }));
      results.push({ label: "delayed-audio", startSeconds, endSeconds, expectedTone, audible });
    }
    for (const [label, edit, expected] of [
      ["short-audio", clips.slice(0, 2), 48],
      ["silent-12", Array(12).fill(clips[1]), 288],
      ["fractional-30", Array.from({ length: 30 }, (_, index) => ({ ...clips[index % 3], endSeconds: 0.435 })), 272],
      ["late-cut", [{ ...clips[0], startSeconds: 0.7, endSeconds: 1.5 }], 24],
      ["flash", [{ ...clips[0], endSeconds: 0.1 }], 3],
    ] as const) {
      reads = 0;
      const result = await renderFilmTimeline({ clips: edit, frame, readSource });
      assert.equal(result.frameCount, expected, label);
      assert.equal(reads, new Set(edit.map((clip) => clip.assetId)).size);
      assert.ok(Math.abs(result.audioDuration - result.videoDuration) <= 0.034);
      const decoded = await inspect(result.bytes, frame.width, frame.height);
      assert.equal(decoded.frames, expected);
      if (label === "short-audio") {
        assert.equal(decoded.dominant(23), 0);
        assert.equal(decoded.dominant(24), 2);
      }
      results.push({ label, frames: result.frameCount, video: result.videoDuration, audio: result.audioDuration, reads });
    }
    // Each five-frame cut lasts 166666.666... microseconds. Summing truncated
    // durations used to leave the previous subtitle on the first blank frame.
    const fineCuts = Array.from({ length: 30 }, (_, index) => ({
      assetId: "blue", startSeconds: 0, endSeconds: 1 / 6,
      durationSeconds: 1 / 6, narration: index < 27 ? "灯亮了。" : "",
    }));
    const fineTrack = compileCaptionTrack(fineCuts);
    assert.equal(fineTrack.cues.at(-1)?.endMs, 4500);
    const fineMaster = await renderFilmTimeline({ clips: fineCuts, frame, readSource, burnText: fineTrack.srt });
    const fine = await inspect(fineMaster.bytes, frame.width, frame.height);
    assert.equal(fine.frames, 150);
    assert.ok(fine.subtitle(134) > 12);
    for (let i = 135; i < 150; i++) assert.equal(fine.subtitle(i), 0, "Unexpected subtitle at frame " + i);
    results.push({ label: "blank-after-fractional-cuts", frames: fine.frames, firstBlank: 135 });
    for (const ratio of ["16:9", "9:16"]) {
      const { width, height } = resolveAssemblyFrameSize(ratio);
      const box = { width: width / 2, height: height / 2 };
      const track = compileCaptionTrack([
        { durationSeconds: 0.8, narration: "天色渐暗。" },
        { durationSeconds: 0.8, narration: "不显示", captionText: "" },
        { durationSeconds: 1.1, narration: "远处的灯亮了。" },
      ], ratio);
      const result = await renderFilmTimeline({ clips, frame: box, readSource, burnText: track.srt });
      const decoded = await inspect(result.bytes, box.width, box.height);
      assert.equal(decoded.frames, 81);
      assert.equal(decoded.dominant(0), 0);
      assert.equal(decoded.dominant(24), 2);
      assert.equal(decoded.dominant(48), 1);
      assert.ok(decoded.subtitle(12) > 12);
      assert.equal(decoded.subtitle(35), 0);
      assert.ok(decoded.subtitle(62) > 12);
      results.push({ ratio, frames: result.frameCount, video: result.videoDuration, audio: result.audioDuration });
    }
    await assert.rejects(renderFilmTimeline({ clips: [{ ...clips[1], endSeconds: 5 }], frame, readSource }),
      (error) => error instanceof TimelineMediaError && error.code === "TIMELINE_SOURCE_SHORT");
    await assert.rejects(renderFilmTimeline({ clips, frame, readSource: async () => Buffer.alloc(0) }),
      (error) => error instanceof TimelineMediaError && error.code === "FINAL_ASSEMBLY_SOURCE_EMPTY");
    console.log(JSON.stringify({ passed: true, results, externalCalls: 0 }, null, 2));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
