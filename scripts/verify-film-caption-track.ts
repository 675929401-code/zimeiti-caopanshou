import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  compileCaptionTrack, formatCaptionTime, normalizeCaptionText, isUsableClipRange,
} from "../src/lib/short-drama/timeline-captions";
import {
  ProductionTimelineClipSchema, ProductionTimelineSchema, AssembleProductionFinalRequestSchema,
} from "../src/lib/short-drama/production-contracts";
import { buildShortDramaSrt, totalShotDuration } from "../src/lib/short-drama/final-assembly";
import { captionDigest, inspectFilmTimeline, matchesTimelineReceipt } from "../src/features/film-studio-project/film-timeline";

async function main() {
  const shots = [0.1, 75, 1].map((durationSeconds, i) => ({
    id: "00000000-0000-4000-8000-00000000000" + i,
    sequence: i + 1, narration: i ? "字幕" + i : "", title: "不应上屏的镜头标题", aspectRatio: "16:9",
    durationSeconds,
  }));
  const assets = shots.map((shot, i) => ({
    id: "11111111-0000-4000-8000-00000000000" + i, shotId: shot.id,
    stableUri: "object://tencent_cos/fixture-" + i, previewUrl: "", assetRole: "video", byteSize: 1024, metadata: {},
  }));
  const clips = shots.map((shot, i) => ({
    id: "caption-" + i, shotId: shot.id, assetId: assets[i].id,
    enabled: true, startSeconds: 0, endSeconds: shot.durationSeconds,
  }));
  const srt = buildShortDramaSrt([...shots].reverse());
  assert.equal(srt, "1\n00:00:00,100 --> 00:01:15,100\n字幕1\n\n2\n00:01:15,100 --> 00:01:16,100\n字幕2");
  assert.equal(totalShotDuration(shots), 76.1);
  assert.equal(formatCaptionTime(3_600_001, ","), "01:00:00,001");
  assert.equal(formatCaptionTime(359999999, ","), "99:59:59,999");
  assert.equal(await captionDigest(srt), createHash("sha256").update(srt).digest("hex"));
  assert.equal(normalizeCaptionText("第1句\r\n \n\t第2句  \0"), "第1句\n第2句");
  assert.equal(normalizeCaptionText("<b>测试</b> --> {\\an8}"), "＜b>测试＜/b> → ｛\\an8}");
  assert.equal(normalizeCaptionText("\u202e\ufeff坏\ud800"), "坏\ufffd");
  assert.ok(isUsableClipRange(1.2, 1.3));
  assert.ok(!isUsableClipRange(1.99, 2));
  assert.ok(!isUsableClipRange(0, Number.NaN));
  const long = "春天到了，沿着街角走过一大片明亮的花海，旅程在这里继续。";
  assert.equal(compileCaptionTrack([{ narration: "昨晚，我把信折成一只小船。", durationSeconds: 4 }], "9:16")
    .cues[0].text, "昨晚，我把信折成\n一只小船。");
  assert.equal(compileCaptionTrack([{ narration: "写信的人\n就在岸边。", durationSeconds: 4 }], "9:16")
    .cues[0].text, "写信的人\n就在岸边。");
  const emoji = "👨‍👩‍👧‍👧";
  const edit = [
    { ...clips[2], id: "close-01", captionText: "开头" },
    { ...clips[1], enabled: false },
    { ...clips[2], id: "close-02", captionText: "" },
    { ...clips[2], id: "close-03", startSeconds: 0.3, captionText: "结束" + emoji },
  ];
  const timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(edit)));
  assert.deepEqual(timeline, edit);
  assert.ok(ProductionTimelineClipSchema.safeParse(clips[0]).success);
  assert.ok(!ProductionTimelineClipSchema.safeParse({ ...clips[0], captionText: "啊".repeat(12001) }).success);
  assert.ok(!ProductionTimelineClipSchema.safeParse({ ...clips[0], signedUrl: "bad" }).success);
  assert.ok(!ProductionTimelineClipSchema.safeParse({ ...clips[0], captionText: false }).success);
  assert.ok(!AssembleProductionFinalRequestSchema.safeParse({ action: "assemble_final", clientRequestId: "fixture-edit-001",
    timeline, expectedProjectRevision: -1, captionDigest: "abc" }).success);
  const receipt = { timeline, projectRevision: 8, updatedAt: "2026-01-02", timelineUpdatedAt: "2026-01-02" };
  assert.equal(matchesTimelineReceipt(receipt, edit, 7), true);
  assert.equal(matchesTimelineReceipt(receipt, edit, 8), false);
  assert.equal(matchesTimelineReceipt(receipt, [...edit].reverse(), 7), false);
  assert.equal(matchesTimelineReceipt(receipt, edit.map((item) => ({ ...item, captionText: "" })), 7), false);
  const { track, omittedShots } = inspectFilmTimeline(timeline, shots, assets);
  assert.equal(track.durationMs, 2700);
  assert.equal(omittedShots.length, 2);
  assert.deepEqual(track.cues, [
    { startMs: 0, endMs: 1000, text: "开头" },
    { startMs: 2000, endMs: 2700, text: "结束" + emoji },
  ]);
  assert.ok(track.rows[2].tooShort);
  assert.ok(!inspectFilmTimeline([clips[0]], shots, []).entries.length);
  assert.ok(inspectFilmTimeline([clips[1], clips[1]], shots, assets).assemblyIssue);
  assert.ok(inspectFilmTimeline([{ ...clips[1], assetId: clips[0].assetId }], shots, assets).issue);
  assert.ok(inspectFilmTimeline([{ ...clips[0], endSeconds: 1 }], shots, assets).issue);
  assert.ok(inspectFilmTimeline([{ ...clips[0], enabled: false }], shots, assets).assemblyIssue);
  assert.ok(inspectFilmTimeline([{ ...clips[0], captionText: long.repeat(5) }], shots, assets).track.blocked);
  assert.ok(inspectFilmTimeline([clips[0]], shots, assets.map((asset) => ({ ...asset, byteSize: 600 * 1024 * 1024 }))).assemblyIssue);
  const many = Array.from({ length: 240 }, (_, i) => ({ ...clips[2], id: "reused-take-" + i, captionText: long }));
  assert.ok(!inspectFilmTimeline(many, shots, assets).issue);
  assert.ok(inspectFilmTimeline([...many, { ...clips[1] }], shots, assets).issue);

  const cases = Number(process.env.FILM_CAPTION_CASES ?? 500);
  let seed = Number(process.env.FILM_CAPTION_SEED ?? 48371);
  const initialSeed = seed;
  const randomInt = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * max);
  };
  const glyphs = ["雨", "晴", "！", "，", "a", "9", "「", "」", " ", "\n", "🎬", emoji, "e\u0301", "…"];
  let totalCues = 0;
  for (let pass = 0; pass < cases; pass++) {
    const ratio = ["9:16", "16:9", "3:4", "4:3", "21:9", "1:1"][randomInt(6)];
    const durations: number[] = [];
    const source = Array.from({ length: 1 + randomInt(14) }, () => {
      const ms = 4_000 + randomInt(120000);
      durations.push(ms);
      return {
        narration: Array.from({ length: randomInt(100) }, () => glyphs[randomInt(glyphs.length)]).join(""),
        captionText: randomInt(4) === 0 ? "" : undefined, durationSeconds: ms / 1000,
      };
    });
    const result = compileCaptionTrack(source, ratio);
    let cursor = 0;
    assert.equal(result.blocked, false);
    for (const [i, row] of result.rows.entries()) {
      assert.equal(row.startMs, cursor);
      cursor += durations[i];
      assert.equal(row.endMs, cursor);
      const original = normalizeCaptionText(source[i].captionText ?? source[i].narration);
      const restored = row.cues.map((cue) => cue.text).join("");
      assert.equal(restored.replace(/\s/gu, ""), original.replace(/\s/gu, ""));
      if (!original) assert.equal(row.cues.length, 0);
      else {
        assert.equal(row.cues[0].startMs, row.startMs);
        assert.equal(row.cues.at(-1)?.endMs, cursor);
      }
      for (const [j, cue] of row.cues.entries()) {
        assert.ok(cue.endMs > cue.startMs);
        if (j) assert.equal(cue.startMs, row.cues[j - 1].endMs);
        assert.ok(cue.text.split("\n").length <= 2);
        assert.ok(!cue.text.includes("\n\n"));
        assert.ok(!cue.text.replaceAll(emoji, "").includes("\u200d"));
      }
      totalCues += row.cues.length;
    }
    assert.equal(result.durationMs, cursor);
    assert.equal(result.srt ? result.srt.split("\n\n").length : 0, result.cues.length);
  }
  console.log(JSON.stringify({ passed: true, initialSeed, cases, totalCues, maxClips: 240, paidCalls: 0 }));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
