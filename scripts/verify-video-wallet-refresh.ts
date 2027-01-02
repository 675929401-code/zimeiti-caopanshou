import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { refreshVideoCash, videoSettlementKey } from "../src/lib/video-wallet-refresh";

const working = { localId: 1, taskId: "one", status: "processing" };
const completed = { ...working, status: "completed" };
const failed = { localId: 2, taskId: "two", status: "failed" };
assert.equal(videoSettlementKey([]), videoSettlementKey([working]));
assert.notEqual(videoSettlementKey([working]), videoSettlementKey([completed]));
assert.notEqual(videoSettlementKey([failed]), videoSettlementKey([{ ...failed, status: "cancelled" }]));
assert.equal(videoSettlementKey([completed, failed]), videoSettlementKey([failed, completed]));
const page = readFileSync("src/app/video/page.tsx", "utf8");
assert.match(page, /const cashBalance = state\.cashBalance;/);
assert.match(page, /refreshVideoCash\(auth\.token, controller\.signal, balance => \{\s*dispatch\(\{ type: "SET_CASH_BALANCE", payload: balance \}\)/);
assert.doesNotMatch(page, /setCashBalance\(|\/api\/cash\/balance/);
assert.match(page, /\[settlementKey, auth\?\.token, dispatch\]/);

async function verify() {
  let balance = 1.43;
  const set = (value: number) => { balance = value; };
  const old = new AbortController();
  const current = new AbortController();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const stale = refreshVideoCash("old", old.signal, set, async () => {
    await pending;
    return Response.json({ balance: 1.43 });
  });
  old.abort();
  await refreshVideoCash("current", current.signal, set, async (url, options) => {
    assert.equal(url, "/api/cash/balance");
    assert.equal(options?.method, "GET");
    assert.equal(options?.cache, "no-store");
    assert.equal(options?.signal, current.signal);
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer current");
    return Response.json({ balance: 0.91 });
  });
  release();
  await stale;
  assert.equal(balance, 0.91);
  for (const mock of [
    async () => Response.json({ balance: 0 }, { status: 503 }),
    async () => Response.json({ balance: null }),
    async () => Response.json({ balance: "2" }),
    async () => { throw Error("offline"); },
  ]) {
    await refreshVideoCash("current", current.signal, set, mock);
    assert.equal(balance, 0.91);
  }
  await refreshVideoCash("current", current.signal, set, async () => Response.json({ balance: 0 }));
  assert.equal(balance, 0);
  console.log("PASS video cash settlement, shared header, abort, zero, failures, no paid calls");
}
void verify().catch(e => { console.error(e); process.exitCode = 1; });
