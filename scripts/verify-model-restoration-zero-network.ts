import assert from "node:assert/strict";
import { checkRestoredModelCatalog } from "../src/lib/server/relay-catalog";

async function verify() {
  const saved = "https://n.lconai.com";
  const id = "fixture-video";
  let calls = 0;
  let status = 200;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), saved + "/v1/models");
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    if (!status) throw Error("fixture-secret");
    return Response.json({ data: [{ id }] }, { status });
  };
  try {
    for (const endpoint of ["https://example.org", "http://n.lconai.com", saved + ":444/v1", saved + "/v1?x", saved + "/other", "https://user@n.lconai.com/"]) {
      assert.ok(await checkRestoredModelCatalog(saved, endpoint, id, "fixture-key"));
    }
    assert.ok(await checkRestoredModelCatalog("https://example.com", "https://example.com", id, "fixture-key"));
    assert.ok(await checkRestoredModelCatalog(saved, saved, id, ""));
    assert.equal(calls, 0);
    assert.equal(await checkRestoredModelCatalog(saved, saved + "/v1/", id, "fixture-key"), null);
    assert.match(String(await checkRestoredModelCatalog(saved, saved, id + "-pro", "fixture-key")), /未列出/);
    for (status of [401,403,429,503]) {
      assert.match(String(await checkRestoredModelCatalog(saved, saved, id, "fixture-key")), new RegExp(String(status)));
    }
    status = 0;
    const error = await checkRestoredModelCatalog(saved, saved, id, "fixture-key");
    assert.ok(error && !error.includes("fixture"));
    assert.equal(calls, 7);
    for (const [origin, path, model] of [
      ["https://toapis.com", "/v1/models?type=all", "video-1"],
      ["https://api.toapis.cn", "/v1/models?type=all", "video-2"],
      ["https://pro.nat6.net", "/v1/models", "MiniMax-H3 768P"],
      ["https://pro.nat6.net", "/v1/models", "seedance2.0-mini-480p-按秒"],
    ]) {
      globalThis.fetch = async (target, init) => {
        assert.equal(String(target), origin + path);
        assert.equal(init?.redirect, "error");
        assert.equal(init?.method, "GET");
        return Response.json({data: [{id: model}]});
      };
      assert.equal(await checkRestoredModelCatalog(origin, origin + "/v1", model, "fixture-key"), null);
    }
    console.log("PASS relay restoration, scoped SKUs and full video catalog, no network calls");
  } finally { globalThis.fetch = original; }
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
