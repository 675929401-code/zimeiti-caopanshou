import type { CoverCompositionPlan } from "./cover-composition";

export const coverCreationModes = ["script", "product", "reference", "background"] as const;
export type CoverCreationScenario = typeof coverCreationModes[number];

// The submitted material snapshot is authoritative. A product can have no photo,
// and a reference can depict a product without being a product-cover request.
export function coverMaterialScenario(materials: {
  contentKind?: string; imageMode?: string; assets: readonly { role: string }[];
}): CoverCreationScenario {
  if (materials.contentKind === "product") return "product";
  if (!materials.assets.length) return "script";
  if (materials.imageMode === "compose") return "reference";
  if (materials.assets.some(asset => asset.role === "identity_subject")) return "product";
  return materials.assets.some(asset => asset.role === "background_canvas") ? "background" : "reference";
}

// Older renders and manual typesetting can predate the preparation receipt.
export function coverPlanScenario(plan?: CoverCompositionPlan, imageOrigin?: string): CoverCreationScenario | undefined {
  if (plan?.subjectModeId === "product") return "product";
  if (plan?.originalLayout || imageOrigin === "original") return "background";
  if (plan?.materialSourceId === "text") return "script";
  if (plan?.materialSourceId === "template" || plan?.materialSourceId === "upload") return "reference";
}
