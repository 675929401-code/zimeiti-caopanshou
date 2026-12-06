import type { CoverReviewPlan } from "@/lib/cover-review-contract";
import type { CoverResolution } from "@/lib/cover-workbench-contract";
import type { CoverCreationScenario, CoverOutputRatio, WorkbenchModel } from "./cover-workbench-client";
import type { CoverStyleChoice } from "./cover-style-picker";

export type CoverProductionSettings = { styleKey: string; modelId: string; resolution: CoverResolution; ratio: CoverOutputRatio };

export function recommendCoverSettings(input: {
  plan: CoverReviewPlan; scenario: CoverCreationScenario; originalLayout: boolean;
  current: CoverProductionSettings; styles: CoverStyleChoice[]; models: WorkbenchModel[];
  assetCount: number; source?: { width?: number; height?: number };
}) {
  const { plan, scenario, originalLayout, current, source } = input;
  const { structure, focus } = plan.layoutIntent || { structure: "single", focus: "object" };
  let ratio: CoverOutputRatio = current.ratio;
  let reason: string;
  if (originalLayout && source?.width && source.height) {
    const aspect = source.width / source.height;
    const ratios: [CoverOutputRatio, number][] = [["16:9", 16/9], ["4:3", 4/3], ["3:4", 3/4], ["9:16", 9/16]];
    ratio = ratios.reduce((a, b) => Math.abs(Math.log(a[1]/aspect)) <= Math.abs(Math.log(b[1]/aspect)) ? a : b)[0];
    reason = "贴近原图比例，保留完整画面";
  } else if (structure === "relationship" || structure === "comparison") {
    ratio = structure === "relationship" ? "16:9" : "4:3";
    reason = structure === "relationship" ? "横向留出主体互动的空间" : "两组主体并排，方便对照";
  } else if (structure === "list") {
    ratio = "9:16"; reason = "纵向安排要点，给标题留出空间";
  } else if (focus === "expression" || focus === "object") {
    ratio = "3:4"; reason = focus === "expression" ? "竖向构图突出主体表情" : "竖向构图突出单一主体";
  } else {
    ratio = "4:3"; reason = "给主体动作和周围场景留出空间";
  }
  const styleKey = scenario === "script" && structure === "comparison" && input.styles.some(style => style.styleKey === "funny-cartoon")
    ? "funny-cartoon" : current.styleKey;
  const styleName = scenario === "script" ? input.styles.find(style => style.styleKey === styleKey)?.displayName
    : originalLayout ? "保留原图" : scenario === "reference" ? "沿用参考图风格" : "按商品素材构图";
  const compatible = (model: WorkbenchModel) => model.available && model.priceReady
    && (!input.assetCount || (model.referenceSupport === true && (model.maxReferences ?? 0) >= input.assetCount))
    && (!model.aspectRatios?.length || model.aspectRatios.includes(ratio) || (ratio === "4:3" && model.aspectRatios.includes("16:9")) || (ratio === "3:4" && model.aspectRatios.includes("9:16")))
    && model.resolutions.some(size => size === "2K" || size === "4K");
  const model = originalLayout ? undefined : input.models.find(item => item.id === current.modelId && compatible(item)) || input.models.find(compatible);
  const resolution: CoverResolution = model && !model.resolutions.includes(current.resolution) ? model.resolutions.includes("2K") ? "2K" : "4K" : current.resolution;
  return { settings: { styleKey, modelId: model?.id || current.modelId, resolution, ratio }, reason, styleName,
    modelName: model?.name, usable: Boolean(originalLayout || model) && Boolean(styleName) };
}
