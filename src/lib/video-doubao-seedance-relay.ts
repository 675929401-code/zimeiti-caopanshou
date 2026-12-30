import type { VideoGenerateParams, VideoModelConfig } from "./video-adapter";

const MODEL_LIMITS: Record<string, { maxDuration: number; resolutions: readonly string[] }> = {
  "dreamina-seedance-2-0-fast": { maxDuration: 15, resolutions: ["480p", "720p"] },
  "dreamina-seedance-2-0-mini": { maxDuration: 15, resolutions: ["480p", "720p"] },
  "doubao-seedance-2-0-260128": { maxDuration: 15, resolutions: ["720p"] },
  "doubao-seedance-2-0-mini-260615": { maxDuration: 15, resolutions: ["720p"] },
  "doubao-seedance-2-6-261215": { maxDuration: 30, resolutions: ["720p"] },
  "doubao-seedance-2-0-fast-260128": { maxDuration: 15, resolutions: ["720p"] },
  "doubao-seedance-2-5-260628": { maxDuration: 30, resolutions: ["720p"] },
  "doubao-seedance-2-5-flash-261115": { maxDuration: 30, resolutions: ["720p"] },
};

const ARK_HOST = "ark.cn-beijing.volces.com";
const ARK_CHANNEL = "volcengine-ark-direct";
const ARK_ONLY = new Set(["doubao-seedance-2-0-mini-260615", "doubao-seedance-2-6-261215"]);

function validArkRoot(endpoint: URL): boolean {
  return endpoint.protocol === "https:" && endpoint.hostname === ARK_HOST && !endpoint.port
    && !endpoint.username && !endpoint.password && endpoint.pathname === "/" && !endpoint.search && !endpoint.hash;
}

export function detectDoubaoSeedanceEndpoint(endpoint: string, model: string): boolean {
  if (!isDoubaoSeedanceModel(model)) return false;
  try {
    const url = new URL(endpoint);
    return (validArkRoot(url) && model.startsWith("doubao-seedance-"))
      || (url.hostname === "token.secure-skill.com" && !ARK_ONLY.has(model));
  } catch { return false; }
}

/** Both submit and poll must bind the same channel, host and model before using the key. */
export function isDirectArkSeedance(config: VideoModelConfig): boolean {
  const model = String(config.model_name || "").trim();
  const direct = config.api_protocol_config?.provider_channel === ARK_CHANNEL;
  let url: URL;
  try { url = new URL(config.api_endpoint); }
  catch { throw new Error("Seedance 任务接口地址无效"); }
  if (!direct && url.hostname !== ARK_HOST && !ARK_ONLY.has(model)) return false;
  if (!direct || !validArkRoot(url) || !model.startsWith("doubao-seedance-") || !isDoubaoSeedanceModel(model)) {
    throw new Error("火山方舟直连型号、渠道或域名不匹配，请核对官方 HTTPS 根地址");
  }
  return true;
}

// Direct Ark treats an opening frame as a ratio constraint. The same model ID
// can also be sold by a relay that accepts a fixed ratio for an image reference.
export function directArkAdaptiveFirstFrame(row: {
  model_name?: unknown; protocol_type?: unknown; api_endpoint?: unknown; api_protocol_config?: unknown;
}): boolean {
  if (row.protocol_type !== "secure_skill_doubao_seedance") return false;
  const model = String(row.model_name || "").trim();
  if (MODEL_LIMITS[model]?.maxDuration !== 30) return false;
  try { return isDirectArkSeedance(row as VideoModelConfig); }
  catch { return false; } // Invalid routes are rejected by the submit adapter.
}

function arkResolutions(model: string): readonly string[] {
  if (model === "doubao-seedance-2-6-261215") return ["720p", "1080p", "4k"];
  if (model === "doubao-seedance-2-0-260128" || model === "doubao-seedance-2-5-260628") return ["480p", "720p", "1080p", "4k"];
  if (model.startsWith("doubao-seedance-") && isDoubaoSeedanceModel(model)) return ["480p", "720p"];
  return [];
}

function uniqueUrls(values: Array<string | undefined>, pendingImages = false): string[] {
  const urls = Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)));
  for (const value of urls) {
    // The route resolves owned generated images after pricing validation.
    // Dispatch rebuilds the body with pendingImages=false, so IDs never leave the service.
    if (pendingImages && /^generated-image:\/\/[a-f0-9]{64}(?:\?crop=\d+,\d+,[1-9]\d*,[1-9]\d*)?$/u.test(value)) continue;
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error("Seedance 渠道任务参考素材必须是公网 HTTP(S) 地址");
    }
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new Error("Seedance 渠道任务参考素材必须是公网 HTTP(S) 地址");
    }
  }
  return urls;
}

export function doubaoSeedanceResolutions(model: string, value?: unknown): readonly string[] {
  const config = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const standard = MODEL_LIMITS[model]?.resolutions || [];
  if (config.provider_channel === ARK_CHANNEL) {
    // Surface an additional tariff only if this route actually priced and enabled it.
    const selected = Array.isArray(config.resolution_options) && config.resolution_options.length
      ? config.resolution_options.map(v => String(v).toLowerCase()) : ["720p"];
    return arkResolutions(model).filter(resolution => selected.includes(resolution));
  }
  if (ARK_ONLY.has(model)) return [];
  if (config.provider_channel !== "secure-skill:48") return standard;
  const extra = model === "doubao-seedance-2-0-260128" ? ["1080p", "4k"]
    : model === "doubao-seedance-2-5-260628" ? ["1080p"] : [];
  const options = Array.isArray(config.resolution_options) ? config.resolution_options.map(v => String(v).toLowerCase()) : [];
  return [...standard, ...extra.filter(resolution => options.includes(resolution))];
}

function mediaItem(type: "image_url" | "video_url" | "audio_url", url: string, role: string) {
  return { type, [type]: { url }, role };
}

/**
 * 火山方舟直连与已配置中转的原生任务协议。
 * 该协议和分组 42 的 seedance-2.5 /v1/videos 协议相互独立，不能共用密钥或请求体。
 */
export function doubaoSeedanceTaskBody(
  config: VideoModelConfig,
  params: VideoGenerateParams,
): Record<string, unknown> {
  return buildDoubaoSeedanceBody(config, params, false);
}

export function validateDoubaoSeedanceParameters(config: VideoModelConfig, params: VideoGenerateParams): void {
  buildDoubaoSeedanceBody(config, params, true);
}

function buildDoubaoSeedanceBody(
  config: VideoModelConfig,
  params: VideoGenerateParams,
  pendingImages: boolean,
): Record<string, unknown> {
  const model = String(config.model_name || "").trim();
  const limits = MODEL_LIMITS[model];
  if (!isDoubaoSeedanceModel(model)) throw new Error(`Seedance 渠道任务协议不支持模型 ${model || "(empty)"}`);

  const direct = isDirectArkSeedance(config);
  const modern = limits.maxDuration === 30;
  const prompt = String(params.prompt || "").trim();
  if (!direct && !prompt) throw new Error("Seedance 渠道任务必须填写提示词");
  if (direct && params.negativePrompt?.trim()) throw new Error("方舟 Seedance 不支持独立负面提示词，请将约束写入提示词");
  if (direct && params.generateAudio !== undefined && typeof params.generateAudio !== "boolean") {
    throw new Error("方舟 Seedance 声音开关必须为布尔值");
  }

  const duration = Number(params.duration ?? config.duration_seconds);
  const automaticEdit = direct && modern && params.seedanceVideoMode === "edit";
  if (automaticEdit && duration !== -1) throw new Error("方舟视频编辑的时长必须为 -1，跟随待编辑的原片");
  if (!automaticEdit && (!Number.isInteger(duration) || duration < 4 || duration > limits.maxDuration)) {
    throw new Error(`模型 ${model} 的时长必须是 4–${limits.maxDuration} 秒整数`);
  }

  const resolution = String(
    params.resolutionTier || (direct ? params.resolution : "") || config.api_protocol_config?.default_resolution || "720p",
  ).toLowerCase();
  const allowedResolutions = doubaoSeedanceResolutions(model, config.api_protocol_config);
  if (!allowedResolutions.includes(resolution)) {
    throw new Error(`模型 ${model} 当前仅开放 ${allowedResolutions.join("/")} 计费档`);
  }

  const ratio = String(params.aspectRatio || (direct ? "adaptive" : "16:9"));
  const ratios = ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4"];
  const flash = model === "doubao-seedance-2-5-flash-261115";
  if (!ratios.includes(ratio) && !((direct || flash) && ratio === "adaptive")) throw new Error(`Seedance 渠道任务协议不支持画幅 ${ratio}`);

  const imageUrls = uniqueUrls([
    params.imageUrl,
    params.referenceImageUrl,
    ...(params.imageUrls || []),
  ], pendingImages);
  const videoUrls = uniqueUrls([params.sourceVideoUrl]);
  const audioUrls = uniqueUrls([params.audioUrl, ...(params.audioUrls || [])]);
  const lastFrameUrl = uniqueUrls([params.lastFrameUrl], pendingImages)[0];
  if (flash) {
    if (imageUrls.length > 10 || audioUrls.length > 5) {
      throw new Error("Seedance 2.5 Flash 最多支持 10 张参考图和 5 段参考音频");
    }
    if (lastFrameUrl && ratio !== "adaptive") throw new Error("Seedance 2.5 Flash 首尾帧生成需要选择自适应画幅");
  }
  if (lastFrameUrl && videoUrls.length > 0) {
    throw new Error("Seedance 首尾帧模式不能同时传入参考视频");
  }
  if (lastFrameUrl && imageUrls.length !== 1) {
    throw new Error("Seedance 首尾帧模式必须且只能提供一张首帧和一张尾帧");
  }

  const onlyFirst = direct && !!params.imageUrl?.trim() && !lastFrameUrl;
  const frames = onlyFirst || !!lastFrameUrl;
  if (direct) {
    if (!prompt && !imageUrls.length && !videoUrls.length && !audioUrls.length) throw new Error("请填写提示词或提供素材");
    if (params.seedanceVideoMode && !videoUrls.length) throw new Error("请先选择要参考或编辑的原片");
    const maxImages = !modern ? 9 : flash ? 10 : 30;
    const maxAudio = !modern ? 3 : flash ? 5 : 10;
    if (imageUrls.length > maxImages || audioUrls.length > maxAudio) {
      throw new Error(`模型 ${model} 最多支持 ${maxImages} 张参考图和 ${maxAudio} 段参考音频`);
    }
    if (!modern && audioUrls.length && !imageUrls.length && !videoUrls.length) {
      throw new Error("Seedance 2.0 的参考音频需要搭配参考图或参考视频");
    }
    if (frames && (!params.imageUrl?.trim() || imageUrls.length !== 1 || audioUrls.length || videoUrls.length
        || params.referenceImageUrl?.trim() || params.imageUrls?.some(url => url.trim()))) {
      throw new Error("首帧或首尾帧不能与参考图片、视频、音频混用");
    }
    if (modern && (frames || automaticEdit || params.seedanceVideoMode === "extend") && ratio !== "adaptive") {
      throw new Error("方舟 2.5 / 2.6 的首帧、首尾帧、编辑或延长模式需要自适应画幅 adaptive");
    }
  }
  const content: Array<Record<string, unknown>> = prompt ? [{ type: "text", text: prompt }] : [];
  if (frames) {
    content.push(mediaItem("image_url", imageUrls[0], "first_frame"));
    if (lastFrameUrl) content.push(mediaItem("image_url", lastFrameUrl, "last_frame"));
  } else {
    for (const url of imageUrls) content.push(mediaItem("image_url", url, "reference_image"));
  }
  for (const url of videoUrls) content.push(mediaItem("video_url", url, "reference_video"));
  for (const url of audioUrls) content.push(mediaItem("audio_url", url, "reference_audio"));

  return {
    model,
    content,
    duration,
    resolution,
    ratio,
    ...(direct ? { generate_audio: params.generateAudio ?? config.api_protocol_config?.generate_audio ?? true }
      : params.generateAudio !== undefined
      ? { generate_audio: params.generateAudio }
      : audioUrls.length > 0 || config.api_protocol_config?.generate_audio === true
      ? { generate_audio: true }
      : {}),
  };
}

export function isDoubaoSeedanceModel(modelName: unknown): boolean {
  return Object.hasOwn(MODEL_LIMITS, String(modelName || "").trim());
}
