import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildShotArchive, currentShots, historyRowVisible, historyTitle, historyCover, hasHistoryContent, needsAttention, orderedHistorySelection, shotFile, shotState, type HistoryShot,
} from "../src/lib/storyboard-history-export";
import { readShotFile } from "../src/lib/storyboard-history-media";

const cards: HistoryShot[] = [10, 3, 4, 7, 9, 2, 8, 1, 6, 5].map(order => ({
  id: String(order), order, videoTaskId: "task-" + order, videoStatus: order === 8 ? "failed" : "done",
  imageStatus: "done", imageUrl: "blob:fixture-" + order,
}));
const signals = new AbortController();
const readOrder: number[] = [];
const options = {
  title: "门店/试拍", cards, signal: signals.signal, progress: () => {},
  read: async (card: HistoryShot) => {
    readOrder.push(card.order);
    return { blob: new Blob([String(card.order)]), extension: "mp4" };
  },
};
async function verify() {
  const first = await buildShotArchive({ ...options, kind: "video" });
  const files = unzipSync(new Uint8Array(await first.blob.arrayBuffer()));
  const names = Object.keys(files).filter(k => k.endsWith(".mp4"));
  assert.equal(first.count, 9);
  assert.deepEqual(first.missing, ["008"]);
  assert.deepEqual(readOrder, [1,2,3,4,5,6,7,9,10]);
  assert.deepEqual(names, ["001","002","003","004","005","006","007","009","010"].map(n => n + "_门店-试拍_视频.mp4"));
  assert.deepEqual([...names].sort(), names);
  assert.equal(strFromU8(files[names[7]]), "9");
  assert.match(strFromU8(files["分段清单.txt"]), /008\t失败\r\n009\t009_/u);
  assert.equal(cards[0].order, 10);
  const images = await buildShotArchive({ ...options, kind: "image", read: async card => {
    if (card.order === 5) throw new Error("fixture read failed");
    return { blob: new Blob(["fixture"]), extension: "png" };
  } });
  assert.deepEqual(images.missing, ["005"]);
  assert.equal(images.count, 9);
  assert.equal(strFromU8(unzipSync(new Uint8Array(await images.blob.arrayBuffer()))["008_门店-试拍_分镜图.png"]), "fixture");
  const failed = cards.find(c => c.order === 8)!;
  assert.equal(needsAttention(failed, Date.now()), true);
  const slots = Array.from({ length: 8 }, (_, i) => ({ ...failed, order: i+1, imageStatus: "idle", videoStatus: "idle",
    imageUrl: "", imageRecordId: "", videoTaskId: "", imagePrompt: i < 2 ? "有画面" : "  " }));
  assert.deepEqual(slots.filter(hasHistoryContent).map(c=>c.order), [1, 2]);
  assert.equal(historyTitle("提示词草稿（待核对）· 2 段", ""), "提示词草稿（待核对）");
  assert.equal(historyTitle("产品 · 2 段", ""), "产品 · 2 段");
  const completed = { ...slots[0], imageStatus: "done", imageUrl: "/image" };
  const movie = { ...completed, videoStatus: "done", videoTaskId: "movie", videoError: undefined, videoExpiresAt: undefined };
  assert.equal(historyCover([completed, movie], Date.now()), movie);
  const expired = { ...movie, videoExpiresAt: "2001-01-01", imageMediaState: "expired" };
  assert.equal(historyCover([completed, expired], Date.now()), completed);
  assert.equal(needsAttention(expired, Date.now()), false);
  assert.equal(historyRowVisible(expired, Date.now()), false);
  assert.equal(historyRowVisible({ ...expired, imageStatus: "failed" }, Date.now()), true);
  const fixed = { ...failed, videoStatus: "done", videoTaskId: "retry-008" };
  const saved = { ...failed, videoExpiresAt: "2020-01-01", videoThumbnailUrl: "/old" };
  assert.equal(currentShots([fixed], [saved])[0].videoThumbnailUrl, undefined);
  assert.equal(shotState(currentShots([fixed], [saved])[0], "video"), "可用");
  assert.equal(shotState({ ...fixed, videoExpiresAt: saved.videoExpiresAt }, "video"), "已过期");
  assert.equal(shotState({ ...fixed, videoTaskId: "" }, "video"), "暂不可用");
  const after = await buildShotArchive({ ...options, kind: "video", cards: cards.map(c => c === failed ? fixed : c) });
  assert.equal(after.count, 10);
  assert.deepEqual(after.missing, []);
  assert.equal(Object.keys(unzipSync(new Uint8Array(await after.blob.arrayBuffer())))[7], "008_门店-试拍_视频.mp4");
  const list = [10,2,1].map(n => ({ segment: "分镜 " + n, project: "甲", categoryKey: "storyboard-workbench" }));
  assert.deepEqual(orderedHistorySelection(list).map(r => r.segment), ["分镜 1","分镜 2","分镜 10"]);
  assert.equal(shotFile(8,"甲","video","mp4"), "008_甲_视频.mp4");
  await assert.rejects(buildShotArchive({ ...options, kind: "video", cards: [failed] }), /没有可下载/u);
  await assert.rejects(buildShotArchive({ ...options, kind: "video", cards: [fixed, fixed] }), /编号有冲突/u);
  signals.abort();
  await assert.rejects(buildShotArchive({ ...options, kind: "video" }), { name: "AbortError" });

  // Simulate ticket and media responses, with no browser storage or provider calls.
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  const access = { token: "fixture", userId: "", inline: async () => new Blob() };
  const signal = new AbortController().signal;
  const local = "http://localhost";
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: local } } });
  try {
    globalThis.fetch = async (url, init) => {
      const path = String(url);
      calls.push(path);
      assert.equal(path.includes(access.token), false);
      if (path.startsWith("/api/video/access-ticket?")) {
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture");
        assert.equal(new URL(path, local).searchParams.get("surface"), "storyboard-workbench");
        assert.equal(new URL(path, local).searchParams.get("scope"), "download");
        return Response.json({ url: "/api/video/proxy-download?surface=storyboard-workbench&media_ticket=stub" });
      }
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      return new Response(new Uint8Array([0,0,0,16,102,116,121,112,109,112,52,50,0,0,0,0]), { headers: { "content-type": "video/mp4" } });
    };
    assert.equal((await readShotFile(fixed, "甲", "video", access, signal)).extension, "mp4");
    assert.equal(calls.length, 2);
    const stub = globalThis.fetch;
    globalThis.fetch = (url, init) => String(url).includes("proxy-download")
      ? Promise.resolve(new Response("<html>error</html>", { headers: { "content-type": "video/mp4" } }))
      : stub(url, init);
    await assert.rejects(readShotFile(fixed, "甲", "video", access, signal), /格式无效/u);
  } finally {
    globalThis.fetch = originalFetch;
    Reflect.deleteProperty(globalThis, "window");
  }
  console.log(JSON.stringify({ passed: true, names, missing: first.missing, afterRetry: after.count, network: 0, videoSubmissions: 0 }));
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
