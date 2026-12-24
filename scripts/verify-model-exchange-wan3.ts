import assert from "node:assert/strict";
import {
  completeModelExchangeConnection, exchangeRecord, parseModelExchangeRow,
  pickExchangeConfiguration, portableExchangeRow, readModelExchangeManifest,
} from "../src/lib/model-exchange";
import { modelSheetRow, SHEET_HEADERS, sheetToModelManifest } from "../src/lib/model-exchange-sheet";
import { compactModelSheetRows, readCompactModelWorkbook } from "../src/lib/model-compact-sheet";
import {
  forceNewVideoModelPending, inspectVideoModelActivationReadiness, MODEL_ACTIVATION_GATE_KEY,
} from "../src/lib/model-activation-gate";
import {
  SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT, WAN3_DASHSCOPE_ORIGIN, isSecureSkillWan3Dashscope,
} from "../src/lib/video-secure-skill-wan3-dashscope";

const base = {
  id: "wan3-fixture", model_type: "video", name: "万相", model_name: "wan3.0-video",
  provider: "secure_skill_video", protocol_type: "secure_skill_wan3_video", api_endpoint: WAN3_DASHSCOPE_ORIGIN + "/v1",
  is_active: true, api_key_configured: true, api_key: "private-fixture", cost_price: 0.2, price_per_use: 0.25,
};
const contract = {
  adapter_contract: SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT, bills_input_video_seconds: true, supports_source_video_input: true,
};
const settings = {
  ...contract, provider_group_id: 40, connection_group: "万相分组40", billing_unit: "output_second",
  api_key: "private-fixture", [MODEL_ACTIVATION_GATE_KEY]: { state: "evidence_ready" },
};
const binding = { endpoint: base.api_endpoint, protocol: base.protocol_type, provider: base.provider, config: settings };
const restore = (row: unknown, source = binding) => completeModelExchangeConnection(parseModelExchangeRow(row), source);

for (const model_name of ["wan3.0-video", "wan3.0-video-prime"]) {
  for (const enabled of [true, false]) {
    const config = { ...settings, bills_input_video_seconds: enabled, supports_source_video_input: enabled };
    const model = { ...base, model_name, api_protocol_config: config };
    const portable = portableExchangeRow("video", model);
    assert(portable);
    const sheet = modelSheetRow("video", model);
    assert.doesNotMatch(JSON.stringify([sheet, portable]), /private-fixture|__model_activation_gate|evidence_ready/u);
    sheet[SHEET_HEADERS.indexOf("操作")] = "导入";
    const full = sheetToModelManifest([[...SHEET_HEADERS], sheet]);
    assert.deepEqual(full.pending, []);
    const compact = compactModelSheetRows([sheet]);
    const [headers, cells] = compact.find(item => item.rows.length > 1)!.rows;
    const other = model_name === "wan3.0-video" ? "wan3.0-video-prime" : "wan3.0-video";
    cells[headers.indexOf("上游模型标识")] = other;
    const simplified = readCompactModelWorkbook(compact, [model], { 2: String(base.price_per_use) });
    assert.deepEqual(simplified.pending, []);
    // The simplified format cannot express advanced contracts. Do not infer one from a credential.
    const simpleDraft = restore(readModelExchangeManifest(simplified.manifest)[0], { ...binding, config });
    for (const key of Object.keys(contract)) assert(!Object.hasOwn(exchangeRecord(simpleDraft.api_protocol_config), key));
    for (const row of [portable, readModelExchangeManifest(full.manifest)[0]]) {
      const draft = restore(row, { ...binding, config });
      assert(isSecureSkillWan3Dashscope(draft));
      const restored = exchangeRecord(draft.api_protocol_config);
      assert.equal(restored.bills_input_video_seconds, enabled);
      assert.equal(restored.supports_source_video_input, enabled);
      assert.equal(restored.billing_unit, "output_second");
      assert.equal(draft.cost_per_use, 0.25);
      assert.doesNotMatch(JSON.stringify(draft), /private-fixture|__model_activation_gate|evidence_ready|is_active/u);
      const pending = forceNewVideoModelPending({ ...base, ...draft, id: "new-model", api_key: "" });
      assert.equal(inspectVideoModelActivationReadiness(pending).ready, false);
      assert.equal(exchangeRecord(pending.api_protocol_config[MODEL_ACTIVATION_GATE_KEY]).state, "pending");
    }
  }
}

const clean = portableExchangeRow("video", { ...base, api_protocol_config: settings })!;
const attempt = (changes: Record<string, unknown>) => restore({ ...clean, api_protocol_config: { ...contract, ...changes } });
for (const invalid of ["true", 1, null, {}, ["false"]]) {
  for (const flag of ["bills_input_video_seconds", "supports_source_video_input"]) assert.throws(() => attempt({ [flag]: invalid }));
}
assert.throws(() => attempt({ adapter_contract: "unknown_adapter" }));
assert.throws(() => attempt({ bills_input_video_seconds: false }));
assert.throws(() => attempt({ provider_group_id: 41 }));
assert.throws(() => attempt({ api_key: "private-fixture" }));
assert.throws(() => attempt({ [MODEL_ACTIVATION_GATE_KEY]: { state: "evidence_ready" } }));
assert.throws(() => restore({ ...clean, is_active: true }));
assert.throws(() => restore({ ...clean, api_protocol_config: { bills_input_video_seconds: true } }));
assert.throws(() => restore({ ...clean, model_name: "other" }));
const endpoint = "https://other.invalid/v1";
assert.throws(() => restore({ ...clean, api_endpoint: endpoint }, { ...binding, endpoint }));
assert.throws(() => restore({ ...clean, protocol_type: "other" }, { ...binding, protocol: "other" }));
assert.deepEqual(pickExchangeConfiguration({ supports_source_video_input: true, bills_input_video_seconds: true }), {});
const legacy = { ...settings, adapter_contract: "old-adapter" };
const old = restore({ ...clean, api_protocol_config: {} }, { ...binding, config: legacy });
assert(!isSecureSkillWan3Dashscope(old));
assert(!Object.hasOwn(exchangeRecord(old.api_protocol_config), "bills_input_video_seconds"));
console.log("Wan3 标准版和 Prime 的清单、完整表往返均通过，简版未推断合同，凭据与复验状态已隔离。");
