import type { VideoGenerateParams, VideoModelConfig } from "./video-adapter";
import { isVideoOptionalMediaInputAbsent } from "./video-optional-media-input";
import { isPublicHttpsVideoAssetUrl } from "./video-public-url";

export const SECURE_SKILL_H3_REFERENCE_CONTRACT = "secure_skill_h3_reference_v1";
export const SECURE_SKILL_H3_REFERENCE_FILE_LIMIT = 12;
const ORIGIN = "https://token.secure-skill.com";
export const SECURE_SKILL_H3_REFERENCE_SUBMIT = ORIGIN + "/v1/videos";

type Identity = { protocol_type?: unknown; model_name?: unknown; api_endpoint?: unknown; api_protocol_config?: unknown };

export function isSecureSkillH3Reference(config: Identity): boolean {
  const settings = config.api_protocol_config;
  if (config.protocol_type !== "secure_skill_video" || config.model_name !== "minimax-h3"
    || typeof config.api_endpoint !== "string" || !settings || typeof settings !== "object"
    || !("adapter_contract" in settings) || settings.adapter_contract !== SECURE_SKILL_H3_REFERENCE_CONTRACT
    || !("provider_group_id" in settings) || (settings.provider_group_id !== 36 && settings.provider_group_id !== "36")) return false;
  try {
    const endpoint = new URL(config.api_endpoint);
    return endpoint.protocol === "https:" && endpoint.origin === ORIGIN && !endpoint.username && !endpoint.password
      && !endpoint.search && !endpoint.hash;
  } catch { return false; }
}

function mediaUrl(value: unknown): string {
  if (!isPublicHttpsVideoAssetUrl(value) || new URL(value).hash) throw Error("H3 参考素材须使用可访问的公网 HTTPS 地址");
  return value.trim();
}

// Older editors send the primary reference both as a scalar and in the list.
// Preserve explicit slot order and fail instead of clipping a malformed list.
function references(singles: unknown[], list: unknown = []): string[] {
  if (!Array.isArray(list)) throw Error("H3 参考素材列表格式无效");
  const items = Array.from(list, mediaUrl);
  if (new Set(items).size !== items.length) throw Error("H3 参考素材列表中有重复项，请核对后提交");
  const primary = singles.filter(value => !isVideoOptionalMediaInputAbsent(value)).map(mediaUrl);
  return [...new Set(primary.filter(value => !items.includes(value))), ...items];
}

export function secureSkillH3ReferenceBody(config: VideoModelConfig, params: VideoGenerateParams) {
  if (!isSecureSkillH3Reference(config)) throw Error("H3 视频模型与渠道分组或协议不匹配");
  const protocol = config.api_protocol_config!;
  const duration = params.duration ?? config.duration_seconds;
  if (!Number.isInteger(duration) || duration < 4 || duration > 15) throw Error("H3 时长须为 4–15 整秒");
  if (typeof params.prompt !== "string" || !params.prompt.trim() || Array.from(params.prompt).length > 2000)
    throw Error("H3 视频提示词须为 1–2000 个字符");
  if (params.negativePrompt !== undefined && (typeof params.negativePrompt !== "string" || params.negativePrompt.trim()))
    throw Error("H3 不支持反向提示词");
  if (params.generateAudio !== undefined && params.generateAudio !== true) throw Error("H3 原生有声，不支持上游关闭声音");
  const ratio = params.aspectRatio ?? "16:9";
  if (!["9:16", "16:9"].includes(ratio) || (protocol.aspect_ratios?.length && !protocol.aspect_ratios.includes(ratio)))
    throw Error("H3 画幅仅支持已启用的 9:16 或 16:9");
  if ([params.resolutionTier, params.resolution].some(value => value !== undefined && value !== ""
    && (typeof value !== "string" || value.trim().toLowerCase() !== "720p"))
    || (protocol.resolution_options?.length && !protocol.resolution_options.some(value => value.toLowerCase() === "720p")))
    throw Error("H3 当前分组仅支持 720p 分辨率");
  if (!isVideoOptionalMediaInputAbsent(params.lastFrameUrl) || protocol.workflow_input_mode === "first_last_frame")
    throw Error("H3 参考模式不支持首尾帧控制，请移除首尾帧后重试");

  const images = references([params.imageUrl, params.referenceImageUrl], params.imageUrls);
  const audios = references([params.audioUrl], params.audioUrls);
  const videos = references([params.sourceVideoUrl]);
  if (images.length > Math.min(9, protocol.max_reference_images ?? 9)
    || audios.length > Math.min(3, protocol.max_reference_audios ?? 3)
    || videos.length > Math.min(1, protocol.max_reference_videos ?? 1))
    throw Error("H3 参考素材数量超出当前配置，最多 9 张图片、1 段视频和 3 段音频");
  if (images.length + videos.length + audios.length > SECURE_SKILL_H3_REFERENCE_FILE_LIMIT)
    throw Error(`H3 参考素材总数最多 ${SECURE_SKILL_H3_REFERENCE_FILE_LIMIT} 个`);
  if (audios.length && !images.length && !videos.length)
    throw Error("H3 参考音频必须与参考图片或视频一起使用");
  if (images.length < (protocol.required_reference_images ?? 0) || audios.length < (protocol.required_reference_audios ?? 0)
    || (protocol.requires_source_video && !videos.length)) throw Error("请补充 H3 模型要求的参考素材");
  if ((images.length && !config.supports_image_input) || (audios.length && protocol.supports_audio_input === false)
    || (videos.length && (protocol.supports_source_video === false || protocol.supports_source_video_input === false)))
    throw Error("当前 H3 配置未开放所选参考素材");
  return {
    model: "minimax-h3", prompt: params.prompt, duration, resolution: "720p", ratio,
    ...(images.length ? { image_urls: images } : {}),
    ...(videos.length ? { video_urls: videos } : {}),
    ...(audios.length ? { audio_urls: audios } : {}),
  };
}
