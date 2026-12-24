import assert from "node:assert/strict";
import { planShot, runShotBatch, continuityPrompt, sourceStillCurrent } from "../src/lib/storyboard-smart-continuity";
import { storyboardProductionImageFingerprint, storyboardProductionImageInputMatch, type ProductionRun } from "../src/lib/storyboard-continuous-production";
import { createStoryboardPersistenceSnapshot } from "../src/lib/storyboard-local-persistence";
import { StoryboardProjectDocument } from "../src/lib/storyboard-project-contract";

async function verify() {
  const run = {
    id: "project-smart-demo", title: "镜头衔接检查", smartContinuity: true, createdAt: 1, updatedAt: 1,
    imageModelId: "image", videoModelId: "video", imageResolution: "2K", videoResolution: "720p",
    ratio: "16:9", videoDuration: 10, executionMode: "ordinary" as const, visualAssetPlan: { mode: "off" as const, assets: [] },
    cards: ["厨房", "厨房", "办公室", "门厅", "门厅"].map((sceneId, n) => ({
      sceneId, id: "s" + n, order: n + 1, imagePrompt: "画面" + n, videoPrompt: "移动", referenceImageUrls: [] as string[],
      imageStatus: "done", imageRecordId: String(n).repeat(64), videoStatus: "idle",
    })),
  };
  assert.equal(planShot(run, "s1", 2).previousId, "s0");
  assert.equal(planShot(run, "s2", 2).previousId, undefined);
  assert.equal(planShot({ ...run, smartContinuity: undefined }, "s1", 2).previousId, undefined);
  assert.equal(planShot({ ...run, executionMode: "chained" }, "s1", 2).previousId, undefined);
  assert.equal(planShot(run, "s1", 0).previousId, undefined);
  const roles = { ...run, cards: run.cards.map(c => ({ ...c, referenceImageUrls: ["https://fixture.invalid/actor"],
    visualAssetRefs: [{ role: "character", assetId: "wife", boundReferenceUrl: "https://fixture.invalid/actor" }] })) };
  assert.equal(planShot(roles, "s1", 1).previousId, undefined);
  assert.equal(planShot(roles, "s1", 2).previousId, "s0");
  roles.cards[1].visualAssetRefs[0].assetId = "husband";
  assert.equal(planShot(roles, "s1", 2).previousId, undefined);
  const forced = { ...roles, cards: roles.cards.map(c => ({ ...c, continuityChoice: "previous" as const })) };
  assert.equal(planShot(forced, "s2", 2).previousId, "s1");
  assert.equal(planShot(forced, "s2", 1).blocked, true);
  const flat = { ...run, cards: run.cards.map(c => ({ ...c, sceneId: "" })) };
  assert.equal(planShot(flat, "s1", 2).previousId, undefined);
  flat.cards[1].imagePrompt = "承接上一镜，妻子端起盘子。";
  assert.equal(planShot(flat, "s1", 2).previousId, "s0");
  flat.cards[1].imagePrompt = "换场，继续上一镜";
  assert.equal(planShot(flat, "s1", 2).previousId, undefined);
  const req = { runId: run.id, cardId: "s1", continuityCardId: "s0", continuityRecordId: run.cards[0].imageRecordId,
    modelId: "image", resolution: "2K", aspectRatio: "16:9", referenceImageUrls: [] as string[], prompt: "画面1" };
  const wire = continuityPrompt({ ...req, referenceImageUrls: roles.cards[0].referenceImageUrls, visualAssetRefs: roles.cards[0].visualAssetRefs });
  assert.match(wire, /第1张用于保持角色/);
  assert.match(wire, /第2张是上一段分镜图/);
  flat.cards[0].imagePrompt = "妻子在厨房洗菜";
  flat.cards[1].imagePrompt = "厨房，妻子把洗好的青菜放入锅中";
  flat.cards[2].imagePrompt = "接着，丈夫在办公室合上电脑";
  assert.equal(planShot(flat, "s1", 2).previousId, "s0");
  assert.equal(planShot(flat, "s2", 2).previousId, undefined);
  const separate = { ...flat, cards: flat.cards.map(c => ({ ...c, continuityChoice: "cut" as const })) };
  assert.equal(planShot(separate, "s1", 2).previousId, undefined);
  assert.equal(planShot(separate, "s1", 2, 0, true).previousId, "s0");
  const saved = createStoryboardPersistenceSnapshot({ ...run, cards: run.cards.map((c,i) => i === 1 ?
    { ...c, imageRequestSnapshot: req, continuityChoice: "previous" as const } : c) });
  const parsed = StoryboardProjectDocument.parse(saved);
  assert.equal(parsed.smartContinuity, true);
  assert.equal(parsed.cards[1].continuityChoice, "previous");
  assert.equal(parsed.cards[1].imageRequestSnapshot?.continuityCardId, "s0");
  const job: ProductionRun = saved;
  const child = job.cards[1];
  child.continuousImageInputFingerprint = storyboardProductionImageFingerprint(job, child, req);
  assert(storyboardProductionImageInputMatch(job, child).matches);
  job.cards[0].imageRecordId = "a".repeat(64);
  assert(!sourceStillCurrent(job, child.id, req));
  assert(!storyboardProductionImageInputMatch(job, child).matches);
  const order: string[] = [];
  const skipped = await runShotBatch(["A","B","C","D","E"], new Map([["B","A"],["C","B"],["E","D"]]), () => true,
    async id => { order.push(id); return id !== "A"; }, async () => {});
  assert.deepEqual(skipped, ["B","C"]);
  assert.deepEqual(order, ["A","D","E"]);
  // A long-running channel must not receive all twelve paid requests at once.
  const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));
  const seen: string[] = [];
  let running = 0, peak = 0;
  await runShotBatch(ids, new Map(), () => true, async id => {
    seen.push(id);
    peak = Math.max(peak, ++running);
    await new Promise<void>(resolve => setImmediate(resolve));
    running--;
    return true;
  }, async () => {});
  assert.equal(peak, 2);
  assert.deepEqual(seen, ids);
  const started: string[] = [];
  let current = true;
  await runShotBatch(ids, new Map(), () => current, async id => {
    started.push(id);
    await new Promise<void>(resolve => setImmediate(resolve));
    current = false;
    return true;
  }, async () => {});
  assert.deepEqual(started, ["1", "2"], "no new requests after project switch while capacity is full");
  let active = true;
  const sent: string[] = [];
  await runShotBatch(["a","b"], new Map(), () => active, async id => { sent.push(id); return true; }, async () => { active = false; });
  assert.deepEqual(sent, ["a"]);
  console.log("PASS smart storyboard continuity, roles, cuts, model limits, project roundtrip, source changes and batch dependencies");
}
void verify();
