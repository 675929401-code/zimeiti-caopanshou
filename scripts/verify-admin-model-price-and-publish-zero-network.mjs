// Run the actual preview handler and release panel callbacks with local fixtures only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function compile(file, imports = {}, globals = {}) {
  const source = readFileSync(file, "utf8");
  const js = ts.transpileModule(source, { fileName: file, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, URLSearchParams, ...globals, require(name) {
    assert.ok(Object.hasOwn(imports, name), "Unexpected module " + name);
    return imports[name];
  }});
  return exports;
}

const pricing = compile("src/lib/text-model-pricing.ts");
const billing = compile("src/lib/billing.ts", {
  "./text-model-pricing": pricing, "./db": {}, "@/storage/database/supabase-client": {},
});
let authorized = true;
const config = { creditsPerYuan: 50, tokenRoundingMin: 100, tokenRoundingMax: 10000 };
const preview = compile("src/app/api/admin/billing-preview/route.ts", {
  "next/server": { NextResponse: { json: (data, options) => ({ data, ...options }) } },
  "@/lib/server/admin-governance-authority": { authorizeAdminCapability: async (_, permission) => {
    assert.equal(permission, "billing.view");
    return { ok: authorized, response: { status: 403 } };
  }},
  "@/lib/billing": { ...billing, getBillingConfig: async () => config },
  "@/lib/text-model-pricing": pricing,
});
const get = (extra = "") => preview.GET({ nextUrl: { searchParams: new URLSearchParams(
  "input=10&cache=2&output=24&margin=20&prompt=1000&hit=400&completion=200" + extra) } });
authorized = false;
assert.equal((await get()).status, 403);
authorized = true;
for (const extra of ["&hit=10", "&write=601", "&write=0.2", "&writeRate=-1", "&writeRate=", "&rounding=-1", "&write=1&write=2"]) {
  assert.equal((await get(extra)).status, 400, extra);
}
for (const unit of [0, 100, 1000]) {
  for (const writeRate of [undefined, 0, 20]) {
    const response = await get("&write=300&rounding=" + unit + (writeRate === undefined ? "" : "&writeRate=" + writeRate));
    const expected = billing.calculateCredits({ ...config, inputCostPerMillion: 10, outputCostPerMillion: 24,
      cachedCostPerMillion: 2, cacheWriteCostPerMillion: writeRate, profitMargin: 20,
      tokenRoundingEnabled: unit > 0, tokenRoundingUnit: unit }, 1000, 200, 400, 0, 300);
    assert.equal(response.status, 200);
    assert.equal(response.data.cost, expected.actualCostRmb);
    assert.equal(response.data.credits, expected.creditsCharged);
    assert.equal(response.data.sale, expected.sellPriceRmb);
    assert.equal(response.data.roundingUnit, unit);
    assert.equal(response.headers["Cache-Control"], "private, no-store");
  }
}
assert.equal((await get("&write=300&writeRate=20")).data.cost, 0.0146);
assert.equal((await get("&write=300&writeRate=20")).data.credits, 0.92);

const file = "src/components/admin/PlatformConfigurationReleasePanel.tsx";
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const handlers = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && ["version", "messageOf", "json"].includes(node.name?.text)) handlers.push(node.getText(source));
  if (ts.isVariableDeclaration(node) && ["mutate", "load"].includes(node.name.getText(source))) {
    const fn = ts.isCallExpression(node.initializer) ? node.initializer.arguments[0] : node.initializer;
    handlers.push("globalThis." + node.name.getText(source) + " = " + fn.getText(source) + ";");
  }
  ts.forEachChild(node, visit);
}
visit(source);
const script = ts.transpile(handlers.join("\n"), { target: ts.ScriptTarget.ES2022 });
for (const outcome of ["success", "wrong-id", "wrong-hash", "unpublished", "missing-receipt", "failed-refresh", "lost-response", "stale-catalog"]) {
  const row = { id: "fixture", release_version: 5, snapshot_sha256: "a".repeat(64), is_current: true, status: "published" };
  let posted = 0, published = 0, error = "", notice = "";
  const updates = [];
  const context = vm.createContext({
    mutationPending: { current: false }, readSequence: { current: 0 }, token: "fixture", busy: "", label: "模型资源池",
    endpoint: "/fixture", preview: { previewSha256: "b".repeat(64),
      candidate: { releaseId: row.id, releaseVersion: 5, snapshotSha256: row.snapshot_sha256 } },
    window: { confirm: () => true }, setError: text => { error = text; }, setNotice: text => { notice = text; },
    setOverview() {}, setBusy() {}, setPreview() {},
    notifyWorkspaceUpdate(domain) { updates.push(domain); },
    onPublished(id) { assert.equal(id, row.id); published++; return outcome !== "stale-catalog"; },
    fetch: async (url, init) => {
      assert.equal(url, "/fixture");
      if (init.method === "POST") {
        posted++;
        if (outcome === "lost-response") throw Error("offline");
        return { ok: true, json: async () => ({ ok: true, release: outcome === "missing-receipt" ? null : row }) };
      }
      const current = { ...row };
      if (outcome === "wrong-id") current.id = "other";
      if (outcome === "wrong-hash") current.snapshot_sha256 = "c".repeat(64);
      if (outcome === "unpublished") current.is_current = false;
      return { ok: outcome !== "failed-refresh", json: async () => ({ current, releases: [], runtimeEnforcement: { ready: true } }) };
    },
  });
  vm.runInContext(script, context);
  await Promise.all([context.mutate("publish", row), context.mutate("publish", row)]);
  assert.equal(posted, 1);
  const confirmed = outcome === "success" || outcome === "stale-catalog";
  assert.deepEqual(updates, confirmed ? ["models"] : [], outcome);
  assert.equal(published, Number(confirmed), outcome);
  if (outcome === "stale-catalog") assert.match(error, /已发布.*勿重复发布/);
  assert.equal(Boolean(error), outcome !== "success", outcome);
  assert.equal(Boolean(notice), outcome === "success", outcome);
}
console.log("PASS model billing preview, cache write rates, rounding, publish receipt and current-version readback");
