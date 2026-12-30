import { getVideoTargetDurationOptions, getVideoDurationCapabilities } from "./video-model-capabilities";

type Sheet = NonNullable<Parameters<typeof getVideoDurationCapabilities>[0]> & {
  requiresSourceVideo?: boolean;
};

export function videoCatalogIssue(caps: Record<string, unknown>) {
  if (caps.availabilityCode === "DIRECTORY_UNCONFIRMED") return "暂未收到完整目录，请刷新后重试";
  if (caps.availabilityCode === "MODEL_NOT_LISTED") return "当前分组未列出此型号，请刷新目录或改选其他型号";
  if (caps.available === false || caps.generationReady === false || caps.priceReady === false) {
    return String(caps.readinessMessage || caps.availabilityMessage ||
      (caps.priceReady === false ? "价格待确认" : "暂不可提交，请刷新目录或改选其他型号"));
  }
  return "";
}

// Source-video edits inherit their input. They must never appear as fixed-length offers.
export function videoPickerDurations(model: Sheet) {
  return model.requiresSourceVideo ? [] : getVideoTargetDurationOptions(model);
}

export function videoPickerSeconds(model: Sheet, requested: number) {
  return videoPickerDurations(model).includes(requested) ? requested : getVideoDurationCapabilities(model).defaultDuration;
}

export function videoChannelLabel(value: unknown) {
  const text = String(value ?? "").trim();
  return /^[A-Z]$/u.test(text) ? "渠道" + text : text;
}

export function catalogSearchKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s·._-]+/gu, "");
}

export function missingVideoMaterials(
  caps: { requiresFirstFrame?: boolean; requiresLastFrame?: boolean; minReferenceImages: number; minReferenceAudios: number },
  task: { firstFrameUrl?: string; lastFrameUrl?: string },
  images: number,
  audios: number,
) {
  const missing: string[] = [];
  if (caps.requiresFirstFrame && !task.firstFrameUrl?.trim()) missing.push("首帧");
  if (caps.requiresLastFrame && !task.lastFrameUrl?.trim()) missing.push("尾帧");
  if (caps.minReferenceImages > images + missing.length) missing.push("参考图 " + (caps.minReferenceImages - images - missing.length) + " 张");
  if (caps.minReferenceAudios > audios) missing.push("音频 " + (caps.minReferenceAudios - audios) + " 段");
  return missing.join("、");
}
