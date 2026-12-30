import assert from "node:assert/strict";
import { buildAgentStoryboardPromptDraftDetail } from "../src/lib/agent-storyboard-prompt-draft";
import { buildCurrentChatStoryboardPromptDetail } from "../src/lib/chat-storyboard-prompt-draft";
import { parseStoryboardCanvasImport } from "../src/lib/storyboard-canvas-bridge";
import { matchStoryboardImport, matchesStoryboardVideo, preferredStoryboardRatio, prepareStoryboardVoiceover } from "../src/lib/storyboard-agent-preparation";
import { readStoryboardDraftSettings } from "../src/lib/storyboard-plain-prompt-draft";
import { buildStoryboardVideoPrompt, storyboardVideoPromptViolation } from "../src/lib/storyboard-single-frame-video-prompt";
import { resolveStoryboardVideoInputs } from "../src/lib/storyboard-video-inputs";

const manual = buildAgentStoryboardPromptDraftDetail({
  role: "assistant", id: "manual", content: "画幅 9：16，时长15秒\n### 生图 Prompt\n```text\n窗边\n```\n### 视频 Prompt\n```text\n镜头轻推\n```",
});
assert.ok(manual);
const restored = parseStoryboardCanvasImport(manual);
assert.equal(restored?.commitKey, manual.commit_key);
assert.equal(restored?.settings.targetDurationSeconds, 15);
assert.equal(restored?.originalInput.target_duration_seconds, 15);
assert.equal(restored?.settings.aspectRatio, "9:16");
assert.equal(parseStoryboardCanvasImport(manual, { requirePerformancePlan: true }), null);
const narration = "下班后绕到街角的面包店，等刚出炉的第一盘面包。".repeat(5);
const action = "人物不开口说话，镜头跟随店员把面包摆上木架，禁止添加字幕。";
const reply = {
  id: "sample", role: "assistant" as const,
  content: ["模式：普通模式", "画幅 9：16，视频时长：8秒", "段落 1：【" + narration + "】",
    "生图提示词", "街角面包店，夕阳映在玻璃门上", "视频提示词", action,
    "旁白（后期配音）：" + narration, "段落 2：【趁热掰开。】", "生图提示词", "面包特写", "视频提示词", "手掰开面包，热气升起。旁白后期另配。"].join("\n"),
};
const detail = buildCurrentChatStoryboardPromptDetail(reply, [reply], "agent-1786843330392-emdjv2", {});
assert.ok(detail);
const plan = parseStoryboardCanvasImport(detail);
assert.ok(plan);
assert.equal(plan.executionMode, "ordinary");
assert.equal(plan.settings.aspectRatio, "9:16");
assert.equal(plan.settings.targetDurationSeconds, 8);
assert.deepEqual(plan.segments.map(s => s.imagePrompt), ["街角面包店，夕阳映在玻璃门上", "面包特写"]);
const [first, second] = plan.segments.map(s => prepareStoryboardVoiceover(s.narration, s.videoPrompt));
assert.deepEqual(first, { narration, videoPrompt: action });
assert.deepEqual(second, { narration: "趁热掰开。", videoPrompt: "手掰开面包，热气升起。" });
assert.deepEqual(prepareStoryboardVoiceover(first.narration, first.videoPrompt), first);
assert.equal(prepareStoryboardVoiceover("### 生图 Prompt", action, true).narration, "");
assert.equal(prepareStoryboardVoiceover("分段 1", action + "\n画外音：今晚见。").narration, "今晚见。");
assert.equal(prepareStoryboardVoiceover("## 旁白：天亮了\n### 生图 Prompt", action, true).narration, "天亮了");
assert.deepEqual(prepareStoryboardVoiceover("", "人物没有开口。旁白：明天见。"), { videoPrompt: "人物没有开口。", narration: "明天见。" });
assert.equal(prepareStoryboardVoiceover("", "人物不开口，后期配音。").videoPrompt, "人物不开口。");
assert.equal(storyboardVideoPromptViolation(action), null);
assert.equal(storyboardVideoPromptViolation("禁止人物开口说话，不需要配音或音乐。"), null);
for (const conflict of ["人物说话，旁白是另一人", "禁止配音，但角色说话", "不要禁止人物说话", "旁白：另一段原文", "角色开口说话并添加字幕"]) {
  const text = action + "\n" + conflict;
  const retained = prepareStoryboardVoiceover(narration, text);
  assert.equal(retained.videoPrompt, text);
  assert.ok(storyboardVideoPromptViolation(retained.videoPrompt));
}
assert.equal(readStoryboardDraftSettings("时长8秒\n时长：15秒").duration, 10);
assert.equal(readStoryboardDraftSettings("0-8秒推镜，8-15秒特写").duration, 10);
assert.equal(readStoryboardDraftSettings("每段15秒").duration, 15);
const video = { id: "plain", name: "single board", durationMode: "fixed" as const, durationSeconds: 8, minDuration: 8, maxDuration: 8,
  nativeDurations: [8], supportsImageInput: true, maxReferenceImages: 1, supportsPrompt: true, requiresSourceVideo: false,
  supportsAudioInput: false, aspectRatios: ["9:16", "16:9"], available: true, priceReady: true, generationReady: true };
const image = { id: "image", available: true, priceReady: true, generationReady: true, aspectRatios: ["9:16"] };
const preferred = { imageModelId: "image", videoModelId: "plain" };
const selection = matchStoryboardImport(plan, preferred, [{ ...image, id: "earlier" }, image], [{ ...video, id: "earlier" }, video]);
assert.equal(selection.image?.id, "image");
assert.equal(selection.video?.id, "plain");
const grokInput = { ...plan, intakeVerified: true, originalInput: { ...plan.originalInput, video_model_profile: "Grok Imagine（官方图生视频适配）" } };
const grouped = [{ ...video, name:"MiniMax H3" }, { ...video, name:"grok-imagine-video-1.5", variantLabel:"C", id:"other" }, { ...video, name:"grok-imagine-video-1.5 · G72", variantLabel:"A", id:"same" }];
assert.equal(matchStoryboardImport(grokInput,preferred,[image],grouped).video?.id,"same");
assert.equal(matchStoryboardImport(grokInput,{...preferred,videoModelId:"other"},[image],grouped).video?.id,"other");
assert.equal(matchStoryboardImport(grokInput,preferred,[image],grouped.slice(0,1)).video,undefined);
assert.equal(matchStoryboardImport({...grokInput,intakeVerified:false},preferred,[image],grouped).video?.id,"plain");
const multi = { ...video, id: "multi", supportsAudioInput: true, maxReferenceAudios: 3, maxReferenceImages: 5 };
for (const chosen of [video, multi]) {
  assert.ok(matchesStoryboardVideo(chosen, "9:16", 8));
  const prompt = buildStoryboardVideoPrompt({ prompt: first.videoPrompt, narration, duration: 8 });
  const fields = resolveStoryboardVideoInputs(chosen, { videoPrompt: prompt, imageUrl: "https://fixture.invalid/board.jpeg" });
  assert.equal(fields.issue, "");
  assert.equal(fields.usesStoryboardImage, true);
  assert.deepEqual(fields.input, { prompt: action, imageUrl: "https://fixture.invalid/board.jpeg" });
  assert.ok(!JSON.stringify(fields).includes(narration));
}
const incompatible = [{ requiresSourceVideo: true }, { requiresLastFrame: true }, { minReferenceImages: 2, maxReferenceImages: 3 },
  { minReferenceAudios: 1, maxReferenceAudios: 1, supportsAudioInput: true }, { supportsPrompt: false }, { supportsImageInput: false },
  { priceReady: false }, { available: false }, { generationReady: false }, { aspectRatios: ["16:9"] }];
for (const override of incompatible) {
  const bad = { ...video, ...override };
  assert.equal(matchesStoryboardVideo(bad, "9:16", 8), false, JSON.stringify(override));
  assert.equal(matchStoryboardImport(plan, preferred, [image], [bad, multi]).video?.id, "multi");
}
assert.equal(matchesStoryboardVideo(video, "9:16", 15), false);
assert.equal(matchStoryboardImport(plan, preferred, [image], []).video, undefined);
assert.equal(matchStoryboardImport(plan, preferred, [{ ...image, requiresImage: true }], [video]).image, undefined);
const castPlan = { ...plan, executionMode: "reference" as const,
  visualAssetPlan: { mode: "selected" as const, assets: [] },
  segments: plan.segments.map(segment => ({ ...segment, visualAssetRefs: ["a", "b"].map(assetId => ({
    assetId, role: "character" as const, referenceKinds: ["turnaround" as const],
  })) })),
};
const single = { ...image, supports_reference_input: true, max_reference_images: 5, max_character_references: 1 };
const cast = { ...single, id: "cast", max_character_references: 2 };
const matchedCast = matchStoryboardImport(castPlan, preferred, [single, cast], [video]);
assert.equal(matchedCast.image?.id, "cast");
assert.equal(matchedCast.maxCast, 2);
assert.equal(matchedCast.maxRefs, 2);
assert.equal(preferredStoryboardRatio("16:9", "1:1", ["1:1", "16:9"]), "16:9");
assert.equal(preferredStoryboardRatio("16:9", "9:16", ["1:1"]), "1:1");
console.log("PASS chat → two shots → separate narration → single-board request fields, compatible/mandatory inputs, no network.");
