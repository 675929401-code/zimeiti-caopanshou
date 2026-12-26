import type { UnifiedModel } from "../unified-models-tab";
import { catalogIdentity, catalogRates, textRateReview } from "./model-catalog-display";

export type ModelCheck = {
  credentialId: string; modelId: string; kind: "image" | "text" | "video";
  configured: boolean; validationStatus: string; lastValidatedAt?: string | null;
  validationExplanation?: string;
};
export function deploymentKey(model: UnifiedModel) {
  return (model.model_type === "drawing" ? "image" : model.model_type) + ":" + model.id;
}

type Rate = ReturnType<typeof catalogRates>[number];
export function grossRate(rate: Rate) {
  if (rate.gap === null || rate.sale === null || rate.sale <= 0 || rate.unit !== rate.saleUnit) return "—";
  const pct = rate.gap / rate.sale * 100;
  if (pct !== 0 && Math.abs(pct) < .1) return pct < 0 ? "略低于 0%" : "<0.1%";
  return Number(pct.toFixed(1)) + "%";
}
export function pricingIssue(m: UnifiedModel, rates = catalogRates(m)) {
  const text = textRateReview(m, rates);
  if (text) return text;
  if (rates.some(r => r.gap !== null && r.gap < 0)) return "价差为负";
  if (rates.some(r => r.cost === null || r.sale === null)) return "价格未配齐";
  if (rates.some(r => r.gap === 0 && r.cost !== 0)) return "售价等于成本";
  return "";
}
export function assignmentCount(m: UnifiedModel) {
  return m.model_type === "text" ? m.impact?.agentCount ?? null : m.impact?.workspaces?.length ?? null;
}
export function checkLabel(m: UnifiedModel, check?: ModelCheck) {
  if (m.model_type === "text" && m.validation) {
    return m.validation.passed && m.validation.fingerprint_current ? "验证有效" : "待验证";
  }
  if (!check) return "尚未检查";
  if (check.validationStatus === "verified") return "有成功记录";
  if (check.validationStatus === "needs_attention") return "需检查";
  return "待验证";
}
export function needsCheck(m: UnifiedModel, check?: ModelCheck) {
  const state = checkLabel(m, check);
  const identity = catalogIdentity(m);
  return !identity.host || (identity.kind !== "selfhost" && !(check?.configured ?? m.api_key_configured))
    || (state !== "验证有效" && state !== "有成功记录");
}

export const defaultScope = { provider: "", assignment: "", check: false, floor: "" };
export function inScope(m: UnifiedModel, scope: typeof defaultScope, check?: ModelCheck) {
  if (scope.provider && catalogIdentity(m).provider !== scope.provider) return false;
  if (scope.check && !needsCheck(m, check)) return false;
  if (scope.floor !== "") {
    const floor = Number(scope.floor);
    if (!Number.isFinite(floor) || floor < 0 || floor > 100 || !catalogRates(m).some(r =>
        r.sale !== null && r.sale > 0 && r.gap !== null && r.unit === r.saleUnit && r.gap * 100 < floor * r.sale - 1e-9)) return false;
  }
  const count = assignmentCount(m);
  return !scope.assignment || (scope.assignment === "unknown" ? count === null :
    scope.assignment === "assigned" ? count !== null && count > 0 : count === 0);
}
