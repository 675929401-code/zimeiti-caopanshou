type StoryboardPreferences = {
  imageModelId: string;
  videoModelId: string;
  ratio: "16:9" | "9:16" | "1:1";
  imageRatio?: "16:9" | "9:16" | "1:1";
  imageResolution: string;
  videoResolution: string;
  videoDuration: number;
};

// Storage has a positive field list so new editor fields cannot become drafts.
function projectPreferences(value: Partial<StoryboardPreferences>): Partial<StoryboardPreferences> {
  const result: Partial<StoryboardPreferences> = {};
  for (const field of ["imageModelId", "videoModelId", "imageResolution", "videoResolution"] as const) {
    const text = value[field];
    if (typeof text === "string" && text.length <= 200) result[field] = text;
  }
  for (const key of ["ratio", "imageRatio"] as const) {
    const ratio = value[key];
    if (ratio === "16:9" || ratio === "9:16" || ratio === "1:1") result[key] = ratio;
  }
  if (typeof value.videoDuration === "number" && value.videoDuration > 0 && Number.isFinite(value.videoDuration)) {
    result.videoDuration = value.videoDuration;
  }
  return result;
}

const preferencesKey = (userId: string) => `storyboard:preferences:v1:${userId}`;

export function readStoryboardPreferences(userId: string): Partial<StoryboardPreferences> {
  try {
    const raw = localStorage.getItem(preferencesKey(userId));
    return raw && raw.length <= 8192 ? projectPreferences(JSON.parse(raw)) : {};
  } catch { return {}; }
}

export function writeStoryboardPreferences(userId: string, preferences: StoryboardPreferences) {
  try { localStorage.setItem(preferencesKey(userId), JSON.stringify(projectPreferences(preferences))); }
  catch { /* The current tab can still use its selected settings. */ }
}
