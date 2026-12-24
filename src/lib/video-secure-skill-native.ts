import type { VideoGenerateParams, VideoModelConfig } from "./video-adapter";
import { isPublicHttpsVideoAssetUrl } from "./video-public-url";

/** Official /docs#muse-video and /docs#official-sd-video, checked 2026-10-30.
 * The 1–10 second range is platform admission policy, not an upstream maximum.
 * https://token.secure-skill.com/assets/DocsView-CwwL14Gv.js
 */
export function isSecureSkillNativeVideoModel(model: unknown): model is "muse-video" | "seedance2.0" | "magi-2" | "magi-2-times" {
  return model === "muse-video" || model === "seedance2.0" || model === "magi-2" || model === "magi-2-times";
}

function httpsInput(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !value.trim()) throw new Error("SECURE_SKILL_MEDIA_URL_INVALID");
  const text = value.trim();
  let url: URL;
  try { url = new URL(text); } catch { throw new Error("SECURE_SKILL_MEDIA_URL_INVALID"); }
  if (!isPublicHttpsVideoAssetUrl(text) || url.hash) {
    throw new Error("SECURE_SKILL_MEDIA_HTTPS_REQUIRED");
  }
  return text;
}

function inputs(values: unknown[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const url = httpsInput(value);
    if (url && !result.includes(url)) result.push(url);
  }
  return result;
}

function array(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("SECURE_SKILL_MEDIA_ARRAY_REQUIRED");
  return value;
}

export function secureSkillNativeVideoBody(config: VideoModelConfig, params: VideoGenerateParams): Record<string, unknown> {
  const model = config.model_name;
  if (!isSecureSkillNativeVideoModel(model)) throw new Error("SECURE_SKILL_NATIVE_MODEL_UNSUPPORTED");
  const duration = params.duration ?? config.duration_seconds;
  if (model === "magi-2" || model === "magi-2-times") {
    if (!Number.isInteger(duration) || duration < 5 || duration > 30) throw new Error("Magi-2 支持 5–30 整秒。");
    if (!params.prompt?.trim()) throw new Error("请填写 Magi-2 视频提示词。");
    const ratio = params.aspectRatio || "16:9";
    if (!["16:9", "9:16", "4:3", "3:4", "1:1", "21:9"].includes(ratio)) throw new Error("MAGI_ASPECT_RATIO_UNSUPPORTED");
    const resolutions = [params.resolutionTier, params.resolution].filter(Boolean);
    if (resolutions.some(value => value?.toLowerCase() !== "1080p")) throw new Error("Magi-2 仅支持 1080p。");
    if (params.negativePrompt?.trim() || params.seed != null || params.fps != null || params.generateAudio !== undefined) {
      throw new Error("Magi-2 尚未验证所选附加参数。");
    }
    const body = { model, prompt: params.prompt, duration, resolution: "1080p", aspect_ratio: ratio };
    const lastFrame = httpsInput(params.lastFrameUrl);
    const firstFrameMode = config.api_protocol_config?.requires_first_frame === true || Boolean(lastFrame);
    const images = inputs([params.referenceImageUrl, ...array(params.imageUrls)]);
    const videos = inputs([params.sourceVideoUrl]);
    const audios = inputs([params.audioUrl, ...array(params.audioUrls)]);
    if (firstFrameMode) {
      const firstFrame = httpsInput(params.imageUrl);
      if (!firstFrame) throw new Error("MAGI_FIRST_FRAME_REQUIRED");
      if (images.some(url => url !== firstFrame && url !== lastFrame) || videos.length || audios.length) {
        throw new Error("MAGI_FRAMES_CANNOT_BE_COMBINED_WITH_REFERENCE_MEDIA");
      }
      return { ...body, first_frame_url: firstFrame, ...(lastFrame ? { last_frame_url: lastFrame } : {}) };
    }
    const referenceImages = inputs([params.imageUrl, ...images]);
    if (referenceImages.length > 10 || audios.length > 5) throw new Error("Magi-2 最多接受 10 张参考图片和 5 段参考音频。");
    return {
      ...body,
      ...(referenceImages.length ? { reference_images: referenceImages } : {}),
      ...(videos.length ? { reference_videos: videos } : {}),
      ...(audios.length ? { reference_audios: audios } : {}),
    };
  }
  if (!Number.isInteger(duration) || duration < 1 || duration > 10) throw new Error("SECURE_SKILL_PLATFORM_DURATION_1_10_REQUIRED");
  if (typeof params.prompt !== "string" || !params.prompt.trim()) throw new Error("SECURE_SKILL_NATIVE_PROMPT_REQUIRED");
  const aspect = params.aspectRatio || "16:9";
  if (!["16:9", "9:16"].includes(aspect)) throw new Error("SECURE_SKILL_NATIVE_PLATFORM_ASPECT_UNSUPPORTED");
  if (params.lastFrameUrl || params.sourceVideoUrl || params.audioUrl || array(params.audioUrls).length) {
    throw new Error("SECURE_SKILL_NATIVE_INPUT_UNSUPPORTED");
  }
  if (params.generateAudio !== undefined || params.fps != null || params.seed != null || params.negativePrompt?.trim()) {
    throw new Error("SECURE_SKILL_NATIVE_OPTION_UNSUPPORTED");
  }
  const images = inputs([params.imageUrl, params.referenceImageUrl, ...array(params.imageUrls)]);
  const body: Record<string, unknown> = { model, prompt: params.prompt, duration, aspect_ratio: aspect };
  if (model === "muse-video") {
    if (images.length > 10) throw new Error("MUSE_REFERENCE_IMAGE_LIMIT_10");
    const resolutions = [params.resolutionTier, params.resolution].filter(value => value !== undefined && value !== "");
    if (resolutions.length && (config.api_protocol_config?.provider_resolution_policy !== "omit-model-default"
      || config.api_protocol_config?.public_default_resolution_alias !== "720p"
      || config.api_protocol_config?.native_resolution !== "default"
      || resolutions.some(value => value !== "720p"))) throw new Error("MUSE_DEFAULT_QUALITY_ALIAS_REQUIRED");
    // Explicit configured alias means model-default quality, not 720p output.
    // The provider resolution field is intentionally absent under this policy.
    if (images.length) body.reference_images = images;
  } else {
    if (images.length > 1) throw new Error("SS_SEEDANCE_20_PLATFORM_SINGLE_IMAGE_ONLY");
    const resolutions = [params.resolutionTier, params.resolution].filter(value => value !== undefined && value !== "");
    if (resolutions.some(value => value !== "720p")) throw new Error("SS_SEEDANCE_20_PLATFORM_720P_ONLY");
    body.resolution = "720p";
    if (images.length) body.image_url = images[0];
  }
  return body;
}

/** Preserve documented Wan3 roles, rejecting rather than filtering bad inputs. */
export function secureSkillWan3Media(config: VideoModelConfig, params: VideoGenerateParams, dashscope = false): Array<Record<string, string>> {
  if (!dashscope && params.lastFrameUrl) throw new Error("WAN3_LAST_FRAME_UNSUPPORTED");
  const first = dashscope ? httpsInput(params.imageUrl) : undefined;
  const last = dashscope ? httpsInput(params.lastFrameUrl) : undefined;
  const images = inputs([dashscope ? undefined : params.imageUrl, params.referenceImageUrl, ...array(params.imageUrls)]);
  const audios = inputs([params.audioUrl, ...array(params.audioUrls)]);
  const video = httpsInput(params.sourceVideoUrl);
  const protocol = config.api_protocol_config || {};
  const imageMaximum = protocol.max_reference_images ?? 10;
  const audioMaximum = protocol.max_reference_audios ?? 5;
  if (!Number.isInteger(imageMaximum) || imageMaximum < 0 || imageMaximum > 10
    || !Number.isInteger(audioMaximum) || audioMaximum < 0 || audioMaximum > 5) throw new Error("WAN3_REFERENCE_POLICY_INVALID");
  if (dashscope) {
    if (last && !first) throw new Error("WAN3_FIRST_FRAME_REQUIRED");
    if (first && (images.length || video || audios.length)) throw new Error("WAN3_FRAMES_AND_REFERENCES_CONFLICT");
    if ((images.length || first) && !config.supports_image_input) throw new Error("WAN3_IMAGES_NOT_ENABLED");
    if (video && (protocol.supports_source_video_input === false || protocol.max_reference_videos === 0))
      throw new Error("WAN3_SOURCE_VIDEO_NOT_ENABLED");
    if (first) {
      if (imageMaximum < (last ? 2 : 1)) throw new Error("WAN3_REFERENCE_LIMIT_EXCEEDED");
      return [{ type: "first_frame", url: first }, ...(last ? [{ type: "last_frame", url: last }] : [])];
    }
  }
  if (images.length > imageMaximum || audios.length > audioMaximum) throw new Error("WAN3_REFERENCE_LIMIT_EXCEEDED");
  if (video && protocol.supports_source_video === false) throw new Error("WAN3_SOURCE_VIDEO_NOT_ENABLED");
  if (audios.length && protocol.supports_audio_input === false) throw new Error("WAN3_AUDIO_NOT_ENABLED");
  const media: Array<Record<string, string>> = images.map((url, index) => ({ type: !dashscope && index === 0 ? "first_frame" : "reference_image", url }));
  if (video) media.push({ type: "reference_video", url: video });
  for (const url of audios) media.push({ type: dashscope ? "reference_audio" : "audio", url });
  return media;
}
