import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { completeModelExchangeConnection, exchangeRecord, exchangeRouteGroup, parseModelExchangeRow } from "../src/lib/model-exchange";
import { modelPriceReview } from "../src/lib/model-price-review";
import { videoTaskPercent, videoSnapshotDetail } from "../src/lib/video-task-progress";
import { ProviderAdmissionController, ProviderAdmissionBusyError } from "../src/lib/provider-admission-control";
import { extractVideoTaskProgress, pollVideoTask, submitVideoTask, type VideoModelConfig } from "../src/lib/video-adapter";

import { videoPickerProfile } from "../src/commerce/shared/video-picker-catalog";

async function main() {
  const profiles = ["seedance-2-0-mini-480p-i2v", "seedance-2-0-mini-720p-i2v",
    "seedance-2-0-fast-720p-i2v", "seedance-2-5-720p-i2v"].map(videoPickerProfile);
  // The commerce picker groups resolutions under one product. The order
  // still freezes a specific deployment, protocol, duration and price.
  assert.equal(new Set(profiles).size, 3);
  assert.equal(profiles[0], profiles[1]);
  assert.deepEqual(profiles.map(profile => profile?.name),
    ["Seedance-2.0-Mini", "Seedance-2.0-Mini", "Seedance-2.0-Fast", "Seedance-2.5"]);
  for (const profile of profiles) {
    assert.ok(profile);
    assert.equal(videoPickerProfile(profile.name), profile);
    assert.equal(profile.family, "Seedance");
  }
  assert.equal(videoPickerProfile("dreamina-seedance-2-0-mini"), profiles[0]);
  assert.equal(videoPickerProfile("seedance-2-5-4k-i2v"), undefined);
  const source = { endpoint: "https://relay.invalid", protocol: "newapi_video", provider: "newapi_video",
    config: { provider_group_id: 36, connection_group: "名称", provider_channel: "B1" } };
  const complete = (config: Record<string, unknown>) => completeModelExchangeConnection(parseModelExchangeRow({
    name: "fixture", model_name: "fixture", model_type: "video", credential_source: "video:fixture",
    api_protocol_config: config,
  }), source);
  for (const config of [{ provider_group_id: 37 }, { provider_channel: "B2" }, { provider_group_id: true }]) {
    assert.throws(() => complete(config), /分组/u);
  }
  const inherited = exchangeRecord(complete({ provider_group_id: "36" }).api_protocol_config);
  assert.equal(inherited.provider_group_id, 36);
  assert.equal(inherited.provider_channel, "B1");
  assert.equal(exchangeRouteGroup(inherited), exchangeRouteGroup({ ...inherited, connection_group: "新名称" }));
  const preview = modelPriceReview({ resolutionCosts: { "720p": 0.56, "480p": 0.125, "4k": 4.5 },
    resolutionPrices: { "720P": 0.5, "480p": 0.175 }, referenceCost: 0.045, referenceSale: 0.045 });
  assert.deepEqual(preview.map(x => x.warning), ["售价低于成本", "", "价格待补齐", ""]);
  for (const val of [null, undefined, false, " ", -1, 100, 101, Number.NaN]) assert.equal(videoTaskPercent("processing", val), null);
  for (const val of [0, 1, 2, 78, 99]) assert.equal(videoTaskPercent("processing", videoTaskPercent("processing", val)), val);
  assert.equal(videoTaskPercent("queued", extractVideoTaskProgress({ progress: "1%" })), 1);
  assert.equal(videoTaskPercent("completed", 12), 100);
  assert.equal(videoSnapshotDetail("completed", "正在生成"), "");
  assert.equal(videoSnapshotDetail("failed", "正在生成"), "");
  const original = globalThis.fetch;
  const config = { name: "Fixture", model_name: "test", protocol_type: "newapi_video",
    api_endpoint: "https://fixture.invalid/v1", api_key: "offline", duration_seconds: 8 } as VideoModelConfig;
  let posted = 0;
  try {
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      assert.equal(new URL(req.url).origin, "https://fixture.invalid");
      if (req.method === "POST") { posted++; throw new Error("simulated lost receipt"); }
      return Response.json({ id: "wrong-owner", status: "completed", video_url: "https://fixture.invalid/other.mp4" });
    };
    const polled = await pollVideoTask(config, "current-owner");
    assert.equal(polled.status, "processing");
    assert.equal(polled.error, "VIDEO_TASK_RECEIPT_ID_MISMATCH");
    assert.ok(!polled.videoUrl);
    const result = await submitVideoTask(config, { prompt: "test", duration: 8 });
    assert.equal(result.submissionOutcome, "unknown");
    assert.equal(posted, 1);
  } finally { globalThis.fetch = original; }

  const rootDir = await mkdtemp(path.join(os.tmpdir(), "relay-model-test-"));
  try {
    const controller = new ProviderAdmissionController({ rootDir });
    const claim = (channel: string) => controller.acquire({
      provider: "fixture", channel, model: channel + "-test", ttlMs: 30000,
      globalLimit: 4, providerLimit: 4, channelLimit: 2, modelLimit: 2,
    });
    const attempts = await Promise.allSettled(Array.from({ length: 16 }, (_, i) => claim(i % 2 ? "B1" : "B2")));
    const held = attempts.flatMap(row => row.status === "fulfilled" ? [row.value] : []);
    assert.equal(held.length, 4);
    assert.ok(attempts.every(row => row.status === "fulfilled" || row.reason instanceof ProviderAdmissionBusyError));
    await Promise.all(held.map(lease => lease.release()));
    await (await claim("B1")).release();
    console.log(JSON.stringify({ pass: true, simulatedConcurrent: attempts.length, admitted: held.length, busy: attempts.length-held.length, released: true, providerRequests: 0 }));
  } finally { await rm(rootDir, { recursive: true, force: true }); }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
