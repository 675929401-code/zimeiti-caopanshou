import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveAppRuntimeDir } from "@/lib/runtime-paths";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";
import { storageManager } from "@/storage/object";
import { DurableQueueLoop } from "@/lib/durable-queue-loop";
import { finalizeImageExactlyOnceDelivery } from "@/lib/image-exactly-once";
import { imageFailureBillingReferenceId } from "@/lib/image-failure-history";
import { isStoryboardOriginal } from "./storyboard-image-archive";
import { STORYBOARD_ARCHIVE_RETENTION_MS, storyboardArchiveObjectKey, usableStoryboardArchive } from "@/lib/storyboard-video-archive-policy";
import { isVideoHistoryExplicitlyHidden } from "@/lib/video-history-policy";
import { channelRejectionTracker, deliveryIssue, deliveryTransition, type DeliveryReport, type DeliveryRow, type DeliveryIssue } from "@/lib/storyboard-delivery-health";

type Kind = DeliveryIssue["kind"];
type FileCheck = { kind: Kind; id: string; key: string; size?: number; type?: string };
type Hook = { repair(id: string): Promise<boolean>; check(file: FileCheck): Promise<boolean> };
const pageSize = 300;
const maxPages = 20;

export async function repairHeldStoryboardImage(id: string, db = getSupabaseAdminClient(), storage = storageManager,
  finalize = finalizeImageExactlyOnceDelivery) {
  const { data, error } = await db.from("image_generation_requests")
    .select("record_id,user_id,client_idempotency_key,client_trace_id,request_snapshot,response")
    .eq("record_id", id).eq("state", "completed").eq("delivery_state", "held")
    .eq("request_snapshot->>surface", "storyboard-workbench")
    .abortSignal(AbortSignal.timeout(8000)).maybeSingle();
  if (error || !data || data.record_id !== id || !data.user_id || !data.client_idempotency_key
    || data.request_snapshot?.surface !== "storyboard-workbench" || !isStoryboardOriginal(data.response, id)) return false;
  const r = data.response;
  const bytes = await storage.readBounded(r.storageKey, r.fileSize, 15_000, "tencent_cos");
  if (bytes.length !== r.fileSize || createHash("sha256").update(bytes).digest("hex") !== r.originalSha256) return false;
  // Reuse the normal finalizer. It rereads the owner, charge or exemption, refund and storage binding.
  const result = await finalize({ recordId: id, userId: data.user_id, storageKey: r.storageKey, storageProvider: r.storageProvider,
    fileName: r.fileName, fileSize: r.fileSize, contentType: r.contentType, source: r.source,
    meta: { modelId: r.selectedModelId, traceId: data.client_trace_id,
      billingReferenceId: imageFailureBillingReferenceId(data.user_id, data.client_idempotency_key),
      quotedPriceYuan: String(data.request_snapshot.quotedPriceYuan), actualCostPriceYuan: String(r.selectedCostPrice) },
  });
  return Boolean(result?.assetId && result.deliveryState === "delivered");
}

const hooks: Hook = {
  repair: id => repairHeldStoryboardImage(id),
  async check(file) {
    const head = file.kind === "video" ? await storageManager.headStoryboardArchiveObjectOnly(file.key)
      : await storageManager.head(file.key, "tencent_cos");
    return Boolean(head && head.size > 0 && (file.kind === "video" ? head.contentType.startsWith("video/")
      : head.size === file.size && head.contentType.split(";")[0].trim() === file.type));
  },
};

async function* rows(kind: Kind, now: number) {
  const db = getSupabaseAdminClient();
  const since = new Date(now - STORYBOARD_ARCHIVE_RETENTION_MS).toISOString();
  let cursor = "";
  for (let page = 0; page < maxPages; page++) {
    const id = kind === "image" ? "record_id" : "id";
    const query = kind === "image"
      ? db.from("image_generation_requests")
        .select("record_id,state,delivery_state,delivery_asset_id,created_at,updated_at,surface:request_snapshot->>surface,schema:response->>schema,rejection:response->>code,release:response->billingRelease->>state,mode:response->>deliveryMode,expired:response->>sourceExpiredAt,hasSource:response->>providerUrl,archive:response->>storyboardArchive,key:response->>storageKey,size:response->>fileSize,mime:response->>contentType")
        .eq("request_snapshot->>surface", "storyboard-workbench").gte("created_at", since)
      : db.from("video_tasks")
        .select("id,model_id,status,billing_state,price_charged,task_label,created_at,completed_at,provider_last_polled_at,provider_poll_failures,provider_status_message,provider_reconciliation_state,submission_error_code,history_hidden_at,source_expired_at,storage_url,video_url,provider_result_url,storyboard_archive_state,storyboard_archive_expires_at,route_endpoint:routing_snapshot->>apiEndpoint,route_protocol:routing_snapshot->>protocolType,route_group:routing_snapshot->apiProtocolConfig->>provider_group_id,channel_group:routing_snapshot->apiProtocolConfig->>channel_group")
        .like("task_label", "分镜工作台%").or(`created_at.gte.${since},completed_at.gte.${since},storyboard_archive_expires_at.gt.${new Date(now).toISOString()},status.in.(pending,queued,processing,generating,finalizing,billing_pending),billing_state.in.(reserved,pending,usage_pending,quote_exceeded,billing_review)`);
    if (cursor) query.gt(id, cursor);
    const { data, error } = await query.order(id).limit(pageSize).abortSignal(AbortSignal.timeout(10_000));
    if (error || !Array.isArray(data)) throw Error("STORYBOARD_DELIVERY_SCAN_FAILED");
    const chunk = data as DeliveryRow[];
    for (const row of chunk) yield row;
    if (chunk.length < pageSize) return;
    cursor = String(chunk.at(-1)?.[id]);
  }
  throw Error("STORYBOARD_DELIVERY_SCAN_LIMIT");
}

export function createStoryboardInspector() {
  let nextFile = 0, nextRepair = 0;
  const unreadable = new Set<string>();
  return async (now = Date.now(), read: (kind: Kind, now: number) => AsyncIterable<DeliveryRow> = rows, actions = hooks) => {
    const report: DeliveryReport = { checkedAt: now, images: 0, videos: 0, checkedFiles: 0, count: 0, issues: [], partial: false, recovered: 0 };
    const files: FileCheck[] = [], held: string[] = [];
    const channels = channelRejectionTracker(now);
    function add(kind: Kind, id: string, reason: DeliveryIssue["reason"]) {
      report.count++;
      if (report.issues.length < 20) report.issues.push({ kind, id, reason });
    }
    for (const kind of ["image", "video"] as const) {
      try {
        for await (const row of read(kind, now)) {
          const id = String(kind === "image" ? row.record_id : row.id);
          if (id === "undefined" || id === "null" || !/^[a-zA-Z0-9_-]{1,128}$/u.test(id)) { report.partial = true; continue; }
          if (kind === "image") report.images++;
          else { report.videos++; channels.observe(row); }
          const reason = deliveryIssue(kind, row, now);
          if (reason === "imageHeld" && row.archive === "original.v1") held.push(id);
          else if (reason) add(kind, id, reason);
          else if (kind === "image" && row.delivery_asset_id && row.archive === "original.v1"
            && String(row.key).startsWith("generated-images/storyboard/")) {
            files.push({ kind, id, key: String(row.key), size: Number(row.size), type: String(row.mime) });
          } else if (kind === "video" && usableStoryboardArchive(row, now) && !isVideoHistoryExplicitlyHidden(row)) {
            files.push({ kind, id, key: storyboardArchiveObjectKey(row.storage_url)! });
          }
        }
        // Never report a streak from a partial page if a newer success might be missing.
        if (kind === "video") for (const id of channels.alerts()) add("video", id, "channelReject");
      } catch { report.partial = true; }
    }
    const batch = <T,>(list: T[], start: number, limit: number) => Array.from({ length: Math.min(limit, list.length) }, (_, i) => list[(i + start) % list.length]);
    const repaired = new Set<string>();
    await Promise.all(batch(held, nextRepair, 3).map(async id => {
      if (await actions.repair(id).catch(() => false)) repaired.add(id);
    }));
    nextRepair = (nextRepair + 3) % (held.length || 1);
    report.recovered = repaired.size;
    for (const id of held) if (!repaired.has(id)) add("image", id, "imageHeld");
    const checking = batch(files, nextFile, 8);
    nextFile = (nextFile + 8) % (files.length || 1);
    await Promise.all(checking.map(async file => {
      if (await actions.check(file).catch(() => false)) unreadable.delete(file.id);
      else unreadable.add(file.id);
    }));
    report.checkedFiles = checking.length;
    const current = new Set(files.map(file => file.id));
    if (!report.partial) for (const id of unreadable) if (!current.has(id)) unreadable.delete(id);
    for (const file of files) if (unreadable.has(file.id)) add(file.kind, file.id, "objectRead");
    return report;
  };
}

function snapshotPath() { return path.join(resolveAppRuntimeDir(), "storyboard-delivery-status.json"); }
export async function readStoryboardDeliveryReport(): Promise<DeliveryReport> {
  const report: DeliveryReport = JSON.parse(await readFile(snapshotPath(), "utf8"));
  if (!Number.isFinite(report.checkedAt) || Date.now() - report.checkedAt > 180_000 || !Array.isArray(report.issues)) throw Error("STORYBOARD_MONITOR_STALE");
  return report;
}

const inspect = createStoryboardInspector();
let previous: DeliveryReport | undefined;
async function tick() {
  const report = await inspect();
  const target = snapshotPath(), tmp = target + "." + randomUUID();
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await writeFile(tmp, JSON.stringify(report), { mode: 0o600 });
    await rename(tmp, target);
  } finally { await unlink(tmp).catch(() => undefined); }
  const change = deliveryTransition(previous, report);
  if (change === "attention") console.warn("[StoryboardDelivery] attention", report);
  if (change === "recovered" || report.recovered) console.info("[StoryboardDelivery] recovered", { count: report.recovered, remaining: report.count });
  previous = report;
}
const runtime = globalThis as typeof globalThis & { __storyboardDeliveryMonitor?: DurableQueueLoop };
function loop() {
  return runtime.__storyboardDeliveryMonitor ??= new DurableQueueLoop({ name: "storyboard-delivery", intervalMs: 60_000,
    runOnce: tick, onError: () => console.warn("[StoryboardDelivery] monitor unavailable") });
}
export function startStoryboardDeliveryMonitor() { return loop().start(); }
export function stopStoryboardDeliveryMonitor(timeout: number) { return loop().stop(timeout); }
export function storyboardDeliveryMonitorStatus() { return loop().snapshot(); }
