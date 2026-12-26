import type { VideoGenerateParams, VideoModelConfig } from "./video-adapter";
import { secureSkillWan3Media } from "./video-secure-skill-native";

export const SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT = "secure_skill_wan3_dashscope_v1";
export const WAN3_DASHSCOPE_ORIGIN = "https://token.secure-skill.com";
export const WAN3_DASHSCOPE_SUBMIT = WAN3_DASHSCOPE_ORIGIN + "/api/v1/services/aigc/video-generation/video-synthesis";

type Identity = { protocol_type?: unknown; model_name?: unknown; api_endpoint?: unknown; api_protocol_config?: unknown };

export function isSecureSkillWan3Dashscope(config: Identity): boolean {
  const settings = config.api_protocol_config;
  if (config.protocol_type !== "secure_skill_wan3_video" || typeof config.api_endpoint !== "string"
    || (config.model_name !== "wan3.0-video" && config.model_name !== "wan3.0-video-prime")
    || !settings || typeof settings !== "object" || !("adapter_contract" in settings)
    || settings.adapter_contract !== SECURE_SKILL_WAN3_DASHSCOPE_CONTRACT) return false;
  try {
    const endpoint = new URL(config.api_endpoint);
    return endpoint.protocol === "https:" && endpoint.origin === WAN3_DASHSCOPE_ORIGIN && !endpoint.username && !endpoint.password
      && !endpoint.search && !endpoint.hash;
  } catch { return false; }
}

/** The compatibility endpoint uses a nested request. A fixed quoted duration
 * must never be changed to automatic duration or normalized to another tier. */
export function secureSkillWan3DashscopeBody(config: VideoModelConfig, params: VideoGenerateParams) {
  if (!isSecureSkillWan3Dashscope(config)) throw Error("WAN3_DASHSCOPE_CONTRACT_MISMATCH");
  const protocol = config.api_protocol_config!;
  const media = secureSkillWan3Media(config, params, true);
  if (typeof params.prompt !== "string" || (!params.prompt.trim() && !media.length)) throw Error("WAN3_PROMPT_OR_MEDIA_REQUIRED");
  const duration = Number(params.duration ?? config.duration_seconds ?? 5);
  if (!Number.isInteger(duration) || duration < 2 || duration > 30) throw Error("WAN3_NATIVE_DURATION_2_30_REQUIRED");
  const ratio = params.aspectRatio || (protocol.aspect_ratios?.length && !protocol.aspect_ratios.includes("adaptive") ? "16:9" : "adaptive");
  if (!["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"].includes(ratio)
    || (protocol.aspect_ratios?.length && !protocol.aspect_ratios.includes(ratio))) throw Error("WAN3_RATIO_UNSUPPORTED");
  const resolution = String(params.resolutionTier || params.resolution || protocol.default_resolution || "720P").trim().toUpperCase();
  if (params.resolutionTier && params.resolution && params.resolution.trim().toUpperCase() !== resolution)
    throw Error("WAN3_RESOLUTION_CONFLICT");
  if (!["480P", "720P", "1080P"].includes(resolution)
    || (protocol.resolution_options?.length && !protocol.resolution_options.some(tier => tier.toUpperCase() === resolution)))
    throw Error("WAN3_RESOLUTION_UNSUPPORTED");
  const audio = params.generateAudio ?? protocol.generate_audio ?? true;
  if (typeof audio !== "boolean" || (params.generateAudio !== undefined && protocol.supports_generate_audio_toggle === false))
    throw Error("WAN3_AUDIO_TOGGLE_UNSUPPORTED");
  if (params.negativePrompt?.trim()) throw Error("WAN3_NEGATIVE_PROMPT_UNSUPPORTED");
  return {
    model: config.model_name,
    input: { ...(params.prompt.trim() ? { prompt: params.prompt } : {}), ...(media.length ? { media } : {}) },
    parameters: { duration, ratio, resolution, audio, prompt_extend: false },
  };
}
