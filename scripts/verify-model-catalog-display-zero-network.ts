import assert from "node:assert/strict";
import type { UnifiedModel } from "../src/components/unified-models-tab";
import { catalogIdentity, catalogPrice, catalogRates } from "../src/components/admin/model-catalog-display";

const video: UnifiedModel = {
  id: "fixture", model_type: "video", sort_order: 0, is_active: true,
  model_name: "grok-imagine-video-1.5", name: "grok-imagine-video-1.5 · 渠道 A · G27",
  api_endpoint: "https://token.secure-skill.com/v1/jobs?private=hidden",
  api_protocol_config: { provider_channel: "secure-skill:27" },
  cost_price: 0.495, cost_per_use: 0.545,
};
const id = catalogIdentity(video);
assert.equal(id.display, "Grok Imagine Video 1.5");
assert.equal(id.origin, "https://token.secure-skill.com");
assert.equal(id.groupLabel, "G27");
const privateSite = new URL("https://example.invalid/path");
privateSite.username = "test-fixture";
assert.equal(catalogIdentity({ ...video, api_endpoint: privateSite.href }).origin, "");
assert.equal(catalogIdentity({ ...video, name: "保留 · 高端 · 仅首帧" }).display, "保留 · 高端 · 仅首帧");
const base = catalogRates(video)[0];
assert.equal(base.gap, 0.05);
assert.equal(catalogPrice(base.cost, base.unit), "¥0.495 /次");
assert.equal(catalogPrice(0), "¥0.00");
assert.equal(catalogPrice(null), "—");
assert.equal(catalogRates({ ...video, cost_price: undefined })[0].gap, null);
assert.equal(catalogRates({ ...video, cost_per_use: 0 })[0].gap, -0.495);
const tiers = catalogRates({ ...video, api_protocol_config: {
  billing_unit: "output_second", default_resolution: "720p",
  resolution_cost_prices: { "480p": 0.07, "720p": 0.12 }, resolution_prices: { "720p": 0.17 },
} });
assert.equal(tiers[0].label, "720p");
assert.equal(tiers[0].unit, "秒");
assert.equal(tiers[0].gap, 0.05);
assert.equal(tiers[1].gap, null);
const tokens = catalogRates({ ...video, api_protocol_config: {
  billing_unit: "token", token_cost_prices_per_million: { "720p:reference_video": 28, "720p:no_reference_video": 46 },
  token_sale_prices_per_million: { "720p:no_reference_video": 55.380828, "720p:reference_video": 33.710069 },
} });
assert.equal(tokens[0].label, "720p 无参考视频");
assert.equal(tokens[0].unit, "百万 Token");
assert.equal(tokens[1].gap, 5.710069);
const text: UnifiedModel = { ...video, model_type: "text", token_billing_enabled: true, profit_margin: 20,
  input_cost_per_million: 4, output_cost_per_million: 8, cached_cost_per_million: 6,
  api_protocol_config: { cache_write_cost_per_million: 3 } };
assert.deepEqual(catalogRates(text).map(r => r.sale), [5, 10, 5, 3.75]);
assert.equal(catalogRates({ ...text, profit_margin: undefined })[0].sale, null);
assert.equal(catalogRates({ ...text, token_billing_enabled: false, billing_mode: "credit" })[0].gap, null);
const image = catalogRates({ ...video, model_type: "drawing", api_protocol_config: {
  default_resolution: "2K", resolution_cost_prices: { "1K": 0.05, "2K": 0.15 }, resolution_prices: { "1K": 0.1, "2K": 0.2 },
  reference_image_unit_price: 0.01, reference_image_unit_cost: 0.005,
} });
assert.equal(image[0].label, "2K");
assert.equal(image[2].unit, "张");
console.log("Model catalog display checks passed, no provider calls.");
