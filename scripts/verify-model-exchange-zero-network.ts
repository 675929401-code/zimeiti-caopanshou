import assert from "node:assert/strict";
import { compactModelSheetRows, readCompactModelWorkbook } from "../src/lib/model-compact-sheet";
import { modelSheetRow } from "../src/lib/model-exchange-sheet";
import {
  completeModelExchangeConnection, MODEL_EXCHANGE_SCHEMA, parseModelExchangeRow,
  readModelExchangeManifest, portableExchangeRow,
} from "../src/lib/model-exchange";
import { inspectTextModelPricing, marginFromCostMarkup } from "../src/lib/text-model-pricing";
import { resolveImageResolutionPrice } from "../src/lib/image-resolution-pricing";
import { resolveVideoCharge } from "../src/lib/video-model-capabilities";

const relay = "https://token.secure-skill.com/v1";
const source = { endpoint: relay, provider: "secure_skill", protocol: "openai_chat",
  config: { auth_scheme: "bearer", connection_group: "test-channel" } };
const text = { model_type: "text", name: "示例文字", model_name: "vendor-test-model",
  credential_source: "text:fixture-alpha", channel_preset: "secure_skill",
  input_cost_per_million: 1, cached_cost_per_million: 0, output_cost_per_million: 3,
  cost_markup_percent: 25, max_context_tokens: 64000 };
assert.equal(readModelExchangeManifest({ schema: MODEL_EXCHANGE_SCHEMA, models: [text] }).length, 1);
const normalized = completeModelExchangeConnection(parseModelExchangeRow(text), source);
assert.equal(normalized.api_endpoint, relay);
assert.equal(normalized.protocol_type, "openai_chat");
assert.equal(normalized.profit_margin, marginFromCostMarkup(25));
const textPrice = inspectTextModelPricing({ ...normalized, token_billing_enabled: true });
assert(textPrice.priceReady);
assert.equal(textPrice.pricing.inputCostPerMillion, 1);
assert.equal(textPrice.pricing.cachedCostPerMillion, 0);
assert.equal(textPrice.pricing.profitMargin, 20);

assert.throws(() => parseModelExchangeRow({ ...text, api_key: "example-fixture" }), /明文/u);
assert.throws(() => parseModelExchangeRow({ ...text, name: "Bearer ZZZZZZZZZZZZZZZZ" }), /明文/u);
assert.throws(() => parseModelExchangeRow({ ...text, api_protocol_config: { submit_path: "//example.invalid/api" } }), /配置/u);
assert.throws(() => parseModelExchangeRow({ ...text, credential_source: "video:fixture-alpha" }), /凭据/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text, api_endpoint: "https://example.invalid/v1" }), source), /站点/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text, expected_origin: "https://example.invalid" }), source), /其他站点/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text, api_endpoint: relay + "/systems/v2" }), source), /基础路径/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text, api_endpoint: relay + "/responses" }), source), /Responses/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text,
  api_protocol_config: { connection_group: "other-group" } }), source), /分组/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text,
  api_protocol_config: { auth_scheme: "x-api-key" } }), source), /鉴权/u);

const image = { model_type: "drawing", name: "示例图片", model_name: "vendor-image-test", credential_source: "drawing:img-fixture",
  cost_price: 0.2, cost_per_use: 0.3,
  api_protocol_config: { protocol: "images_generations", resolution_prices: { "2K": 0.48 }, resolution_cost_prices: { "2K": 0.33 } } };
const imageDraft = completeModelExchangeConnection(parseModelExchangeRow(image), { ...source, protocol: "images_generations" });
const imageRuntime = { ...imageDraft, selling_price: imageDraft.cost_per_use };
assert.equal(resolveImageResolutionPrice(imageRuntime, "2K", "selling"), 0.48);
assert.equal(resolveImageResolutionPrice(imageRuntime, "2K", "cost"), 0.33);
const video = { model_type: "video", name: "示例视频", model_name: "vendor-video-test", credential_source: "video:video-fixture",
  cost_price: 0.2, cost_per_use: 0.4,
  api_protocol_config: { billing_unit: "output_second", resolution_options: ["720p"], resolution_prices: { "720p": 0.48 }, resolution_cost_prices: { "720p": 0.33 } } };
const videoDraft = completeModelExchangeConnection(parseModelExchangeRow(video),
  { ...source, provider: "secure_skill_video", protocol: "secure_skill_video" });
const videoCharge = resolveVideoCharge({ ...videoDraft, price_per_use: videoDraft.cost_per_use,
  api_protocol_config: videoDraft.api_protocol_config as Record<string, unknown> }, "720p", 5);
assert.equal(videoCharge.publicPrice, 2.4);
assert.equal(videoCharge.costPrice, 1.65);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...text, protocol_type: "anthropic_messages" }), source), /协议必须/u);
const videoSource = { ...source, provider: "secure_skill_video", protocol: "secure_skill_video" };
const videoTokenTiers = {
  "720p:no_reference_video": 10,
  "720p:reference_video": 8,
};
const tokenConfiguration = {
  billing_unit: "token",
  token_cost_prices_per_million: videoTokenTiers,
  token_sale_prices_per_million: { "720p:no_reference_video": 12, "720p:reference_video": 9 },
};
assert.doesNotThrow(() => completeModelExchangeConnection(parseModelExchangeRow({ ...video, api_protocol_config: tokenConfiguration }), videoSource));
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...video,
  api_protocol_config: { ...tokenConfiguration, token_cost_prices_per_million: {} } }), videoSource), /Token 成本和售价/u);
assert.throws(() => completeModelExchangeConnection(parseModelExchangeRow({ ...video,
  api_protocol_config: { billing_unit: "input_output_second" } }), videoSource), /只支持|仅支持/u);
const portable = portableExchangeRow("text", {
  ...normalized, id: "config-id", api_key_configured: true, api_key: "do-not-export",
  api_protocol_config: { protocol: "openai_chat", authorization: "do-not-export" },
});
assert.equal(portable?.credential_source, "text:config-id");
assert.doesNotMatch(JSON.stringify(portable), /do-not-export|authorization|api_key/u);
// The compact template must preserve non-ASCII SKUs and H3 spaces on the verified host only.
const relayE = "https://pro.nat6.net";
for (const [sku, protocol, group, unit, resolution] of [
  ["seedance2.5-flash-720p-按秒", "newapi_video", "jimeng", "output_second", "720p"],
  ["MiniMax-H3 2K", "suanlicheng_video", "default", "per_use", "2K"],
] as const) {
  const row = { model_type: "video", name: sku, model_name: sku, api_endpoint: relayE,
    credential_source: "video:fixture-e", cost_price: 0.2, cost_per_use: 0.25,
    api_protocol_config: { billing_unit: unit } };
  const binding = { endpoint: relayE, protocol, provider: protocol, config: { connection_group: group } };
  const parsed = parseModelExchangeRow(row);
  const output = completeModelExchangeConnection(parsed, binding);
  const config = output.api_protocol_config as Record<string, unknown>;
  assert.equal(config.default_resolution, resolution);
  assert.equal(config.billing_unit, unit);
  assert.equal(output.model_name, sku);
  assert.throws(() => parseModelExchangeRow({ ...row, api_endpoint: "https://other.invalid" }));
  assert.throws(() => completeModelExchangeConnection(parsed, { ...binding, config: { connection_group: "wrong" } }));
}
// Unknown group labels may only archive the same already-configured deployment.
for (const kind of ["text", "drawing", "video"] as const) {
  const protocol = { text: "openai_chat", drawing: "images_generations", video: "newapi_video" }[kind];
  const row = { id: "round-trip", model_type: kind, name: "示例", model_name: "round-trip-sku",
    api_endpoint: relay, api_key_configured: true, protocol_type: protocol, api_protocol_config: { protocol } };
  const sheets = compactModelSheetRows([modelSheetRow(kind, row)]);
  const sheet = sheets.find(item => item.rows.length > 1)!;
  const read = () => readCompactModelWorkbook(sheets, [row]);
  const [headers, cells] = sheet.rows;
  assert.equal(cells[headers.indexOf("站点分组")], "分组待核对");
  assert.equal(read().archived, 1);
  assert.equal(read().pending.length, 0);
  for (const [label, badValue] of [["上游模型标识", "new-sku"], ["地址", "https://n.lconai.com"],
    ["秘钥", ""], ["秘钥", kind + ":wrong"], ["API 协议", "unexpected"], ["提交路径", "/wrong"], ["站点分组", "another-group"]]) {
    const col = headers.indexOf(label);
    assert.ok(col >= 0);
    const original = cells[col];
    cells[col] = badValue;
    const blocked = read();
    assert.equal(blocked.archived, 0, kind + " " + label);
    assert.equal(blocked.pending.length, 1, kind + " " + label);
    cells[col] = original;
  }
  for (const visibility of [{ is_active: false }, { is_hidden: true }]) {
    const disabled = { ...row, ...visibility, api_protocol_config: { protocol, connection_group: "test-channel" } };
    const archived = compactModelSheetRows([modelSheetRow(kind, disabled)]);
    const [titles, data] = archived.find(item => item.rows.length > 1)!.rows;
    assert.match(String(data[titles.indexOf("协议说明")]), /仅查阅/u);
    assert.equal(readCompactModelWorkbook(archived, [disabled]).archived, 1);
    data[titles.indexOf("上游模型标识")] = "new-sku";
    const denied = readCompactModelWorkbook(archived, [disabled]);
    assert.equal(denied.archived, 0);
    assert.equal(denied.pending.length, 1);
    assert.equal(denied.manifest.models.length, 0);
  }
}
console.log(JSON.stringify({ passed: true, protocol: ["text", "drawing", "video"], pricing: ["token", "resolution", "output_second"],
  protectedCredentialReference: true, networkCalls: 0, databaseWrites: 0 }));
