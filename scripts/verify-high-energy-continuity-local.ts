import assert from "node:assert/strict";
import { highEnergyLooks, highEnergyNotes } from "../src/lib/high-energy-outfits";
import { highEnergyShotReview } from "../src/lib/high-energy-shot-review";
import { buildStoryboardThreeViewPrompt } from "../src/lib/storyboard-visual-asset-three-view";
import { parseStoryboardDirectorIntake } from "../src/lib/storyboard-director-intake";
import { StoryboardProjectDocument, WorkbenchRunPersistenceFields } from "../src/lib/storyboard-project-contract";

assert.equal(new Set(highEnergyLooks.map(item => item.id)).size, 12);
assert.equal(highEnergyLooks.filter(item => item.previewId).length, 8);
const original = "女主人，26岁，刚入职。\n内搭换成白色。";
for (const key of ["", "custom", "unknown"]) assert.equal(highEnergyNotes(original, key), original);
for (const entry of highEnergyLooks) {
  const notes = highEnergyNotes(original, entry.id);
  assert.ok(notes.endsWith(original) && notes.includes(entry.clothing));
  assert.doesNotMatch(notes, /preset-studio|http|若晴|安禾|暖暖/u);
  for (const mode of ["普通模式", "参考图模式"]) {
    for (const duration of [8, 10, 15]) {
      const input = parseStoryboardDirectorIntake([
        "segmented_script：\n1.【它用鼻尖推开盒盖，我刚弯腰，它一爪把盖子按了回去。】",
        "target_duration_seconds：" + duration, "video_model_profile：自动通用", "aspect_ratio：16:9",
        "animation_style：皮克斯式电影级 3D 角色动画", "owner_gender：女主人", "dog_breed：柯基",
        "special_notes：\n" + notes, "visual_asset_mode：" + mode,
      ].join("\n"));
      assert.deepEqual(input?.missingFields, []);
      assert.equal(input?.input.special_notes, notes);
      assert.equal(input?.input.dog_breed, "柯基");
      assert.equal(input?.input.target_duration_seconds, duration);
    }
  }
}
assert.ok(WorkbenchRunPersistenceFields.includes("highEnergyDirector"));
assert.equal(StoryboardProjectDocument.shape.highEnergyDirector.parse(undefined), undefined);
assert.equal(StoryboardProjectDocument.shape.highEnergyDirector.parse(true), true);
const portrait = buildStoryboardThreeViewPrompt("character", undefined, "26岁，青年", false, "front");
assert.match(portrait, /平视正面全身/);
assert.doesNotMatch(portrait, /微侧|三视图/);
assert.match(buildStoryboardThreeViewPrompt("pet", undefined, "成年柯基", false, "front"), /耳尖至爪尖/);
assert.match(buildStoryboardThreeViewPrompt("character", undefined, "同一人，按要求三视图", true, "front"), /下方明确指定.*优先.*\n.*按要求三视图/s);
assert.match(buildStoryboardThreeViewPrompt("character", undefined, "青年", false, "auto"), /正面微侧/);
assert.match(buildStoryboardThreeViewPrompt("character", undefined, "青年", false, "turnaround"), /近背面/);
const stale = Object.freeze({ narration: "她紧张了。", imagePrompt: "造型固定：黄色卫衣。Frame 2: She grabs her drawstrings.", videoPrompt: "她拉住帽绳向后退。" });
assert.equal(highEnergyShotReview(stale, false), "");
const board = (count: number, labels: number[]) => highEnergyShotReview({
  imagePrompt: Array.from({length:count},(_,i)=>"第"+(i+1)+"格 高光：猫耳转动。").join("\n")
    + "\n英文栏实印文字：" + labels.map(n=>"Frame "+n+": The cat turns.").join("\n"),
  videoPrompt:"猫抬起头。"
},false);
assert.match(board(4,[1]), /第 2、3、4 格/);
assert.match(board(5,[1,2,3,4]), /第 5 格/);
assert.match(board(4,[1,2,3,4,4]), /重复/);
assert.equal(board(4,[1,3,2,4]),"");
assert.equal(board(5,[1,2,3,4,5]),"");
assert.equal(board(1,[]),"");
assert.match(highEnergyShotReview(stale, true), /卫衣.*drawstrings.*帽绳/);
assert.equal(highEnergyShotReview({ ...stale, imagePrompt: "按本段采用图，衣摆回落。", videoPrompt: "固定机位，指尖松开衣襟，避免画面定格。" }, true), "");
assert.match(highEnergyShotReview({ ...stale, videoPrompt: "画面定格两秒。" }, false), /主体/);
assert.equal(highEnergyShotReview({ ...stale, narration: "这里画面定格两秒。", videoPrompt: "画面定格两秒。" }, false), "");
console.log("PASS 72 intake combinations, front/legacy framing, wardrobe and motion advisories, optional project field");
