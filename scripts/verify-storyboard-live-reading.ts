import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attachTranscriptFollow } from "../src/components/chat/transcript-follow";
import { frameCaptions, fitFrameCaptions, locateFrameBands } from "../src/lib/storyboard-frame-layout";
import { storyboardNativeLabels, storyboardNativeSize } from "../src/lib/storyboard-native-resolution";
import { validateImageOutputContract, configuredImageDeliveryPixelSizeFor } from "../src/lib/image-output-contract";
import { storyboardImageClosure, DatabaseImageExactlyOnceStore, type ImageExactlyOnceRecord } from "../src/lib/image-exactly-once";

const model = { provider: "openai_compat", model_name: "gpt-image-2.6-sunburst", api_protocol_config: {
  provider_contract: "secure_skill_gpt_image_2_5_sync.v2", protocol: "images_generations", provider_channel: "secure-skill:44",
} };
assert.equal(storyboardNativeSize(model, "2K", "16:9"), "2560x1440");
assert.equal(storyboardNativeSize(model, "4K", "16:9"), "3840x2160");
assert.equal(storyboardNativeSize(model, "4K", "9:16"), undefined);
assert.equal(storyboardNativeSize({ ...model, model_name: "other" }, "4K", "16:9"), undefined);
assert.equal(storyboardNativeSize({ ...model, api_protocol_config: { ...model.api_protocol_config, provider_channel: "other" } }, "4K", "16:9"), undefined);
const hv = { width: 3840, height: 2160, aspectRatio: "16:9", resolution: "4K" as const, minimumDimensionScale: 1 };
const native = { ...hv, expectedPixelSize: storyboardNativeSize(model, "4K", "16:9") };
assert.equal(validateImageOutputContract(native), null);
assert.equal(validateImageOutputContract({ ...native, width: 3839 })?.code, "IMAGE_OUTPUT_RESOLUTION_MISMATCH");
assert.equal(validateImageOutputContract({ ...native, width: 1920, height: 1080 })?.code, "IMAGE_OUTPUT_RESOLUTION_MISMATCH");
assert.equal(validateImageOutputContract({ ...hv, expectedPixelSize: "4096x2304" })?.code, "IMAGE_OUTPUT_RESOLUTION_MISMATCH");
assert.equal(configuredImageDeliveryPixelSizeFor({}, "4K", "16:9"), "4096x2304");

const g76 = { provider: model.provider, model_name: "gpt-image-2.5-sunburst", api_protocol_config: {
  provider_contract: model.api_protocol_config.provider_contract, protocol: "images_generations",
  provider_group_id: "76", submit_path: "/v1/images/generations",
} };
assert.deepEqual(storyboardNativeLabels(g76), ["4K 16:9 3840×2160"]);
const target = storyboardNativeSize(g76, "4K", "16:9");
for (const provider_channel of ["secure-skill:44", "secure-skill:76", undefined]) {
  const current = { ...model, api_protocol_config: { ...g76.api_protocol_config, provider_channel } };
  assert.equal(storyboardNativeSize(current, "4K", "16:9"), "3840x2160");
  assert.equal(storyboardNativeSize(current, "2K", "16:9"), "2560x1440");
}
assert.equal(storyboardNativeSize({ ...model, api_protocol_config: { ...model.api_protocol_config, provider_group_id: "99" } }, "4K", "16:9"), undefined);
assert.equal(target, "3840x2160");
assert.equal(validateImageOutputContract({ ...hv, expectedPixelSize: target }), null);
assert.equal(validateImageOutputContract({ ...hv, expectedPixelSize: target, width: 3839 })?.code, "IMAGE_OUTPUT_RESOLUTION_MISMATCH");
assert.equal(storyboardNativeSize(g76, "4K", "9:16"), undefined);
assert.equal(storyboardNativeSize(g76, "4K", "1:1"), undefined);
assert.equal(storyboardNativeSize({ ...g76, model_name: "gpt-image-2.5-flare" }, "4K", "16:9"), undefined);
for (const overrides of [
  { provider_group_id: "44" }, { provider_group_id: undefined }, { provider_channel: "secure-skill:44" },
  { output_pixel_size_by_resolution: { "4K": "4096x2304" } }, { submit_path: "/different" },
  { protocol: "images_edits" }, { provider_contract: "unknown" },
]) assert.equal(storyboardNativeSize({ ...g76, api_protocol_config: { ...g76.api_protocol_config, ...overrides } }, "4K", "16:9"), undefined);
assert.equal(storyboardNativeSize({ ...g76, api_protocol_config: { ...g76.api_protocol_config, provider_group_id: 76 } }, "4K", "16:9"), target);

const lines = ["A dog tugs on a rope as its owner braces.", "Its ears spring up.", "The rope goes slack.", "It lands in a heap."];
const source = "16:9 2×2\n" + lines.map((line, i) => '英文栏实印文字：“Frame ' + (i + 1) + ': ' + line + '”').join("\n");
assert.equal(frameCaptions(source.replace("Frame 3", "Frame 1")), null);
assert.equal(frameCaptions(source.replace("16:9", "9:16")), null);
const captions = frameCaptions(source)!;
const measure = (line: string, size: number) => line.length * size * 0.52;
assert.equal(fitFrameCaptions(captions, 2560, measure)?.rows, 1);
const long = captions.map(line => line + " Its front paws skid across the mat while its owner pulls the rope back.");
const two = fitFrameCaptions(long, 2560, measure);
assert.equal(two?.rows, 2);
assert.deepEqual(two?.result.map(pair => pair.join(" ")), long);
assert.equal(fitFrameCaptions(["Z".repeat(300), ...captions.slice(1)], 2560, measure), null);
const pixels = new Uint8ClampedArray(1024 * 576 * 4).fill(132);
assert.equal(locateFrameBands(pixels, 1024, 576), null);
for (let y = 0; y < 576; y++) {
  if (y >= 260 && y < 288 || y >= 549) pixels.fill(255, y * 4096, (y + 1) * 4096);
  pixels.fill(10, y * 4096 + 2044, y * 4096 + 2052);
}
assert.ok(locateFrameBands(pixels, 1024, 576));
// A line of dense caption type is considerably more than two pixels
// high. It must not split a single white rail into two false strips.
for (const start of [260, 549]) {
  for (let y = start + 7; y < start + 21; y++) {
    for (let x = 55; x < 970; x += 8) pixels.fill(20, (y * 1024 + x) * 4, (y * 1024 + x + 5) * 4);
  }
}
const dense = locateFrameBands(pixels, 1024, 576);
assert.deepEqual(dense?.mid, [260 / 576, 0.5]);
assert.deepEqual(dense?.bottom, [549 / 576, 1]);
const withoutSeam = pixels.slice();
for (let y = 0; y < 576; y++) withoutSeam.fill(130, y * 4096 + 2000, y * 4096 + 2100);
assert.equal(locateFrameBands(withoutSeam, 1024, 576), null);
const ruledFooter = new Uint8ClampedArray(1024 * 576 * 4).fill(132);
for (let y = 0; y < 576; y++) {
  if (y < 8 || (y >= 234 && y < 269) || y >= 499) ruledFooter.fill(255, y * 4096, (y + 1) * 4096);
  ruledFooter.fill(255, y * 4096 + 2036, y * 4096 + 2060);
  if (y > 530) ruledFooter.fill(20, y * 4096 + 988, y * 4096 + 992);
}
ruledFooter.fill(20, 529 * 4096, 531 * 4096);
const ruled = locateFrameBands(ruledFooter, 1024, 576);
assert.deepEqual(ruled?.bottom, [499 / 576, 1]);
assert.equal(ruled?.topPad, 8 / 576);
ruledFooter.fill(125, 550 * 4096, 569 * 4096);
assert.equal(locateFrameBands(ruledFooter, 1024, 576), null);
assert.equal(locateFrameBands(pixels.fill(255), 1024, 576), null);

const base: ImageExactlyOnceRecord = {
  schemaVersion: "image_exactly_once.v1", recordId: "fixture-image", payloadFingerprint: "fixture",
  clientIdempotencyKey: "fixture-key", clientTraceId: "fixture-trace", createdAt: "2026-01-01", updatedAt: "2026-01-01",
  requestSnapshot: { surface: "storyboard-workbench" }, state: "intent", userHash: "unrelated", deliveryState: "held",
};
assert.equal(storyboardImageClosure(base, true)?.code, "STORYBOARD_IMAGE_STOPPED");
for (const patch of [{ providerDispatchReceipt: {} }, { providerSubmissionReceipt: {} }, { state: "completed" }, { state: "failed_unknown" }, { response: {} }, { deliveryAssetId: "asset" }, { requestSnapshot: { surface: "other" } }]) {
  assert.equal(storyboardImageClosure({ ...base, ...patch } as ImageExactlyOnceRecord, true), null);
}
const repo = readFileSync("src/lib/image-exactly-once.ts", "utf8");
assert.match(repo, /if \(stop\) close\.is\("provider_dispatch_receipt", null\)\.is\("provider_submission_receipt", null\)/u);

let change = () => {}, refresh = () => {};
let frame: (() => void) | undefined;
const step = () => { const callback = frame; frame = undefined; callback?.(); };
let active: NodeStub | null = null;
class NodeStub {
  scrollTop = 0;
  scrollHeight = 350;
  clientHeight = 240;
  firstElementChild = {};
  classList = { contains: () => true };
  listeners = new Map<string, (e: unknown) => void>();
  addEventListener(type: string, cb: (e: unknown) => void) { this.listeners.set(type, cb); }
  removeEventListener(type: string) { this.listeners.delete(type); }
  querySelector() { return active; }
  closest() { return this === outer ? null : this; }
  contains() { return true; }
}
const outer = new NodeStub();
const first = active = new NodeStub();
Object.assign(globalThis, {
  Element: NodeStub, HTMLElement: NodeStub,
  requestAnimationFrame: (cb: () => void) => { assert.equal(frame, undefined); frame = cb; return 1; },
  cancelAnimationFrame: () => { frame = undefined; },
  ResizeObserver: class { constructor(cb: (entries: never[]) => void) { refresh = () => cb([]); } observe() {} disconnect() {} },
  MutationObserver: class { constructor(cb: () => void) { change = cb; } observe() {} disconnect() {} },
});
let shown = false;
const follow = attachTranscriptFollow(outer as unknown as HTMLElement, visible => { shown = visible; });
const scroll = (target: NodeStub) => outer.listeners.get("scroll")!({ target });
step();
assert.equal(outer.scrollTop, 110);
assert.equal(first.scrollTop, 110);
first.scrollHeight = 720; change(); change(); step();
assert.equal(first.scrollTop, 480);
outer.scrollHeight = 950; scroll(outer); refresh(); step();
assert.equal(outer.scrollTop, 710);
outer.listeners.get("wheel")!({ target: first, deltaY: -50 });
first.scrollTop = 70; scroll(first); first.scrollHeight = 1020; change(); step();
assert.ok(shown); assert.equal(first.scrollTop, 70);
outer.scrollTop = 10; scroll(outer);
active = new NodeStub();
outer.scrollHeight = 2020; refresh(); change(); step();
assert.equal(outer.scrollTop, 10); assert.equal(first.scrollTop, 70);
follow.resume(); step();
assert.equal(outer.scrollTop, 1780); assert.equal(active.scrollTop, 110);
assert.equal(first.scrollTop, 70); assert.equal(shown, false);
outer.scrollTop = 1200; scroll(outer); assert.equal(shown, true);
outer.scrollTop = 1780; scroll(outer); step(); assert.equal(shown, false);
change(); follow.disconnect(); assert.equal(frame, undefined); assert.equal(outer.listeners.size, 0);
void new DatabaseImageExactlyOnceStore().closeStoryboardAttempt(base, "different-owner", true).then(answer => {
  assert.equal(answer, null);
  console.log("PASS: scroll, review and jump, caption layout, native sizes, frozen bounds, dispatch race and owner isolation");
});
