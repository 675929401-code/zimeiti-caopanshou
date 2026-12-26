/** Provenance for an editable card. Never an execution or billing authority. */
export type StoryboardVideoSource = {
  projectId: string;
  cardId: string;
  modelId: string;
  modelName: string;
  ratio: string;
  duration: number;
  resolution: string;
};

export function storyboardVideoSource(value: unknown): StoryboardVideoSource | undefined {
  if (!value || typeof value !== "object") return undefined;
  const src = value as StoryboardVideoSource;
  if (![src.projectId, src.cardId, src.modelId, src.modelName, src.ratio, src.resolution]
    .every(s => typeof s === "string" && s.length <= 300 && !/[\u0000-\u001f]/u.test(s))) return undefined;
  if (!src.projectId || !src.cardId || !Number.isFinite(src.duration) || src.duration <= 0 || src.duration > 3600) return undefined;
  return { projectId: src.projectId, cardId: src.cardId, modelId: src.modelId, modelName: src.modelName,
    duration: src.duration, ratio: src.ratio, resolution: src.resolution };
}

export function describeStoryboardSource(src: StoryboardVideoSource) {
  return [src.modelName, src.ratio, src.duration + " 秒", src.resolution].filter(Boolean).join(" · ");
}
