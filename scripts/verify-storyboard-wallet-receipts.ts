import assert from "node:assert/strict";
import { readStoryboardCash, storyboardWalletReceipts as digest } from "../src/lib/storyboard-wallet-receipts";

const empty = { id: "a" };
const pending = { ...empty, videoBillingState: "pending", videoTaskId: "task-a" };
const settled = { ...pending, videoBillingState: "settled", videoPriceCharged: 0.24 };
const image = { id: "b", imageClientRequestId: "req-b", imageBillingState: "settled", imagePriceCharged: 0.15 };
const editor = { ...settled, progress: 0.7, prompt: "do not include prompt", videoUrl: "private" };
assert.equal(digest([empty]), digest([pending]));
assert.notEqual(digest([pending]), digest([settled]));
assert.equal(digest([settled]), digest([editor]));
assert.equal(digest([image, settled]), digest([settled, image]));
assert.notEqual(digest([image]), digest([{ ...image, imageClientRequestId: "req-c" }]));
assert.notEqual(digest([settled]), digest([{ ...settled, videoPriceCharged: 0 }]));
assert.notEqual(digest([settled]), digest([{ ...settled, videoBillingState: "refunded" }]));
assert.notEqual(digest([settled]), digest([{ ...settled, videoTaskId: "new-task" }]));
assert(!/private|prompt/.test(digest([editor])));
async function verifyRefresh() {
  const ctrl = new AbortController();
  let calls = 0;
  const read = (request: typeof fetch) => readStoryboardCash("uid/1", "fixture", ctrl.signal, request);
  assert.equal(await read(async (url, opts) => {
    calls++;
    assert.equal(url, "/api/credits?user_id=uid%2F1&include_transactions=0");
    assert.equal(opts?.method, "GET");
    assert.equal(opts?.cache, "no-store");
    assert.equal(new Headers(opts?.headers).get("Authorization"), "Bearer fixture");
    return Response.json({ cashBalance: 0 });
  }), 0);
  assert.equal(await read(async () => { calls++; return Response.json({ cashBalance: 8 }, { status: 503 }); }), undefined);
  assert.equal(await read(async () => { calls++; return Response.json({ cashBalance: null }); }), undefined);
  assert.equal(await read(async () => { calls++; ctrl.abort(); return Response.json({ cashBalance: 1 }); }), undefined);
  assert.equal(await read(async () => { calls++; return Response.json({ cashBalance: 2 }); }), undefined);
  assert.equal(calls, 4);
  console.log("PASS: receipt changes, current cash, no replay, failed and stale reads");
}
void verifyRefresh().catch((error) => { console.error(error); process.exitCode = 1; });
