// Local-only, opt-in. This operates through the existing signed model-pool candidate flow.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { toPublicModelId } from "../src/lib/public-model-dto.ts";

const base = process.env.LOCAL_NAV_ORIGIN;
const admin = process.env.LOCAL_NAV_ADMIN_TOKEN;
const step = process.env.LOCAL_ADMIN_STEP_UP_TOKEN;
assert(base === "http://127.0.0.1:5000" && admin);
const path = "/api/admin/model-pool-releases";
const args = process.argv.slice(2);
const flag = key => args.find(a => a.startsWith("--" + key + "="))?.split("=")[1];
async function request(url, payload) {
  assert(url.startsWith("/api/"));
  const response = await fetch(base + url, {
    redirect: "error", signal: AbortSignal.timeout(90000),
    method: payload ? "POST" : "GET",
    headers: { Authorization: "Bearer " + admin, ...(step ? {"x-admin-step-up":step}:{}),
      ...(payload ? {"Content-Type":"application/json",Origin:base} : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    const code = String(result.code || result.error_code || "");
    throw Error("HTTP " + response.status + " " + (/^[A-Z0-9_]{1,100}$/.test(code) ? code : "REVIEW_REQUIRED"));
  }
  return result;
}
const overview = await request(path);
const current = overview.current;
const snapshot = structuredClone(current.snapshot);
const catalog = {};
for (const [kind, route] of [["video","video/models"],["image","cover-models"]]) {
  catalog[kind] = new Map((await request("/api/" + route + "?surface=storyboard-workbench")).models.map(m=>[m.id,m]));
  assert(catalog[kind].size > 0, "MISSING_CATALOG");
}
const count = {video:0,image:0};
const delta = [], stale = [], blocked = [];
for (const model of snapshot.models) {
  if (!Object.hasOwn(catalog,model.kind)) continue;
  const id = model.configuration.legacyId;
  const dto = catalog[model.kind].get(toPublicModelId(model.kind === "image" ? "cover" : "video",id));
  if (!dto) continue;
  count[model.kind]++;
  if (flag("kind") && flag("kind") !== model.kind) continue;
  const pricing = model.pricing;
  const before = structuredClone(model);
  if (pricing.currency !== "CNY" || typeof pricing.cost !== "number" || !(pricing.cost > 0)) {
    blocked.push([id,"missing CNY cost"]);continue;
  }
  if (dto.capabilities.generationReady !== true) stale.push(id);
  if (pricing.cost !== pricing.selling) pricing.selling = pricing.cost;
  if (typeof pricing.costPerUse === "number") pricing.costPerUse = pricing.cost;
  const protocol = model.configuration.protocolConfig;
  assert(isDeepStrictEqual(protocol,model.capabilities.protocol),"PROTOCOL_MIRROR_DRIFT " + id);
  for (const [cost,sale] of [["resolution_cost_prices","resolution_prices"],["token_cost_prices_per_million","token_sale_prices_per_million"]]) {
    if (!protocol[cost] && !protocol[sale]) continue;
    const tiers = protocol[cost];
    assert(tiers && isDeepStrictEqual(Object.keys(tiers).sort(),Object.keys(protocol[sale]||{}).sort()), "UNMATCHED_TIERS " + id);
    assert(Object.values(tiers).every(v=>Number.isFinite(v) && v>=0),"INVALID_COST " + id);
    protocol[sale] = structuredClone(tiers);
  }
  if (typeof protocol.reference_image_unit_cost === "number") {
    assert(protocol.reference_image_unit_cost>=0);
    protocol.reference_image_unit_price = protocol.reference_image_unit_cost;
  }
  model.capabilities.protocol = structuredClone(protocol);
  if (!isDeepStrictEqual(before, model)) delta.push({id:model.id,kind:model.kind});
}
for (const k of Object.keys(count)) assert(count[k]===catalog[k].size, "UNMATCHED_CATALOG " + k + " " + count[k] + "/" + catalog[k].size);
console.log(JSON.stringify({version:current.release_version,count,stale,blocked,changes:delta.length,images:delta.filter(x=>x.kind==="image").length}));
if (args.includes("--stage") || flag("publish")) {
  assert(["image","video"].includes(flag("kind")), "SINGLE_MODEL_KIND_REQUIRED");
  assert(step && !stale.length && !blocked.length && delta.length>0 && Number(flag("base"))===Number(current.release_version));
  const id = flag("publish") || (await request(path,{action:"draft",snapshot,changeNote:"分镜工作台已配置模型按现行成本价报价，同步分辨率及用量档位。不改变原成本、路由、凭据或历史交易。"})).release.id;
  assert(/^[0-9a-f-]{36}$/.test(id));
  console.log("candidate",id);
  if (!flag("publish")) {
    const valid = await request(path,{action:"validate",releaseId:id});
    assert(valid.release?.status === "validated","VALIDATION_FAILED");
  }
  const {preview} = await request(path+"?previewReleaseId="+id);
  const d = preview.diff.models;
  console.log(JSON.stringify({changed:d.changed?.length,added:d.added?.length,removed:d.removed?.length,sample:d.changed.slice(0,2).map(x=>x.key)}));
  assert(!d.added.length&&!d.removed.length&&d.changed.length===delta.length);
  assert.deepEqual(d.changed.map(x=>x.key).sort(),delta.map(x=>x.kind+":"+x.id).sort());
  if (flag("publish")){
    const candidate=overview.releases.find(r=>r.id===id);
    assert(candidate?.status==="validated" && candidate.parent_release_id===current.id, "STALE_CANDIDATE");
    assert(isDeepStrictEqual(candidate.snapshot,snapshot),"CANDIDATE_SCOPE_MISMATCH");
    const p=await request(path,{action:"publish",releaseId:id,previewSha256:preview.previewSha256});
    assert(p.release.is_current && p.release.status==="published");
    console.log("published",p.release.release_version);
  }
}
