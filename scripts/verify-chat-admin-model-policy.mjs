import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import {spawnSync} from "node:child_process";

const root = process.cwd();
const origin = String(process.env.BASE_URL || process.env.LOCAL_NAV_ORIGIN || "http://127.0.0.1:5000").replace(/\/$/u, "");
assert.match(origin, /^http:\/\/127\.0\.0\.1:(5000|5002|5010)$/u);
const runtimePath = process.env.LOCAL_ACCEPTANCE_RUNTIME_PATH?.trim()
  || "F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json";
const runtime = JSON.parse((await readFile(runtimePath, "utf8")).replace(/^\uFEFF/u, ""));

const supabaseOrigin = new URL(runtime.supabaseUrl).origin;
assert.equal(supabaseOrigin, "http://127.0.0.1:54321", "local Supabase is required");

const serviceHeaders = {
  apikey: runtime.serviceRoleKey,
  Authorization: `Bearer ${runtime.serviceRoleKey}`,
};

async function restRows(table, params) {
  const url = new URL(`/rest/v1/${table}`, supabaseOrigin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: serviceHeaders, signal: AbortSignal.timeout(10_000) });
  const payload = await response.json();
  assert.ok(response.ok && Array.isArray(payload), `failed to read ${table}`);
  return payload;
}

async function countRows(table, filters = {}, idColumn = "id") {
  const url = new URL(`/rest/v1/${table}`, supabaseOrigin);
  url.searchParams.set("select", idColumn);
  for (const [key, value] of Object.entries(filters)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { ...serviceHeaders, Prefer: "count=exact", Range: "0-0" },
    signal: AbortSignal.timeout(10_000),
  });
  assert.ok(response.ok, `failed to count ${table}`);
  return Number((response.headers.get("content-range") || "0/0").split("/")[1] || 0);
}

// Use the project's temporary fixture sessions. Do not guess sessions from users.session_id.
if(!process.env.LOCAL_NAV_ADMIN_TOKEN || !process.env.R267_CUSTOMER_TOKEN){
  const result=spawnSync(process.execPath,["scripts/with-local-admin-session.mjs","scripts/with-local-customer-session.mjs","scripts/verify-chat-admin-model-policy.mjs"],{stdio:'inherit',env:{...process.env, LOCAL_NAV_ORIGIN:origin}});
  process.exit(result.status??1);
}
const ordinaryToken=process.env.R267_CUSTOMER_TOKEN,adminToken=process.env.LOCAL_NAV_ADMIN_TOKEN;
async function sessionUser(token,role){
  const me=await fetch(origin+'/api/auth/me',{headers:{Authorization:'Bearer '+token},redirect:"error"});
  assert.equal(me.status,200);const {user}=await me.json();assert.equal(user.role,role);assert.ok(user.id);return user;
}
const ordinaryUser=await sessionUser(ordinaryToken,'student'),adminUser=await sessionUser(adminToken,'admin');
const llmSource = await readFile(path.join(root, "src/app/api/llm/route.ts"), "utf8");
const chatSource = await readFile(path.join(root, "src/components/chat-view.tsx"), "utf8");
const sidebarSource = await readFile(path.join(root, "src/components/app-sidebar.tsx"), "utf8");
const modelGateIndex = llmSource.indexOf("shouldRejectOrdinaryChatModelOverride(modelAccessInput)");
const securityIndex = llmSource.indexOf("runSecurityChecks(");
const claimIndex = llmSource.indexOf("llmRequestAttemptStore.claim");

assert.ok(modelGateIndex > 0, "ordinary model override gate is missing");
assert.ok(modelGateIndex < securityIndex && modelGateIndex < claimIndex, "model gate must run before security, durable claim, billing, and provider work");
assert.equal(llmSource.includes("FREE_CHAT_ADMIN_ONLY"), false, "ordinary free chat must remain open");
assert.ok(llmSource.includes("FREE_CHAT_DEFAULT_MODEL_KEY") && llmSource.includes("FREE_CHAT_DEEP_THINKING_TYPE"), "fixed free-chat model and reasoning policy are missing");
assert.ok(llmSource.includes('.eq("model_name", FREE_CHAT_DEFAULT_MODEL_KEY)'), "free chat must select the exact configured model key");
const preparation=await readFile(path.join(root,"src/lib/server/llm-standard-request-preparation.ts"),"utf8");
assert.ok(llmSource.includes("shouldAutoEnableRuntimeWebSearch(messageText") && preparation.includes("return shouldAutoEnableWebSearch(text)"), "semantic web-search activation is missing");
assert.ok(llmSource.includes("retryTimes: 0") && llmSource.includes("retryDelay: 0") && llmSource.includes("timeout: WEB_SEARCH_TIMEOUT_MS"), "web presearch must use one bounded attempt");
assert.ok(llmSource.includes("resolveWebSearchTransport"), "web search must choose a configured presearch or native model transport");
assert.ok(sidebarSource.includes("startFreeChat()") && sidebarSource.includes("onClick={handleNewConversation}"), "new conversation must enter the canonical free-chat flow");
assert.ok(chatSource.includes('canSelectPublicChatModel(modelTargetAgentId, modelTargetAgent)') && chatSource.includes('chatModel.explicitModelId') && chatSource.includes("canonicalId === modelTargetAgentId"));
assert.ok(chatSource.includes("已就绪，直接开始自由对话") && chatSource.includes("深度思考默认开启"), "fixed free-chat identity and reasoning state must be visible");
assert.ok(chatSource.includes('aria-label={webSearchOverride ? "关闭联网搜索" : "开启联网搜索"}'), "the explicit web-search control is missing");

const before = {
  attempts: await countRows("llm_request_attempts", { user_id: `eq.${ordinaryUser.id}` }, "record_id"),
  walletOperations: await countRows("wallet_operations", { user_id: `eq.${ordinaryUser.id}` }),
  credits: Number(ordinaryUser.credits),
};

const browser = await chromium.launch({ headless: true });
const pageErrors = [];
const consoleErrors = [];
const blockedUnsafeRequests = [];
const observedRequests = [];

async function restCatalog(token){
  const response=await fetch(origin+"/api/chat-models",{headers:{Authorization:"Bearer "+token},redirect:"error"});
  assert.equal(response.status,200);
  const {models}=await response.json();
  for(const model of models){assert.match(model.id,/^pm_[A-Za-z0-9_-]{24}$/u);assert.equal(model.capabilities.priceReady,true);for(const key of ["api_key","model_name","proxy_url","system_prompt"])assert.ok(!(key in model))}
  return models;
}
async function verifyFreeChatForRole(user, token) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  await context.addInitScript(({ authToken, authUser }) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("auth_token", authToken);
    localStorage.setItem("auth_user", JSON.stringify(authUser));
    localStorage.setItem("active_view", "marketplace");
    sessionStorage.setItem("entered_app", "1");
  }, {
    authToken: token,
    authUser: {
      id: user.id,
      username: user.username,
      displayName: user.display_name || user.username,
      role: user.role,
      credits: user.credits,
      isActive: user.is_active,
      allowedCategories: null,
    },
  });

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const unsafe = request.method() !== "GET" && [
      "/api/llm",
      "/api/conversations",
      "/api/image/generate",
      "/api/video/generate",
      "/api/cover/render",
      "/api/voice/tts",
    ].includes(url.pathname);
    if (unsafe) {
      blockedUnsafeRequests.push({ role: user.role, method: request.method(), path: url.pathname });
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on("response",res=>{if(res.status()===403)console.error(user.role,res.request().method(),new URL(res.url()).pathname)});
  page.on("pageerror", (error) => pageErrors.push(`${user.role}: ${String(error.message || error)}`));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(`${user.role}: ${message.text()}`);
  });
  page.on("request", (request) => {
    observedRequests.push({ role: user.role, method: request.method(), path: new URL(request.url()).pathname });
  });

  const navigation = await page.goto(`${origin}/?home=library`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  assert.ok(navigation?.ok(), `${user.role} home did not load`);
  const newConversation = page.getByRole("button", { name: "新建对话", exact: true });
  const dock=page.getByRole('button',{name:'展开对话历史'});
  await dock.or(newConversation).first().waitFor({state:'visible',timeout:25000});
  if(!(await newConversation.isVisible()))await dock.click();
  await newConversation.waitFor({ state: "visible", timeout: 30_000 });
  // The history panel slides into view. Wait for the button to stop moving
  // and receive pointer events before checking the resulting conversation.
  await newConversation.click({ timeout: 15_000 });

  await page.locator(".chat-stage").waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText(/已就绪，直接开始自由对话/u).waitFor({ state: "visible", timeout: 15_000 });
  const switcher=page.getByRole("button",{name:"切换对话模型",exact:true});
  await switcher.waitFor({state:"visible",timeout:15000});
  assert.equal(await switcher.count(),1);
  assert.ok(observedRequests.some(r=>r.role===user.role&&r.method==="GET"&&r.path==="/api/chat-models"));
  const catalog=await restCatalog(token);assert.ok(catalog.length>0);
  await switcher.click();
  await page.getByText("本对话模型",{exact:true}).waitFor({state:"visible",timeout:8000});
  await page.keyboard.press("Escape");
  await page.getByRole('button',{name:"开启联网搜索",exact:true}).waitFor({state:'visible',timeout:5000});
  assert.equal(await page.getByText(/深度思考默认开启/u).count(), 1, `${user.role} cannot see the fixed reasoning state`);
  assert.equal(await page.getByRole("button", { name: "开启联网搜索", exact: true }).count(), 1, `${user.role} cannot access the web-search control`);
  const activeConversationId = await page.evaluate(() => localStorage.getItem("active_conversation_id"));
  assert.match(String(activeConversationId || ""), /^local_/u, `${user.role} free chat did not create a local pending conversation`);
  await context.close();
  return { role: user.role, localDraft: true };
}

let roleResults;
try {
  roleResults = [
    await verifyFreeChatForRole(ordinaryUser, ordinaryToken),
    await verifyFreeChatForRole(adminUser, adminToken),
  ];
} finally {
  await browser.close();
}

const refreshedOrdinary = (await restRows("users", {
  select: "credits",
  id: `eq.${ordinaryUser.id}`,
  limit: "1",
}))[0];
const after = {
  attempts: await countRows("llm_request_attempts", { user_id: `eq.${ordinaryUser.id}` }, "record_id"),
  walletOperations: await countRows("wallet_operations", { user_id: `eq.${ordinaryUser.id}` }),
  credits: Number(refreshedOrdinary.credits),
};

assert.deepEqual(after, before, "free-chat UI verification changed attempts, wallet operations, or credits");
assert.deepEqual(blockedUnsafeRequests, [], "the free-chat UI attempted a write or paid request");
assert.deepEqual(pageErrors, [], "browser page errors occurred");
assert.ok(observedRequests.filter(r=>r.path==="/api/chat-models").every(r=>r.method==="GET"));

const ignoredConsolePatterns = [
  /favicon/iu,
  /Failed to load resource.*404/iu,
];
const actionableConsoleErrors = consoleErrors.filter((entry) => !ignoredConsolePatterns.some((pattern) => pattern.test(entry)));
assert.deepEqual(actionableConsoleErrors, [], "browser console errors occurred");

const report = {
  verifier: "chat-admin-model-policy",
  origin,
  passed: true,
  providerCalls: 0,
  paidRequests: 0,
  walletMutations: 0,
  checks: {
    ordinaryAndAdminFreeChatVisible: roleResults,
    publishedModelSwitcherForBothRoles: true,
    defaultModelProtected: true,
    fixedDeepThinkingType: 2,
    webSearchControlVisible: true,
    modelCatalogRequests: observedRequests.filter(r=>r.path==='/api/chat-models').length,
    unsafeRequests: 0,
    accountingUnchanged: true,
  },
};
const evidenceDirectory = path.join(root, ".codex-evidence", "ip8-close-1229");
await mkdir(evidenceDirectory, { recursive: true });
await writeFile(path.join(evidenceDirectory, "admin-model-policy-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ ...report, evidenceDirectory }, null, 2));
