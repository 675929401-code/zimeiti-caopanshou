import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
require("tsx/cjs");
const helpers = require("../src/app/admin/settings-receipt.ts");
const { parsePlatformSettingPatch } = require("../src/lib/platform-settings-contract.ts");
const path = "src/app/admin/page.tsx";
const page = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ["updateSetting", "saveSettings"].includes(node.name.getText(page))) {
    callbacks.set(node.name.getText(page), node.initializer.getText(page));
  }
  ts.forEachChild(node, visit);
}
visit(page);
assert.equal(callbacks.size, 2);
const program = ts.transpileModule(Array.from(callbacks, ([name, text]) => "globalThis." + name + " = " + text).join(";\n"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

for (const bad of ["0", "-1", "", "  ", "1e1000", "0x30", "NaN", "Infinity", "1.2.3"]) {
  assert.throws(() => parsePlatformSettingPatch({ credits_per_yuan: bad }, "admin"));
}
for (const bad of ["100", "101", "-1", "Infinity", "", "bad"]) {
  assert.throws(() => parsePlatformSettingPatch({ profit_margin: bad }, "admin"));
}
const secret = new Set(["coze_api_token"]);
const verified = helpers.verifiedSettingsPatch({ coze_api_token: "fake", credits_per_yuan: " 50.5 " }, secret, new Set(["credits_per_yuan", "coze_api_token"]));
assert.deepEqual(verified, { credits_per_yuan: "50.5", coze_api_token: "", coze_api_token_configured: true });
assert.deepEqual(helpers.verifiedSettingsPatch({coze_api_token: ""}, secret, new Set()), {coze_api_token: ""});
assert.equal(helpers.mergeSettingsReply({coze_api_token: "newer"}, verified, secret).coze_api_token, "newer");

for (const scenario of ["confirmed", "edit", "relocked", "missing-key", "wrong-receipt", "timeout", "unread", "layout-mismatch", "layout-confirmed"]) {
  const layout = scenario.startsWith("layout");
  const scope = layout ? "brand" : "payment";
  const field = layout ? "page_layout" : "credits_per_yuan";
  const submitted = layout ? '{"columns":3}' : " 50.5 ";
  let current = { [field]: submitted }, baseline = { [field]: "old" };
  let writes = 0, broadcasts = 0;
  const notices = [];
  const wait = Promise.withResolvers();
  const sandbox = {
    ...helpers, AbortSignal, sensitiveUnlockedRef: { current: true }, settings: current, settingsRead: {current: 1},
    settingsFlight: {current: null}, settingEdits: {current: new Map()}, scopeReadStatus: { [scope]: scenario === "unread" ? "error" : "ready" },
    normalizeTheme: () => "test", normalizePlatformThemeMode: () => "light", ADMIN_SECRET_SETTING_FIELDS: secret, authHeaders: {},
    setSettingsSaving() {}, setSettings: fn => { current = fn(current); }, setSettingsBaseline: fn => { baseline = fn(baseline); },
    showMessage: (kind, message) => notices.push([kind, message]), showSuccessAndSync: text => notices.push(["success", text]),
    readMarketplaceLayout: value => typeof value === "string" ? JSON.parse(value) : value, invalidateClientBootstrapLayout() {},
    announceMarketplaceLayout() { broadcasts++; },
    fetch: async (url, request) => {
      if (url === "/api/settings/layout") return Response.json({layout: { columns: scenario === "layout-confirmed" ? 3 : 2 }});
      writes++;
      assert.equal(url, "/api/settings/admin?scope=" + scope);
      assert.deepEqual(JSON.parse(request.body), {[field]: submitted});
      await wait.promise;
      if (scenario === "timeout") throw new Error("timeout");
      return Response.json({ success: true, verifiedKeys: scenario === "missing-key" ? [] : [field],
        verification: scenario === "wrong-receipt" ? "unknown" : "database-readback" });
    },
  };
  vm.runInNewContext(program, sandbox, {timeout: 1500});
  const save = () => sandbox.saveSettings(scope, true, [field]);
  const first = save();
  assert.equal(await save(), false);
  assert.equal(writes, scenario === "unread" ? 0 : 1);
  if (scenario === "edit") sandbox.updateSetting(field, "75");
  if (scenario === "relocked") sandbox.sensitiveUnlockedRef.current = false;
  wait.resolve();
  const success = ["confirmed", "edit", "layout-confirmed"].includes(scenario);
  assert.equal(await first, success, scenario);
  assert.equal(baseline[field], success ? submitted.trim() : "old", scenario);
  assert.equal(current[field], scenario === "edit" ? "75" : success ? submitted.trim() : submitted);
  assert.equal(sandbox.settingsFlight.current, null);
  assert.equal(broadcasts, scenario === "layout-confirmed" ? 1 : 0);
  assert.equal(notices.some(([kind]) => kind === "success"), success);
  if (scenario === "edit") assert.match(notices[0][1], /后续修改还未保存/u);
  if (scenario === "relocked") assert.equal(notices.length, 0);
}
console.log("PASS admin save and draft concurrency, locks, layout readback, rates and secret receipts");
