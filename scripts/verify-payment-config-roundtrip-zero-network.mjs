import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
require("tsx/cjs");
const contract = require("../src/lib/platform-settings-contract.ts");
const secrets = require("../src/lib/server/platform-secret-settings.ts");
const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS };
const server = ts.transpileModule(readFileSync("src/app/api/admin/payment-config/route.ts", "utf8"), {compilerOptions}).outputText;
const file = "src/components/admin/payment-config-admin-tab.tsx";
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = new Map();
function collect(node) {
  if (ts.isVariableDeclaration(node) && ["handleSavePaymentConfig", "loadPaymentConfig"].includes(node.name.getText(source))) {
    const value = node.initializer;
    callbacks.set(node.name.getText(source), (ts.isCallExpression(value) ? value.arguments[0] : value).getText(source));
  }
  ts.forEachChild(node, collect);
}
collect(source);
assert.equal(callbacks.size, 2);
const client = ts.transpileModule([...callbacks].map(([name, fn]) => "globalThis." + name + " = " + fn).join(";\n"), {compilerOptions}).outputText;

// Connect the actual form handlers to the actual HTTP handlers, with only
// authentication, audit and persistence replaced. No provider or DB access.
let checks = 0;
for (const channel of ["epay", "xunhu"]) {
  for (const mode of ["success", "unchanged-secret", "audit-denied", "wrong-secret", "missing-receipt",
                      "refresh-error", "refresh-mismatch", "relocked", "unknown", "missing-settings"]) {
    const key = channel === "epay" ? "epay_key" : "xunhu_secret";
    const field = channel === "epay" ? "epay_pid" : "xunhu_appid";
    const fixtureSecret = mode === "unchanged-secret" ? "" : "fixture-secret";
    const db = new Map([[key, "prior-secret"]]);
    const audit = [], alerts = [], errors = [];
    let writes = 0, reads = 0, posts = 0, resets = 0, applied = null;
    const deps = {
      "next/server": { NextResponse: Response }, "node:crypto": require("node:crypto"),
      "@/lib/platform-settings-contract": contract,
      "@/lib/server/platform-secret-settings": secrets,
      "@/lib/server/payment-config-request-body": { readBoundedPaymentConfigBody: req => req.json() },
      "@/lib/epay": { clearConfigCache: () => resets++ }, "@/lib/xunhupay": { clearConfigCache: () => resets++ },
      "@/lib/safe-fetch": { validateSafeUrl: () => { throw new Error("external call"); } },
      "@/lib/server/admin-governance-authority": {
        authorizeAdminCapability: async (_req, cap, options) => {
          assert.equal(cap, "payment.settings.manage"); assert.equal(options.requireStepUp, true);
          return { ok: true, actor: {userId: "fixture"}, access: {adminLevel: "fixture"} };
        },
        appendAdminGovernanceAudit: async row => {
          audit.push({ result: row.result, metadata: row.metadata });
          return mode !== "audit-denied";
        },
      },
      "@/storage/database/supabase-client": { getSupabaseAdminClient: () => ({
        from(table) {
          assert.equal(table, "platform_settings");
          return {
            select() { return this; },
            async in(column, keys) {
              reads++;
              assert.equal(column, "setting_key");
              if (reads === 3 && mode === "refresh-error") return {error: "fixture"};
              return { data: [...db].filter(([k]) => keys.includes(k)).map(([k,v]) => ({
                setting_key: k, setting_value: (mode === "wrong-secret" && reads === 2 && k === key) ||
                  (mode === "refresh-mismatch" && reads === 3 && k === field) ? "different" : v,
              })) };
            },
            async upsert(rows) {
              assert.equal(audit.at(-1)?.result, "allowed");
              writes++;
              for (const row of rows) db.set(row.setting_key, row.setting_value);
              return {};
            },
          };
        },
      }) },
    };
    const api = {};
    vm.runInNewContext(server, { exports: api, require: id => {assert.ok(id in deps, id);return deps[id];},console:{error(){}} });
    const blocked = Promise.withResolvers();
    const scope = {
      AbortSignal, crypto, token: "fixture", sensitiveUnlocked: true, configLoaded: true, configLoading: false,
      configRead: {current: 0}, savingChannel: {current:null},
      epayConfig: {epay_pid:" fixture ",epay_key:fixtureSecret,epay_gateway:""},
      xunhuConfig: {xunhu_appid:" fixture ",xunhu_secret:fixtureSecret,xunhu_gateway:"",xunhu_gateway_backup:"",
        xunhu_wap_url:"",xunhu_refund_gateway:"",xunhu_refund_gateway_backup:""},
      setXunhuConfig(v) {assert.equal(channel,"xunhu");applied=v;}, setEpayConfig(v) {assert.equal(channel,"epay");applied=v;},
      setConfigSaving(){}, setConfigDirty(){}, setConfigLoaded(v){scope.configLoaded=v;}, setConfigLoading(){},
      setConfigError(text){if(text) errors.push(text);}, alert(text){alerts.push(text);},
      async fetch(url, args) {
        assert.equal(url, "/api/admin/payment-config");
        const method = args.method || "GET";
        if (method === "POST") {posts++;await blocked.promise;}
        const req = new Request("http://fixture.invalid" + url, {...args, signal: undefined});
        const response = await api[method](req);
        const body = await response.json();
        assert.doesNotMatch(JSON.stringify(body), /fixture-secret|prior-secret/u);
        if (mode === "missing-receipt" && method === "POST") body.verifiedKeys = [];
        if (mode === "unknown") throw new Error("write outcome unknown");
        if (mode === "missing-settings" && method === "GET") return Response.json({});
        return Response.json(body, {status: response.status});
      },
    };
    vm.runInNewContext(client,scope);
    const first = scope.handleSavePaymentConfig(channel);
    await scope.handleSavePaymentConfig(channel);
    assert.equal(posts, 1);
    if (mode === "relocked") scope.configRead.current++;
    blocked.resolve();
    await first;
    const approved = mode === "success" || mode === "unchanged-secret";
    assert.equal(alerts.length, approved ? 1 : 0, mode);
    assert.equal(writes, mode === "audit-denied" ? 0 : 1, mode);
    assert.equal(resets, writes * 2);
    assert.equal(errors.length, approved || mode === "relocked" ? 0 : 1, mode);
    assert.equal(scope.savingChannel.current, null);
    assert.doesNotMatch(JSON.stringify(audit), /fixture-secret|prior-secret/u);
    if (approved) {
      assert.equal(reads, 3);
      assert.equal(applied[field], "fixture");
      assert.equal(applied[key], "");
      assert.equal(applied[key + "_configured"], true);
      assert.equal(db.get(key), fixtureSecret || "prior-secret");
    } else {
      assert.equal(applied, null);
      if (mode === "wrong-secret") assert.equal(audit.at(-1).result, "failure");
    }
    checks++;
  }
}
console.log("PASS payment configuration receipts, scenarios",checks,"real writes 0");
