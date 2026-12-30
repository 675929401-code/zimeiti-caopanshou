import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildShotArchive, saveShotArchive, earliestVideoExpiry, shotArchiveName, currentShots, historyRowVisible, historyTitle, historyCover, hasHistoryContent, needsAttention, orderedHistorySelection, shotFile, shotState, type HistoryShot,
} from "../src/lib/storyboard-history-export";
import { readShotFile } from "../src/lib/storyboard-history-media";
import { resumeRequest, verifiedTail } from "../src/lib/storyboard-download-range";
import { retryArchiveCards } from "../src/lib/storyboard-history-export";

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
  const partial = await buildShotArchive({ ...options, kind: "video", read: async card => {
    if (card.order === 2) throw new Error("connection lost");
    return { blob: new Blob(["ok"]), extension: "mp4" };
  } });
  assert.deepEqual(partial.missing, ["002", "008"]);
  assert.deepEqual(partial.failedReads.map(card => card.order), [2]);
  const partRead: number[] = [];
  const volume = { ...options, kind: "video" as const, volumeBytes: 6, read: async (shot: HistoryShot) => {
    partRead.push(shot.order);
    return { blob: new Blob(["abc"]), extension: "mp4" };
  } };
  let rest = cards;
  const counts = [];
  while (rest.length) {
    const part = await buildShotArchive({ ...volume, cards: rest });
    const extracted = unzipSync(new Uint8Array(await part.blob.arrayBuffer()));
    assert.equal(Object.keys(extracted).length, part.count + 1);
    assert.equal(strFromU8(extracted["分段清单.txt"]).includes("后续分包"), !!part.remaining.length);
    counts.push(part.count);
    rest = part.remaining;
  }
  assert.deepEqual(counts, [2, 2, 2, 2, 1]);
  assert.deepEqual(partRead, [1, 2, 3, 4, 5, 6, 7, 9, 10]);
  let allFailed: number[] = [];
  await assert.rejects(buildShotArchive({ ...volume, read: async () => { throw new Error("lost"); },
    onReadFailure: failed => { allFailed = failed.map(c => c.order); } }), /文件读取失败/u);
  assert.deepEqual(allFailed, partRead);
  const retry = retryArchiveCards(cards, partial.failedReads, "video");
  assert.deepEqual(retry.map(card => card.order), [2]);
  for (const changed of [{ videoTaskId: "new" }, { order: 99 }, { videoExpiresAt: "2000-01-01" }]) {
    assert.deepEqual(retryArchiveCards([{ ...retry[0], ...changed }], partial.failedReads, "video"), []);
  }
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
  const review = {...cards[0],videoStatus:"running",videoBillingState:"quote_exceeded"};
  assert.equal(shotState(review, "video"),"账单待确认");
  assert.equal(needsAttention(review,Date.now()),true);
  assert.equal(shotState({...review,videoStatus:"done",videoBillingState:"settled"},"video"),"可用");
  const now = Date.now();
  const valid = {...cards[0],videoExpiresAt:new Date(now+1000).toISOString()};
  const pastExpiry = {...cards[0],videoExpiresAt:new Date(now-1).toISOString()};
  assert.equal(earliestVideoExpiry([...cards, pastExpiry, valid, {...valid,videoExpiresAt:"bad"}, {...valid,videoStatus:"failed",videoExpiresAt:new Date(now+1).toISOString()}],now),now+1000);
  assert.equal(earliestVideoExpiry([pastExpiry,...cards],now),Infinity);
  const written: Blob[] = [];
  const events: string[] = [];
  const sink = {
    write:async (chunk: FileSystemWriteChunkType) => {
      assert.ok(chunk instanceof Blob);
      written.push(chunk);
      events.push("write");
    },
    close:async () => { events.push("close"); },
    abort:async () => { events.push("abort"); },
  };
  const streamOptions = {...options,kind:"video" as const,read:async (card: HistoryShot)=>{
    events.push("read"+card.order);
    return {blob:new Blob([String(card.order)]),extension:"mp4"};
  }};
  const streamed = await saveShotArchive(streamOptions,{createWritable: async () => sink});
  assert.equal(streamed.blob,null);
  assert.deepEqual(streamed.missing, ["008"]);
  assert.equal(events.at(-1),"close");
  assert.ok(events.indexOf("write") < events.indexOf("read2"),"flush before reading another video");
  const decoded = unzipSync(new Uint8Array(await new Blob(written).arrayBuffer()));
  assert.deepEqual(decoded,files);
  events.length=0;
  await assert.rejects(saveShotArchive(streamOptions,{createWritable: async () => ({...sink,write:async()=>{throw Error("disk full");}})}), /disk full/);
  assert.deepEqual(events,["read1","abort"]);
  const cancelled = new AbortController();
  events.length=0;
  await assert.rejects(saveShotArchive({...streamOptions,signal:cancelled.signal},{createWritable:async()=>({...sink,write:async()=>{cancelled.abort();}})}),{name:"AbortError"});
  assert.deepEqual(events,["read1","abort"]);
  events.length=0;
  await assert.rejects(saveShotArchive({...streamOptions, cards:[cards.find(c=>c.order===8)!]},{createWritable:async()=>sink}),/没有可下载/);
  assert.deepEqual(events,["abort"]);
  const project = {id:"project-a",updatedAt:new Date(2026,11,28,12).getTime(),cards};
  const name = shotArchiveName(options.title,"video",project);
  assert.match(name,/^门店-试拍_视频_20261228_[A-F0-9]{8}\.zip$/u);
  assert.equal(name,shotArchiveName(options.title,"video",{...project,cards:[...cards].reverse()}));
  assert.notEqual(name,shotArchiveName(options.title,"video",{...project,id:"project-b"}));
  assert.notEqual(name,shotArchiveName(options.title,"video",{...project,cards:cards.slice(1)}));
  assert.notEqual(name,shotArchiveName(options.title,"video",{...project,cards:cards.map(c=>({...c,videoTaskId:"replacement"}))}));
  const versioned = await buildShotArchive({...options,kind:"video",project});
  assert.equal(versioned.filename,name);
  const manifest = unzipSync(new Uint8Array(await versioned.blob.arrayBuffer()))["分段清单.txt"];
  assert(strFromU8(manifest).includes(name));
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
    const full = new Uint8Array([0,0,0,16,102,116,121,112,109,112,52,50,0,0,0,0,41,42,43,44]);
    const firstHeaders = { "Content-Type": "video/mp4", ETag: '"v1"', "Content-Length": "20", "Accept-Ranges": "bytes" };
    const restHeaders = { ...firstHeaders, "Content-Length": "4", "Content-Range": "bytes 16-19/20" };
    for (const scenario of ["resume", "wrong-object", "wrong-range", "full", "denied", "network", "abort", "chunked", "conflicting-size"]) {
      let tickets = 0, reads = 0;
      const control = new AbortController();
      globalThis.fetch = async (url, init) => {
        if (String(url).includes("access-ticket")) {
          if (++tickets === 2 && scenario === "denied") return Response.json({}, { status: 403 });
          return stub(url, init);
        }
        reads++;
        if (reads === 1) {
          if (scenario === "chunked") {
            const headers = new Headers(firstHeaders);
            headers.delete("Content-Length");
            headers.set("X-Storyboard-Body-Bytes", "20");
            return new Response(full.slice(0, 16), { headers });
          }
          if (scenario === "network" || scenario === "abort") {
            let sent = false;
            return new Response(new ReadableStream({
              pull(stream) {
                if (!sent) { sent = true; stream.enqueue(full.slice(0, 16)); return; }
                if (scenario === "abort") control.abort();
                stream.error(new Error("lost"));
              },
            }), { headers: firstHeaders });
          }
          return new Response(full.slice(0, 16), { headers: firstHeaders });
        }
        assert.equal(reads, 2);
        assert.deepEqual(resumeRequest(new Headers(init?.headers)), { start: 16, tag: '"v1"' });
        if (scenario === "full") return new Response(full, { headers: firstHeaders });
        const headers = new Headers(restHeaders);
        if (scenario === "chunked") {
          headers.delete("Content-Length");
          headers.set("X-Storyboard-Body-Bytes", "4");
        }
        if (scenario === "conflicting-size") headers.set("X-Storyboard-Body-Bytes", "3");
        if (scenario === "wrong-range") headers.set("Content-Range", "bytes 15-18/20");
        if (scenario === "wrong-object") headers.set("ETag", '"v2"');
        return new Response(full.slice(16), { status: 206, headers });
      };
      const reading = readShotFile(fixed, "甲", "video", access, control.signal);
      if (scenario === "resume" || scenario === "network" || scenario === "chunked") assert.deepEqual(new Uint8Array(await (await reading).blob.arrayBuffer()), full);
      else await assert.rejects(reading);
      assert.equal(tickets, scenario === "abort" ? 1 : 2);
      assert.equal(reads, ["denied", "abort"].includes(scenario) ? 1 : 2);
    }
    for (const value of ["bytes=1-3", "bytes=1-,3-", "bytes=0-", "bytes=-3"]) {
      assert.equal(resumeRequest(new Headers({ range: value, "if-range": '"v1"' })), null);
    }
    assert.equal(verifiedTail(new Response(null, { status: 206, headers: { ...restHeaders, ETag: 'W/"v1"' } }), 16, '"v1"'), null);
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
