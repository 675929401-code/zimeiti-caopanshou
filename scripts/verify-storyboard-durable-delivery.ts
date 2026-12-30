import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { runImageExactlyOnce, MemoryImageExactlyOnceStore, ImageRequestRejectedError, getImageRequestRejection } from "../src/lib/image-exactly-once";
import { storeStoryboardOriginal, isStoryboardOriginal } from "../src/lib/server/storyboard-image-archive";
import { resolveStoryboardChainOwnedOriginal } from "../src/lib/server/storyboard-chain-reference";
import { createStoryboardInspector, repairHeldStoryboardImage } from "../src/lib/server/storyboard-delivery-monitor";
import { deliveryTransition, deliveryIssue, type DeliveryRow } from "../src/lib/storyboard-delivery-health";
import { imageFailureBillingReferenceId } from "../src/lib/image-failure-history";

async function main() {
  globalThis.fetch = async () => { throw Error("UNEXPECTED_NETWORK"); };
  const image = await sharp({ create: { width: 16, height: 9, channels: 3, background: "#f0eeeb" } }).png().toBuffer();
  const prepared = { buffer: image, dimensions: { width: 16, height: 9 } };
  const model = { selectedModelId: "mock-1", selectedCostPrice: 0.2, source: "image-generation" };
  let uploads = 0, submissions = 0, reservations = 0;
  const storage: NonNullable<Parameters<typeof storeStoryboardOriginal>[4]> = {
    async upload(bytes, name, contentType, options) {
      if (++uploads === 1) throw Error("mock timeout");
      assert.deepEqual(bytes, image);
      assert.equal(options?.userId, undefined);
      assert.equal(options?.publicRead, false);
      assert.equal(options?.strictProvider, true);
      return { key: options?.prefix + "2026/12/20/" + name, size: bytes.length, contentType, provider: "tencent_cos", category: "image", url: "", isPublic: false };
    },
    async head() { return { size: image.length, contentType: "image/png", lastModified: new Date() }; },
  };
  const store = new MemoryImageExactlyOnceStore();
  const save = store.save.bind(store);
  store.save = async record => { await save(record); throw Error("commit ACK lost"); };
  const provider = { ...model, schema: "image_provider_result.v1", mode: "local", provider: "mock", apiEndpoint: "https://fixture.invalid" };
  const options = {
    store, userId: "owner-1", clientIdempotencyKey: "story_fixture_key_1", clientTraceId: "story_fixture_trace_1",
    payloadFingerprint: "a".repeat(64), requestSnapshot: { surface: "storyboard-workbench", quotedPriceYuan: 0.3 },
    billingReferenceId: "image:fixture", beforeSubmitOnce: async () => { reservations++; },
    submitOnce: async () => { submissions++; return { ...provider, kind: "inline", inlineDataUrl: "data:image/png;base64,"+image.toString("base64") }; },
    prepareEphemeralResult: async (_: unknown, id: string) => ({ storedResponse: await storeStoryboardOriginal(id, model, prepared, "image/png", storage) }),
  };
  const result = await runImageExactlyOnce(options);
  const id = result.record.recordId, receipt = result.response;
  assert.ok(isStoryboardOriginal(receipt, id));
  assert.equal(isStoryboardOriginal(receipt, "b".repeat(64)), false);
  assert.equal(isStoryboardOriginal({ ...receipt, storageKey: "../other" }, id), false);
  assert.doesNotMatch(JSON.stringify(result.record), /data:image|fixture.invalid|inlineDataUrl|base64/);
  assert.equal((await runImageExactlyOnce(options)).replayed, true);
  assert.deepEqual([reservations, submissions, uploads], [1, 1, 2]);
  const linkOptions = { ...options, store: new MemoryImageExactlyOnceStore(), clientIdempotencyKey: "story_fixture_key_2",
    submitOnce: async () => { submissions++; return { ...provider, kind: "url", rawUrl: "https://fixture.invalid/temporary" }; },
    persistProviderResult: async (_: unknown, ctx: { recordId: string }) => storeStoryboardOriginal(ctx.recordId, model, prepared, "image/png", storage),
  };
  const link = await runImageExactlyOnce(linkOptions);
  assert.ok(isStoryboardOriginal(link.response, link.record.recordId));
  assert.doesNotMatch(JSON.stringify(link.record), /fixture.invalid/);
  assert.equal((await runImageExactlyOnce(linkOptions)).replayed, true);
  assert.deepEqual([reservations, submissions, uploads], [2, 2, 3]);
  const rejection = { ...options, store: new MemoryImageExactlyOnceStore(), clientIdempotencyKey: "story_fixture_key_3",
    rejectionBilling: { referenceId: "image:fixture", amount: 0.3 },
    prepareEphemeralResult: async (): Promise<never> => { throw new ImageRequestRejectedError({ source: "platform", code: "STORYBOARD_IMAGE_NOT_SAVED" }); } };
  await assert.rejects(runImageExactlyOnce(rejection), /未能保存/);
  await assert.rejects(runImageExactlyOnce(rejection), /未能保存/);
  const failed = await rejection.store.get(rejection);
  assert.equal(getImageRequestRejection(failed!)?.code, "STORYBOARD_IMAGE_NOT_SAVED");
  assert.equal((failed?.response?.billingRelease as {state:string})?.state, "pending");
  assert.equal(submissions, 3);
  const card = { id: "c", order: 1, imagePrompt: "fixture", imageAssetId: "owned", imageStorageKey: receipt.storageKey, imageRecordId: id };
  const resolve = (buffer: Buffer, assetId = "owned") => resolveStoryboardChainOwnedOriginal({ owner: "owner-1", projectId: "fixture-project", card, recordId: id, receipt },
    { readOwned: async () => ({ buffer, assetId, storageKey: receipt.storageKey, url: "https://fixture.invalid/owned" }) });
  assert.equal(await resolve(image), "https://fixture.invalid/owned");
  await assert.rejects(resolve(image, "other"));
  await assert.rejects(resolve(Buffer.from("changed")));
  const row = { record_id: id, user_id: options.userId, client_idempotency_key: options.clientIdempotencyKey,
    client_trace_id: options.clientTraceId, response: receipt, request_snapshot: options.requestSnapshot };
  const q = { from: () => q, select: () => q, eq: () => q, abortSignal: () => q, maybeSingle: async () => ({ data: row }) };
  type Repair = Parameters<typeof repairHeldStoryboardImage>;
  let finals = 0;
  const repair = (buffer: Buffer) => repairHeldStoryboardImage(id, q as unknown as Repair[1],
    { readBounded: async () => buffer } as unknown as Repair[2], async input => {
      assert.equal(input.meta.billingReferenceId, imageFailureBillingReferenceId(options.userId, options.clientIdempotencyKey));
      assert.equal(input.userId, options.userId); assert.equal(input.storageKey, receipt.storageKey); finals++;
      return { deliveryState: "delivered", assetId: "owned" };
    });
  assert.equal(await repair(Buffer.from("wrong")), false);
  assert.equal(await repair(image), true); assert.equal(finals, 1);
  const now = Date.now(), earlier = new Date(now - 610000).toISOString();
  const video = { task_label: "分镜工作台 · 1", id: "video1", status: "completed", created_at: earlier, completed_at: earlier, billing_state: "settled" };
  const available = { ...video, source_expired_at: earlier, storage_url: "object://tencent_cos/videos/scoped/storyboard-delivery/file.mp4" };
  const pending = { record_id: id, surface: "storyboard-workbench", archive: "original.v1", created_at: earlier, state: "completed", delivery_state: "held" };
  assert.equal(deliveryIssue("video", video, now), "videoMissing");
  assert.equal(deliveryIssue("video", { ...video, status: "processing" }, now), "videoPolling");
  assert.equal(deliveryIssue("video", { ...video, video_url: "temporary", storyboard_archive_state: "retry" }, now), "videoSave");
  assert.equal(deliveryIssue("video", available, now), null);
  assert.equal(deliveryIssue("video", { ...video, history_hidden_at: earlier }, now), null);
  assert.equal(deliveryIssue("video", { ...video, storyboard_archive_expires_at: earlier }, now), null);
  assert.equal(deliveryIssue("image", { ...pending, release: "pending" }, now), "settlement");
  assert.equal(deliveryIssue("image", { ...pending, state: "failed_unknown", schema: "image_request_rejection.v1", release: "confirmed" }, now), null);
  const inspect = createStoryboardInspector();
  const open = { ...video, status: "pending", created_at: new Date(now - 8 * 86400000).toISOString() };
  assert.equal(deliveryIssue("video", { ...open, provider_poll_failures: 52171, provider_status_message: "原任务状态查询权限异常" }, now), "videoAuth");
  assert.equal(deliveryIssue("video", { ...open, submission_error_code: "VIDEO_SUBMIT_OUTCOME_UNKNOWN" }, now), "videoUnknown");
  assert.equal(deliveryIssue("video", { ...open, status: "finalizing", billing_state: "quote_exceeded" }, now), "settlement");
  const channelFailure = { ...video, status: "failed", billing_state: "not_charged", model_id: "id1",
    route_endpoint: "https://example.invalid/private", route_group: "14", route_protocol: "jobs",
    submission_error_code: "CHANNEL_QUOTA_UNAVAILABLE" };
  const run = (extra: DeliveryRow[], incomplete = false) => inspect(now, async function* (kind) {
    if (kind !== "video") return;
    for (const n of [2, 1, 3]) yield { ...channelFailure, id: "fail" + n, created_at: new Date(now - (5 - n) * 60000).toISOString() };
    yield* extra;
    if (incomplete) throw Error("missing page");
  }, { repair: async () => false, check: async () => true });
  const recent = { ...channelFailure, id: "recent", created_at: new Date(now - 1000).toISOString(), submission_error_code: "VIDEO_CONTENT_REJECTED" };
  const grouped = await run([{ ...recent, route_group: "13" }, { ...recent, id: "b", route_endpoint: "https://other.invalid" },
    { ...recent, id: "c", model_id: "id2" }, { ...recent, id: "d", status: "cancelled" }, { ...recent, id: "e", task_label: "其他" }]);
  assert.deepEqual(grouped.issues, [{ kind: "video", id: "fail3", reason: "channelReject" }]);
  assert.doesNotMatch(JSON.stringify(grouped), /example|private|route_endpoint/);
  assert.equal((await run([recent])).count, 0);
  assert.equal((await run([{ ...available, ...recent, status: "completed", billing_state: "settled" }])).count, 0);
  const partial = await run([], true);
  assert.equal(partial.partial, true); assert.equal(partial.count, 0);
  async function* source(kind: "image" | "video"): AsyncIterable<DeliveryRow> { yield kind === "image" ? pending : available; }
  const ok = { repair: async () => true, check: async () => true };
  const failedRead = { repair: async () => false, check: async () => false };
  const alert = await inspect(now, source, failedRead);
  assert.equal(alert.count, 2);
  assert.doesNotMatch(JSON.stringify(alert), /object:|temporary|user_id|providerUrl/);
  assert.equal(deliveryTransition(undefined, alert), "attention");
  assert.equal(deliveryTransition(alert, await inspect(now, source, failedRead)), null);
  const fixed = await inspect(now, source, ok);
  assert.equal(fixed.recovered, 1); assert.equal(fixed.count, 0);
  assert.equal(deliveryTransition(alert, fixed), "recovered");
  const down = await inspect(now, async function* () { throw Error("database down"); }, ok);
  assert.equal(down.partial, true); assert.equal(deliveryTransition(alert, down), "attention");
  assert.equal(receipt.originalSha256, createHash("sha256").update(image).digest("hex"));
  console.log("PASS storyboard durable delivery, both provider formats, lost ACK, replay, reservation, original ownership, recovery and monitoring");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
