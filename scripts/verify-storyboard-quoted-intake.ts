import assert from "node:assert/strict";
import { parseSegmentedScript } from "../src/lib/storyboard-director-protocol";
import { buildCurrentChatStoryboardPromptDetail } from "../src/lib/chat-storyboard-prompt-draft";
import { parseStoryboardCanvasImport } from "../src/lib/storyboard-canvas-bridge";

const source = "第1段【它按住了影子。】\r\n\r\n第 2 段：【她收回手。】";
assert.deepEqual(parseSegmentedScript(source), parseSegmentedScript("1.【它按住了影子。】\n2、她收回手。"));
assert.equal(parseSegmentedScript("第1段讲的是【光】。")[0].narration, "第1段讲的是【光】。");
assert.equal(parseSegmentedScript("第1段【约1.5米，写着【回声】。】")[0].narration, "约1.5米，写着【回声】。");
for (const bad of ["第2段【错号】", "第1段【一】\n第1段【二】", "第1段【】", "第1段【一】\n第3段【三】"]) {
  assert.deepEqual(parseSegmentedScript(bad), []);
}

const input = { id: "u", role: "user", content: [
  "segmented_script：\n" + source.replace(/\r/g, ""),
  "target_duration_seconds：10秒版：每段4个镜头", "video_model_profile：自动通用（分镜工作台再选择模型）",
  "aspect_ratio：16:9", "animation_style：皮克斯式电影级 3D 角色动画", "visual_asset_mode：普通模式",
].join("\n\n") };
const body = ["模式：普通模式", ...["它按住了影子。", "她收回手。"].map((line, i) => [
  `**段落 ${i + 1}**：【${line}】`, "**生图 Prompt**", "```text", "画面" + i, "```",
  "**图生视频 Prompt**", "```text", "动作" + i, "```",
].join("\n"))].join("\n\n");
function read(content: string) {
  const message = { id: "a", role: "assistant" as const, content };
  return buildCurrentChatStoryboardPromptDetail(message, [input, message], "agent-1786843330392-emdjv2", { director_mode: "high_energy" });
}
const detail = read(body);
assert.ok(detail);
const result = parseStoryboardCanvasImport(detail);
assert.ok(result?.intakeVerified);
assert.equal(result.originalInput.segmented_script, source.replace(/\r/g, ""));
assert.deepEqual(result.segments.map(s => [s.narration, s.imagePrompt, s.videoPrompt]), [
  ["它按住了影子。", "画面0", "动作0"], ["她收回手。", "画面1", "动作1"],
]);
assert.equal(read(body.replace("按住", "看见")), null);
assert.equal(read(body.replace("段落 2", "段落 1")), null);
assert.equal(read(body.slice(0, body.indexOf("**段落 2"))), null);
console.log("Quoted storyboard intake, content preservation and rejection checks passed");
