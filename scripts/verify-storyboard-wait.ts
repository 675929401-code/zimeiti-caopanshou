import assert from "node:assert/strict";
import { storyboardWait, storyboardTimings } from "../src/lib/storyboard-wait";

const image = { kind: "image", start: 1000, now: 31000, stage: "running" } as const;
assert.equal(storyboardWait(image).measured, undefined);
assert.equal(storyboardWait(image).hint, "预计还需 1 分 20 秒");
assert.equal(storyboardWait({ ...image, now: 32000 }).hint, "预计还需 1 分 19 秒");
assert.equal(storyboardWait({ ...image, now: 111000 }).fill, undefined);
assert.match(storyboardWait({ ...image, now: 111000 }).hint, /超出预估/u);
for (const start of [NaN, 0, -1, undefined, 50000]) assert.equal(storyboardWait({ ...image, start }).fill, undefined);
for (const stage of ["queued", "confirming", "delivering"] as const) {
  const wait = storyboardWait({ ...image, stage, reported: 50 });
  assert.equal(wait.measured, undefined);
  assert.equal(wait.fill, undefined);
  assert.doesNotMatch(wait.hint, /还需/u);
}
for (const reported of [0, -1, 100, NaN, Infinity]) {
  assert.equal(storyboardWait({ ...image, kind: "video", reported }).measured, undefined);
}
const receipt = storyboardWait({ ...image, kind: "video", reported: 44.8 });
assert.equal(receipt.fill, 44);
assert.equal(receipt.measured, 44);
const past = [10, 11, 25, 16].map((sec, i) => ({
  imageStatus: "done", imageModelIdUsed: "a", imageSubmittedAt: 2000,
  imageValidatedAt: 2000 + sec * 1000, imageClientRequestId: "r" + i,
}));
const tasks = [30, 60, 70, 45].map((sec, i) => ({
  id: String(i), status: "completed", publicModelId: "v", durationSeconds: 10,
  createdAt: new Date(2000).toISOString(), completedAt: new Date(2000 + sec * 1000).toISOString(),
}));
const timings = storyboardTimings([...past, past[2]], [...tasks, { ...tasks[0], status: "failed", id: "f" }]);
assert.equal(timings.get("image:a"), 16);
assert.equal(timings.get("video:v:10"), 60);
assert.equal(timings.get("video:v:15"), undefined);
assert.equal(storyboardTimings(past.slice(0, 2), tasks.slice(0, 2)).size, 0);
assert.equal(storyboardWait({ ...image, typical: 60 }).hint, "预计还需 30 秒");
console.log("PASS storyboard estimates, late tasks, missing times, stage safety, provider reports and matched samples.");
