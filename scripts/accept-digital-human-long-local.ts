import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cashCents, verifyDigitalCash } from "./accept-digital-human-providers-local";
import { humanUnitPrice } from "../src/features/digital-human/client-state";
import { planAliLongDigitalHumanVideo, quoteAliLongDigitalHumanVideo } from "../src/features/digital-human/long-video-segmentation";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseDotenv } from "dotenv";
import { SignJWT } from "jose";

const RUNTIME_PATH = "F:/总项目文件/Skill存储系统/运行数据/自媒体操盘手/local-data-20260902/config/runtime.json";
const ENV_PATH = "F:/总项目文件/Skill存储系统/01_网页开发项目/自媒体操盘手/当前版本/.env.local";
const ORIGIN = "http://127.0.0.1:5000";
const LOCAL_HEADER = { "x-local-workbench": "ai-creation-studio-local" };
const TERMINAL = new Set(["completed", "failed", "cancelled"]);

type Json = Record<string, unknown>;
type Runtime = Json & { supabaseUrl?: string; restUrl?: string; serviceRoleKey?: string };

function object(value: unknown): Json { return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {}; }
function clean(value: unknown, max = 500) {
  return String(value || "").replace(/https?:\/\/\S+/giu, "[url]").replace(/\bBearer\s+\S+/giu, "Bearer [redacted]").slice(0, max);
}
async function json(response: Response) {
  const body = await response.text();
  try { return body ? JSON.parse(body) as Json : {}; } catch { return { error: clean(body) }; }
}
async function api(token: string, pathname: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers); headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(new URL(pathname, ORIGIN), { ...init, headers, signal: init.signal || AbortSignal.timeout(180_000) });
  return { response, body: await json(response) };
}
async function alternateLocalAccountToken(runtime: Runtime, ownerUserId: string) {
  const candidates = await rest(runtime, "users", { select: "id,email,role,display_name,status,is_active", id: `neq.${ownerUserId}`, limit: "100" });
  const account = candidates.find((row) => row.is_active === true && (!row.status || row.status === "active"));
  assert.ok(account?.id && account.email, "ALTERNATE_ACTIVE_LOCAL_ACCOUNT_REQUIRED");
  const environment = parseDotenv(await readFile(ENV_PATH, "utf8"));
  const secret = String(environment.JWT_SECRET || "");
  assert.ok(secret.length >= 16, "LOCAL_JWT_SECRET_REQUIRED");
  return new SignJWT({
    userId: String(account.id), username: String(account.email), role: account.role === "admin" ? "admin" : "student",
    displayName: String(account.display_name || "验收用户"),
  }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(secret));
}
async function rest(runtime: Runtime, table: string, query: Record<string, string>) {
  const key = String(runtime.serviceRoleKey || ""); assert.ok(key, "LOCAL_SERVICE_ROLE_KEY_MISSING");
  const url = new URL(`/rest/v1/${table}`, String(runtime.supabaseUrl || runtime.restUrl));
  Object.entries(query).forEach(([name, value]) => url.searchParams.set(name, value));
  const response = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  assert.ok(response.ok, `LOCAL_REST_READ_FAILED:${table}:${response.status}`);
  return await response.json() as Json[];
}
async function videoProbe(rawUrl: string) {
  const url = new URL(rawUrl);
  assert.equal(url.protocol, "https:", "LONG_RESULT_MUST_USE_SIGNED_HTTPS");
  assert.ok(url.hostname.endsWith(".myqcloud.com"), "LONG_RESULT_HOST_NOT_OWNED_STORAGE");
  const response = await fetch(url, { headers: { Range: "bytes=0-65535" }, signal: AbortSignal.timeout(60_000) });
  assert.ok(response.ok, `LONG_RESULT_READ_FAILED:${response.status}`);
  const reader = response.body?.getReader();
  const first = reader ? await reader.read() : { value: new Uint8Array(), done: true };
  await reader?.cancel();
  const bytes = first.value || new Uint8Array();
  assert.ok(bytes.byteLength > 0, "LONG_RESULT_EMPTY");
  assert.ok(String(response.headers.get("content-type") || "").startsWith("video/"), "LONG_RESULT_NOT_VIDEO");
  return { status: response.status, contentType: response.headers.get("content-type"), firstChunkBytes: bytes.byteLength, mp4HeaderDetected: Buffer.from(bytes.slice(0, 32)).includes(Buffer.from("ftyp")) };
}

async function main() {
  const execute = process.argv.includes("--execute");
  const confirmed = process.argv.includes("--confirm-one-paid-long-provider-test");
  const existing=process.argv.find(arg=>arg.startsWith("--verify-existing-task="))?.slice("--verify-existing-task=".length)||"";
  if (!execute) {
    console.log(JSON.stringify({ mode: "plan", providerRequests: 0, databaseWrites: 0, cashDebits:0,
      notice:"新任务将真实调用两段供应商生成，完整视频交付后只扣一次本站现金。历史核验只查原单。",
      command: "--execute --confirm-one-paid-long-provider-test --confirm-cash-deduction",existing:"--execute --verify-existing-task=<dhl_id>" }, null, 2));
    return;
  }
  if(process.argv.some(arg=>arg.startsWith("--verify-existing-task")))assert.match(existing,/^dhl_[a-f0-9]{40}$/u,"EXISTING_LONG_ID_INVALID");
  if(!existing){
    assert.equal(confirmed, true, "ONE_LONG_PROVIDER_TEST_CONFIRMATION_REQUIRED");
    assert.ok(process.argv.includes("--confirm-cash-deduction"),"REAL_CASH_DEDUCTION_CONFIRMATION_REQUIRED");
  }
  const runtime = JSON.parse((await readFile(RUNTIME_PATH, "utf8")).replace(/^\uFEFF/u, "")) as Runtime;
  assert.equal(runtime.localOnly, true, "LOCAL_RUNTIME_REQUIRED");
  assert.equal(runtime.host, "127.0.0.1", "LOCAL_RUNTIME_HOST_REQUIRED");
  assert.equal(new URL(String(runtime.supabaseUrl || runtime.restUrl)).origin, "http://127.0.0.1:54321", "LOCAL_REST_REQUIRED");
  const sessionResponse = await fetch(`${ORIGIN}/api/auth/dev-session`, { headers: LOCAL_HEADER, signal: AbortSignal.timeout(20_000) });
  const session = await json(sessionResponse);
  const user = object(session.user);
  assert.ok(sessionResponse.ok && session.token && user.role === "admin", "LOCAL_ADMIN_DEV_SESSION_REQUIRED");
  const token = String(session.token); const userId = String(user.id || user.userId || "");

  assert.ok(userId,"LOCAL_ACCOUNT_REQUIRED");
  const runId = `digital-human-long-${existing?"existing-":""}${new Date().toISOString().replace(/[:.]/gu, "-")}`;
  const evidenceDir = path.resolve("artifacts", runId); await mkdir(evidenceDir, { recursive: true });
  const evidence = path.join(evidenceDir, "summary.json");
  const trace:Json[]=[];
  let requestId="",taskId=existing,expectedPrice:number|undefined,expectedModel="";
  if(!existing){
  const models = await rest(runtime, "video_models", { select: "id,name,protocol_type,is_active,is_hidden", protocol_type: "eq.dashscope_video_retalk", is_active: "eq.true", is_hidden: "eq.false", limit: "1" });
  assert.equal(models.length, 1, "ALI_VIDEO_RETALK_MODEL_REQUIRED");
  const {response:publicResponse,body:publicBody}=await api(token,"/api/video/models?surface=digital-human",{cache:"no-store"});
  const publicModel = (Array.isArray(publicBody.models) ? publicBody.models as Json[] : []).find((row) => String(row.displayName) === String(models[0].name));
  assert.ok(publicResponse.ok && publicModel?.id, "ALI_VIDEO_RETALK_PUBLIC_MODEL_REQUIRED");

  const assets = await rest(runtime, "user_files", { select: "id,file_category,source,meta,created_at", user_id: `eq.${userId}`, source: "eq.digital-human-input", order: "created_at.desc", limit: "100" });
  const audio = assets.find((row) => row.file_category === "audio" && Math.abs(Number(object(row.meta).duration) - 120) < 0.01);
  const video = assets.find((row) => row.file_category === "video" && Number(object(row.meta).duration) >= 4 && Number(object(row.meta).duration) <= 6);
  assert.ok(audio && video, "OWNED_120_SECOND_AUDIO_AND_FACE_VIDEO_REQUIRED");

  const capabilities=object(publicModel.capabilities);
  assert.ok(capabilities.available===true&&capabilities.generationReady!==false&&capabilities.billingUnit==="output_second","ALI_RETALK_NOT_READY");
  const unit=humanUnitPrice({publicPrice:Number(publicModel.publicPrice),capabilities},"720p");
  const plan=planAliLongDigitalHumanVideo({totalDurationSeconds:Number(object(audio.meta).duration)});
  expectedPrice=quoteAliLongDigitalHumanVideo(plan,unit).lockedTotalYuan;
  assert.ok(plan.segmentCount===2&&expectedPrice>0&&Number.isFinite(expectedPrice),"LONG_CASH_QUOTE_UNAVAILABLE");
  expectedModel=String(models[0].id);
  requestId = `digital-long-${randomUUID()}`;
  const intent={requestId,expectedCashYuan:expectedPrice,durationSeconds:plan.totalDurationSeconds,expectedSegments:2,at:new Date().toISOString()};
  await writeFile(evidence,JSON.stringify({...intent,state:"submitting"},null,2),{flag:"wx"});
  console.log(JSON.stringify({event:"submit-long",...intent}));
  let submission;
  try {
    submission = await api(token, "/api/digital-human/long-generate", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": requestId },
      body: JSON.stringify({ modelId: String(publicModel.id), clientRequestId: requestId, personAssetId: String(video.id), audioAssetId: String(audio.id), durationChoice: "preserve_audio", resolution: "720p" }),
    });
  } catch {
    await writeFile(evidence, JSON.stringify({ requestId, state: "submission_unknown", replayed: false, credentialsPrinted: false }, null, 2));
    throw new Error(`LONG_SUBMISSION_RESPONSE_UNAVAILABLE:${requestId}`);
  }
  taskId = String(submission.body.taskId || "");
  await writeFile(evidence,JSON.stringify({...intent,taskId,state:submission.body.task_submitted===false?"rejected_before_submission":"awaiting_confirmation",httpStatus:submission.response.status},null,2));
  assert.ok(submission.response.ok && /^dhl_[a-f0-9]{40}$/u.test(taskId), `LONG_SUBMISSION_REJECTED:${submission.response.status}:${clean(submission.body.error || submission.body.error_code)}`);
  console.log(JSON.stringify({ event: "long-registered", requestId, taskId, status: submission.body.status, segmentCount: submission.body.segmentCount, at: new Date().toISOString() }));
  assert.ok(submission.body.replayed===false&&submission.body.task_submitted===true&&submission.body.segmentCount===2,"LONG_SUBMISSION_RECEIPT_CONFLICT");
  assert.equal(cashCents(submission.body.quotedPriceYuan),cashCents(expectedPrice),"LONG_SUBMISSION_PRICE_CHANGED");
  trace.push({phase:"submit",at:new Date().toISOString(),httpStatus:submission.response.status,taskId,segmentCount:submission.body.segmentCount,expectedPrice});
  }
  let terminal: Json = {};
  const deadline = Date.now() + 70 * 60_000;
  let lastPrint = 0;
  while (Date.now() < deadline) {
    const statusResult = await api(token, `/api/digital-human/long-status?${new URLSearchParams({ taskId })}`, { cache: "no-store", signal: AbortSignal.timeout(45_000) });
    const status = String(statusResult.body.status || "unknown");
    const point = { phase: "poll", at: new Date().toISOString(), httpStatus: statusResult.response.status, status, progress: statusResult.body.progress, completedSegments: statusResult.body.completedSegments, message: clean(statusResult.body.message) };
    trace.push(point); await writeFile(evidence, JSON.stringify({ requestId, taskId, expectedCashYuan:expectedPrice,state: status, trace, replayed: false, credentialsPrinted: false }, null, 2));
    assert.ok(statusResult.response.ok&&!["unknown","confirming","submission_unknown"].includes(status),"LONG_STATUS_UNCONFIRMED_CHECK_ORIGINAL");
    if(existing)assert.equal(status,"completed","EXISTING_LONG_NOT_COMPLETED");
    if (Date.now() - lastPrint > 30_000 || TERMINAL.has(status)) { console.log(JSON.stringify({ event: "poll-long", taskId, status, completedSegments: point.completedSegments, at: point.at })); lastPrint = Date.now(); }
    if (TERMINAL.has(status)) { terminal = statusResult.body; break; }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  assert.equal(terminal.status, "completed", `LONG_TASK_NOT_COMPLETED:${clean(terminal.message || terminal.error)}`);

  const parents = await rest(runtime, "digital_human_long_jobs", { select: "*", id: `eq.${taskId}`, user_id: `eq.${userId}`, limit: "1" });
  assert.equal(parents.length, 1, "LONG_PARENT_MISSING"); const parent = parents[0];
  const segments = await rest(runtime, "digital_human_long_segments", { select: "id,ordinal,start_seconds,end_seconds,duration_seconds,state,provider_task_id,result_asset_id,result_storage_url,result_sha256,attempt_count", parent_id: `eq.${taskId}`, user_id: `eq.${userId}`, order: "ordinal" });
  assert.equal(segments.length, existing?Number(parent.planned_segment_count):2, "LONG_SEGMENT_COUNT_INVALID");
  assert.ok(segments.length>=2&&new Set(segments.map(s=>s.provider_task_id)).size===segments.length,"LONG_SEGMENT_IDENTITY_INVALID");
  assert.ok(segments.every((row) => row.state === "completed" && row.provider_task_id && row.result_asset_id && String(row.result_storage_url).startsWith("object://tencent_cos/") && /^[a-f0-9]{64}$/u.test(String(row.result_sha256))), "LONG_SEGMENT_RECEIPT_INCOMPLETE");
  assert.equal(parent.state, "completed", "LONG_PARENT_STATE_INVALID");
  if(existing)requestId=String(parent.client_request_id||"");
  else assert.ok(parent.model_id===expectedModel&&parent.billing_exempt===false,"LONG_MODEL_OR_BILLING_CHANGED");
  const boundId="dhl_"+createHash("sha256").update(JSON.stringify([userId,requestId])).digest("hex").slice(0,40);
  assert.ok(parent.user_id===userId&&parent.client_request_id===requestId&&parent.id===taskId&&boundId===taskId&&
    parent.billing_idempotency_key===`digital-human-long:${taskId}:settle`,"LONG_RECEIPT_BINDING_INVALID");
  if(parent.billing_exempt!==true)assert.equal(cashCents(parent.locked_price_yuan),cashCents(Number(parent.total_duration_seconds)*Number(parent.unit_price_yuan)),"LONG_LOCKED_PRICE_INVALID");
  const settlement=await verifyDigitalCash({
    userId,key:String(parent.billing_idempotency_key),operationId:parent.billing_operation_id,state:parent.billing_state,
    price:parent.locked_price_yuan,charged:parent.charged_yuan,historical:!!existing,exempt:parent.billing_exempt===true,
    long:true,expectedPrice,read:(table,query)=>rest(runtime,table,query),
  });
  assert.ok(parent.merged_asset_id && String(parent.merged_storage_url).startsWith("object://tencent_cos/") && /^[a-f0-9]{64}$/u.test(String(parent.merged_sha256)), "LONG_MERGED_RECEIPT_INCOMPLETE");
  const mergedAssets = await rest(runtime, "user_files", { select: "id,user_id,file_category,storage_provider,file_size,content_type,source,meta", id: `eq.${String(parent.merged_asset_id)}`, user_id: `eq.${userId}`, limit: "1" });
  assert.equal(mergedAssets.length, 1, "LONG_MERGED_OWNED_ASSET_MISSING");
  assert.equal(mergedAssets[0].source, "video-generation", "LONG_MERGED_ASSET_SOURCE_INVALID");
  const historyResult = await api(token, "/api/digital-human/long-history?limit=30", { cache: "no-store" });
  const historyRow = (Array.isArray(historyResult.body.tasks) ? historyResult.body.tasks as Json[] : []).find((row) => row.id === taskId);
  assert.ok(historyResult.response.ok && historyRow, "LONG_HISTORY_MISSING");
  assert.ok(historyRow.status==="completed"&&historyRow.clientRequestId===requestId,"LONG_HISTORY_RECEIPT_MISMATCH");
  assert.equal(cashCents(historyRow.priceChargedYuan),cashCents(parent.charged_yuan),"LONG_HISTORY_DEBIT_MISMATCH");
  assert.equal(cashCents(historyRow.quotedPriceYuan),cashCents(parent.locked_price_yuan),"LONG_HISTORY_QUOTE_MISMATCH");
  const alternateToken = await alternateLocalAccountToken(runtime, userId);
  const alternateStatus = await api(alternateToken, `/api/digital-human/long-status?${new URLSearchParams({ taskId })}`, { cache: "no-store" });
  assert.equal(alternateStatus.response.status, 404, "LONG_TASK_VISIBLE_TO_ANOTHER_ACCOUNT");
  const alternateHistory = await api(alternateToken, "/api/digital-human/long-history?limit=100", { cache: "no-store" });
  assert.ok(alternateHistory.response.ok && !(Array.isArray(alternateHistory.body.tasks) ? alternateHistory.body.tasks as Json[] : []).some((row) => row.id === taskId), "LONG_HISTORY_VISIBLE_TO_ANOTHER_ACCOUNT");
  const unauthenticatedStatus = await fetch(`${ORIGIN}/api/digital-human/long-status?${new URLSearchParams({ taskId })}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  assert.equal(unauthenticatedStatus.status, 401, "LONG_STATUS_ALLOWS_UNAUTHENTICATED_READ");
  const playback = await videoProbe(String(historyRow.resultUrl || terminal.resultUrl || ""));
  const report = {
    runId, observedAt: new Date().toISOString(), localRuntimeOnly: true, requestId, taskId, state: "completed",
    providerSubmissionCount: existing?0:segments.length, requestReplayCount: 0, totalDurationSeconds: Number(parent.total_duration_seconds), segmentCount: segments.length,
    segments, parent: { state: parent.state, billingState: parent.billing_state, billingExempt: parent.billing_exempt, lockedPriceYuan: Number(parent.locked_price_yuan), chargedYuan: Number(parent.charged_yuan), mergedAssetId: parent.merged_asset_id },
    mergedAsset: mergedAssets[0], historyPresent: true, accountIsolation: { alternateStatus: alternateStatus.response.status, alternateHistoryHidden: true, unauthenticatedStatus: unauthenticatedStatus.status }, playback,
    ...settlement,credentialsPrinted: false, trace,
  };
  await writeFile(evidence, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, taskId, evidence, segmentCount: segments.length,...settlement,chargedYuan:parent.charged_yuan,providerSubmissionCount:report.providerSubmissionCount,requestReplayCount:0,credentialsPrinted:false }, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: clean(error instanceof Error ? error.message : error), replayed: false, credentialsPrinted: false }));
  process.exitCode = 1;
});
