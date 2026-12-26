import assert from "node:assert/strict";
import { parseVideoImport } from "../src/lib/video-smart-import";

let count = 0;
const prompts = (source: string, expected: string[]) => {
  assert.deepEqual(parseVideoImport(source).map(card => card.prompt), expected);
  count++;
};

for (const n of [1, 3, 40, 41]) {
  const lines = Array.from({ length: n }, (_, i) =>
    "橙色水杯放在窗台前，固定机位拍摄，镜头编号" + String(i + 1).padStart(2, "0"));
  prompts(lines.join("\n\n"), lines);
  prompts(lines.join("\r\n"), lines);
}

const natural = ["慢动作拍摄，保持镜头时长不变，复制杯子上的图案", "远景", "1.5 秒后让灯光变亮，转场时长 0.5 秒"];
prompts(natural.join("\n\n"), natural);
prompts("1. 近景\n2. 拉远\n3. 黑场", ["近景", "拉远", "黑场"]);
prompts("第1段：【开头】\n提示词：展示杯子\n第2段：【结尾】\n提示词：镜头缓慢拉远", ["展示杯子","镜头缓慢拉远"]);
prompts("提示词：橙色杯子\n镜头：固定\n负向提示词：不要字幕\n时长：6秒\n提示词：天蓝色杯子\n运镜：缓慢推近",
  ["橙色杯子\n镜头：固定\n负向提示词：不要字幕", "天蓝色杯子\n运镜：缓慢推近"]);
assert.equal(parseVideoImport("提示词：杯子\n时长：6秒")[0].duration, 6);
prompts("镜头一：开场\n镜头二：切换到长焦镜头，背景是山峰", ["镜头一：开场", "镜头二：切换到长焦镜头，背景是山峰"]);
prompts("Prompt: Close-up camera shot of blue ceramic cup\nNegative Prompt: no motion blur\nCamera: pan left",
  ["Close-up camera shot of blue ceramic cup\nNegative Prompt: no motion blur\nCamera: pan left"]);
prompts("|序号|提示词|时长|\n|---|---|---|\n|1|日出|2秒|\n|2|海浪|4秒|", ["日出","海浪"]);
prompts("~~~\n日出\n~~~\n\n海浪", ["日出","海浪"]);
const fence = String.fromCharCode(96).repeat(3);
prompts([fence, "日出", fence, fence, "海浪", fence].join("\n"), ["日出", "海浪"]);
prompts(" ", []);
console.log(JSON.stringify({ cases: count + 1, passed: true, submissions: 0 }));
