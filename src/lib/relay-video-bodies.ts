import type { VideoGenerateParams, VideoModelConfig } from "./video-adapter";
import { isPublicHttpsVideoAssetUrl } from "./video-public-url";
import { JIMENG_MIN_SECONDS, jimengTier } from "./suanlicheng-jimeng";

function images(params: VideoGenerateParams) {
  if (params.audioUrl || params.audioUrls?.length || params.negativePrompt?.trim()) throw new Error("该规格不支持音频参考或反向提示词");
  const refs = [params.imageUrl, params.lastFrameUrl, params.referenceImageUrl, ...(params.imageUrls ?? [])]
    .filter((url): url is string => !!url);
  if (refs.some(url => !isPublicHttpsVideoAssetUrl(url))) throw new Error("请使用可公开读取的 HTTPS 图片");
  return [...new Set(refs)];
}

export function jimengVideoBody(config: VideoModelConfig, params: VideoGenerateParams) {
  const tier = jimengTier(config.api_endpoint, config.model_name);
  const duration = params.duration ?? config.duration_seconds;
  const ratio = params.aspectRatio ?? "16:9";
  if (!tier || (params.resolutionTier && params.resolutionTier.toLowerCase() !== tier.resolution)
    || !Number.isInteger(duration) || duration < JIMENG_MIN_SECONDS || duration > tier.max || !["16:9", "9:16", "1:1"].includes(ratio)) {
    throw new Error("请核对算力橙即梦型号、分辨率、比例和时长");
  }
  const refs = images(params);
  if (refs.length > 1 || params.sourceVideoUrl || params.lastFrameUrl) throw new Error("该规格仅支持文本或单张首帧图");
  const prompt = params.prompt.trim();
  if (!prompt || /(?:^|\s)--(?:dur(?:ation)?|rs|resolution|ratio|rt|frames|fps)(?=\s|=|$)/iu.test(prompt)) {
    throw new Error("请填写提示词，时长、分辨率和比例请使用页面选项");
  }
  return {
    // The relay validates prompt before forwarding the native content array.
    // Both fields must use the same validated text, including first-frame jobs.
    model: config.model_name, prompt, resolution: tier.resolution, duration, ratio,
    content: [{type: "text", text: prompt}, ...refs.map(url => ({type: "image_url", image_url: {url}, role: "first_frame"}))],
    ...(params.generateAudio !== undefined ? {generate_audio: params.generateAudio} : {}),
  };
}

export function gaoruiOmniBody(config: VideoModelConfig, params: VideoGenerateParams) {
  const refs = images(params);
  const edit = config.api_protocol_config?.requires_source_video === true;
  const resolution = String(params.resolutionTier || config.api_protocol_config?.default_resolution || "720p").toLowerCase();
  const prompt = params.prompt.trim();
  if (!prompt || Array.from(prompt).length > 16000 || !["720p", "1080p"].includes(resolution)
    || refs.length > (edit ? 5 : 7)) throw new Error("请核对 Omni 1.2 提示词、参考图数量和分辨率");
  const common = {model: "omni_flash-1.2", prompt, resolution, ...(refs.length ? {input_reference: refs} : {})};
  if (edit) {
    if (!isPublicHttpsVideoAssetUrl(params.sourceVideoUrl) || params.lastFrameUrl) throw new Error("Omni 视频编辑需要公网 HTTPS 视频且不支持尾帧");
    return {...common, source_video_url: params.sourceVideoUrl};
  }
  const seconds = params.duration ?? config.duration_seconds;
  const aspect_ratio = params.aspectRatio || "16:9";
  if (params.sourceVideoUrl || ![8, 10, 12, 15].includes(seconds) || seconds !== config.duration_seconds
    || !["16:9", "9:16"].includes(aspect_ratio)
    || (params.lastFrameUrl && (seconds > 10 || !params.imageUrl || refs.length !== 2))) {
    throw new Error("Omni 1.2 规格不匹配，首尾帧仅支持 8 秒或 10 秒");
  }
  return {...common, seconds, aspect_ratio, ...(params.lastFrameUrl ? {first_last_frame: true} : {})};
}
