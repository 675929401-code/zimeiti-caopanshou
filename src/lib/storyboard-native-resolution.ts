import { SECURE_SKILL_GPT25_SYNC_V2_CONTRACT } from "./secure-skill-image-adapter";

// This adapter sends an aspect ratio and a tier, never a pixel pair. Only
// advertise the landscape sizes established by original response receipts.
const LANDSCAPE = { "1K": "1280x720", "2K": "2560x1440", "4K": "3840x2160" } as const;
type Model = { model_name?: unknown; provider?: unknown; api_protocol_config?: unknown };

export function storyboardNativeSize(model: Model, resolution: string, aspect: string): string | undefined {
  const config = model.api_protocol_config as Record<string, unknown> | null;
  if (aspect !== "16:9" || model.provider !== "openai_compat" || model.model_name !== "gpt-image-2.6-sunburst"
    || config?.provider_contract !== SECURE_SKILL_GPT25_SYNC_V2_CONTRACT || config.protocol !== "images_generations"
    || config.provider_channel !== "secure-skill:44" || config.output_pixel_size_by_resolution != null) return;
  if (Object.hasOwn(LANDSCAPE, resolution)) return LANDSCAPE[resolution as keyof typeof LANDSCAPE];
}

export function storyboardNativeLabels(model: Model) {
  return Object.keys(LANDSCAPE).flatMap(tier => {
    const pixels = storyboardNativeSize(model, tier, "16:9");
    return pixels ? [tier + " 16:9 " + pixels.replace("x", "×")] : [];
  });
}
