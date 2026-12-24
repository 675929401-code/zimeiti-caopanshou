import assert from "node:assert/strict";
import { catalogDelta, parseRelayModelIds } from "../src/lib/relay-catalog";
import { modelSheetRow, orderedSheetRows } from "../src/lib/model-exchange-sheet";
import { intakeWorkbookRows, readModelIntake } from "../src/lib/model-intake-sheet";

assert.deepEqual(parseRelayModelIds({ data: [{ id: "fixture" }, { id: "fixture" }] }), ["fixture"]);
assert.throws(() => parseRelayModelIds({ data: [] }));
assert.throws(() => parseRelayModelIds({ data: [{ id: "fixture" }], has_more: true }));
const relay = "https://pro.nat6.net";
const sku = { data: [{ id: "seedance2.5-flash-720p-按秒" }, { id: "MiniMax-H3 2K" }] };
assert.deepEqual(parseRelayModelIds(sku, relay), ["MiniMax-H3 2K", "seedance2.5-flash-720p-按秒"]);
assert.throws(() => parseRelayModelIds(sku));
assert.throws(() => parseRelayModelIds(sku, relay + ".invalid"));
for (const id of ["seedance2.5-flash-1080p-按秒", "MiniMax-H3  2K", "sk-fixture", "id\nextra", "bad id"]) {
  assert.throws(() => parseRelayModelIds({data:[{id}]}, relay));
}
assert.throws(() => parseRelayModelIds({...sku, success:false}, relay));
assert.throws(() => parseRelayModelIds({...sku, error:{code: "FAILED"}}, relay));
const networkOrder = [
  ["text","pro.nat6.net"], ["text","token.secure-skill.com"], ["video","toapis.com"],
  ["drawing","n.lconai.com"], ["video","token.secure-skill.com"], ["drawing","gaorui.cc"],
  ["drawing","token.secure-skill.com"], ["text","example.invalid"],
] as const;
const ordered = orderedSheetRows(networkOrder.map(([kind,host])=>modelSheetRow(kind,{api_endpoint:"https://"+host+"/v1"})));
assert.deepEqual(ordered.map(row=>[row[3],row[5]]),[
  ["A","视频"],["A","生成／绘图"],["A","对话"],["B","生成／绘图"],["C","生成／绘图"],
  ["D","视频"],["E","对话"],["","对话"],
]);
assert.deepEqual(catalogDelta("sample", ["known", "pending-review"], ["known", "new", "uncatalogued"], ["known", "gone", "uncatalogued"]), [
  {kind:"appeared",model:"new",scope:"sample"},
  {kind:"candidate",model:"uncatalogued",scope:"sample"},
  {kind:"group_review",model:"pending-review",scope:"sample"},
  {kind:"missing",model:"gone",scope:"sample"},
]);
const src = modelSheetRow("video", {
  id: "item", name: "示例视频模型", model_name: "demo-720", api_key_configured: true,
  api_endpoint: "https://relay.example/v1", protocol_type: "secure_skill_flow_jobs", cost_price: 0.1, price_per_use: 0.2,
  api_protocol_config: {billing_unit: "output_second", resolution_cost_prices: {"720p": 0.18, "1080p": 0.21},
    resolution_prices: {"720p": 0.23, "1080p": 0.3}},
});
src[0]="导入";
const incomplete=src.slice();incomplete[6]="缺一档售价";incomplete[7]="incomplete";
const { modelRows, priceRows } = intakeWorkbookRows([src, incomplete]);
assert.equal(priceRows.length,7);
const absent=priceRows.find(row=>row[0]==="M0002"&&row[3]==="1080p")!;
absent[7]="";
const first=readModelIntake(modelRows,priceRows);
assert.equal(first.manifest.models.length,1);
assert.equal(first.pending.length,1);
assert.deepEqual((first.manifest.models[0].api_protocol_config as Record<string,unknown>).resolution_prices,{"720p":0.23,"1080p":0.3});
assert.match(first.pending[0].fields.join(""),/价格明细/u);
console.log(JSON.stringify({passed:true,splitTieredPricing:true,partialRowsRetained:true,scopedCatalogDiff:true,failedListsDoNotProduceMissing:true,networkCalls:0}));
