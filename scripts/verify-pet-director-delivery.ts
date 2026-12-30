import assert from "node:assert/strict";
import { buildCurrentChatStoryboardPromptDetail } from "../src/lib/chat-storyboard-prompt-draft";
import { reviewPetDirectorReply, isPetDirector, petDeliveryText, petSegmentText } from "../src/lib/pet-director-delivery";
import { parseStoryboardCanvasImport } from "../src/lib/storyboard-canvas-bridge";

const ids = ["agent-1798500269628-xxg5e1", "agent-1798500294997-jlldzg"];
const style = { storyboardPromptHandoff: { enabled: true, target: "storyboard-workbench" } };
const frame = (text: string) => "\x60\x60\x60text\n" + text + "\n\x60\x60\x60";
const scripts = ["狗的鼻尖碰到门。", "猫从门后露出一只耳朵。"];
const visual = "视觉资产：宠物·小狗\n三视图生图提示词\n" + frame("奶白卷毛狗，蓝项圈，正面侧面背面。") + "\n\n";
let pass = 0;
let blocked = 0;
for (const id of ids) for (const seconds of [8, 10, 15]) for (const ratio of ["9:16", "16:9"]) for (const ref of [false, true]) {
  const user = { role: "user" as const, id: "u", content: [
    "segmented_script:", ...scripts.map((s, i) => (i + 1) + ".【" + s + "】"),
    "target_duration_seconds: " + seconds + "秒", "aspect_ratio: " + ratio,
    "animation_style: 电影级3D卡通", "video_model_profile: 按时长匹配图生视频",
    "visual_asset_mode: " + (ref ? "角色参考模式" : "普通模式"),
  ].join("\n") };
  const content = (ref ? visual : "") + scripts.map((s, i) => [
    (i + 1) + ".【" + s + "】", "生图提示词", frame(ratio + "，单幅首帧，" + (i ? "门缝后露出猫耳。" : "蓝项圈小狗面向门。")),
    "图生视频提示词", frame(seconds + "秒，" + ratio + "，图片1作为首帧。【0–2.5秒】" + (i ? "猫竖起耳朵。" : "狗低头。") + "【2.5–" + seconds + "秒】门慢慢推开。"),
  ].join("\n")).join("\n\n");
  const reply = { role: "assistant" as const, id: "a", content };
  const result = reviewPetDirectorReply(reply, [user, reply]);
  assert(result.ready, result.ready ? "" : result.reason);
  const detail = buildCurrentChatStoryboardPromptDetail(reply, [user, reply], id, style);
  assert.deepEqual(detail, result.detail);
  const plan = parseStoryboardCanvasImport(detail);
  assert(plan);
  assert.deepEqual(plan.segments.map(s => s.narration), scripts);
  assert.equal(plan.settings.targetDurationSeconds, seconds);
  assert.equal(plan.settings.aspectRatio, ratio);
  assert.equal(plan.visualAssetPlan?.assets.length, Number(ref));
  const copy = petDeliveryText(plan);
  assert(!copy.includes("\x60") && copy.includes(petSegmentText(plan.segments[1])));
  assert.equal(copy.includes("三视图"), ref);
  assert.equal(copy.match(/图生视频提示词/gu)?.length, 2);
  pass++;
  const rejects = [
    { content: content.replace("狗的鼻尖", "猫的脚尖") },
    { content: content.replace("2.【", "1.【") },
    { content: content.slice(0, content.lastIndexOf("图生视频提示词")) },
    { content: content.slice(0, -1) },
    { content: content.replace("【2.5–", "【3–") },
    { content: content.replace("【2.5–", "【1–") },
    { content: content.replace("–" + seconds + "秒】", "–7秒】") },
    { content: content.replace("图片1", "图片2") },
    { content: content.replace("秒，" + ratio, "秒，1:1") },
    { content: content.replace(seconds + "秒，", "12秒，") },
    { content: content.replace("门慢慢推开。", "画面生成字幕。") },
    { content: ref ? content.slice(visual.length) : visual + content },
    { isStreaming: true }, { streamStatus: "aborted" }, { error: "连接失败" }, { streamStatus: "RESULT_UNKNOWN" },
  ];
  for (const change of rejects) {
    const bad = { ...reply, ...change };
    assert.equal(buildCurrentChatStoryboardPromptDetail(bad, [user, bad], id, style), null, JSON.stringify(change));
    blocked++;
  }
  for (const text of [user.content.replace(seconds + "秒", "12秒"), "改改第二段", user.content + "\naspect_ratio: 9:16"]) {
    assert.equal(buildCurrentChatStoryboardPromptDetail(reply, [user, { ...reply, id: "previous" }, { ...user, id: "u2", content: text }, reply], id, style), null);
    blocked++;
  }
  const fix = reviewPetDirectorReply({ ...reply, ...rejects[0] }, [user, reply]);
  assert(!fix.ready && fix.repair && fix.repair.includes(user.content) && fix.reason.includes("第 1 段"));
  assert(reviewPetDirectorReply(reply, [{ ...user, content: fix.repair }, reply]).ready);
}
assert(!isPetDirector("萌宠导演｜一镜有戏") && !isPetDirector("some-other-agent"));
console.log({ pass, blocked, repairRoundTrips: pass });
