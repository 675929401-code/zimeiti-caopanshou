import type { VideoGenerateParams, VideoModelConfig } from './video-adapter';

export const TOAPIS_VIDEO_ENDPOINT = 'https://toapis.com/v1/videos/generations';
export const TOAPIS_MAINLAND_VIDEO_ENDPOINT = 'https://api.toapis.cn/v1/videos/generations';

export function isToApisVideoEndpoint(value: unknown): value is string {
  return value === TOAPIS_VIDEO_ENDPOINT || value === TOAPIS_MAINLAND_VIDEO_ENDPOINT;
}

// Mainland workspace orders select the official regional origin before pricing,
// reservation and dispatch. A prior attempt never switches in response to an error.
export function toApisWorkspaceRoute<T extends Channel>(model: T, existing: boolean, savedEndpoint: unknown): T {
  if (model.protocol_type !== 'toapis_video' || !isToApisVideoEndpoint(model.api_endpoint)) return model;
  if (existing && !isToApisVideoEndpoint(savedEndpoint)) return model;
  const endpoint = existing ? savedEndpoint : TOAPIS_MAINLAND_VIDEO_ENDPOINT;
  return endpoint === model.api_endpoint ? model : { ...model, api_endpoint: endpoint };
}

const seedance = new Set(['seedance-2-5', 'seedance-2-5-flash', 'seedance-2', 'seedance-2-fast', 'seedance-2-mini']);
const wan = new Set(['wan3.0-video', 'wan3.0-video-prime']);

export const TOAPIS_HAPPYWAN_CONTRACT = 'toapis_happywan_v1';

export function isHappyWanName(name: unknown): name is 'happywan' | 'happywan-prime' {
  return name === 'happywan' || name === 'happywan-prime';
}

type Channel = {
  provider?: unknown; protocol_type?: unknown; api_endpoint?: unknown;
  model_name?: unknown; api_protocol_config?: unknown;
};

/** Only this exact pool contract can opt into metered references and the Prime SDR tariff. */
export function isToApisHappyWan(config: Channel): boolean {
  const p = config.api_protocol_config as Record<string, unknown> | undefined;
  return config.provider === 'toapis' && config.protocol_type === 'toapis_video'
    && isToApisVideoEndpoint(config.api_endpoint) && isHappyWanName(config.model_name)
    && p?.adapter_contract === TOAPIS_HAPPYWAN_CONTRACT && p.billing_unit === 'output_second'
    && (p.provider_billing_unit === undefined || p.provider_billing_unit === 'output_second')
    && p.bills_input_video_seconds === true && p.supports_source_video_input === true
    && p.supports_source_video === true && p.supports_generate_audio_toggle === true
    && typeof p.price_cny_per_usd === 'number' && Number.isFinite(p.price_cny_per_usd) && p.price_cny_per_usd > 0;
}

export function happyWanSourceFactor(model: string) {
  if (!isHappyWanName(model)) throw Error('TOAPIS_HAPPYWAN_MODEL_INVALID');
  return model === 'happywan-prime' ? 0.6 : 1;
}

/** Quantity in output-price units. Preserve the actual input and output seconds on the frozen request. */
export function toApisWanBillingSeconds(model: string | undefined, output: number, hasVideo: boolean, sourceBillingSeconds?: unknown): number {
  if (isHappyWanName(model)) {
    if (!Number.isInteger(output) || output < 2 || output > 45) throw Error('TOAPIS_HAPPYWAN_OUTPUT_DURATION_INVALID');
    if (!hasVideo && sourceBillingSeconds === undefined) return output;
    if (!hasVideo || typeof sourceBillingSeconds !== 'number' || !Number.isInteger(sourceBillingSeconds)
      || sourceBillingSeconds < 2 || sourceBillingSeconds > 45) throw Error('TOAPIS_HAPPYWAN_SOURCE_DURATION_INVALID');
    return (output * 10 + sourceBillingSeconds * Math.round(happyWanSourceFactor(model) * 10)) / 10;
  }
  // Wan 3.0 frozen orders from before source metering retain their original quantity.
  if (!model || !wan.has(model)) return output;
  if (!Number.isInteger(output) || output < 2 || output > 30) throw Error('TOAPIS_WAN_OUTPUT_DURATION_INVALID');
  if (sourceBillingSeconds === undefined) return output;
  if (!hasVideo || typeof sourceBillingSeconds !== 'number' || !Number.isInteger(sourceBillingSeconds)
    || sourceBillingSeconds < 1 || sourceBillingSeconds > 15) throw Error('TOAPIS_WAN_SOURCE_DURATION_INVALID');
  if (output + sourceBillingSeconds > 30) throw Error('TOAPIS_WAN_TOTAL_DURATION_EXCEEDED');
  return output + sourceBillingSeconds;
}

export function toApisVideoBody(config: VideoModelConfig, input: VideoGenerateParams & {sourceBillingSeconds?: number}, businessId: string) {
  const model = config.model_name || '';
  const isSeedance = seedance.has(model), isWan = wan.has(model), isKling = model === 'kling-4.0';
  const happy = isToApisHappyWan(config);
  if (config.api_protocol_config?.adapter_contract === TOAPIS_HAPPYWAN_CONTRACT && !happy) throw Error('HappyWan 渠道合同不匹配');
  if (!isToApisVideoEndpoint(config.api_endpoint) || !(isSeedance || isWan || isKling || happy)) throw Error('ToAPIs 视频渠道或型号不匹配');
  const resolution = (input.resolutionTier || input.resolution || '720p').toLowerCase();
  const duration = Number(input.duration ?? config.duration_seconds);
  const cfg = config.api_protocol_config || {};
  if (!cfg.resolution_options?.includes(resolution) || !cfg.duration_options?.includes(duration)) throw Error('ToAPIs 未配置此分辨率或时长');
  const ratio = input.aspectRatio || '16:9';
  if (!cfg.aspect_ratios?.includes(ratio)) throw Error('ToAPIs 未配置此画幅');
  const images = [...new Set([...(input.imageUrls || []), input.referenceImageUrl].filter((v): v is string => !!v))];
  const audios = [...new Set([...(input.audioUrls || []), input.audioUrl].filter((v): v is string => !!v))];
  const first = input.imageUrl, last = input.lastFrameUrl, video = input.sourceVideoUrl;
  if (isWan) toApisWanBillingSeconds(model, duration, !!video, input.sourceBillingSeconds);
  if (last && !first && !happy || (first || last) && (images.length || audios.length || video)) throw Error('首尾帧与多模态参考须分别提交');
  if (images.length > Number(cfg.max_reference_images ?? 0) || audios.length > Number(cfg.max_reference_audios ?? 0)) throw Error('参考素材数量超出当前型号限制');
  if (video && cfg.supports_source_video_input !== true) throw Error('此配置未开放视频参考报价');
  if (input.negativePrompt) throw Error('此配置未开放负面提示词');
  if (happy) {
    toApisWanBillingSeconds(model, duration, !!video, input.sourceBillingSeconds);
    if (!['480p','720p','1080p'].includes(resolution) && !(model === 'happywan-prime' && resolution === '4k'))
      throw Error('当前 HappyWan 型号不支持此分辨率');
    if (!['adaptive','21:9','16:9','9:16','4:3','3:4','1:1'].includes(ratio)) throw Error('当前 HappyWan 配置不支持此画幅');
    if (typeof input.prompt !== 'string' || [...input.prompt].length > 25000
      || (!input.prompt.trim() && !first && !last && !video && !images.length && !audios.length))
      throw Error('请提供提示词或参考素材，提示词不超过 25000 字');
    if (input.generateAudio !== undefined && typeof input.generateAudio !== 'boolean') throw Error('音轨开关格式无效');
    if (images.length > 50 || audios.length > 10 || (audios.length && cfg.supports_audio_input !== true)
      || (video && cfg.max_reference_videos !== 1)
      || images.length + audios.length + Number(!!video) > (cfg.max_reference_files ?? 70))
      throw Error('HappyWan 参考素材超出当前配置限制');
    for (const url of [first, last, video, ...images, ...audios]) {
      if (url === undefined) continue;
      if (typeof url !== 'string' || !URL.canParse(url)) throw Error('HappyWan 需要公开的 HTTPS 素材地址');
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw Error('HappyWan 需要公开的 HTTPS 素材地址');
    }
    // Explicit reference mode prevents source clips from being inferred as unpriced edit/extend jobs.
    const body: Record<string, unknown> = {
      model, prompt: input.prompt, duration, ratio, resolution: resolution === '4k' ? '4K' : resolution,
      reference_task_type: images.length || audios.length || video ? 'reference' : 'auto',
      audio: input.generateAudio ?? true, output_format: 'mp4', client_business_id: businessId,
      ...(model === 'happywan-prime' ? {dynamic_range: 'sdr'} : {}),
    };
    if (first || last) body.image_with_roles = [...(first ? [{url:first,role:'first_frame'}] : []), ...(last ? [{url:last,role:'last_frame'}] : [])];
    if (images.length) body.reference_images = images;
    if (video) body.video_with_roles = [{url:video,role:'reference_video'}];
    if (audios.length) body.audio_with_roles = audios.map(url => ({url,role:'reference_audio'}));
    return body;
  }
  const body: Record<string, unknown> = { model, prompt: input.prompt, duration, resolution, aspect_ratio: first && isSeedance ? 'adaptive' : ratio, client_business_id: businessId };
  if (first) body.image_with_roles = [{url:first, role:'first_frame'}, ...(last ? [{url:last, role:'last_frame'}] : [])];
  if (images.length) {
    if (isWan) body.reference_images = images;
    else if (isKling) body.image_urls = images;
    else body.image_with_roles = images.map(url => ({url, role:'reference_image'}));
  }
  if (video) {
    if (isWan) body.video_list = [{video_url: video}];
    else if (isKling) body.video_urls = [video];
    else body.video_with_roles = [{url: video, role:'reference_video'}];
  }
  if (audios.length) body.audio_with_roles = audios.map(url => ({url, role:'reference_audio'}));
  if (typeof input.generateAudio === 'boolean') {
    if (!isKling) body[isWan ? 'audio' : 'generate_audio'] = input.generateAudio;
  }
  return body;
}
