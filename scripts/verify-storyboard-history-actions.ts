import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { buildShotArchive, pairedPromptIds, type HistoryShot } from "../src/lib/storyboard-history-export";
import { historyTargets, historySelection, sameHistoryTargets, shotNarration } from "../src/lib/storyboard-history-actions";

const first = { id: "9", imagePrompt: "镜头 A", videoPrompt: "动作 A" };
const same = { ...first, id: "11" };
assert.deepEqual([...pairedPromptIds([first, same])], [["9","11"],["11","9"]]);
for (const changed of [{ imagePrompt: "镜头 B" }, { videoPrompt: "动作 B" }, { imagePrompt: "" }]) {
  assert.equal(pairedPromptIds([first, { ...same, ...changed }]).size, 0);
}
assert.equal(pairedPromptIds([first, same, { ...same, id: "13" }]).size, 0);
assert.equal(pairedPromptIds([{...first, videoPrompt:" "}, {...same, videoPrompt:" "}]).size, 0);

const cards: HistoryShot[] = Array.from({ length: 13 }, (_, i) => ({
  id: "c" + (i+1), order: i + 1, narration: "原始口播" + (i+1),
  imageStatus: "done", imageUrl: "blob:image" + i,
  videoStatus: i < 10 ? "done" : "idle", videoTaskId: i < 10 ? "task-" + i : "",
})).reverse();
const ids = (list: HistoryShot[]) => list.map(c => c.id);
const pending = historyTargets(cards, { kind: "video" });
assert.deepEqual(ids(pending), ["c11", "c12", "c13"]);
assert.deepEqual(ids(historyTargets(cards, { kind: "video", cardId: "c12" })), ["c12"]);
assert.equal(historyTargets(cards, { kind: "video", cardId: "c1" }).length, 0);
assert.equal(historyTargets(cards, { kind: "image" }).length, 0);
assert.ok(sameHistoryTargets(ids(pending), pending));
assert.ok(!sameHistoryTargets(ids(pending), pending.slice(1)));
assert.ok(!sameHistoryTargets(ids(pending), [...pending].reverse()));
assert.equal(shotNarration({ ...cards[0], label: "旧标签｜其他" }), "原始口播13");
assert.equal(shotNarration({ ...cards[0], narration: "", label: "分段3｜旧口播" }), "旧口播");
const uncertain = ["queued","running","cancelled","failed","done","idle"].map((videoStatus, i) =>
  ({ ...cards[0], id: "held" + i, videoStatus, videoTaskId:"previous", videoExpiresAt:"2000-01-01" }));
assert.equal(historyTargets(uncertain, { kind: "video" }).length, 0);
assert.equal(historyTargets([{ ...uncertain[3], videoRetryable:true }], { kind: "video" }).length, 1);
for (const image of [{ imageRecoveryReady:true }, { imageRetryBlocked:true }]) {
  assert.equal(historyTargets([{ ...cards[0], imageStatus:"failed", imageUrl:"", ...image }], { kind: "image" }).length, 0);
}
const picked = new Set(["c10","c2","c11","other"]);
const now = Date.now();
assert.deepEqual(ids(historySelection(cards,picked,"image",now)), ["c2","c10","c11"]);
assert.deepEqual(ids(historySelection(cards,picked,"video",now)), ["c2","c10"]);
assert.equal(historySelection(cards,null,"video",now).length, 10);
assert.equal(historySelection(cards,null,"image",now).length, 13);

async function verifyArchives() {
  for (const choice of [null, picked]) {
    const archive = await buildShotArchive({
      title:"欢迎回家", kind:"video", cards:choice ? historySelection(cards,choice,"video",now) : cards,
      read:async card => ({ blob:new Blob([card.id]),extension:"mp4" }),
      progress:() => {}, signal:new AbortController().signal,
    });
    const zip=unzipSync(new Uint8Array(await archive.blob.arrayBuffer()));
    const files=Object.keys(zip).filter(f => f.endsWith(".mp4"));
    assert.equal(files.length,choice ? 2 : 10);
    assert.deepEqual(archive.missing, choice ? [] : ["011","012","013"]);
    assert.equal(new TextDecoder().decode(zip[files[0]]),choice ? "c2" : "c1");
    assert.equal(new TextDecoder().decode(zip[files[files.length-1]]),"c10");
  }
  console.log("PASS 13 segments / 10 ready / 3 missing, isolated retries, stale selection, narration, complete and partial ZIP");
}
void verifyArchives().catch(error => { console.error(error); process.exitCode=1; });
