import type { ImageResolution } from "./image-model-capabilities";

type Binding = {
  provider?: string | null;
  adapterContract?: string | null;
  modelName: string;
};

const SYNC_MODELS = new Set([
  "nano-banana-pro",
  "nano-banana-2",
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-image-preview",
]);

// lconai Gemini OpenAI-compatible synchronously accepts native pixel sizes.
// The 4K-only upstream SKU keeps its separate binding.
const NATIVE_SIZES: Partial<Record<ImageResolution, Record<string, string>>> = {
  "1K": { "1:1": "1024x1024", "3:4": "896x1200", "4:3": "1200x896", "9:16": "768x1376", "16:9": "1376x768" },
  "2K": { "1:1": "2048x2048", "3:4": "1792x2400", "4:3": "2400x1792", "9:16": "1536x2752", "16:9": "2752x1536" },
  "4K": { "1:1": "4096x4096", "3:4": "3584x4800", "4:3": "4800x3584", "9:16": "3072x5504", "16:9": "5504x3072" },
};

export function isLconaiBananaSync(binding: Binding): boolean {
  return binding.provider === "lconai"
    && binding.adapterContract === "openai_images_generations_v1"
    && SYNC_MODELS.has(binding.modelName);
}

export function lconaiBananaSyncSize(resolution: ImageResolution, aspectRatio: string): string | undefined {
  return NATIVE_SIZES[resolution]?.[aspectRatio];
}
