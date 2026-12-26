import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const filename = 'src/app/admin/page.tsx';
const parse = path => ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const admin = parse(filename), stock = parse("src/app/admin/cami-tab.tsx");
function callback(name, context) {
  const source = ["handleCopyCodes", "handleCopySingleCode", "requestStockCode"].includes(name) ? stock : admin;
  let initializer;
  function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) initializer = node.initializer;
    ts.forEachChild(node, walk);
  }
  walk(source);
  assert.ok(initializer, `${name} missing`);
  if (ts.isCallExpression(initializer) && initializer.expression.getText(source) === 'useCallback') initializer = initializer.arguments[0];
  const compiled = ts.transpileModule(`globalThis.subject = (${initializer.getText(source)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const scope = vm.createContext({ URLSearchParams, DOMException, AbortSignal, AbortController, console: { error() {} }, ...context });
  vm.runInContext(compiled, scope, { timeout: 1000 });
  return scope.subject;
}

let checks = 0;
for (const name of ['handleCopyCodes', 'handleCopySingleCode']) {
  for (const copied of [false, true]) {
    const notices = [], selected = [];
    const handler = callback(name, {
      copyToClipboard: async () => copied, alert: text => notices.push(text),
      setCopiedId: value => selected.push(value), setTimeout() {},
      codes: [{ batch_id: 'batch', code: 'audit-code', is_used: false, assigned_to: null }],
    });
    const argument = name === 'handleCopyCodes' ? ['audit-code'] : 'audit-code';
    await handler(argument, 'item');
    await Promise.resolve();
    if (!copied) { assert.ok(notices.some(text => text.includes('复制失败'))); assert.equal(selected.length, 0); }
    else assert.ok(selected.length > 0 || notices.some(text => text.includes('已复制')));
    checks++;
  }
}

// Stock codes now require an individual, authorized reveal before copying.
for (const scenario of ["forbidden", "denied", "missing", "wrong-id", "granted"]) {
  const errors = [], copied = [], requests = [];
  await callback("requestStockCode", {
    token: "audit-admin", canManagePackages: scenario !== "forbidden",
    codes: [{ id: "stock", available_for_copy: true }], camiRevealRequest: { current: null },
    setRevealingStockId() {}, setManageCardsError: msg => { if (msg) errors.push(msg); },
    fetch: async url => {
      requests.push(url);
      const code = { id: scenario === "wrong-id" ? "other" : "stock", can_copy: true, code: "audit-code" };
      return { ok: scenario !== "denied", json: async () => ({ codes: scenario === "missing" ? [] : [code] }) };
    },
    handleCopySingleCode: value => copied.push(value),
  })("stock", true);
  assert.equal(requests.length, scenario === "forbidden" ? 0 : 1);
  assert.deepEqual(copied, scenario === "granted" ? ["audit-code"] : []);
  assert.equal(errors.length, ["forbidden", "granted"].includes(scenario) ? 0 : 1);
  checks++;
}

for (const networkFailure of [false, true]) {
  const errors = [], refreshed = [];
  const response = () => networkFailure ? Promise.reject(new Error('AUDIT_NETWORK_FAILURE')) : Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'AUDIT_SERVICE_UNAVAILABLE' }) });
  const common = {
    token: 'audit-admin', authHeaders: { Authorization: 'Bearer audit-admin' }, fetch: response,
    setDiagError: text => { if (text) errors.push(text); }, setDiagUpdatingId() {},
    diagUpdatingId: null, diagPage: 1, diagDetailId: null,
    loadDiagLogs: () => refreshed.push('logs'), loadDiagDetail: () => refreshed.push('detail'),
  };
  const notices = [];
  await callback('handleUserStatus', { ...common, canManageMembers: true, hasMembersManagePermission: true,
    currentUserId: 'administrator', isFixtureUser: () => false, confirm: () => true,
    showMessage: (type, text) => notices.push({ type, text }), showSuccessAndSync: () => refreshed.push('success'), loadUsers: () => refreshed.push('users'),
  })({ id: 'other-user' }, 'suspended');
  assert.equal(refreshed.length, 0); assert.equal(notices[0].type, 'error'); checks++;
}

// The old diagnostic panel was removed. Exercise the current API's error
// responses directly, without enabling real reads, writes or downloads.
for (const operation of ["list", "export", "update"]) {
  for (const denied of [true, false]) {
    const file = "src/app/api/admin/diagnostic-logs/" + (operation === "list" ? "" : "[id]/") + "route.ts";
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    let reads = 0;
    const failure = { error: { message: "audit failed" } };
    const dependencies = {
      authorizeAdminToken: async () => denied ? { ok: false, status: 403 } : { ok: true },
      authorizeAdminCapability: async () => denied ? { ok: false, response: new Response(null, { status: 403 }) } : { ok: true },
      getSupabaseClient() {
        reads++;
        return { from: () => ({ select() {return this;}, eq() {return this;}, order() {return this;},
          range: () => failure, maybeSingle: async () => failure }) };
      },
    };
    const api = {};
    vm.runInNewContext(js, { exports: api, require: () => dependencies, URL, Response }, { timeout: 1000 });
    const url = new URL("https://audit.invalid/?format=json");
    const result = await api[operation === "update" ? "PUT" : "GET"]({
      url: url.href, nextUrl: url, headers: new Headers(), json: async () => ({ status: "resolved" }),
    }, { params: Promise.resolve({ id: "12345678-1234-1234-1234-123456789abc" }) });
    assert.equal(result.status, denied ? 403 : operation === "list" ? 500 : 503);
    assert.equal(reads, denied ? 0 : 1);
    checks++;
  }
}

{
  let release;
  const requests = [], notices = [], flight = { current: false };
  const wait = new Promise(resolve => { release = resolve; });
  const handler = callback('testCodingConnection', {
    codingTestInFlightRef: flight, setCodingTestLoading() {}, setCodingTestResult() {},
    newAgent: { botId: 'audit-project' }, authHeaders: { Authorization: 'Bearer audit-admin' },
    fetch: async (url, options) => { requests.push({ url, ...options }); await wait; return { ok: true, json: async () => ({ success: true }) }; },
    showMessage: (type, text) => notices.push({ type, text }),
  });
  const first = handler('https://audit.coze.site/stream_run', 'audit-provider');
  await handler('https://audit.coze.site/stream_run', 'audit-provider');
  assert.equal(requests.length, 1); assert.equal(flight.current, true);
  release(); await first;
  assert.equal(flight.current, false);
  assert.equal(requests[0].headers.Authorization, 'Bearer audit-admin');
  assert.deepEqual(JSON.parse(requests[0].body), { url: 'https://audit.coze.site/stream_run', token: 'audit-provider', projectId: 'audit-project' });
  assert.equal(notices[0].type, 'success'); assert.ok(notices[0].text.includes('接口已响应')); checks++;
}

for (const scenario of ['locked', 'ungranted', 'allowed', 'relocked-during-read']) {
  const requests = [], updates = [];
  const unlockedRef = { current: scenario !== 'locked' };
  await callback('loadSettings', {
    grantedPermissionKeys: new Set(), authHeaders: {}, sensitiveUnlocked: scenario !== 'locked',
    sensitiveUnlockedRef: unlockedRef, pageSettingScopes: scenario === 'ungranted' ? [] : ['brand'],
    activeTab: "layout", settingsFlight: {current: null}, settingsRead: {current: 0}, settingEdits: {current: new Map()},
    needsPublicAppearance: false, setScopeReadStatus() {}, setLayoutRead() {}, editedSince: () => new Set(),
    fetch: async url => {
      requests.push(url);
      if (scenario === 'relocked-during-read') unlockedRef.current = false;
      return { ok: true, json: async () => ({ settings: { sample: 'audit-authorized-scope' } }) };
    },
    setSettings: update => updates.push(update), setSettingsBaseline: update => updates.push(update),
  })();
  assert.equal(requests.length, ['locked','ungranted'].includes(scenario) ? 0 : 1);
  assert.equal(updates.length, scenario === 'allowed' ? 2 : 0); checks++;
}

console.log(JSON.stringify({ passed: true, checks, mode: 'actual_callback_vm_contract', providerRequests: 0, databaseWrites: 0 }));
